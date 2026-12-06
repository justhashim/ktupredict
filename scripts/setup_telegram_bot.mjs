#!/usr/bin/env node
import { pathToFileURL } from 'node:url';
import { ADMIN_BOT_COMMANDS, BOT_COMMANDS } from '../worker/telegram.js';

const DEFAULT_SITE_URL = 'https://ktupredict.live';

export function buildSetupPayloads({ siteUrl = DEFAULT_SITE_URL, webhookSecret = '', adminChatId = '' } = {}) {
  const base = String(siteUrl).replace(/\/+$/, '');
  const adminId = String(adminChatId ?? '').trim();
  const parsedAdminId = /^-?\d+$/.test(adminId) ? Number(adminId) : adminId;
  return {
    commands: { commands: BOT_COMMANDS, scope: { type: 'default' } },
    privateCommands: { commands: BOT_COMMANDS, scope: { type: 'all_private_chats' } },
    adminCommands: adminId
      ? { commands: ADMIN_BOT_COMMANDS, scope: { type: 'chat', chat_id: parsedAdminId } }
      : null,
    menuButton: { menu_button: { type: 'commands' } },
    webhook: {
      url: `${base}/api/telegram/webhook`,
      secret_token: webhookSecret,
      allowed_updates: ['message', 'callback_query', 'inline_query'],
    },
  };
}

async function callTelegram(token, method, body) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok || data?.ok === false) {
    throw new Error(`Telegram ${method} failed (${res.status}): ${JSON.stringify(data)}`);
  }
  return data;
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const siteUrl = process.env.SITE_URL || DEFAULT_SITE_URL;
  const webhookSecret = process.env.TELEGRAM_WEBHOOK_SECRET || '';
  const adminChatId = process.env.TELEGRAM_ADMIN_CHAT_ID || '';
  const payloads = buildSetupPayloads({ siteUrl, webhookSecret, adminChatId });

  if (dryRun) {
    console.log('--- setMyCommands (default) ---\n' + JSON.stringify(payloads.commands, null, 2));
    console.log('--- setMyCommands (all_private_chats) ---\n' + JSON.stringify(payloads.privateCommands, null, 2));
    if (payloads.adminCommands) {
      console.log('--- setMyCommands (admin chat) ---\n' + JSON.stringify(payloads.adminCommands, null, 2));
    }
    console.log('--- setChatMenuButton ---\n' + JSON.stringify(payloads.menuButton, null, 2));
    console.log('--- setWebhook ---\n' + JSON.stringify({ ...payloads.webhook, secret_token: webhookSecret ? '[set]' : '[missing]' }, null, 2));
    return;
  }

  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN is required.');
  if (!webhookSecret) throw new Error('TELEGRAM_WEBHOOK_SECRET is required.');

  await callTelegram(token, 'setMyCommands', payloads.commands);
  await callTelegram(token, 'setMyCommands', payloads.privateCommands);
  if (payloads.adminCommands) {
    await callTelegram(token, 'setMyCommands', payloads.adminCommands);
  }
  await callTelegram(token, 'setChatMenuButton', payloads.menuButton);
  console.log(`Registered ${BOT_COMMANDS.length} bot commands${payloads.adminCommands ? ' (+ /jar for admin chat)' : ''} and set menu button to commands.`);

  await callTelegram(token, 'setWebhook', payloads.webhook);
  console.log(`Registered webhook at ${payloads.webhook.url}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
