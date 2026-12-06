import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import worker from '../worker/index.js';
import { ADMIN_BOT_COMMANDS, BOT_COMMANDS, searchCourses } from '../worker/telegram.js';
import { buildSetupPayloads } from '../scripts/setup_telegram_bot.mjs';
import { DIST } from './helpers.ts';

const origin = 'https://ktupredict.live';

function memoryKv() {
  const store = new Map<string, string>();
  return {
    store,
    async get(key: string) { return store.get(key) ?? null; },
    async put(key: string, val: string) { store.set(key, String(val)); },
    async delete(key: string) { store.delete(key); },
    async list({ prefix = '' } = {}) {
      const keys = [...store.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name }));
      return { keys, list_complete: true, cursor: '' };
    },
  };
}

function makeEnv(kv = memoryKv()) {
  const botIndexRaw = fs.readFileSync(path.join(DIST, 'bot-index.json'), 'utf8');
  return {
    ASSETS: {
      fetch: async (request: Request) => {
        if (new URL(request.url).pathname === '/bot-index.json') {
          return new Response(botIndexRaw, { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return new Response('nf', { status: 404 });
      },
    },
    PUSH_SUBSCRIPTIONS: kv,
    TELEGRAM_BOT_TOKEN: '123456:TEST_TOKEN',
    TELEGRAM_WEBHOOK_SECRET: 'hook-secret-123',
    TELEGRAM_BOT_USERNAME: 'ktupredictbot',
    NOTIFY_API_TOKEN: 'notify-secret-456',
  };
}

test('build emits bot-index.json with noindex headers and wrangler routes /api/telegram/*', () => {
  const data = JSON.parse(fs.readFileSync(path.join(DIST, 'bot-index.json'), 'utf8'));
  assert.ok(Array.isArray(data.courses) && data.courses.length > 0);
  const live = data.courses.find((c: any) => c.code === 'PCCST502');
  assert.ok(live && live.status === 'live');
  assert.ok(Array.isArray(live.topics) && live.topics.length > 0);
  const upcoming = data.courses.find((c: any) => c.code === 'PCCST501');
  assert.ok(upcoming && upcoming.status === 'upcoming');
  assert.ok(Array.isArray(data.news) && data.news.length > 0);
  assert.ok(Array.isArray(data.reviews) && data.reviews.length > 0);
  assert.ok(data.form?.url);

  const headers = fs.readFileSync(path.join(DIST, '_headers'), 'utf8');
  const rule = headers.match(/^\/bot-index\.json\n((?:[ \t]+.+\n)+)/m);
  assert.ok(rule, '/bot-index.json header rule present');
  assert.match(rule[1], /X-Robots-Tag: noindex/);

  const config = JSON.parse(fs.readFileSync('wrangler.jsonc', 'utf8').replace(/^\s*\/\/.*$/gm, ''));
  assert.ok(config.assets?.run_worker_first?.includes('/api/telegram/*'));
});

test('setup_telegram_bot builds valid BOT_COMMANDS and webhook payload', () => {
  assert.ok(BOT_COMMANDS.length >= 7);
  for (const c of BOT_COMMANDS) {
    assert.match(c.command, /^[a-z0-9_]{1,32}$/);
    assert.ok(c.description.length >= 3 && c.description.length <= 256);
  }
  const payloads = buildSetupPayloads({ siteUrl: 'https://ktupredict.live/', webhookSecret: 'sec' });
  assert.deepEqual(payloads.commands.scope, { type: 'default' });
  assert.deepEqual(payloads.privateCommands.scope, { type: 'all_private_chats' });
  assert.equal(payloads.adminCommands, null);
  assert.equal(BOT_COMMANDS.some((c) => c.command === 'jar'), false);

  const adminPayloads = buildSetupPayloads({ siteUrl: 'https://ktupredict.live/', webhookSecret: 'sec', adminChatId: '999' });
  assert.deepEqual(adminPayloads.adminCommands?.scope, { type: 'chat', chat_id: 999 });
  assert.equal(adminPayloads.adminCommands?.commands.some((c) => c.command === 'jar'), true);
  assert.deepEqual(adminPayloads.adminCommands?.commands, ADMIN_BOT_COMMANDS);
  assert.deepEqual(payloads.menuButton, { menu_button: { type: 'commands' } });
  assert.equal(payloads.webhook.url, 'https://ktupredict.live/api/telegram/webhook');
  assert.equal(payloads.webhook.secret_token, 'sec');
  assert.deepEqual(payloads.webhook.allowed_updates, ['message', 'callback_query', 'inline_query']);
});

test('searchCourses prioritizes exact code, old codes, and live courses before upcoming ones', () => {
  const data = JSON.parse(fs.readFileSync(path.join(DIST, 'bot-index.json'), 'utf8'));
  const exact = searchCourses(data.courses, 'pccst502');
  assert.equal(exact[0].code, 'PCCST502');
  const byName = searchCourses(data.courses, 'algorithms');
  assert.equal(byName[0].code, 'PCCST502');
});

test('/api/telegram/webhook enforces method, secret token, and handles commands, callbacks, and inline mode', async (t) => {
  const env = makeEnv();

  const getRes = await worker.fetch(new Request(`${origin}/api/telegram/webhook`), env);
  assert.equal(getRes.status, 405);

  const unconfigured = await worker.fetch(
    new Request(`${origin}/api/telegram/webhook`, { method: 'POST', body: '{}' }),
    { ASSETS: env.ASSETS },
  );
  assert.equal(unconfigured.status, 503);

  const badSecret = await worker.fetch(
    new Request(`${origin}/api/telegram/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': 'wrong' },
      body: '{}',
    }),
    env,
  );
  assert.equal(badSecret.status, 401);

  const tgCalls: { method: string; body: any }[] = [];
  t.mock.method(globalThis, 'fetch', async (url: unknown, init?: RequestInit) => {
    const method = String(url).split('/').pop() || '';
    const body = JSON.parse(String(init?.body || '{}'));
    tgCalls.push({ method, body });
    return Response.json({ ok: true, result: {} });
  });

  const postUpdate = (update: unknown) => worker.fetch(
    new Request(`${origin}/api/telegram/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Telegram-Bot-Api-Secret-Token': env.TELEGRAM_WEBHOOK_SECRET,
      },
      body: JSON.stringify(update),
    }),
    env,
  );

  const hasBackButton = (markup: any) =>
    Boolean(markup?.inline_keyboard?.flat().some((btn: any) => btn.callback_data === 'nav:home'));

  // /start opens the main menu without a back button
  await postUpdate({ message: { chat: { id: 101, type: 'private' }, text: '/start' } });
  assert.equal(tgCalls.at(-1)?.method, 'sendMessage');
  assert.match(tgCalls.at(-1)?.body.text, /KTUPredict/);
  assert.equal(hasBackButton(tgCalls.at(-1)?.body.reply_markup), false);

  // /restart clears recent messages in private chats and sends a fresh main menu
  await postUpdate({ message: { message_id: 250, chat: { id: 101, type: 'private' }, text: '/restart' } });
  const delCalls = tgCalls.slice(-4, -1);
  assert.equal(delCalls.length, 3);
  assert.ok(delCalls.every((c) => c.method === 'deleteMessages' && c.body.chat_id === 101));
  assert.equal(delCalls[0].body.message_ids[0], 250);
  assert.equal(delCalls[0].body.message_ids.length, 100);
  assert.equal(delCalls[2].body.message_ids.at(-1), 1);
  assert.equal(tgCalls.at(-1)?.method, 'sendMessage');
  assert.match(tgCalls.at(-1)?.body.text, /KTUPredict/);

  // /restart in a group chat never deletes group messages
  const beforeGroupRestart = tgCalls.length;
  await postUpdate({ message: { message_id: 90, chat: { id: -200, type: 'group' }, text: '/restart' } });
  assert.equal(tgCalls.length, beforeGroupRestart + 1);
  assert.equal(tgCalls.at(-1)?.method, 'sendMessage');

  // /course PCCST502 (live course)
  await postUpdate({ message: { chat: { id: 101, type: 'private' }, text: '/course PCCST502' } });
  assert.match(tgCalls.at(-1)?.body.text, /PCCST502/);
  assert.match(tgCalls.at(-1)?.body.text, /Start with these topics/);
  assert.equal(tgCalls.at(-1)?.body.reply_markup.inline_keyboard[0][0].url, 'https://ktupredict.live/PCCST502/');
  assert.equal(hasBackButton(tgCalls.at(-1)?.body.reply_markup), true);

  // Plain text in private DM triggers search; plain text in group is ignored
  const beforeGroup = tgCalls.length;
  await postUpdate({ message: { chat: { id: -200, type: 'group' }, text: 'PCCST502' } });
  assert.equal(tgCalls.length, beforeGroup);

  await postUpdate({ message: { chat: { id: 101, type: 'private' }, text: 'PCCST501' } });
  assert.match(tgCalls.at(-1)?.body.text, /Not ready yet/);
  assert.equal(tgCalls.at(-1)?.body.reply_markup.inline_keyboard[0][0].callback_data, 'watch:PCCST501');
  assert.equal(hasBackButton(tgCalls.at(-1)?.body.reply_markup), true);

  // /latest, /results, /help, /alerts, /request, /watch all include a back button
  for (const cmd of ['/latest', '/results', '/help', '/alerts', '/request', '/watch PCCST501']) {
    await postUpdate({ message: { chat: { id: 101, type: 'private' }, text: cmd } });
    assert.equal(hasBackButton(tgCalls.at(-1)?.body.reply_markup), true, `${cmd} includes back button`);
  }
  assert.match(tgCalls.at(-4)?.body.text, /@ktupredict_bot/);

  // /branch cse S5 includes both ← Semesters and ← Back
  await postUpdate({ message: { chat: { id: 101, type: 'private' }, text: '/branch cse S5' } });
  assert.match(tgCalls.at(-1)?.body.text, /CSE · S5/);
  assert.equal(hasBackButton(tgCalls.at(-1)?.body.reply_markup), true);

  // Callback: nav:home returns to welcome screen
  await postUpdate({
    callback_query: {
      id: 'cq-home',
      data: 'nav:home',
      message: { message_id: 54, chat: { id: 101, type: 'private' } },
    },
  });
  assert.equal(tgCalls.at(-2)?.method, 'editMessageText');
  assert.match(tgCalls.at(-2)?.body.text, /courses live right now/);

  // Callback: watch:PCCST501 saves to KV and updates button
  await postUpdate({
    callback_query: {
      id: 'cq-1',
      data: 'watch:PCCST501',
      message: { message_id: 55, chat: { id: 101, type: 'private' } },
    },
  });
  const saved = JSON.parse((await env.PUSH_SUBSCRIPTIONS.get('tg:101'))!);
  assert.deepEqual(saved.courses, ['PCCST501']);
  assert.equal(tgCalls.at(-2)?.method, 'editMessageText');
  assert.equal(tgCalls.at(-1)?.method, 'answerCallbackQuery');

  // Callback: alert:br:cse and alert:sem:S5
  await postUpdate({
    callback_query: {
      id: 'cq-2',
      data: 'alert:br:cse',
      message: { message_id: 56, chat: { id: 101, type: 'private' } },
    },
  });
  await postUpdate({
    callback_query: {
      id: 'cq-3',
      data: 'alert:sem:S5',
      message: { message_id: 56, chat: { id: 101, type: 'private' } },
    },
  });
  const saved2 = JSON.parse((await env.PUSH_SUBSCRIPTIONS.get('tg:101'))!);
  assert.deepEqual(saved2.branches, ['cse']);
  assert.deepEqual(saved2.semesters, ['S5']);
  assert.deepEqual(saved2.courses, ['PCCST501']);

  // Group chat callback for DM alerts is blocked cleanly
  await postUpdate({
    callback_query: {
      id: 'cq-grp',
      data: 'alert:all',
      message: { message_id: 77, chat: { id: -200, type: 'group' } },
    },
  });
  assert.match(tgCalls.at(-1)?.body.text, /private chat/i);

  // Inline query search (should not include chat-only nav:home back button)
  await postUpdate({ inline_query: { id: 'iq-1', query: 'PCCST502' } });
  assert.equal(tgCalls.at(-1)?.method, 'answerInlineQuery');
  assert.equal(tgCalls.at(-1)?.body.results[0].id, 'PCCST502');
  assert.equal(hasBackButton(tgCalls.at(-1)?.body.results[0].reply_markup), false);
});

test('/api/telegram/send dispatches matched DM alerts, cleans up 403/400 chats, and is idempotent', async (t) => {
  const kv = memoryKv();
  const env = makeEnv(kv);

  await kv.put('tg:101', JSON.stringify({ chatId: 101, all: false, branches: ['cse'], semesters: ['S5'], courses: [] }));
  await kv.put('tg:202', JSON.stringify({ chatId: 202, all: false, branches: ['ece'], semesters: ['S5'], courses: ['PCCST501'] }));
  await kv.put('tg:303', JSON.stringify({ chatId: 303, all: false, branches: ['me'], semesters: ['S3'], courses: [] }));

  const unauth = await worker.fetch(new Request(`${origin}/api/telegram/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer nope' },
    body: JSON.stringify({ courses: [{ id: 'c1', code: 'PCCST501', name: 'Computer Networks', branches: ['cse'], semester: 'S5' }] }),
  }), env);
  assert.equal(unauth.status, 401);

  const delivered: { chatId: number | string; text: string }[] = [];
  t.mock.method(globalThis, 'fetch', async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body || '{}'));
    delivered.push({ chatId: body.chat_id, text: body.text });
    if (body.chat_id === 202) return new Response(JSON.stringify({ ok: false, description: 'Forbidden: bot was blocked by the user' }), { status: 403 });
    return Response.json({ ok: true, result: { message_id: 1 } });
  });

  const payload = {
    courses: [{ id: '2026-12-06-pccst501', code: 'PCCST501', name: 'Computer Networks', text: 'important topics', url: '/PCCST501/', branches: ['cse'], semester: 'S5' }],
  };
  const sendRes = await worker.fetch(new Request(`${origin}/api/telegram/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.NOTIFY_API_TOKEN}` },
    body: JSON.stringify(payload),
  }), env);
  assert.equal(sendRes.status, 200);
  assert.deepEqual(await sendRes.json(), { ok: true, courses: 1, matchedSubscribers: 2, sent: 1, removed: 1, failed: 0 });
  assert.deepEqual(delivered.map((d) => d.chatId).sort(), [101, 202]);
  assert.equal(await kv.get('tg:202'), null);
  assert.ok(await kv.get('tg:101'));

  // Repeat send skips already-sent course id
  const again = await worker.fetch(new Request(`${origin}/api/telegram/send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.NOTIFY_API_TOKEN}` },
    body: JSON.stringify(payload),
  }), env);
  assert.deepEqual(await again.json(), { ok: true, sent: 0, skipped: 1, removed: 0, failed: 0 });
});

test('/jar Telegram command and quick-add buttons work only for TELEGRAM_ADMIN_CHAT_ID in private chat', async (t) => {
  const kv = memoryKv();
  const calls: { method: string; body: Record<string, any> }[] = [];
  t.mock.method(globalThis, 'fetch', async (url: unknown, init?: RequestInit) => {
    const method = String(url).split('/').pop() || '';
    const body = JSON.parse(String(init?.body || '{}'));
    calls.push({ method, body });
    return Response.json({ ok: true, result: { message_id: 1 } });
  });

  const adminEnv = {
    ...makeEnv(kv),
    TELEGRAM_ADMIN_CHAT_ID: '999',
  };
  const postUpdate = (update: unknown) => worker.fetch(
    new Request(`${origin}/api/telegram/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Telegram-Bot-Api-Secret-Token': adminEnv.TELEGRAM_WEBHOOK_SECRET,
      },
      body: JSON.stringify(update),
    }),
    adminEnv,
  );

  // Non-admin user cannot view or mutate jar
  await postUpdate({
    update_id: 100,
    message: { message_id: 1, chat: { id: 123, type: 'private' }, text: '/jar +20' },
  });
  assert.equal(await kv.get('jar:state'), null);
  assert.equal(calls.length, 0);

  // Admin adds +20 via /jar command (also auto-registers admin chat menu once)
  await postUpdate({
    update_id: 101,
    message: { message_id: 2, chat: { id: 999, type: 'private' }, text: '/jar +20' },
  });
  const afterCmd = JSON.parse((await kv.get('jar:state'))!);
  assert.equal(afterCmd.raised, 135);
  assert.equal(afterCmd.supporters, 6);
  const menuCall = calls.find((c) => c.method === 'setMyCommands');
  assert.deepEqual(menuCall?.body.scope, { type: 'chat', chat_id: 999 });
  assert.equal(menuCall?.body.commands.some((c: any) => c.command === 'jar'), true);
  assert.equal(
    calls.some((c) => c.method === 'sendMessage' && /₹135<\/b> \/ ₹500/.test(c.body.text)),
    true,
  );
  assert.equal(await kv.get('tg:admin-menu:999'), String(ADMIN_BOT_COMMANDS.length));

  // Subsequent admin command skips redundant setMyCommands
  await postUpdate({
    update_id: 1011,
    message: { message_id: 3, chat: { id: 999, type: 'private' }, text: '/jar' },
  });
  assert.equal(calls.filter((c) => c.method === 'setMyCommands').length, 1);

  // Admin taps +₹40 quick-add inline button
  await postUpdate({
    update_id: 102,
    callback_query: {
      id: 'cq-jar-1',
      data: 'jar:add:40',
      message: { message_id: 2, chat: { id: 999, type: 'private' } },
    },
  });
  const afterTap = JSON.parse((await kv.get('jar:state'))!);
  assert.equal(afterTap.raised, 175);
  assert.equal(afterTap.supporters, 7);
  assert.equal(calls.some((c) => c.method === 'editMessageText' && /₹175<\/b>/.test(c.body.text)), true);
});
