import { adsTxt, siteAdsConfig } from '../lib/ads.ts';

export function GET(): Response {
  return new Response(adsTxt(siteAdsConfig()), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
