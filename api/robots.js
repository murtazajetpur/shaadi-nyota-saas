const sitemap = 'https://www.shaadinyota.com/sitemap.xml';

export default {
  fetch() {
    const production = process.env.VERCEL_ENV === 'production';
    // The wildcard also applies to search crawlers. Keep authenticated and
    // invitation URLs crawlable so crawlers can see their noindex response.
    const body = production ? `User-agent: *\nDisallow: /api/\n\nSitemap: ${sitemap}\n` : 'User-agent: *\nDisallow: /\n';
    return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
  },
};
