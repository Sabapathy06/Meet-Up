import {
  buildStructuredData,
  getPublicScreenFromPath,
  PUBLIC_ROUTE_LIST,
  PUBLIC_ROUTES,
  type PublicPageScreen,
} from '../seo/publicRoutes.ts';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderNoscriptBlock(screen: PublicPageScreen): string {
  const meta = PUBLIC_ROUTES[screen];
  const bullets = meta.noscriptBullets
    .map((item) => `          <li>${escapeHtml(item)}</li>`)
    .join('\n');
  const navLinks = PUBLIC_ROUTE_LIST.map(
    (route) =>
      `          <a href="${route.path}" style="margin-right:16px;color:#2563eb;">${escapeHtml(route.breadcrumbName)}</a>`
  ).join('\n');

  return `<noscript>
      <main style="max-width:820px;margin:48px auto;padding:24px;font-family:system-ui,sans-serif;line-height:1.65;">
        <nav aria-label="MeetUp public pages" style="margin-bottom:20px;">
${navLinks}
        </nav>
        <h1>${escapeHtml(meta.h1)}</h1>
        <p>${escapeHtml(meta.noscriptSummary)}</p>
        <ul>
${bullets}
        </ul>
      </main>
    </noscript>`;
}

/**
 * Injects route-specific <title>, meta description, canonical URL, OpenGraph/Twitter tags,
 * Schema.org JSON-LD, and <noscript> content into index.html while strictly preserving
 * the existing Google Search Console verification meta tag.
 */
export function injectSeoIntoHtml(baseHtml: string, pathname: string): string {
  const screen = getPublicScreenFromPath(pathname);
  const resolvedScreen: PublicPageScreen = screen ?? 'landing';
  const meta = PUBLIC_ROUTES[resolvedScreen];
  const isKnownPublicPage = screen !== null;

  const escapedTitle = escapeHtml(meta.title);
  const escapedDesc = escapeHtml(meta.description);
  const escapedCanonical = escapeHtml(meta.canonicalUrl);
  const robotsValue = isKnownPublicPage ? 'index, follow' : 'noindex, nofollow';

  const jsonLd = JSON.stringify(buildStructuredData(resolvedScreen), null, 2).replace(
    /</g,
    '\\u003c'
  );

  let html = baseHtml;

  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapedTitle}</title>`);

  html = html.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="description" content="${escapedDesc}" />`
  );

  html = html.replace(
    /<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="robots" content="${robotsValue}" />`
  );

  html = html.replace(
    /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
    `<link rel="canonical" href="${escapedCanonical}" />`
  );

  html = html.replace(
    /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:url" content="${escapedCanonical}" />`
  );

  html = html.replace(
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:title" content="${escapedTitle}" />`
  );

  html = html.replace(
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:description" content="${escapedDesc}" />`
  );

  html = html.replace(
    /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:title" content="${escapedTitle}" />`
  );

  html = html.replace(
    /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:description" content="${escapedDesc}" />`
  );

  html = html.replace(
    /<script\s+id="meetup-structured-data"\s+type="application\/ld\+json">[\s\S]*?<\/script>/i,
    `<script id="meetup-structured-data" type="application/ld+json">\n${jsonLd}\n    </script>`
  );

  html = html.replace(/<noscript>[\s\S]*?<\/noscript>/i, renderNoscriptBlock(resolvedScreen));

  return html;
}
