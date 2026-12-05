const fs = require('fs');
const path = require('path');

// 1. INSTELLINGEN (Pas SITE_URL aan naar jouw GitHub Pages URL of eigen .be-domein, zonder / op het einde)
const SITE_URL = 'https://' + 'cobfreak666.github.io/kindvriendelijk-uit-eten';
const SHEET_JSON_URL = 'https://script.google.com/macros/s/AKfycbzF2RTp4sI_nB-QS27R0Aj8noBg4Zob8CiWBH1TvoOWkMJHqgB4rkLPbXdk4abwAag7/exec';

function maakSlug(tekst) {
  return String(tekst || '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

function escapeHtml(tekst) {
  if (tekst === null || tekst === undefined) return '';
  return String(tekst)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function veiligeUrl(url) {
  if (!url) return '';
  const schoon = String(url).trim();
  return /^https?:\/\//i.test(schoon) ? schoon : '';
}

function verwerkData(data) {
  return data.map(rij => ({
    ...rij,
    lat: parseFloat(String(rij.lat).replace(',', '.')),
    lng: parseFloat(String(rij.lng).replace(',', '.')),
    kindermenu: rij.kindermenu === true || String(rij.kindermenu).toUpperCase() === 'TRUE',
    kinderstoelen: rij.kinderstoelen === true || String(rij.kinderstoelen).toUpperCase() === 'TRUE',
    verschoontafel: rij.verschoontafel === true || String(rij.verschoontafel).toUpperCase() === 'TRUE',
    telefoon: rij.telefoon ? String(rij.telefoon) : ''
  })).filter(p => !isNaN(p.lat) && !isNaN(p.lng) && p.naam);
}

function genereerRestaurantPagina(plek) {
  const slug = maakSlug(plek.naam);
  const gemeenteSlug = maakSlug(plek.gemeente);
  const paginaUrl = `${SITE_URL}/restaurant/${slug}.html`;
  const mapsUrl = veiligeUrl(plek.googleMaps) ||
    'https://www.google.com/maps/search/' + '?api=1&query=' +
    encodeURIComponent(plek.naam + ' ' + plek.gemeente);
  const websiteUrl = veiligeUrl(plek.website);

  const jsonLd = {
    '@context': 'https://' + 'schema.org',
    '@type': 'Restaurant',
    name: plek.naam,
    description: plek.info || `Kindvriendelijk restaurant in ${plek.gemeente}`,
    address: {
      '@type': 'PostalAddress',
      streetAddress: plek.adres || '',
      addressLocality: plek.gemeente,
      addressCountry: 'BE'
    },
    geo: {
      '@type': 'GeoCoordinates',
      latitude: plek.lat,
      longitude: plek.lng
    },
    url: paginaUrl
  };

  if (plek.telefoon) jsonLd.telephone = plek.telefoon;
  if (plek.vorkjesAantal > 0) {
    jsonLd.aggregateRating = {
      '@type': 'AggregateRating',
      ratingValue: plek.vorkjesGemiddelde,
      reviewCount: plek.vorkjesAantal,
      bestRating: '5',
      worstRating: '1'
    };
  }

  return `<!DOCTYPE html>
<html lang="nl-BE">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(plek.naam)} (${escapeHtml(plek.gemeente)}) | Kindvriendelijk Uit Eten</title>
  <meta name="description" content="${escapeHtml(plek.naam)} in ${escapeHtml(plek.gemeente)}: ${escapeHtml(plek.info || 'Ontdek dit kindvriendelijke restaurant met speeltuin.')}">
  <meta name="robots" content="index, follow">
  <link rel="canonical" href="${paginaUrl}">
  <link rel="icon" type="image/svg+xml" href="../favicon.svg?v=3">
  <meta property="og:type" content="restaurant">
  <meta property="og:title" content="${escapeHtml(plek.naam)} - Kindvriendelijk Uit Eten in ${escapeHtml(plek.gemeente)}">
  <meta property="og:description" content="${escapeHtml(plek.info || '')}">
  <meta property="og:url" content="${paginaUrl}">
  <link rel="stylesheet" href="../layout.css">
  <script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
</head>
<body>
  <div class="header-wrapper">
    <header class="site-header" style="padding: 32px 24px 44px;">
      <div class="header-inner">
        <a href="../index.html" class="header-badge" style="text-decoration:none;">← Terug naar kaart &amp; overzicht</a>
        <h1 style="font-size:32px;">${escapeHtml(plek.naam)}</h1>
        <p>${escapeHtml(plek.adres || plek.gemeente)}</p>
      </div>
    </header>
  </div>

  <main class="container" style="max-width: 780px; margin-top: -24px;">
    <article class="zoek-paneel">
      <div class="modal-badges" style="margin-bottom: 16px;">
        <span class="badge-speel">🌳 ${escapeHtml(plek.type)}</span>
        <a href="../gemeente/${gemeenteSlug}.html" class="badge-speel" style="text-decoration:none;">📍 Meer in ${escapeHtml(plek.gemeente)}</a>
        ${plek.vorkjesAantal > 0 ? `<span class="vorkjes-lijst-badge">🍴 ${Number(plek.vorkjesGemiddelde).toFixed(1).replace('.', ',')} (${plek.vorkjesAantal})</span>` : ''}
      </div>

      <h2>Over ${escapeHtml(plek.naam)}</h2>
      <p style="line-height:1.6;">${escapeHtml(plek.info)}</p>

      <h3>Kindvriendelijke voorzieningen</h3>
      <div class="voorzieningen-grid" style="margin-bottom: 20px;">
        <div class="voorziening-tegel ${plek.kindermenu ? 'aanwezig' : ''}">
          <span style="font-size:20px;">🍽️</span><strong>Kindermenu</strong><span>${plek.kindermenu ? 'Aanwezig' : 'Onbekend / Nee'}</span>
        </div>
        <div class="voorziening-tegel ${plek.kinderstoelen ? 'aanwezig' : ''}">
          <span style="font-size:20px;">🪑</span><strong>Kinderstoelen</strong><span>${plek.kinderstoelen ? 'Aanwezig' : 'Onbekend / Nee'}</span>
        </div>
        <div class="voorziening-tegel ${plek.verschoontafel ? 'aanwezig' : ''}">
          <span style="font-size:20px;">👶</span><strong>Verschoontafel</strong><span>${plek.verschoontafel ? 'Aanwezig' : 'Onbekend / Nee'}</span>
        </div>
      </div>

      ${plek.openingsuren ? `<h3>Openingsuren</h3><p style="white-space:pre-line; background:#f8faf8; padding:12px; border-radius:10px; border:1px solid #e5e9e5; font-size:14px;">${escapeHtml(String(plek.openingsuren).replace(/[\[\]"]/g, '').replace(/,/g, '\n'))}</p>` : ''}

      <div class="actie-knoppen" style="margin-top: 24px;">
        ${plek.telefoon ? `<a class="actie-knop" href="tel:${escapeHtml(plek.telefoon.replace(/\s+/g, ''))}">📞 ${escapeHtml(plek.telefoon)}</a>` : ''}
        ${websiteUrl ? `<a class="actie-knop" href="${websiteUrl}" target="_blank" rel="noopener noreferrer">🌐 Officiële website ↗</a>` : ''}
        <a class="actie-knop primair" href="${mapsUrl}" target="_blank" rel="noopener noreferrer">📍 Open in Google Maps &amp; route ↗</a>
        <a class="actie-knop deel-knop" href="../index.html#${slug}" style="text-decoration:none;">🗺️ Bekijk op de interactieve kaart</a>
      </div>
    </article>
  </main>
</body>
</html>`;
}
function genereerGemeentePagina(gemeente, plekken) {
  const slug = maakSlug(gemeente);
  const paginaUrl = `${SITE_URL}/gemeente/${slug}.html`;

  const kaartjesHtml = plekken.map(p => {
    const rSlug = maakSlug(p.naam);
    return `
      <div class="restaurant-kaart" style="margin-bottom:12px;">
        <div class="kaart-titel-rij">
          <h3><a href="../restaurant/${rSlug}.html" style="color:#2b7a78; text-decoration:none;">${escapeHtml(p.naam)}</a></h3>
          <span class="speel-pill">🌳 ${escapeHtml(p.type)}</span>
        </div>
        <p class="kaart-adres">📍 ${escapeHtml(p.adres || p.gemeente)}</p>
        <p>${escapeHtml(p.info)}</p>
        <a href="../restaurant/${rSlug}.html" class="lijst-meer-knop" style="text-decoration:none;">Bekijk alle details &amp; openingsuren →</a>
      </div>`;
  }).join('\n');

  return `<!DOCTYPE html>
<html lang="nl-BE">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Kindvriendelijk Uit Eten in ${escapeHtml(gemeente)} | Restaurants met Speeltuin</title>
  <meta name="description" content="Op zoek naar een kindvriendelijk restaurant, brasserie of café met speeltuin in ${escapeHtml(gemeente)}? Bekijk alle ${plekken.length} adresjes op een rij.">
  <meta name="robots" content="index, follow">
  <link rel="canonical" href="${paginaUrl}">
  <link rel="icon" type="image/svg+xml" href="../favicon.svg?v=3">
  <link rel="stylesheet" href="../layout.css">
</head>
<body>
  <div class="header-wrapper">
    <header class="site-header" style="padding: 32px 24px 44px;">
      <div class="header-inner">
        <a href="../index.html" class="header-badge" style="text-decoration:none;">← Terug naar heel België</a>
        <h1 style="font-size:32px;">Kindvriendelijk uit eten in ${escapeHtml(gemeente)}</h1>
        <p>${plekken.length} adresje(s) met binnen- of buitenspeeltuin gevonden in ${escapeHtml(gemeente)}.</p>
      </div>
    </header>
  </div>

  <main class="container" style="max-width: 820px; margin-top: -24px;">
    <section class="zoek-paneel">
      ${kaartjesHtml}
    </section>
  </main>
</body>
</html>`;
}

async function run() {
  console.log('Ophalen van restaurants uit Google Sheets...');
  const res = await fetch(SHEET_JSON_URL);
  const ruweData = await res.json();
  const adresjes = verwerkData(ruweData);
  console.log(`${adresjes.length} geldige restaurants gevonden.`);

  fs.mkdirSync('restaurant', { recursive: true });
  fs.mkdirSync('gemeente', { recursive: true });

  const perGemeente = {};
  const sitemapUrls = [
    { loc: `${SITE_URL}/`, priority: '1.0', changefreq: 'daily' }
  ];

  // 1. Bouw pagina per restaurant
  adresjes.forEach(plek => {
    const slug = maakSlug(plek.naam);
    fs.writeFileSync(path.join('restaurant', `${slug}.html`), genereerRestaurantPagina(plek), 'utf8');
    sitemapUrls.push({ loc: `${SITE_URL}/restaurant/${slug}.html`, priority: '0.8', changefreq: 'weekly' });

    const gem = (plek.gemeente || 'Overig').trim();
    if (!perGemeente[gem]) perGemeente[gem] = [];
    perGemeente[gem].push(plek);
  });

  // 2. Bouw pagina per gemeente
  const gesorteerdeGemeenten = Object.keys(perGemeente).sort((a, b) => a.localeCompare(b, 'nl'));
  gesorteerdeGemeenten.forEach(gem => {
    const gSlug = maakSlug(gem);
    fs.writeFileSync(path.join('gemeente', `${gSlug}.html`), genereerGemeentePagina(gem, perGemeente[gem]), 'utf8');
    sitemapUrls.push({ loc: `${SITE_URL}/gemeente/${gSlug}.html`, priority: '0.7', changefreq: 'weekly' });
  });

  // 3. Werk index.html bij (JSON-LD ItemList + Gemeentelinks in footer + canonical URL)
  let indexHtml = fs.readFileSync('index.html', 'utf8');
  indexHtml = indexHtml.replace(/https:\/\/jouwdomein\.be/g, SITE_URL);

  const itemListJson = {
    '@context': 'https://' + 'schema.org',
    '@type': 'ItemList',
    name: 'Kindvriendelijke restaurants en cafés met speeltuin in België',
    numberOfItems: adresjes.length,
    itemListElement: adresjes.map((p, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      item: {
        '@type': 'Restaurant',
        name: p.naam,
        description: p.info,
        address: {
          '@type': 'PostalAddress',
          addressLocality: p.gemeente,
          streetAddress: p.adres || '',
          addressCountry: 'BE'
        },
        url: `${SITE_URL}/restaurant/${maakSlug(p.naam)}.html`
      }
    }))
  };

  const itemListScript = `<script type="application/ld+json">\n${JSON.stringify(itemListJson)}\n</script>`;
  indexHtml = indexHtml.replace(/<!-- BUILD:ITEMLIST -->[\s\S]*?(?=\n\s*<link|\n\s*<\/head>)/, `${itemListScript}\n`);

    // 3b. Maak één overzichtelijke A-Z overzichtspagina (gemeenten.html)
  const overzichtHtml = `<!DOCTYPE html>
<html lang="nl-BE">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Alle gemeenten &amp; kindvriendelijke restaurants (A–Z) | Kindvriendelijk Uit Eten</title>
  <meta name="robots" content="index, follow">
  <link rel="canonical" href="${SITE_URL}/gemeenten.html">
  <link rel="icon" type="image/svg+xml" href="favicon.svg?v=3">
  <link rel="stylesheet" href="layout.css">
</head>
<body>
  <div class="header-wrapper">
    <header class="site-header" style="padding: 32px 24px 44px;">
      <div class="header-inner">
        <a href="index.html" class="header-badge" style="text-decoration:none;">← Terug naar kaart &amp; zoeken</a>
        <h1 style="font-size:32px;">Overzicht per gemeente (A–Z)</h1>
        <p>Kies een gemeente om alle kindvriendelijke restaurants en cafés met speeltuin te bekijken.</p>
      </div>
    </header>
  </div>
  <main class="container" style="max-width: 820px; margin-top: -24px;">
    <section class="zoek-paneel">
      <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 10px;">
        ${gesorteerdeGemeenten.map(g => `<a href="gemeente/${maakSlug(g)}.html" style="color: #2b7a78; text-decoration: none; background: #f8faf8; border: 1px solid #e5e9e5; padding: 10px 14px; border-radius: 10px; font-weight: 600; font-size: 14px;">${escapeHtml(g)} <span style="color:#6c7a73; font-weight:400;">(${perGemeente[g].length})</span></a>`).join('\n        ')}
      </div>
    </section>
  </main>
</body>
</html>`;
  fs.writeFileSync('gemeenten.html', overzichtHtml, 'utf8');
  sitemapUrls.push({ loc: `${SITE_URL}/gemeenten.html`, priority: '0.8', changefreq: 'weekly' });

  // Zet op index.html enkel één nette link in de footer
  const netteFooterLink = `<!-- BUILD:GEMEENTELIJST -->
    <p style="margin-top: 10px; font-size: 13px; text-align: center;">
      <a href="gemeenten.html" style="color: #2b7a78; text-decoration: underline;">Overzicht per gemeente (A–Z)</a>
    </p>`;

  indexHtml = indexHtml.replace(/<!-- BUILD:GEMEENTELIJST -->[\s\S]*?(?=\n\s*<p style="margin-top: 12px)/, netteFooterLink);
  fs.writeFileSync('index.html', indexHtml, 'utf8');


  // 4. Schrijf actuele sitemap.xml en robots.txt
  const vandaag = new Date().toISOString().split('T')[0];
  const xmlNs = 'http://' + 'www.sitemaps.org' + '/schemas/sitemap/0.9';
  const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="${xmlNs}">
${sitemapUrls.map(u => `  <url>
    <loc>${u.loc}</loc>
    <lastmod>${vandaag}</lastmod>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`).join('\n')}
</urlset>
`;
  fs.writeFileSync('sitemap.xml', sitemapXml, 'utf8');

  const robotsTxt = `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`;
  fs.writeFileSync('robots.txt', robotsTxt, 'utf8');

  console.log('Klaar! Alle pagina’s, index.html, sitemap.xml en robots.txt zijn gegenereerd.');
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});
