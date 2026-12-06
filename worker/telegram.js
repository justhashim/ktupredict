import {
  applyJarPatch,
  DEFAULT_JAR,
  parseJarCommand,
  readJarState,
  writeJarState,
} from './jar.js';
import {
  COURSE_CODE_RE,
  json,
  listAllKeys,
  matchSubscription,
  MAX_SUBSCRIPTIONS_PER_BATCH,
  normalizeCourseNotifications,
  normalizePrefs,
  safeEqual,
  SENT_TTL_SECONDS,
  VALID_BRANCHES,
  VALID_SEMESTERS,
} from './push.js';

const DEFAULT_SITE_URL = 'https://ktupredict.live';
const DEFAULT_BOT_DATA = {
  courses: [],
  news: [],
  reviews: [],
  channels: { telegram: null, whatsapp: null },
  form: null,
  branches: [
    { slug: 'cse', name: 'Computer Science and Engineering', short: 'Computer Science' },
    { slug: 'ece', name: 'Electronics and Communication Engineering', short: 'Electronics & Communication' },
    { slug: 'eee', name: 'Electrical and Electronics Engineering', short: 'Electrical & Electronics' },
    { slug: 'me', name: 'Mechanical Engineering', short: 'Mechanical' },
    { slug: 'ce', name: 'Civil Engineering', short: 'Civil' },
    { slug: 'el', name: 'Electrical and Computer Engineering', short: 'Electrical & Computer' },
  ],
  semesters: ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8'],
};

export const BOT_COMMANDS = [
  { command: 'start', description: 'Welcome & quick links' },
  { command: 'course', description: 'Look up a course (e.g. /course PCCST502)' },
  { command: 'latest', description: 'Recently added courses and updates' },
  { command: 'branch', description: 'Browse branches & semesters' },
  { command: 'results', description: 'Past-paper reviews & accuracy scores' },
  { command: 'alerts', description: 'Manage DM course alerts' },
  { command: 'watch', description: 'Get a DM when a course is ready' },
  { command: 'request', description: 'Request a missing course' },
  { command: 'restart', description: 'Clear chat and restart' },
  { command: 'help', description: 'How KTUPredict works' },
];

export const ADMIN_BOT_COMMANDS = [
  ...BOT_COMMANDS,
  { command: 'jar', description: 'Update the exam-week chaya jar' },
];

export const htmlEscape = (s) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');

function isAdminChat(env, chatId, isPrivate) {
  if (!isPrivate || chatId == null || !env?.TELEGRAM_ADMIN_CHAT_ID) return false;
  return safeEqual(String(chatId), String(env.TELEGRAM_ADMIN_CHAT_ID).trim());
}

async function ensureAdminMenu(env, token, chatId) {
  if (!token || chatId == null) return;
  const sig = String(ADMIN_BOT_COMMANDS.length);
  const key = `tg:admin-menu:${chatId}`;
  if (env.PUSH_SUBSCRIPTIONS && (await env.PUSH_SUBSCRIPTIONS.get(key)) === sig) return;
  const res = await tgApi(token, 'setMyCommands', {
    commands: ADMIN_BOT_COMMANDS,
    scope: { type: 'chat', chat_id: chatId },
  });
  if (res?.ok && env.PUSH_SUBSCRIPTIONS) {
    await env.PUSH_SUBSCRIPTIONS.put(key, sig);
  }
}

function formatAdminJarPanel(state, kvReady) {
  const s = state ?? DEFAULT_JAR;
  const pct = Math.round((s.raised / Math.max(1, s.goal)) * 100);
  const chayas = Math.floor(s.raised / 20);
  const lines = [
    `☕ <b>${htmlEscape(s.label)}</b> (${htmlEscape(s.period)})`,
    `<b>₹${s.raised}</b> / ₹${s.goal} (${pct}%) · ${chayas} chayas · ${s.supporters} supporters`,
    kvReady
      ? 'Commands: <code>/jar +20</code>, <code>/jar set 420</code>, <code>/jar goal 2000</code>, <code>/jar period Jan 2027</code>, <code>/jar reset</code>'
      : '⚠️ KV binding <code>PUSH_SUBSCRIPTIONS</code> is not configured.',
  ];
  return {
    text: lines.join('\n'),
    reply_markup: kvReady
      ? {
          inline_keyboard: [
            [
              { text: '+₹20', callback_data: 'jar:add:20' },
              { text: '+₹40', callback_data: 'jar:add:40' },
              { text: '+₹50', callback_data: 'jar:add:50' },
              { text: '+₹100', callback_data: 'jar:add:100' },
            ],
            [{ text: '« Home', callback_data: 'nav:home' }],
          ],
        }
      : undefined,
  };
}

function siteBase(env) {
  return String(env?.SITE_URL || DEFAULT_SITE_URL).replace(/\/+$/, '');
}

function formatDateLabel(iso) {
  if (!iso || typeof iso !== 'string') return '';
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso}T00:00:00+05:30` : iso;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(d);
}

export function buildRequestUrl(form, course) {
  if (!form?.url) return null;
  const p = new URLSearchParams();
  p.set('usp', 'pp_url');
  const branch = course?.firstBranch || '';
  if (branch) {
    if (Array.isArray(form.branchOptions) && form.branchOptions.includes(branch)) {
      p.set(form.branch, branch);
    } else {
      p.set(form.branch, '__other_option__');
      p.set(`${form.branch}.other_option_response`, branch);
    }
  }
  if (course?.code) p.set(form.code, course.code);
  if (course?.name) p.set(form.name, course.name);
  return `${form.url}?${p.toString()}`;
}

export function searchCourses(courses, rawQuery) {
  const q = String(rawQuery ?? '').trim().toLowerCase();
  if (!q) return [];
  const compact = q.replace(/[^a-z0-9]/g, '');
  const statusWeight = (c) => (c.status === 'live' ? 0 : c.status === 'archive' ? 1 : 2);
  const scored = [];

  for (const c of Array.isArray(courses) ? courses : []) {
    const code = String(c.code ?? '').toLowerCase();
    const name = String(c.name ?? '').toLowerCase();
    const olds = Array.isArray(c.old_codes) ? c.old_codes.map((o) => String(o).toLowerCase()) : [];

    let rank = 99;
    if (code === q || (compact && code === compact)) rank = 0;
    else if (olds.some((o) => o === q || (compact && o === compact))) rank = 1;
    else if (code.startsWith(q) || (compact && code.startsWith(compact))) rank = 2;
    else if (code.includes(q) || (compact && code.includes(compact)) || olds.some((o) => o.includes(q))) rank = 3;
    else if (name.startsWith(q)) rank = 4;
    else if (name.includes(q)) rank = 5;
    else {
      const tokens = q.split(/\s+/).filter(Boolean);
      if (tokens.length > 1 && tokens.every((t) => name.includes(t) || code.includes(t))) rank = 6;
    }

    if (rank < 99) scored.push({ course: c, rank, status: statusWeight(c) });
  }

  scored.sort((a, b) => a.rank - b.rank || a.status - b.status || a.course.code.localeCompare(b.course.code));
  return scored.map((s) => s.course);
}

async function loadBotData(env, siteUrl) {
  if (!env?.ASSETS?.fetch) return DEFAULT_BOT_DATA;
  try {
    const res = await env.ASSETS.fetch(new Request(`${siteUrl}/bot-index.json`));
    if (!res.ok) return DEFAULT_BOT_DATA;
    const parsed = await res.json();
    return { ...DEFAULT_BOT_DATA, ...parsed };
  } catch {
    return DEFAULT_BOT_DATA;
  }
}

async function tgApi(token, method, payload) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(8000),
  });
  let body = null;
  try { body = await res.json(); } catch { body = null; }
  return { ok: res.ok && body?.ok !== false, status: res.status, body };
}

const tgKey = (chatId) => `tg:${String(chatId)}`;

export function hasAnyAlerts(prefs) {
  return Boolean(prefs?.all)
    || (Array.isArray(prefs?.branches) && prefs.branches.length > 0)
    || (Array.isArray(prefs?.semesters) && prefs.semesters.length > 0)
    || (Array.isArray(prefs?.courses) && prefs.courses.length > 0);
}

export function formatAlertSummary(prefs) {
  if (!hasAnyAlerts(prefs)) return 'Off';
  const parts = [];
  if (prefs.all) parts.push('All new courses');
  else if (prefs.branches.length > 0 || prefs.semesters.length > 0) {
    const b = prefs.branches.length > 0 ? prefs.branches.map((s) => s.toUpperCase()).join(', ') : 'All branches';
    const s = prefs.semesters.length > 0 ? prefs.semesters.join(', ') : 'All semesters';
    parts.push(`${b} · ${s}`);
  }
  if (prefs.courses.length > 0) parts.push(`Watching: ${prefs.courses.join(', ')}`);
  return parts.join(' + ');
}

async function readUserPrefs(env, chatId) {
  if (!env?.PUSH_SUBSCRIPTIONS || chatId == null) return normalizePrefs({});
  const raw = await env.PUSH_SUBSCRIPTIONS.get(tgKey(chatId));
  if (!raw) return normalizePrefs({});
  try { return normalizePrefs(JSON.parse(raw)); } catch { return normalizePrefs({}); }
}

async function saveUserPrefs(env, chatId, nextPrefs) {
  if (!env?.PUSH_SUBSCRIPTIONS || chatId == null) return { ok: false, prefs: normalizePrefs({}) };
  const clean = normalizePrefs(nextPrefs);
  if (!hasAnyAlerts(clean)) {
    await env.PUSH_SUBSCRIPTIONS.delete(tgKey(chatId));
    return { ok: true, prefs: clean };
  }
  await env.PUSH_SUBSCRIPTIONS.put(
    tgKey(chatId),
    JSON.stringify({ chatId: Number(chatId) || String(chatId), ...clean, updatedAt: new Date().toISOString() }),
  );
  return { ok: true, prefs: clean };
}

function courseMetaLine(c) {
  const parts = [];
  if (c.semester) parts.push(c.semester);
  if (Array.isArray(c.branches) && c.branches.length > 0) {
    parts.push(c.branches.length >= 6 ? 'All branches' : c.branches.map((b) => b.toUpperCase()).join(', '));
  }
  if (c.scheme) parts.push(`${c.scheme} scheme`);
  if (c.status === 'archive') parts.push('Archived');
  else if (c.first_exam) parts.push('First exam');
  return parts.join(' · ');
}

const BACK_BUTTON = { text: '← Back', callback_data: 'nav:home' };

function withBack(payload) {
  const existing = payload?.reply_markup?.inline_keyboard ?? [];
  return {
    ...payload,
    reply_markup: { inline_keyboard: [...existing, [BACK_BUTTON]] },
  };
}

export function formatCourseCard(course, data, siteUrl, prefs = null, { includeBack = true } = {}) {
  const pageUrl = `${siteUrl}/${course.code}/`;
  const lines = [`<b>${htmlEscape(course.code)} — ${htmlEscape(course.name)}</b>`];
  const meta = courseMetaLine(course);
  if (meta) lines.push(htmlEscape(meta));
  if (course.exam_date) lines.push(`Exam: ${htmlEscape(formatDateLabel(course.exam_date))}`);

  const rows = [];
  if (course.status === 'live' || course.status === 'archive') {
    if (course.headline) {
      const h = course.headline;
      lines.push('');
      lines.push(htmlEscape(`Top ${h.n}/${h.of} topics covered ${h.score}/${h.total} marks in past-paper tests.`));
    } else if (course.first_exam) {
      lines.push('');
      lines.push('Practice papers &amp; topic guide (no university past papers yet).');
    }
    if (Array.isArray(course.topics) && course.topics.length > 0) {
      lines.push('');
      lines.push('<b>Start with these topics:</b>');
      for (const t of course.topics.slice(0, 5)) {
        lines.push(`${t.rank}. ${htmlEscape(t.name)} (M${t.module})`);
      }
    }
    rows.push([{ text: 'Open forecast', url: pageUrl }]);
    const pdfRow = [];
    if (course.pdf?.set1) pdfRow.push({ text: 'Set 1 PDF', url: `${siteUrl}${course.pdf.set1}` });
    if (course.pdf?.set2) pdfRow.push({ text: 'Set 2 PDF', url: `${siteUrl}${course.pdf.set2}` });
    if (pdfRow.length > 0) rows.push(pdfRow);
  } else {
    lines.push('');
    lines.push('Not ready yet — no forecast published for this course.');
    const watching = Boolean(prefs?.courses?.includes(course.code));
    rows.push([
      watching
        ? { text: `🔕 Watching ${course.code} (tap to stop)`, callback_data: `unwatch:${course.code}` }
        : { text: '🔔 Notify me when ready', callback_data: `watch:${course.code}` },
    ]);
    const actionRow = [{ text: 'Open course page', url: pageUrl }];
    const reqUrl = buildRequestUrl(data.form, course);
    if (reqUrl) actionRow.push({ text: 'Request this course', url: reqUrl });
    rows.push(actionRow);
  }

  if (includeBack) rows.push([BACK_BUTTON]);
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: rows } };
}

function formatWelcome(data, siteUrl) {
  const liveCount = data.courses.filter((c) => c.status === 'live').length;
  const lines = [
    '<b>KTUPredict</b> — see what to study first before your KTU exam.',
    '',
    `<b>${liveCount}</b> courses live right now.`,
    'Send any course code or name (like <code>PCCST502</code> or <code>algorithms</code>), or use the buttons below.',
    '',
    '<i>Not affiliated with APJ Abdul Kalam Technological University (KTU).</i>',
  ];
  const rows = [
    [
      { text: 'Browse branches', callback_data: 'nav:branches' },
      { text: 'Latest drops', callback_data: 'nav:latest' },
    ],
    [
      { text: 'Exam reviews', callback_data: 'nav:results' },
      { text: 'DM course alerts', callback_data: 'nav:alerts' },
    ],
    [
      { text: 'Search inline', switch_inline_query_current_chat: '' },
      { text: 'Open ktupredict.live', url: siteUrl },
    ],
  ];
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: rows } };
}

function formatHelp(siteUrl) {
  const lines = [
    '<b>How to use KTUPredict Bot</b>',
    '',
    '• <code>/course PCCST502</code> — topics, notes &amp; PDFs (or just type a code/name in DM)',
    '• <code>/branch</code> — browse courses by branch &amp; semester',
    '• <code>/latest</code> — newest courses and site updates',
    '• <code>/results</code> — real KTU exam review scores',
    '• <code>/alerts</code> — choose branches, semesters, or courses for DM alerts',
    '• <code>/watch CODE</code> — get a DM the minute a course goes live',
    '• <code>/request CODE</code> — prefilled link to request a course',
    '• <code>/restart</code> — restart and open the main menu',
    '',
    '<b>Inline search:</b> type <code>@ktupredict_bot PCCST502</code> in any chat to share a course card.',
    '',
    `<i>${htmlEscape(siteUrl)} · Practice papers only, not official or leaked KTU papers.</i>`,
  ];
  return withBack({
    text: lines.join('\n'),
    reply_markup: {
      inline_keyboard: [[{ text: 'Try inline search', switch_inline_query_current_chat: '' }, { text: 'Open site', url: siteUrl }]],
    },
  });
}

function formatLatest(data, siteUrl) {
  const items = (data.news ?? []).slice(0, 6);
  if (items.length === 0) {
    return withBack({ text: 'No updates posted yet.', reply_markup: { inline_keyboard: [[{ text: 'Open site', url: siteUrl }]] } });
  }
  const lines = ['<b>Latest on KTUPredict</b>', ''];
  for (const n of items) {
    const url = `${siteUrl}${n.url?.startsWith('/') ? n.url : `/${n.url ?? ''}`}`;
    const label = n.kind === 'course' && n.code ? `${n.code} ${n.name ?? ''}`.trim() : n.text;
    const detail = n.kind === 'course' && n.text ? ` — ${n.text}` : '';
    lines.push(`• <b>${htmlEscape(formatDateLabel(n.date))}</b>: <a href="${htmlEscape(url)}">${htmlEscape(label)}</a>${htmlEscape(detail)}`);
  }
  return withBack({
    text: lines.join('\n'),
    reply_markup: { inline_keyboard: [[{ text: "All updates on ktupredict.live", url: `${siteUrl}/news/` }]] },
  });
}

function formatResults(data, siteUrl) {
  const reviews = data.reviews ?? [];
  if (reviews.length === 0) {
    return withBack({ text: 'No exam reviews published yet.', reply_markup: { inline_keyboard: [[{ text: 'Results page', url: `${siteUrl}/results/` }]] } });
  }
  const lines = ['<b>KTUPredict Exam Reviews</b>', 'Scored against real KTU university question papers (top 60% topics cut):', ''];
  const buttons = [];
  for (const r of reviews) {
    const [topics, sets, combined] = r.results ?? [];
    const url = `${siteUrl}${r.url}`;
    lines.push(`<b><a href="${htmlEscape(url)}">${htmlEscape(r.code)} — ${htmlEscape(r.name)}</a></b> (${htmlEscape(r.sessionShort)})`);
    if (topics && sets && combined) {
      lines.push(
        htmlEscape(`Topics: ${topics.total}/${r.maxMarks} (${topics.percent}%) · Sets: ${sets.total}/${r.maxMarks} (${sets.percent}%) · Combined: ${combined.total}/${r.maxMarks} (${combined.percent}%)`),
      );
    }
    lines.push('');
    buttons.push([{ text: `${r.code} breakdown`, url }]);
  }
  buttons.push([{ text: 'All results on site', url: `${siteUrl}/results/` }]);
  return withBack({ text: lines.join('\n').trim(), reply_markup: { inline_keyboard: buttons } });
}

function formatBranchPicker(data) {
  const rows = [];
  for (let i = 0; i < data.branches.length; i += 2) {
    rows.push(
      data.branches.slice(i, i + 2).map((b) => ({
        text: `${b.slug.toUpperCase()} · ${b.short}`,
        callback_data: `br:${b.slug}`,
      })),
    );
  }
  return withBack({ text: '<b>Choose a branch</b>', reply_markup: { inline_keyboard: rows } });
}

function formatSemesterPicker(data, slug) {
  const branch = data.branches.find((b) => b.slug === slug);
  if (!branch) return formatBranchPicker(data);
  const rows = [];
  for (let i = 0; i < data.semesters.length; i += 4) {
    rows.push(data.semesters.slice(i, i + 4).map((s) => ({ text: s, callback_data: `br:${slug}:${s}` })));
  }
  rows.push([{ text: 'All semesters', callback_data: `br:${slug}:ALL` }]);
  rows.push([{ text: '← Branches', callback_data: 'nav:branches' }, BACK_BUTTON]);
  return {
    text: `<b>${htmlEscape(branch.name)}</b>\nPick a semester:`,
    reply_markup: { inline_keyboard: rows },
  };
}

function formatBranchCourses(data, slug, sem, siteUrl) {
  const branch = data.branches.find((b) => b.slug === slug);
  if (!branch) return formatBranchPicker(data);
  const filtered = data.courses
    .filter((c) => c.branches.includes(slug) && (sem === 'ALL' || c.semester === sem))
    .sort((a, b) => (a.status === 'live' ? 0 : 1) - (b.status === 'live' ? 0 : 1) || a.code.localeCompare(b.code));
  const live = filtered.filter((c) => c.status === 'live');
  const upcoming = filtered.filter((c) => c.status !== 'live');

  const lines = [`<b>${htmlEscape(branch.slug.toUpperCase())}${sem === 'ALL' ? '' : ` · ${htmlEscape(sem)}`}</b>`];
  if (filtered.length === 0) {
    lines.push('No courses listed here yet.');
  } else {
    if (live.length > 0) {
      lines.push('');
      lines.push(`<b>Live now (${live.length}):</b>`);
      for (const c of live.slice(0, 12)) {
        lines.push(`• <a href="${htmlEscape(`${siteUrl}/${c.code}/`)}">${htmlEscape(c.code)}</a> — ${htmlEscape(c.name)}`);
      }
      if (live.length > 12) lines.push(`…and ${live.length - 12} more on the site.`);
    }
    if (upcoming.length > 0) {
      lines.push('');
      lines.push(`<b>Not ready yet (${upcoming.length}):</b> ${htmlEscape(upcoming.slice(0, 8).map((c) => c.code).join(', '))}${upcoming.length > 8 ? '…' : ''}`);
    }
  }

  const branchUrl = sem === 'ALL' ? `${siteUrl}/branch/${slug}/` : `${siteUrl}/branch/${slug}/2024/${sem.toLowerCase()}/`;
  const rows = [];
  if (sem !== 'ALL') rows.push([{ text: `🔔 Alert me for ${slug.toUpperCase()} ${sem}`, callback_data: `alertset:${slug}:${sem}` }]);
  rows.push([{ text: 'Open on site', url: branchUrl }]);
  rows.push([{ text: '← Semesters', callback_data: `br:${slug}` }, BACK_BUTTON]);
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: rows } };
}

function formatAlertsPanel(prefs, data, kvAvailable) {
  if (!kvAvailable) {
    return withBack({
      text: 'DM alerts are not configured on this server yet. You can still follow the channel for new course drops.',
      reply_markup: data.channels?.telegram ? { inline_keyboard: [[{ text: 'Join Telegram channel', url: data.channels.telegram }]] } : undefined,
    });
  }
  const lines = [
    '<b>DM Course Alerts</b>',
    `Current: <b>${htmlEscape(formatAlertSummary(prefs))}</b>`,
    '',
    'Pick branches, semesters, or all courses. Leave semesters blank to get every semester in your chosen branches.',
  ];
  const rows = [
    [{ text: `${prefs.all ? '✓ ' : ''}All new courses`, callback_data: 'alert:all' }],
  ];
  for (let i = 0; i < data.branches.length; i += 3) {
    rows.push(
      data.branches.slice(i, i + 3).map((b) => ({
        text: `${prefs.branches.includes(b.slug) ? '✓ ' : ''}${b.slug.toUpperCase()}`,
        callback_data: `alert:br:${b.slug}`,
      })),
    );
  }
  for (let i = 0; i < data.semesters.length; i += 4) {
    rows.push(
      data.semesters.slice(i, i + 4).map((s) => ({
        text: `${prefs.semesters.includes(s) ? '✓ ' : ''}${s}`,
        callback_data: `alert:sem:${s}`,
      })),
    );
  }
  for (const code of prefs.courses.slice(0, 6)) {
    rows.push([{ text: `✕ Stop watching ${code}`, callback_data: `unwatch:${code}:alerts` }]);
  }
  if (hasAnyAlerts(prefs)) {
    rows.push([{ text: 'Turn off all alerts', callback_data: 'alert:off' }]);
  }
  return withBack({ text: lines.join('\n'), reply_markup: { inline_keyboard: rows } });
}

function formatSearchList(matches, query) {
  const lines = [`Found <b>${matches.length}</b> matches for <code>${htmlEscape(query)}</code>. Pick one:`];
  const rows = matches.slice(0, 8).map((c) => ([
    {
      text: `${c.status === 'live' ? '● ' : ''}${c.code} — ${c.name}`.slice(0, 60),
      callback_data: `course:${c.code}`,
    },
  ]));
  return withBack({ text: lines.join('\n'), reply_markup: { inline_keyboard: rows } });
}

function buildInlineResults(data, rawQuery, siteUrl, botUsername) {
  const q = String(rawQuery ?? '').trim();
  let list;
  if (!q) {
    const live = data.courses.filter((c) => c.status === 'live');
    const recentCodes = new Set((data.news ?? []).filter((n) => n.kind === 'course' && n.code).map((n) => n.code));
    list = [
      ...live.filter((c) => recentCodes.has(c.code)),
      ...live.filter((c) => !recentCodes.has(c.code)),
    ].slice(0, 10);
  } else {
    list = searchCourses(data.courses, q).slice(0, 15);
  }

  return list.map((c) => {
    const card = formatCourseCard(c, data, siteUrl, null, { includeBack: false });
    let markup = card.reply_markup;
    if (c.status === 'upcoming' && botUsername) {
      markup = {
        inline_keyboard: [
          [{ text: '🔔 Notify me in DM', url: `https://t.me/${botUsername}?start=watch_${c.code}` }],
          ...card.reply_markup.inline_keyboard.slice(1),
        ],
      };
    }
    const statusLabel = c.status === 'live' ? 'Live' : c.status === 'archive' ? 'Archived' : 'Not ready';
    const descParts = [c.semester, c.branches.slice(0, 3).map((b) => b.toUpperCase()).join('/'), statusLabel];
    if (c.headline) descParts.push(`Top ${c.headline.n}/${c.headline.of} topics`);
    return {
      type: 'article',
      id: c.code,
      title: `${c.code} — ${c.name}`,
      description: descParts.filter(Boolean).join(' · '),
      url: `${siteUrl}/${c.code}/`,
      input_message_content: {
        message_text: card.text,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      },
      reply_markup: markup,
    };
  });
}

async function replyToMessage(token, chatId, payload) {
  return tgApi(token, 'sendMessage', {
    chat_id: chatId,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    ...payload,
  });
}

const RESTART_CLEAR_WINDOW = 300;
const DELETE_BATCH_SIZE = 100;

async function clearPrivateChat(token, chatId, upToMessageId) {
  if (!Number.isInteger(upToMessageId) || upToMessageId < 1) return;
  const firstId = Math.max(1, upToMessageId - RESTART_CLEAR_WINDOW + 1);
  const batches = [];
  for (let high = upToMessageId; high >= firstId; high -= DELETE_BATCH_SIZE) {
    const low = Math.max(firstId, high - DELETE_BATCH_SIZE + 1);
    const ids = [];
    for (let id = high; id >= low; id -= 1) ids.push(id);
    batches.push(tgApi(token, 'deleteMessages', { chat_id: chatId, message_ids: ids }));
  }
  await Promise.all(batches);
}

async function handleCourseLookup(env, token, chatId, query, data, siteUrl) {
  const q = String(query ?? '').trim();
  if (!q) {
    return replyToMessage(token, chatId, withBack({
      text: 'Send a course code or name, e.g. <code>/course PCCST502</code> or <code>/course algorithms</code>.',
      reply_markup: { inline_keyboard: [[{ text: 'Search inline', switch_inline_query_current_chat: '' }]] },
    }));
  }
  const matches = searchCourses(data.courses, q);
  if (matches.length === 0) {
    const reqUrl = data.form?.url;
    return replyToMessage(token, chatId, withBack({
      text: `No course matched <code>${htmlEscape(q)}</code>. Double-check the code or request it if missing.`,
      reply_markup: reqUrl ? { inline_keyboard: [[{ text: 'Request a course', url: reqUrl }]] } : undefined,
    }));
  }
  const exact = matches[0].code.toLowerCase() === q.toLowerCase()
    || matches[0].old_codes?.some((o) => o.toLowerCase() === q.toLowerCase());
  if (matches.length === 1 || exact) {
    const prefs = await readUserPrefs(env, chatId);
    return replyToMessage(token, chatId, formatCourseCard(matches[0], data, siteUrl, prefs));
  }
  return replyToMessage(token, chatId, formatSearchList(matches, q));
}

async function handleMessage(update, env) {
  const msg = update.message;
  const text = typeof msg?.text === 'string' ? msg.text.trim() : '';
  const chatId = msg?.chat?.id;
  if (!text || chatId == null) return;

  const isPrivate = msg.chat?.type === 'private';
  const siteUrl = siteBase(env);
  const token = env.TELEGRAM_BOT_TOKEN;
  if (isAdminChat(env, chatId, isPrivate)) {
    await ensureAdminMenu(env, token, chatId);
  }
  const data = await loadBotData(env, siteUrl);

  const cmdMatch = text.match(/^\/([a-zA-Z0-9_]+)(?:@[a-zA-Z0-9_]+)?(?:\s+([\s\S]*))?$/);
  if (!cmdMatch) {
    if (!isPrivate) return;
    await handleCourseLookup(env, token, chatId, text, data, siteUrl);
    return;
  }

  const cmd = cmdMatch[1].toLowerCase();
  const arg = (cmdMatch[2] ?? '').trim();

  if (cmd === 'start') {
    if (arg.toLowerCase() === 'alerts') {
      if (!isPrivate) {
        await replyToMessage(token, chatId, { text: 'Message me in a private chat to manage DM course alerts.' });
        return;
      }
      const prefs = await readUserPrefs(env, chatId);
      await replyToMessage(token, chatId, formatAlertsPanel(prefs, data, Boolean(env.PUSH_SUBSCRIPTIONS)));
      return;
    }
    if (arg.toLowerCase().startsWith('watch_')) {
      const code = arg.slice(6).trim().toUpperCase();
      const target = data.courses.find((c) => c.code === code);
      if (isPrivate && COURSE_CODE_RE.test(code) && env.PUSH_SUBSCRIPTIONS) {
        const cur = await readUserPrefs(env, chatId);
        const next = normalizePrefs({ ...cur, courses: [...cur.courses, code] });
        await saveUserPrefs(env, chatId, next);
        if (target) {
          await replyToMessage(token, chatId, formatCourseCard(target, data, siteUrl, next));
          return;
        }
        await replyToMessage(token, chatId, withBack({ text: `🔔 You'll get a DM when <b>${htmlEscape(code)}</b> is ready.` }));
        return;
      }
      if (target) {
        await replyToMessage(token, chatId, formatCourseCard(target, data, siteUrl, null));
        return;
      }
    }
    if (arg && COURSE_CODE_RE.test(arg.toUpperCase())) {
      await handleCourseLookup(env, token, chatId, arg, data, siteUrl);
      return;
    }
    await replyToMessage(token, chatId, formatWelcome(data, siteUrl));
    return;
  }

  if (cmd === 'restart') {
    if (isPrivate && typeof msg.message_id === 'number') {
      await clearPrivateChat(token, chatId, msg.message_id);
    }
    await replyToMessage(token, chatId, formatWelcome(data, siteUrl));
    return;
  }

  if (cmd === 'help') {
    await replyToMessage(token, chatId, formatHelp(siteUrl));
    return;
  }

  if (cmd === 'latest') {
    await replyToMessage(token, chatId, formatLatest(data, siteUrl));
    return;
  }

  if (cmd === 'results') {
    await replyToMessage(token, chatId, formatResults(data, siteUrl));
    return;
  }

  if (cmd === 'course') {
    await handleCourseLookup(env, token, chatId, arg, data, siteUrl);
    return;
  }

  if (cmd === 'branch') {
    const tokens = arg.split(/\s+/).filter(Boolean);
    const slug = tokens[0]?.toLowerCase();
    const sem = tokens[1]?.toUpperCase();
    if (slug && VALID_BRANCHES.has(slug)) {
      if (sem && VALID_SEMESTERS.has(sem)) {
        await replyToMessage(token, chatId, formatBranchCourses(data, slug, sem, siteUrl));
      } else {
        await replyToMessage(token, chatId, formatSemesterPicker(data, slug));
      }
      return;
    }
    await replyToMessage(token, chatId, formatBranchPicker(data));
    return;
  }

  if (cmd === 'request') {
    if (!arg) {
      await replyToMessage(token, chatId, withBack({
        text: 'Send <code>/request CODE</code> (e.g. <code>/request PCCST501</code>) for a prefilled request link, or open the form below.',
        reply_markup: data.form?.url ? { inline_keyboard: [[{ text: 'Open request form', url: data.form.url }]] } : undefined,
      }));
      return;
    }
    const matches = searchCourses(data.courses, arg);
    if (matches.length > 0) {
      const c = matches[0];
      if (c.status === 'live') {
        const prefs = isPrivate ? await readUserPrefs(env, chatId) : null;
        await replyToMessage(token, chatId, formatCourseCard(c, data, siteUrl, prefs));
        return;
      }
      const reqUrl = buildRequestUrl(data.form, c);
      const rows = [];
      if (isPrivate) rows.push([{ text: '🔔 Notify me when ready', callback_data: `watch:${c.code}` }]);
      if (reqUrl) rows.push([{ text: `Request ${c.code}`, url: reqUrl }]);
      await replyToMessage(token, chatId, withBack({
        text: `<b>${htmlEscape(c.code)} — ${htmlEscape(c.name)}</b> isn't ready yet.`,
        reply_markup: rows.length > 0 ? { inline_keyboard: rows } : undefined,
      }));
      return;
    }
    const reqUrl = buildRequestUrl(data.form, { code: arg.toUpperCase(), name: '' });
    await replyToMessage(token, chatId, withBack({
      text: `Course <code>${htmlEscape(arg.toUpperCase())}</code> isn't in the catalogue yet. You can request it with the form below:`,
      reply_markup: reqUrl ? { inline_keyboard: [[{ text: 'Open request form', url: reqUrl }]] } : undefined,
    }));
    return;
  }

  if (cmd === 'alerts') {
    if (!isPrivate) {
      await replyToMessage(token, chatId, { text: 'Message me in a private chat to manage DM course alerts.' });
      return;
    }
    const prefs = await readUserPrefs(env, chatId);
    await replyToMessage(token, chatId, formatAlertsPanel(prefs, data, Boolean(env.PUSH_SUBSCRIPTIONS)));
    return;
  }

  if (cmd === 'watch' || cmd === 'unwatch') {
    if (!isPrivate) {
      await replyToMessage(token, chatId, { text: 'Message me in a private chat to manage DM course alerts.' });
      return;
    }
    if (!env.PUSH_SUBSCRIPTIONS) {
      await replyToMessage(token, chatId, withBack({ text: 'DM alerts are not configured on this server yet.' }));
      return;
    }
    const code = arg.toUpperCase();
    if (!COURSE_CODE_RE.test(code)) {
      await replyToMessage(token, chatId, withBack({
        text: `Pass a course code, e.g. <code>/${cmd} PCCST501</code>.`,
      }));
      return;
    }
    const cur = await readUserPrefs(env, chatId);
    const nextCourses = cmd === 'watch'
      ? [...cur.courses, code]
      : cur.courses.filter((c) => c !== code);
    const { prefs } = await saveUserPrefs(env, chatId, { ...cur, courses: nextCourses });
    await replyToMessage(token, chatId, withBack({
      text: cmd === 'watch'
        ? `🔔 Watching <b>${htmlEscape(code)}</b>. Active alerts: <b>${htmlEscape(formatAlertSummary(prefs))}</b>.`
        : `🔕 Stopped watching <b>${htmlEscape(code)}</b>. Active alerts: <b>${htmlEscape(formatAlertSummary(prefs))}</b>.`,
    }));
    return;
  }

  if (cmd === 'jar' && isAdminChat(env, chatId, isPrivate)) {
    const parsed = parseJarCommand(arg);
    if (!parsed) {
      await replyToMessage(token, chatId, {
        text: 'Usage: <code>/jar</code>, <code>/jar +20</code>, <code>/jar set 420</code>, <code>/jar goal 2000</code>, <code>/jar supporters 12</code>, <code>/jar period Dec 2026</code>, <code>/jar reset</code>',
      });
      return;
    }
    if (parsed.action === 'show') {
      const state = await readJarState(env);
      await replyToMessage(token, chatId, formatAdminJarPanel(state, Boolean(env.PUSH_SUBSCRIPTIONS)));
      return;
    }
    if (!env.PUSH_SUBSCRIPTIONS) {
      await replyToMessage(token, chatId, formatAdminJarPanel(null, false));
      return;
    }
    const cur = (await readJarState(env)) ?? DEFAULT_JAR;
    const { state } = await writeJarState(env, applyJarPatch(cur, parsed.patch));
    await replyToMessage(token, chatId, formatAdminJarPanel(state, true));
  }
}

async function handleCallbackQuery(update, env) {
  const cq = update.callback_query;
  const dataStr = typeof cq?.data === 'string' ? cq.data : '';
  const msg = cq?.message;
  const chatId = msg?.chat?.id;
  const messageId = msg?.message_id;
  const isPrivate = msg?.chat?.type === 'private';
  const token = env.TELEGRAM_BOT_TOKEN;
  const siteUrl = siteBase(env);

  const answer = (text = '') => tgApi(token, 'answerCallbackQuery', { callback_query_id: cq.id, ...(text ? { text } : {}) });
  const edit = (payload) => tgApi(token, 'editMessageText', {
    chat_id: chatId,
    message_id: messageId,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    ...payload,
  });

  if (!cq?.id || chatId == null || messageId == null) return;
  const data = await loadBotData(env, siteUrl);

  if (dataStr === 'nav:home') {
    await edit(formatWelcome(data, siteUrl));
    await answer();
    return;
  }
  if (dataStr === 'nav:latest') {
    await edit(formatLatest(data, siteUrl));
    await answer();
    return;
  }
  if (dataStr === 'nav:results') {
    await edit(formatResults(data, siteUrl));
    await answer();
    return;
  }
  if (dataStr === 'nav:branches') {
    await edit(formatBranchPicker(data));
    await answer();
    return;
  }
  if (dataStr === 'nav:alerts') {
    if (!isPrivate) {
      await answer('Open a private chat with the bot to manage DM alerts.');
      return;
    }
    const prefs = await readUserPrefs(env, chatId);
    await edit(formatAlertsPanel(prefs, data, Boolean(env.PUSH_SUBSCRIPTIONS)));
    await answer();
    return;
  }

  if (dataStr.startsWith('course:')) {
    const code = dataStr.slice(7).toUpperCase();
    const course = data.courses.find((c) => c.code === code);
    if (!course) {
      await answer('Course not found.');
      return;
    }
    const prefs = isPrivate ? await readUserPrefs(env, chatId) : null;
    await edit(formatCourseCard(course, data, siteUrl, prefs));
    await answer();
    return;
  }

  if (dataStr.startsWith('br:')) {
    const [, slug, sem] = dataStr.split(':');
    if (!VALID_BRANCHES.has(slug)) {
      await answer('Unknown branch.');
      return;
    }
    if (!sem) {
      await edit(formatSemesterPicker(data, slug));
      await answer();
      return;
    }
    if (sem === 'ALL' || VALID_SEMESTERS.has(sem)) {
      await edit(formatBranchCourses(data, slug, sem, siteUrl));
      await answer();
      return;
    }
    await answer('Unknown semester.');
    return;
  }

  if (dataStr.startsWith('jar:add:')) {
    if (!isAdminChat(env, chatId, isPrivate) || !env.PUSH_SUBSCRIPTIONS) {
      await answer('Not available.');
      return;
    }
    const amount = Number(dataStr.slice(8));
    if (!Number.isFinite(amount) || amount <= 0) return answer('Invalid amount.');
    const cur = (await readJarState(env)) ?? DEFAULT_JAR;
    const { state } = await writeJarState(env, applyJarPatch(cur, { add: amount, supporters: 1 }));
    await edit(formatAdminJarPanel(state, true));
    await answer(`Added ₹${Math.round(amount)} to the jar.`);
    return;
  }

  // Alert mutations require private chat + KV
  if (dataStr.startsWith('alert:') || dataStr.startsWith('alertset:') || dataStr.startsWith('watch:') || dataStr.startsWith('unwatch:')) {
    if (!isPrivate) {
      await answer('Open a private chat with the bot to set DM alerts.');
      return;
    }
    if (!env.PUSH_SUBSCRIPTIONS) {
      await answer('DM alerts are not configured yet.');
      return;
    }

    const cur = await readUserPrefs(env, chatId);

    if (dataStr === 'alert:all') {
      const { prefs } = await saveUserPrefs(env, chatId, { ...cur, all: !cur.all });
      await edit(formatAlertsPanel(prefs, data, true));
      await answer(prefs.all ? 'Subscribed to all new courses.' : 'All-courses alert turned off.');
      return;
    }

    if (dataStr === 'alert:off') {
      const { prefs } = await saveUserPrefs(env, chatId, { all: false, branches: [], semesters: [], courses: [] });
      await edit(formatAlertsPanel(prefs, data, true));
      await answer('All DM alerts turned off.');
      return;
    }

    if (dataStr.startsWith('alert:br:')) {
      const slug = dataStr.slice(9);
      if (!VALID_BRANCHES.has(slug)) return answer('Invalid branch.');
      const nextBranches = cur.branches.includes(slug)
        ? cur.branches.filter((b) => b !== slug)
        : [...cur.branches, slug];
      const { prefs } = await saveUserPrefs(env, chatId, { ...cur, all: false, branches: nextBranches });
      await edit(formatAlertsPanel(prefs, data, true));
      await answer(`Alerts: ${formatAlertSummary(prefs)}`);
      return;
    }

    if (dataStr.startsWith('alert:sem:')) {
      const sem = dataStr.slice(10);
      if (!VALID_SEMESTERS.has(sem)) return answer('Invalid semester.');
      const nextSems = cur.semesters.includes(sem)
        ? cur.semesters.filter((s) => s !== sem)
        : [...cur.semesters, sem];
      const { prefs } = await saveUserPrefs(env, chatId, { ...cur, all: false, semesters: nextSems });
      await edit(formatAlertsPanel(prefs, data, true));
      await answer(`Alerts: ${formatAlertSummary(prefs)}`);
      return;
    }

    if (dataStr.startsWith('alertset:')) {
      const [, slug, sem] = dataStr.split(':');
      if (!VALID_BRANCHES.has(slug) || !VALID_SEMESTERS.has(sem)) return answer('Invalid filter.');
      const { prefs } = await saveUserPrefs(env, chatId, {
        ...cur,
        all: false,
        branches: [...cur.branches, slug],
        semesters: [...cur.semesters, sem],
      });
      await answer(`DM alerts on for ${formatAlertSummary(prefs)}.`);
      return;
    }

    if (dataStr.startsWith('watch:')) {
      const code = dataStr.slice(6).toUpperCase();
      if (!COURSE_CODE_RE.test(code)) return answer('Invalid course code.');
      const { prefs } = await saveUserPrefs(env, chatId, { ...cur, courses: [...cur.courses, code] });
      const course = data.courses.find((c) => c.code === code);
      if (course) await edit(formatCourseCard(course, data, siteUrl, prefs));
      await answer(`Watching ${code}. You'll get a DM when it goes live.`);
      return;
    }

    if (dataStr.startsWith('unwatch:')) {
      const [, rawCode, originPanel] = dataStr.split(':');
      const code = (rawCode ?? '').toUpperCase();
      if (!COURSE_CODE_RE.test(code)) return answer('Invalid course code.');
      const { prefs } = await saveUserPrefs(env, chatId, {
        ...cur,
        courses: cur.courses.filter((c) => c !== code),
      });
      if (originPanel === 'alerts') {
        await edit(formatAlertsPanel(prefs, data, true));
      } else {
        const course = data.courses.find((c) => c.code === code);
        if (course) await edit(formatCourseCard(course, data, siteUrl, prefs));
      }
      await answer(`Stopped watching ${code}.`);
      return;
    }
  }

  await answer();
}

async function handleInlineQuery(update, env) {
  const iq = update.inline_query;
  if (!iq?.id) return;
  const siteUrl = siteBase(env);
  const data = await loadBotData(env, siteUrl);
  const results = buildInlineResults(data, iq.query, siteUrl, env.TELEGRAM_BOT_USERNAME || '');
  await tgApi(env.TELEGRAM_BOT_TOKEN, 'answerInlineQuery', {
    inline_query_id: iq.id,
    results,
    cache_time: 300,
    is_personal: false,
  });
}

export function formatDmCourseAlert(matched, siteUrl = DEFAULT_SITE_URL) {
  if (matched.length === 1) {
    const c = matched[0];
    const url = `${siteUrl}${c.url?.startsWith('/') ? c.url : `/${c.code}/`}`;
    const meta = [
      c.semester || '',
      c.branches.length >= 6 ? 'All branches' : c.branches.map((b) => b.toUpperCase()).join(', '),
    ].filter(Boolean).join(' · ');
    const lines = [
      '<b>Course alert · KTUPredict</b>',
      `<b>${htmlEscape(c.code)} — ${htmlEscape(c.name)}</b>`,
    ];
    if (meta) lines.push(htmlEscape(meta));
    if (c.text) {
      const cap = `${c.text.charAt(0).toUpperCase()}${c.text.slice(1)}`;
      lines.push(htmlEscape(`${cap}.`));
    }
    return {
      text: lines.join('\n'),
      reply_markup: { inline_keyboard: [[{ text: 'Open forecast', url }]] },
    };
  }

  const lines = [`<b>${matched.length} new courses on KTUPredict</b>`, ''];
  for (const c of matched.slice(0, 6)) {
    const url = `${siteUrl}${c.url?.startsWith('/') ? c.url : `/${c.code}/`}`;
    lines.push(`• <a href="${htmlEscape(url)}">${htmlEscape(c.code)} — ${htmlEscape(c.name)}</a>`);
  }
  if (matched.length > 6) lines.push(`…and ${matched.length - 6} more.`);
  return {
    text: lines.join('\n'),
    reply_markup: { inline_keyboard: [[{ text: "See what's new", url: `${siteUrl}/news/` }]] },
  };
}

async function handleSendDmAlerts(request, env) {
  if (request.method !== 'POST') {
    return new Response(null, { status: 405, headers: { Allow: 'POST', 'X-Robots-Tag': 'noindex' } });
  }
  if (!env?.TELEGRAM_BOT_TOKEN || !env?.PUSH_SUBSCRIPTIONS || !env?.NOTIFY_API_TOKEN) {
    return json({ error: 'Telegram DM alerts are not configured.' }, 503);
  }
  const auth = request.headers.get('Authorization') ?? '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!safeEqual(token, env.NOTIFY_API_TOKEN)) {
    return json({ error: 'Unauthorized.' }, 401);
  }

  let body;
  try { body = await request.json(); } catch { return json({ error: 'Invalid JSON.' }, 400); }
  const force = Boolean(body?.force);
  const incoming = normalizeCourseNotifications(body?.courses);
  if (incoming.length === 0) return json({ error: 'No valid courses provided.' }, 400);

  const coursesToSend = [];
  for (const c of incoming) {
    const sentKey = `tg-sent:${c.id || c.code}`;
    if (!force && await env.PUSH_SUBSCRIPTIONS.get(sentKey)) continue;
    coursesToSend.push(c);
  }
  if (coursesToSend.length === 0) {
    return json({ ok: true, sent: 0, skipped: incoming.length, removed: 0, failed: 0 });
  }

  const keys = await listAllKeys(env.PUSH_SUBSCRIPTIONS, 'tg:');
  const siteUrl = siteBase(env);
  let sent = 0;
  let removed = 0;
  let failed = 0;
  let matchedSubscribers = 0;

  for (let i = 0; i < keys.length; i += MAX_SUBSCRIPTIONS_PER_BATCH) {
    const slice = keys.slice(i, i + MAX_SUBSCRIPTIONS_PER_BATCH);
    await Promise.all(slice.map(async (key) => {
      const raw = await env.PUSH_SUBSCRIPTIONS.get(key);
      if (!raw) return;
      let sub;
      try { sub = JSON.parse(raw); } catch { return; }
      const chatId = sub?.chatId ?? key.slice(3);
      const matched = coursesToSend.filter((c) => matchSubscription(sub, c));
      if (matched.length === 0) return;
      matchedSubscribers += 1;

      try {
        const msg = formatDmCourseAlert(matched, siteUrl);
        const res = await tgApi(env.TELEGRAM_BOT_TOKEN, 'sendMessage', {
          chat_id: chatId,
          parse_mode: 'HTML',
          disable_web_page_preview: true,
          ...msg,
        });
        if (res.ok) {
          sent += 1;
        } else if (res.status === 403 || res.status === 400) {
          await env.PUSH_SUBSCRIPTIONS.delete(key);
          removed += 1;
        } else {
          failed += 1;
        }
      } catch {
        failed += 1;
      }
    }));
  }

  for (const c of coursesToSend) {
    await env.PUSH_SUBSCRIPTIONS.put(`tg-sent:${c.id || c.code}`, new Date().toISOString(), { expirationTtl: SENT_TTL_SECONDS });
  }

  return json({ ok: true, courses: coursesToSend.length, matchedSubscribers, sent, removed, failed });
}

export async function handleTelegram(request, url, env) {
  const path = url.pathname.replace(/\/+$/, '');

  if (path === '/api/telegram/send') {
    return handleSendDmAlerts(request, env);
  }

  if (path === '/api/telegram/webhook') {
    if (request.method !== 'POST') {
      return new Response(null, { status: 405, headers: { Allow: 'POST', 'X-Robots-Tag': 'noindex' } });
    }
    if (!env?.TELEGRAM_BOT_TOKEN || !env?.TELEGRAM_WEBHOOK_SECRET) {
      return json({ error: 'Telegram bot webhook is not configured.' }, 503);
    }
    const headerSecret = request.headers.get('X-Telegram-Bot-Api-Secret-Token') ?? '';
    if (!safeEqual(headerSecret, env.TELEGRAM_WEBHOOK_SECRET)) {
      return json({ error: 'Unauthorized.' }, 401);
    }

    let update;
    try { update = await request.json(); } catch { return json({ error: 'Invalid JSON.' }, 400); }
    if (!update || typeof update !== 'object') return json({ error: 'Invalid update.' }, 400);

    try {
      if (update.inline_query) await handleInlineQuery(update, env);
      else if (update.callback_query) await handleCallbackQuery(update, env);
      else if (update.message) await handleMessage(update, env);
    } catch {
      // Acknowledge to Telegram so transient formatting/API glitches don't trigger infinite retries.
    }
    return json({ ok: true });
  }

  return json({ error: 'Not found.' }, 404);
}
