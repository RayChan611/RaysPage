import {
  compareContentNewestFirst,
  getPublishedDetailedNotes,
  getPublishedEssays,
} from '../lib/content';

const SITE_URL = 'https://www.raychan.top';

function toIsoDate(date) {
  return date instanceof Date && !Number.isNaN(date.valueOf())
    ? date.toISOString().slice(0, 10)
    : null;
}

function renderUrl({ path, lastmod, changefreq, priority }) {
  const lastmodLine = lastmod ? `\n    <lastmod>${lastmod}</lastmod>` : '';
  return `  <url>
    <loc>${SITE_URL}${path}</loc>${lastmodLine}
    <changefreq>${changefreq}</changefreq>
    <priority>${priority}</priority>
  </url>`;
}

export async function GET() {
  const [essays, notes] = await Promise.all([
    getPublishedEssays(),
    getPublishedDetailedNotes(),
  ]);

  const latestEssayDate = [...essays].sort(compareContentNewestFirst)[0]?.data.date;
  const latestNoteDate = [...notes].sort(compareContentNewestFirst)[0]?.data.date;
  const latestSiteDate = [...essays, ...notes].sort(compareContentNewestFirst)[0]?.data.date;

  const staticRoutes = [
    { path: '/', lastmod: toIsoDate(latestSiteDate), changefreq: 'monthly', priority: '1.0' },
    { path: '/essays.html', lastmod: toIsoDate(latestEssayDate), changefreq: 'monthly', priority: '0.8' },
    { path: '/notes.html', lastmod: toIsoDate(latestNoteDate), changefreq: 'monthly', priority: '0.8' },
    { path: '/photos.html', lastmod: toIsoDate(latestSiteDate), changefreq: 'monthly', priority: '0.8' },
  ];

  const contentRoutes = [
    ...notes
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((entry) => ({
        path: `/note-${entry.id}.html`,
        lastmod: toIsoDate(entry.data.date),
        changefreq: 'monthly',
        priority: '0.6',
      })),
    ...essays
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((entry) => ({
        path: `/essay-${entry.id}.html`,
        lastmod: toIsoDate(entry.data.date),
        changefreq: 'monthly',
        priority: '0.6',
      })),
  ];

  const body = [...staticRoutes, ...contentRoutes].map(renderUrl).join('\n');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${body}
</urlset>\n`;

  return new Response(xml, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8' },
  });
}
