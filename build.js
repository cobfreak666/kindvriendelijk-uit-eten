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

function maakRestaurantSlug(plek) {
  return `${maakSlug(plek.naam)}-${maakSlug(plek.gemeente)}`;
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

function naar24Uur(tijdTekst) {
  return String(tijdTekst).replace(/(\d{1,2}):(\d{2})\s*(AM|PM)?\s*[–-]\s*(\d{1,2}):(\d{2})\s*(AM|PM)?/gi,
    function(_, u1, m1, ap1, u2, m2, ap2) {
      let startUur = parseInt(u1, 10);
      let eindUur = parseInt(u2, 10);
      const eindAp = (ap2 || '').toUpperCase();
      const startAp = (ap1 || eindAp).toUpperCase();

      if (startAp === 'PM' && startUur < 12) startUur += 12;
      if (startAp === 'AM' && startUur === 12) startUur = 0;

      if (eindAp === 'PM' && eindUur < 12) eindUur += 12;
      if (eindAp === 'AM' && eindUur === 12) eindUur = 0;

      return `${String(startUur).padStart(2, '0')}:${m1} - ${String(eindUur).padStart(2, '0')}:${m2}`;
    }
  );
}

function formatteerOpeningsurenHtml(ruweUren, status) {
  if (status === 'CLOSED_TEMPORARILY') {
    const waarschuwingSvg = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-3px; margin-right:6px;" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>';
    return `<p style="color:#b45309; background:#fef3c7; padding:10px 14px; border-radius:10px; font-weight:600; font-size:14px;">${waarschuwingSvg}Deze zaak is volgens Google momenteel tijdelijk gesloten.</p>`;
  }
  if (!ruweUren) return '';

  let lijst = [];
  if (Array.isArray(ruweUren)) {
    lijst = ruweUren;
  } else {
    try {
      const geparsed = JSON.parse(ruweUren);
      if (Array.isArray(geparsed)) lijst = geparsed;
    } catch (e) {
      lijst = String(ruweUren).replace(/[\[\]"]/g, '').split(',');
    }
  }

  const dagenVertaling = {
    Monday: 'Maandag', Tuesday: 'Dinsdag', Wednesday: 'Woensdag',
    Thursday: 'Donderdag', Friday: 'Vrijdag', Saturday: 'Zaterdag', Sunday: 'Zondag'
  };

  const rijen = lijst.map(regel => {
    const delen = String(regel).trim().split(': ');
    if (delen.length < 2) return '';
    const dagNl = dagenVertaling[delen[0].trim()] || delen[0].trim();
    let urenNl = delen.slice(1).join(': ').trim()
      .replace(/Closed/gi, 'Gesloten')
      .replace(/Open 24 hours/gi, '24 uur geopend');
    urenNl = naar24Uur(urenNl);
    const isGesloten = /gesloten/i.test(urenNl);
    return `<tr>
      <td class="dag-naam">${escapeHtml(dagNl)}</td>
      <td class="${isGesloten ? 'gesloten-tekst' : ''}">${escapeHtml(urenNl)}</td>
    </tr>`;
  }).filter(Boolean).join('');

  if (!rijen) return '';
  return `<h3>Openingsuren</h3><table class="uren-tabel"><tbody>${rijen}</tbody></table>`;
}
function maakBroodkruimel(stappen) {
  // stappen is een array van { naam: '...', url: '...' } (laatste item zonder url)
  const htmlItems = stappen.map((stap, i) => {
    const isLaatste = i === stappen.length - 1;
    if (isLaatste) {
      return `<li aria-current="page">${escapeHtml(stap.naam)}</li>`;
    }
    return `<li><a href="${stap.url}">${escapeHtml(stap.naam)}</a></li>`;
  }).join('\n      ');

  const jsonLd = {
    '@context': 'https://' + 'schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: stappen.map((stap, i) => {
      const item = {
        '@type': 'ListItem',
        position: i + 1,
        name: stap.naam
      };
      if (stap.volledigeUrl) {
        item.item = stap.volledigeUrl;
      }
      return item;
    })
  };

  return {
    html: `<nav aria-label="Broodkruimelpad" class="broodkruimel">
    <ol>
      ${htmlItems}
    </ol>
  </nav>`,
    schemaScript: `<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>`
  };
}


function genereerRestaurantPagina(plek) {
  const slug = maakRestaurantSlug(plek);
  const gemeenteSlug = maakSlug(plek.gemeente);
  const paginaUrl = `${SITE_URL}/restaurant/${slug}.html`;
  const mapsUrl = veiligeUrl(plek.googleMaps) ||
    'https://www.google.com/maps/search/' + '?api=1&query=' + encodeURIComponent(plek.naam + ' ' + plek.gemeente);
  const websiteUrl = veiligeUrl(plek.website);

  const vinkSvg = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>';
  const kruisSvg = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>';
  const telSvg = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"></path></svg>';
  const webSvg = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="2" y1="12" x2="22" y2="12"></line><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path></svg>';
  const pinSvg = '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 0 1 0-5 2.5 2.5 0 0 1 0 5z"/></svg>';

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
  const broodkruimel = maakBroodkruimel([
    { naam: 'Home', url: '../index.html', volledigeUrl: `${SITE_URL}/` },
    { naam: 'Gemeenten', url: '../gemeenten.html', volledigeUrl: `${SITE_URL}/gemeenten.html` },
    { naam: plek.gemeente, url: `../gemeente/${gemeenteSlug}.html`, volledigeUrl: `${SITE_URL}/gemeente/${gemeenteSlug}.html` },
    { naam: plek.naam }
  ]);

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
  ${broodkruimel.schemaScript}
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
    ${broodkruimel.html}
      <div class="modal-badges" style="margin-bottom: 16px;">
        <span class="badge-speel">${escapeHtml(plek.type || 'Speeltuin')}</span>
        <a href="../gemeente/${gemeenteSlug}.html" class="badge-speel" style="text-decoration:none;">Meer in ${escapeHtml(plek.gemeente)}</a>
        ${plek.vorkjesAantal > 0 ? `<span class="vorkjes-lijst-badge">${Number(plek.vorkjesGemiddelde).toFixed(1).replace('.', ',')} / 5 (${plek.vorkjesAantal} beoordelingen)</span>` : ''}
      </div>

      <h2>Over ${escapeHtml(plek.naam)}</h2>
      <p style="line-height:1.6;">${escapeHtml(plek.info)}</p>

      <h3>Kindvriendelijke voorzieningen</h3>
      <div class="voorzieningen-grid" style="margin-bottom: 20px;">
        <div class="voorziening-tegel ${plek.kindermenu ? 'aanwezig' : ''}">
          ${plek.kindermenu ? vinkSvg : kruisSvg}
          <strong>Kindermenu</strong>
          <span>${plek.kindermenu ? 'Aanwezig' : 'Nee / onbekend'}</span>
        </div>
        <div class="voorziening-tegel ${plek.kinderstoelen ? 'aanwezig' : ''}">
          ${plek.kinderstoelen ? vinkSvg : kruisSvg}
          <strong>Kinderstoelen</strong>
          <span>${plek.kinderstoelen ? 'Aanwezig' : 'Nee / onbekend'}</span>
        </div>
        <div class="voorziening-tegel ${plek.verschoontafel ? 'aanwezig' : ''}">
          ${plek.verschoontafel ? vinkSvg : kruisSvg}
          <strong>Verschoontafel</strong>
          <span>${plek.verschoontafel ? 'Aanwezig' : 'Nee / onbekend'}</span>
        </div>
      </div>

      ${formatteerOpeningsurenHtml(plek.openingsuren, plek.status)}

            <div class="actie-knoppen" style="margin-top: 24px;">
        ${plek.telefoon ? `<a class="actie-knop" href="tel:${escapeHtml(plek.telefoon.replace(/\s+/g, ''))}">${telSvg}<span>${escapeHtml(plek.telefoon)}</span></a>` : ''}
        ${websiteUrl ? `<a class="actie-knop" href="${websiteUrl}" target="_blank" rel="noopener noreferrer">${webSvg}<span>Officiële website ↗</span></a>` : ''}
        <a class="actie-knop primair" href="${mapsUrl}" target="_blank" rel="noopener noreferrer">${pinSvg}<span>Google Maps &amp; route ↗</span></a>
        <a class="actie-knop deel-knop" href="../index.html#${slug}" style="text-decoration:none;">Bekijk op de kaart</a>
      </div>
    </article>
  </main>

          <footer class="container" style="max-width: 780px; text-align: center; font-size: 12.5px; color: #6c7a73; padding-top: 8px; padding-bottom: 28px;">
    <div style="border-top: 1px solid #dce3df; padding-top: 16px;">
      <p style="margin: 0 0 6px;">
        <a href="../index.html" style="color: #2b7a78; font-weight: 600; text-decoration: none;">Interactieve kaart</a> ·
        <a href="../gemeenten.html" style="color: #2b7a78; font-weight: 600; text-decoration: none;">Alle gemeenten (A–Z)</a>
      </p>
      <p style="margin: 0;">&copy; 2026 Kindvriendelijk Uit Eten België — Alle rechten voorbehouden</p>
    </div>
  </footer>
</body>
</html>`;
}


function genereerGemeentePagina(gemeente, plekken) {
    const voorbeeldNamen = plekken.slice(0, 3).map(p => p.naam);
  let namenTekst = '';
  if (voorbeeldNamen.length === 1) {
    namenTekst = `, waaronder ${voorbeeldNamen[0]}`;
  } else if (voorbeeldNamen.length > 1) {
    const laatsteNaam = voorbeeldNamen.pop();
    namenTekst = `, waaronder ${voorbeeldNamen.join(', ')} en ${laatsteNaam}`;
  }

  const aantalTekst = plekken.length === 1
    ? '1 kindvriendelijk restaurant of café met speeltuin'
    : `${plekken.length} kindvriendelijke restaurants en cafés met speeltuin`;

  const metaBeschrijving = `Ontdek ${aantalTekst} in ${gemeente}${namenTekst}. Bekijk openingsuren, voorzieningen en kaart.`;

  const slug = maakSlug(gemeente);
  const paginaUrl = `${SITE_URL}/gemeente/${slug}.html`;
  const pinSvg = '<svg class="tekst-pin-icoon" width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 0 1 0-5 2.5 2.5 0 0 1 0 5z"/></svg>';

  const kaartjesHtml = plekken.map(p => {
    const rSlug = maakRestaurantSlug(p);
    return `
      <div class="restaurant-kaart" style="margin-bottom:12px;">
        <div class="kaart-titel-rij">
          <h3><a href="../restaurant/${rSlug}.html" style="color:#2b7a78; text-decoration:none;">${escapeHtml(p.naam)}</a></h3>
          <span class="speel-pill">${escapeHtml(p.type)}</span>
        </div>
        <p class="kaart-adres">${pinSvg}<span>${escapeHtml(p.adres || p.gemeente)}</span></p>
        <p>${escapeHtml(p.info)}</p>
        <a href="../restaurant/${rSlug}.html" class="lijst-meer-knop" style="text-decoration:none;">Bekijk alle details &amp; openingsuren →</a>
      </div>`;
  }).join('\n');
  const broodkruimel = maakBroodkruimel([
    { naam: 'Home', url: '../index.html', volledigeUrl: `${SITE_URL}/` },
    { naam: 'Gemeenten', url: '../gemeenten.html', volledigeUrl: `${SITE_URL}/gemeenten.html` },
    { naam: gemeente }
  ]);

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
  ${broodkruimel.schemaScript}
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
      ${broodkruimel.html}
      ${kaartjesHtml}
    </section>
  </main>

        <footer class="container" style="max-width: 820px; text-align: center; font-size: 12.5px; color: #6c7a73; padding-top: 8px; padding-bottom: 28px;">
    <div style="border-top: 1px solid #dce3df; padding-top: 16px;">
      <p style="margin: 0 0 6px;">
        <a href="../index.html" style="color: #2b7a78; font-weight: 600; text-decoration: none;">Interactieve kaart</a> ·
        <a href="../gemeenten.html" style="color: #2b7a78; font-weight: 600; text-decoration: none;">Alle gemeenten (A–Z)</a>
      </p>
      <p style="margin: 0;">&copy; 2026 Kindvriendelijk Uit Eten België — Alle rechten voorbehouden</p>
    </div>
  </footer>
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
    const slug = maakRestaurantSlug(plek);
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
        url: `${SITE_URL}/restaurant/${maakRestaurantSlug(p)}.html`
      }
    }))
  };

  const itemListScript = `<!-- BUILD:ITEMLIST -->\n<script type="application/ld+json">\n${JSON.stringify(itemListJson)}\n</script>`;
  indexHtml = indexHtml.replace(/<!-- BUILD:ITEMLIST -->[\s\S]*?(?=\n\s*<link|\n\s*<\/head>)/, `${itemListScript}\n`);


      // 3b. Maak één overzichtelijke A-Z overzichtspagina (gemeenten.html)
  const overzichtBroodkruimel = maakBroodkruimel([
    { naam: 'Home', url: 'index.html', volledigeUrl: `${SITE_URL}/` },
    { naam: 'Alle gemeenten (A–Z)' }
  ]);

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
  ${overzichtBroodkruimel.schemaScript}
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
      ${overzichtBroodkruimel.html}
      <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 10px;">
        ${gesorteerdeGemeenten.map(g => `<a href="gemeente/${maakSlug(g)}.html" style="color: #2b7a78; text-decoration: none; background: #f8faf8; border: 1px solid #e5e9e5; padding: 10px 14px; border-radius: 10px; font-weight: 600; font-size: 14px;">${escapeHtml(g)} <span style="color:#6c7a73; font-weight:400;">(${perGemeente[g].length})</span></a>`).join('\n        ')}
      </div>
    </section>
  </main>
  <footer class="container" style="max-width: 820px; text-align: center; font-size: 12.5px; color: #6c7a73; padding-top: 8px; padding-bottom: 28px;">
    <div style="border-top: 1px solid #dce3df; padding-top: 16px;">
      <p style="margin: 0 0 6px;">
        <a href="index.html" style="color: #2b7a78; font-weight: 600; text-decoration: none;">Interactieve kaart</a>
      </p>
      <p style="margin: 0;">&copy; 2026 Kindvriendelijk Uit Eten België — Alle rechten voorbehouden</p>
    </div>
  </footer>
</body>
</html>`;


  fs.writeFileSync('gemeenten.html', overzichtHtml, 'utf8');
  sitemapUrls.push({ loc: `${SITE_URL}/gemeenten.html`, priority: '0.8', changefreq: 'weekly' });

    // Zet op index.html enkel één nette link in de footer
  const netteFooterLink = `<!-- BUILD:GEMEENTELIJST -->\n        <a href="gemeenten.html">Overzicht per gemeente (A–Z)</a>`;

  indexHtml = indexHtml.replace(/<!-- BUILD:GEMEENTELIJST -->[\s\S]*?(?=\n\s*<a href="#privacy")/, netteFooterLink);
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
