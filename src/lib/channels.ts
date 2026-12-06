import { CHANNELS } from '../site.config.ts';

export interface SiteChannels {
  telegram: string | null;
  whatsapp: string | null;
}

const cleanUrl = (raw: string | undefined, hostRe: RegExp): string | null => {
  const v = raw?.trim();
  if (!v) return null;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' && hostRe.test(u.hostname) ? u.href : null;
  } catch {
    return null;
  }
};

/** Validated Telegram and WhatsApp channel URLs, or null when unset or invalid. */
export function channelsConfig(telegramRaw: string | undefined, whatsappRaw: string | undefined): SiteChannels {
  return {
    telegram: cleanUrl(telegramRaw, /^(?:t\.me|telegram\.me|telegram\.dog)$/i),
    whatsapp: cleanUrl(whatsappRaw, /^(?:www\.)?whatsapp\.com$|^chat\.whatsapp\.com$/i),
  };
}

/** Env overrides win over committed channel URLs. */
export function siteChannels(): SiteChannels {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
  return channelsConfig(env.PUBLIC_TELEGRAM_URL ?? CHANNELS.telegram, env.PUBLIC_WHATSAPP_URL ?? CHANNELS.whatsapp);
}
