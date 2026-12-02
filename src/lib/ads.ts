import { ADSENSE_CLIENT } from '../site.config.ts';

export interface AdsConfig { client: string; pubId: string }

/** A usable AdSense client ID, or null when it is unset, `off`, or malformed. */
export function adsConfig(client: string | undefined): AdsConfig | null {
  const id = client?.trim() ?? '';
  if (!/^ca-pub-\d{16}$/.test(id)) return null;
  return { client: id, pubId: id.slice(3) };
}

/** The env override wins over the committed publisher ID. */
export function siteAdsConfig(): AdsConfig | null {
  return adsConfig(import.meta.env.PUBLIC_ADSENSE_CLIENT ?? ADSENSE_CLIENT);
}

/** ads.txt body: Google's seller line, or nothing when ads are off. */
export function adsTxt(cfg: AdsConfig | null): string {
  return cfg ? `google.com, ${cfg.pubId}, DIRECT, f08c47fec0942fa0\n` : '';
}
