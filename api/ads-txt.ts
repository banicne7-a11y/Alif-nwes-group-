import { generateAdsTxt } from '../src/services/sitemapGenerator.js';

export default async function handler(_req: any, res: any) {
  try {
    const content = await generateAdsTxt();
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, s-maxage=7200, stale-while-revalidate=604800, stale-if-error=604800');
    res.statusCode = 200;
    res.end(content);
  } catch (err: any) {
    res.statusCode = 503;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end('# Error generating ads.txt: ' + (err?.message || 'Unknown error'));
  }
}
