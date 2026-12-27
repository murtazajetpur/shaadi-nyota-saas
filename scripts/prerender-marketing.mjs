import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { indexablePages, publicPreviewImage, renderMarketing, siteOrigin } from '../node_modules/.tmp/marketing-ssr/marketing-render.js';

const html = await readFile('dist/index.html', 'utf8');
const escape = value => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const sitemap = indexablePages.map(({ path }) => `  <url><loc>${siteOrigin}${path}</loc></url>`).join('\n');
await writeFile('dist/sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemap}\n</urlset>\n`);

for (const { path, title, description } of indexablePages) {
  const output = path === '/' ? 'dist/index.html' : `dist${path}.html`;
  const canonical = siteOrigin + path;
  const structured = path === '/' ? {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'Organization', '@id': siteOrigin + '/#organization', name: 'Shaadi Nyota', url: siteOrigin + '/', logo: publicPreviewImage },
      { '@type': 'WebSite', '@id': siteOrigin + '/#website', name: 'Shaadi Nyota', url: siteOrigin + '/', publisher: { '@id': siteOrigin + '/#organization' } },
    ],
  } : {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Shaadi Nyota', item: siteOrigin + '/' },
      { '@type': 'ListItem', position: 2, name: title.replace(/ \| Shaadi Nyota$/, ''), item: canonical }],
  };
  const meta = [
    `<title>${escape(title)}</title>`,
    `<meta name="description" content="${escape(description)}" />`,
    `<link rel="canonical" href="${canonical}" />`,
    '<meta property="og:type" content="website" />',
    `<meta property="og:url" content="${canonical}" />`,
    `<meta property="og:title" content="${escape(title)}" />`,
    `<meta property="og:description" content="${escape(description)}" />`,
    `<meta property="og:image" content="${publicPreviewImage}" />`,
    '<meta name="twitter:card" content="summary_large_image" />',
    `<script type="application/ld+json">${JSON.stringify(structured).replaceAll('<', '\\u003c')}</script>`,
  ];
  const rendered = html.replace(/<title>[^<]*<\/title>/, meta.join('\n  '))
    .replace(/<meta name="description"\s+content="Shaadi Nyota creates[^"]*"\s*\/>/, '')
    .replace('<div id="root"></div>', () => `<div id="root">${renderMarketing(path)}</div>`);
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, rendered);
}
