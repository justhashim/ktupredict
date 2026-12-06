#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const DEFAULT_SITE_URL = 'https://ktupredict.live';
const BRANCH_SLUG_BY_NAME = new Map([
  ['Computer Science and Engineering', 'cse'],
  ['Electronics and Communication Engineering', 'ece'],
  ['Electrical and Electronics Engineering', 'eee'],
  ['Mechanical Engineering', 'me'],
  ['Civil Engineering', 'ce'],
  ['Electrical and Computer Engineering', 'el'],
]);

const htmlEscape = (s) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');

export function findNewCourseItems(prevItems, nextItems) {
  const seenIds = new Set((Array.isArray(prevItems) ? prevItems : []).map((i) => i?.id).filter(Boolean));
  return (Array.isArray(nextItems) ? nextItems : []).filter(
    (item) => item && item.kind === 'course' && typeof item.code === 'string' && item.code && !seenIds.has(item.id),
  );
}

export function enrichCourseNotifications(items, { catalogue = [], coursesDir = 'courses', examDates = {} } = {}) {
  const catMap = new Map(catalogue.map((e) => [e.code, e]));
  return items.map((item) => {
    const code = item.code.trim().toUpperCase();
    const cat = catMap.get(code);
    let courseJson = null;
    const coursePath = path.resolve(coursesDir, `${code}.json`);
    if (fs.existsSync(coursePath)) {
      try { courseJson = JSON.parse(fs.readFileSync(coursePath, 'utf8')); } catch { /* ignore */ }
    }
    const branchNames = cat?.branches ?? courseJson?.branches ?? [];
    const branches = [...new Set(branchNames.map((n) => BRANCH_SLUG_BY_NAME.get(n)).filter(Boolean))];
    const semester = courseJson?.semester ?? cat?.semester ?? '';
    const name = courseJson?.name ?? cat?.name ?? item.name ?? code;
    return {
      id: item.id,
      code,
      name,
      text: item.text ?? '',
      url: item.url || `/${code}/`,
      branches,
      semester,
      examDate: examDates[code] ?? null,
    };
  });
}

export function formatTelegramMessage(course, siteUrl = DEFAULT_SITE_URL) {
  const base = siteUrl.endsWith('/') ? siteUrl.slice(0, -1) : siteUrl;
  const link = `${base}${course.url.startsWith('/') ? '' : '/'}${course.url}`;
  const metaParts = [
    course.semester || '',
    course.branches.length >= BRANCH_SLUG_BY_NAME.size
      ? 'All branches'
      : course.branches.map((b) => b.toUpperCase()).join(', '),
  ].filter(Boolean);
  const lines = [
    '<b>New on KTUPredict</b>',
    `<b>${htmlEscape(course.code)} — ${htmlEscape(course.name)}</b>`,
  ];
  if (metaParts.length > 0) lines.push(htmlEscape(metaParts.join(' · ')));
  if (course.examDate) {
    const examLabel = new Intl.DateTimeFormat('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Kolkata',
    }).format(new Date(course.examDate));
    lines.push(`Exam: ${htmlEscape(examLabel)}`);
  }
  if (course.text) {
    const cap = `${course.text.charAt(0).toUpperCase()}${course.text.slice(1)}`;
    lines.push(htmlEscape(`${cap}.`));
  }
  lines.push(`<a href="${htmlEscape(link)}">Open forecast</a>`);
  return lines.join('\n');
}

function readJsonFile(file, fallback) {
  if (!fs.existsSync(file)) return fallback;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function readGitJson(ref, file) {
  try {
    const raw = execFileSync('git', ['show', `${ref}:${file}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

async function waitForPageLive(url, timeoutMs = 180_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(5000) });
      if (res.ok) return true;
    } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 10_000));
  }
  return false;
}

function parseArgs(argv) {
  const out = { before: 'HEAD~1', codes: [], dryRun: false, wait: false, force: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--before' && argv[i + 1]) out.before = argv[++i];
    else if (a === '--codes' && argv[i + 1]) out.codes = argv[++i].split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
    else if (a === '--dry-run') out.dryRun = true;
    else if (a === '--wait') out.wait = true;
    else if (a === '--force') out.force = true;
  }
  return out;
}

async function dispatchNotifyEndpoint(endpoint, label, notifyToken, payload) {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${notifyToken}`,
    },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  if (!res.ok && res.status !== 503) {
    throw new Error(`${label} dispatch failed (${res.status}): ${text}`);
  }
  console.log(`${label} response (${res.status}): ${text}`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const siteUrl = (process.env.SITE_URL || DEFAULT_SITE_URL).replace(/\/+$/, '');
  const nextNews = readJsonFile('data/news.json', []);
  const selected = args.codes.length > 0
    ? nextNews.filter((i) => i.kind === 'course' && args.codes.includes(String(i.code).toUpperCase()))
    : findNewCourseItems(readGitJson(args.before, 'data/news.json'), nextNews);

  if (selected.length === 0) {
    console.log('No newly added courses to notify.');
    return;
  }

  const enriched = enrichCourseNotifications(selected, {
    catalogue: readJsonFile('data/catalogue.json', []),
    coursesDir: 'courses',
    examDates: readJsonFile('data/exam-dates.json', {}),
  });

  console.log(`Found ${enriched.length} course(s) to notify: ${enriched.map((c) => c.code).join(', ')}`);

  if (args.dryRun) {
    for (const c of enriched) {
      console.log('--- Telegram ---\n' + formatTelegramMessage(c, siteUrl));
    }
    console.log('--- Web Push payload ---\n' + JSON.stringify({ courses: enriched, force: args.force }, null, 2));
    return;
  }

  if (args.wait) {
    const probeUrl = `${siteUrl}${enriched[0].url}`;
    const ready = await waitForPageLive(probeUrl);
    console.log(ready ? `Live page confirmed at ${probeUrl}` : `Proceeding after wait (${probeUrl} not 200 yet)`);
  }

  const tgToken = process.env.TELEGRAM_BOT_TOKEN;
  const tgChat = process.env.TELEGRAM_CHAT_ID;
  if (tgToken && tgChat) {
    for (const course of enriched) {
      const res = await fetch(`https://api.telegram.org/bot${tgToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: tgChat,
          text: formatTelegramMessage(course, siteUrl),
          parse_mode: 'HTML',
          disable_web_page_preview: false,
        }),
      });
      if (!res.ok) {
        const body = await res.text();
        throw new Error(`Telegram API error (${res.status}) for ${course.code}: ${body}`);
      }
      console.log(`Telegram notification sent for ${course.code}`);
    }
  } else {
    console.log('Skipping Telegram (TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID not set).');
  }

  const notifyToken = process.env.NOTIFY_API_TOKEN;
  if (notifyToken) {
    const payload = { courses: enriched, force: args.force };
    await dispatchNotifyEndpoint(`${siteUrl}/api/push/send`, 'Web Push', notifyToken, payload);
    await dispatchNotifyEndpoint(`${siteUrl}/api/telegram/send`, 'Telegram DM', notifyToken, payload);
  } else {
    console.log('Skipping Web Push and Telegram DM (NOTIFY_API_TOKEN not set).');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
