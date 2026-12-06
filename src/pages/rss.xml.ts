import type { APIRoute } from 'astro';
import { siteRssXml } from '../lib/rss.ts';

export const GET: APIRoute = () =>
  new Response(siteRssXml(), {
    headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' },
  });
