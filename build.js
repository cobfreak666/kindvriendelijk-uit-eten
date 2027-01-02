const fs = require('fs');
const path = require('path');

// 1. INSTELLINGEN (Pas SITE_URL aan naar jouw GitHub Pages URL of eigen .be-domein, zonder / op het einde)
const SITE_URL = 'https://kindvriendelijkerestaurants.be';
const SHEET_JSON_URL = 'https://script.google.com/macros/s/AKfycbzF2RTp4sI_nB-QS27R0Aj8noBg4Zob8CiWBH1TvoOWkMJHqgB4rkLPbXdk4abwAag7/exec';
const BUILD_SECRET = process.env.BUILD_SECRET || '';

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

function berekenAfstandKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function schoonAdres(adres) {
  return String(adres || '')
    .replace(/,\s*(Belgium|België|Belgique)\s*$/i, '')
    .trim();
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

function parseOptioneleBool(waarde) {
  if (waarde === true) return true;
  if (waarde === false) return false;
  const tekst = String(waarde ?? '').trim().toUpperCase();
  if (tekst === 'TRUE') return true;
  if (tekst === 'FALSE') return false;
  return null;
}

function verwerkData(data) {
  return data.map(rij => {
    const fotos = String(rij.foto || '')
      .split(/[\n,]+/)
      .map(u => veiligeUrl(u))
      .filter(Boolean);

    return {
      ...rij,
      adres: schoonAdres(rij.adres),
      lat: parseFloat(String(rij.lat).replace(',', '.')),
      lng: parseFloat(String(rij.lng).replace(',', '.')),
      kindermenu: parseOptioneleBool(rij.kindermenu),
      kinderstoelen: parseOptioneleBool(rij.kinderstoelen),
      verschoontafel: parseOptioneleBool(rij.verschoontafel),
      telefoon: rij.telefoon ? String(rij.telefoon) : '',
      fotos,
      foto: fotos[0] || ''
    };
  }).filter(p => !isNaN(p.lat) && !isNaN(p.lng) && p.naam);
}


function naar24Uur(tijdTekst) {
  return String(tijdTekst)
    .replace(/(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?\s*(?:-|–|—|tot|to)\s*(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?/gi,
      function(_, u1, m1, ap1, u2, m2, ap2) {
        let startUur = parseInt(u1, 10);
        let eindUur = parseInt(u2, 10);
        const min1 = m1 || '00';
        const min2 = m2 || '00';
        const eindAp = (ap2 || '').toUpperCase();
        const startAp = (ap1 || eindAp).toUpperCase();

        if (startAp === 'PM' && startUur < 12) startUur += 12;
        if (startAp === 'AM' && startUur === 12) startUur = 0;

        if (eindAp === 'PM' && eindUur < 12) eindUur += 12;
        if (eindAp === 'AM' && eindUur === 12) eindUur = 0;

        return `${String(startUur).padStart(2, '0')}:${min1} - ${String(eindUur).padStart(2, '0')}:${min2}`;
      }
    )
    .replace(/Open 24 hours/gi, '24 uur geopend');
}

function maakBroodkruimel(stappen) {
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

function formatteerOpeningsurenHtml(ruweUren, status) {
  if (status === 'CLOSED_TEMPORARILY') {
    const waarschuwingSvg = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>';
    return `<p class="tijdelijk-gesloten-melding">${waarschuwingSvg}Deze zaak is volgens Google momenteel tijdelijk gesloten.</p>`;
  }
  if (!ruweUren) return '';

  const ruweTekst = Array.isArray(ruweUren)
    ? ruweUren.join('\n')
    : String(ruweUren)
        .replace(/^\s*\[|\]\s*$/g, '')
        .replace(/"\s*,\s*"/g, '\n')
        .replace(/"/g, '')
        .trim();

  const lijst = ruweTekst
    .replace(/\s*(\||;|\n|\r)\s*/g, '\n')
    .replace(/,?\s*\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun|maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag|ma|di|wo|woe|do|vr|vrij|za|zat|zo|zon)(?=\s*:|\s+\d|\s+closed|\s+gesloten|\s+open)/gi, '\n$1')
    .split('\n');

  const dagenVertaling = {
    mon: 'Maandag', monday: 'Maandag', ma: 'Maandag', maandag: 'Maandag',
    tue: 'Dinsdag', tues: 'Dinsdag', tuesday: 'Dinsdag', di: 'Dinsdag', dinsdag: 'Dinsdag',
    wed: 'Woensdag', wednesday: 'Woensdag', wo: 'Woensdag', woe: 'Woensdag', woensdag: 'Woensdag',
    thu: 'Donderdag', thur: 'Donderdag', thurs: 'Donderdag', thursday: 'Donderdag', do: 'Donderdag', donderdag: 'Donderdag',
    fri: 'Vrijdag', friday: 'Vrijdag', vr: 'Vrijdag', vrijdag: 'Vrijdag',
    sat: 'Zaterdag', saturday: 'Zaterdag', za: 'Zaterdag', zat: 'Zaterdag', zaterdag: 'Zaterdag',
    sun: 'Zondag', sunday: 'Zondag', zo: 'Zondag', zon: 'Zondag', zondag: 'Zondag'
  };

  const rijen = lijst.map(regel => {
    const schoon = String(regel).replace(/^[,;\s-]+/, '').trim();
    if (!schoon) return '';
    const match = schoon.match(/^(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun|maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag|ma|di|wo|woe|do|vr|vrij|za|zat|zo|zon)\s*:?\s*(.*)$/i);
    if (!match) return '';

    const dagSleutel = match[1].toLowerCase();
    const dagNl = dagenVertaling[dagSleutel] || (dagSleutel.charAt(0).toUpperCase() + dagSleutel.slice(1));
    const ruweTijd = match[2].trim();

    if (!ruweTijd || /closed|gesloten/i.test(ruweTijd)) {
      return `<tr data-dag="${escapeHtml(dagNl.toLowerCase())}">
        <td class="dag-naam">${escapeHtml(dagNl)}</td>
        <td class="gesloten-tekst">Gesloten</td>
      </tr>`;
    }

    const urenNl = naar24Uur(ruweTijd).split(/,\s*/).map(deel => escapeHtml(deel)).join('<br>');
    return `<tr data-dag="${escapeHtml(dagNl.toLowerCase())}">
      <td class="dag-naam">${escapeHtml(dagNl)}</td>
      <td>${urenNl}</td>
    </tr>`;
  }).filter(Boolean).join('');

  if (!rijen) return '';

  const infoSvg = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>';

  return `<h3 class="zijbalk-uren-titel">Openingsuren</h3>
    <table class="uren-tabel uren-tabel--compact"><tbody>${rijen}</tbody></table>
    <p class="openingsuren-opmerking">${infoSvg}<span>Opgelet: tijdens schoolvakanties en op feestdagen kunnen de openingsuren afwijken.</span></p>`;
}

function maakSubpaginaMenuHtml(prefix) {
  return `<nav class="header-top-nav" aria-label="Snelmenu">
        <a href="${prefix}index.html" class="header-brand">
          <span class="header-logo-cirkel">
            <img src="${prefix}favicon.svg?v=3" alt="" width="24" height="24" aria-hidden="true">
          </span>
          <span class="header-brand-naam">Kindvriendelijke Restaurants</span>
        </a>

        <div class="header-desktop-links">
          <a href="${prefix}index.html" class="header-nav-link">Interactieve kaart</a>
          <a href="${prefix}gemeenten.html" class="header-nav-link">Overzicht per gemeente (A–Z)</a>
          <a href="${prefix}over-ons.html" class="header-nav-link">Over ons</a>
          <a href="${prefix}index.html?contact=1" class="header-nav-link">Contact &amp; samenwerking</a>
          <a href="${prefix}index.html?suggestie=1" class="header-cta-knop" style="text-decoration:none;">+ Adresje doorgeven</a>
        </div>

        <div class="header-dropdown header-mobiel-dropdown">
          <button type="button" class="header-menu-knop" aria-expanded="false" onclick="var d=this.parentElement; d.querySelector('.mobiel-menu-backdrop').classList.add('open'); d.querySelector('.header-dropdown-lijst').classList.add('open'); this.setAttribute('aria-expanded','true'); document.body.style.overflow='hidden';">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <line x1="3" y1="6" x2="21" y2="6"></line>
              <line x1="3" y1="12" x2="21" y2="12"></line>
              <line x1="3" y1="18" x2="21" y2="18"></line>
            </svg>
            <span>Menu</span>
          </button>

          <div class="mobiel-menu-backdrop" onclick="var d=this.parentElement; d.querySelector('.mobiel-menu-backdrop').classList.remove('open'); d.querySelector('.header-dropdown-lijst').classList.remove('open'); d.querySelector('.header-menu-knop').setAttribute('aria-expanded','false'); document.body.style.overflow='';"></div>

          <aside class="header-dropdown-lijst" role="dialog" aria-modal="true" aria-label="Hoofdmenu">
            <div class="drawer-header">
              <a href="${prefix}index.html" class="drawer-brand">
                <img src="${prefix}favicon.svg?v=3" alt="" width="24" height="24" aria-hidden="true">
                <span>Menu</span>
              </a>
              <button type="button" class="drawer-sluiten" aria-label="Menu sluiten" onclick="var d=this.closest('.header-dropdown'); d.querySelector('.mobiel-menu-backdrop').classList.remove('open'); d.querySelector('.header-dropdown-lijst').classList.remove('open'); d.querySelector('.header-menu-knop').setAttribute('aria-expanded','false'); document.body.style.overflow='';">&times;</button>
            </div>

            <div class="drawer-nav-items">
              <a href="${prefix}index.html" class="drawer-item">
                <span class="drawer-icoon" aria-hidden="true">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"/><line x1="8" y1="2" x2="8" y2="18"/><line x1="16" y1="6" x2="16" y2="22"/></svg>
                </span>
                <span class="drawer-tekst">
                  <strong>Interactieve kaart</strong>
                  <small>Ontdek alle adresjes op de kaart</small>
                </span>
              </a>

              <a href="${prefix}gemeenten.html" class="drawer-item">
                <span class="drawer-icoon" aria-hidden="true">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>
                </span>
                <span class="drawer-tekst">
                  <strong>Overzicht per gemeente</strong>
                  <small>Alle gemeenten van A tot Z</small>
                </span>
              </a>

              <a href="${prefix}over-ons.html" class="drawer-item">
                <span class="drawer-icoon" aria-hidden="true">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
                </span>
                <span class="drawer-tekst">
                  <strong>Over ons</strong>
                  <small>Het verhaal achter deze gids</small>
                </span>
              </a>

              <a href="${prefix}index.html?contact=1" class="drawer-item">
                <span class="drawer-icoon" aria-hidden="true">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
                </span>
                <span class="drawer-tekst">
                  <strong>Contact &amp; samenwerking</strong>
                  <small>Stel een vraag of werk samen</small>
                </span>
              </a>
            </div>

            <div class="drawer-footer">
              <a href="${prefix}index.html?suggestie=1" class="drawer-cta-knop">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                <span>Adresje doorgeven</span>
              </a>
            </div>
          </aside>
        </div>
      </nav>`;
}

function genereerRestaurantPagina(plek, allePlekken) {
  const slug = plek.slug || maakRestaurantSlug(plek);
  const gemeenteSlug = maakSlug(plek.gemeente);
  const paginaUrl = `${SITE_URL}/restaurant/${slug}.html`;
  const mapsUrl = veiligeUrl(plek.googleMaps) ||
    'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(plek.naam + ' ' + plek.gemeente);
  const websiteUrl = veiligeUrl(plek.website);

  const broodkruimel = maakBroodkruimel([
    { naam: 'Home', url: '../index.html', volledigeUrl: `${SITE_URL}/` },
    { naam: 'Gemeenten', url: '../gemeenten.html', volledigeUrl: `${SITE_URL}/gemeenten.html` },
    { naam: plek.gemeente, url: `../gemeente/${gemeenteSlug}.html`, volledigeUrl: `${SITE_URL}/gemeente/${gemeenteSlug}.html` },
    { naam: plek.naam }
  ]);

  const bestekSvg = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2v0a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/></svg>';
  const stoelSvg = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 19v-8a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8"/><path d="M6 14h12"/><path d="M8 9V4h8v5"/></svg>';
  const babySvg = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M6 20v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2"/></svg>';

  const telSvg = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"></path></svg>';
  const webSvg = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><line x1="2" y1="12" x2="22" y2="12"></line><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path></svg>';
  const pinSvg = '<svg class="tekst-pin-icoon" width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 0 1 0-5 2.5 2.5 0 0 1 0 5z"/></svg>';
  const sterSvg = '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';
  const kopieerSvg = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>';
  const deelSvg = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"></circle><circle cx="6" cy="12" r="3"></circle><circle cx="18" cy="19" r="3"></circle><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line></svg>';
  const vorkSvg = '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M11 9H9V2H7v7H5V2H3v7c0 2.12 1.66 3.84 3.75 3.97V22h2.5v-9.03C11.34 12.84 13 11.12 13 9V2h-2v7zm5-3v8h2.5v8H21V2c-2.76 0-5 2.24-5 4z"/></svg>';

  const jsonLd = {
    '@context': 'https://schema.org',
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
  if (plek.foto) jsonLd.image = plek.foto;
  if (plek.vorkjesAantal > 0) {
    jsonLd.aggregateRating = {
      '@type': 'AggregateRating',
      ratingValue: plek.vorkjesGemiddelde,
      reviewCount: plek.vorkjesAantal,
      bestRating: '5',
      worstRating: '1'
    };
  }

  const paginaData = {
    naam: plek.naam,
    gemeente: plek.gemeente,
    type: plek.type || 'Speeltuin',
    adres: plek.adres || plek.gemeente,
    openingsuren: plek.openingsuren || '',
    fotos: plek.fotos || [],
    vorkjesGemiddelde: Number(plek.vorkjesGemiddelde) || 0,
    vorkjesAantal: Number(plek.vorkjesAantal) || 0,
    sheetUrl: SHEET_JSON_URL,
    paginaUrl: paginaUrl
  };

  const cat = String(plek.categorie || 'buiten').toLowerCase();
  const standaardFoto = `../images/${cat === 'binnen' || cat === 'beide' ? cat : 'buiten'}.jpg`;
  const isPlaceholder = !plek.fotos || plek.fotos.length === 0;
  const toonFotos = isPlaceholder ? [standaardFoto] : plek.fotos;
  const cameraSvg = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path><circle cx="12" cy="13" r="4"></circle></svg>';

  const mediaHtml = `
    <div class="detail-media-box" id="paginaMediaBox">
      <div class="kaart-foto-slider" id="paginaFotoSlider">
        ${toonFotos.map((fotoUrl, i) => `<div class="kaart-slide-item"><img src="${escapeHtml(fotoUrl)}" alt="${isPlaceholder ? `Illustratie ${escapeHtml(plek.type || 'Speeltuin')}` : `Foto ${i + 1} van ${escapeHtml(plek.naam)}`}" class="kaart-slide-img" loading="lazy" onerror="if(this.src.indexOf('${standaardFoto.replace('..', '')}')===-1){this.src='${standaardFoto}';}else{this.parentElement.remove();}"></div>`).join('')}
      </div>
            ${isPlaceholder
        ? `<a href="../index.html?wijzig=${encodeURIComponent(slug)}" class="placeholder-foto-badge">${cameraSvg}<span>Illustratieve foto · <strong>Heb jij een echte foto?</strong></span></a>`
        : `<span class="detail-vergroten-hint" aria-hidden="true"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line><line x1="11" y1="8" x2="11" y2="14"></line><line x1="8" y1="11" x2="14" y2="11"></line></svg><span>Vergroten</span></span>`
      }
      ${toonFotos.length > 1 ? `
      <span class="foto-teller-badge" id="paginaFotoTeller">1 / ${toonFotos.length} foto's</span>
      <div class="foto-dots" id="paginaFotoDots">
        ${toonFotos.map((_, i) => `<span class="foto-dot${i === 0 ? ' actief' : ''}"></span>`).join('')}
      </div>
      <button type="button" class="foto-pijl vorige" id="paginaVorigeFoto" aria-label="Vorige foto">&#8249;</button>
      <button type="button" class="foto-pijl volgende" id="paginaVolgendeFoto" aria-label="Volgende foto">&#8250;</button>
      ` : ''}
    </div>`;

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
  <link rel="apple-touch-icon" sizes="180x180" href="../apple-touch-icon.png">

  <meta property="og:type" content="restaurant">
  <meta property="og:title" content="${escapeHtml(plek.naam)} - Kindvriendelijke Restaurants in ${escapeHtml(plek.gemeente)}">
  <meta property="og:description" content="${escapeHtml(plek.info || '')}">
  <meta property="og:url" content="${paginaUrl}">
  <meta property="og:image" content="${escapeHtml(plek.foto || `${SITE_URL}/images/${['binnen', 'beide'].includes(String(plek.categorie || '').toLowerCase()) ? String(plek.categorie).toLowerCase() : 'buiten'}.jpg`)}">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Nunito:wght@700;800&display=swap">
  <link rel="stylesheet" href="../layout.css?v=2">
  <script defer src="https://cloud.umami.is/script.js" data-website-id="df4acbd6-4e85-40fd-96d8-1c6dec4dfb82"></script>
  <script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
  ${broodkruimel.schemaScript}
</head>
<body>
    <div class="header-wrapper">
    <header class="site-header site-header--compact">
      <span class="header-decoratie" aria-hidden="true">
        <span class="header-bollen"></span>
      </span>
      ${maakSubpaginaMenuHtml('../')}
      <div class="header-inner">
        <h1>${escapeHtml(plek.naam)}</h1>
        <span class="header-accent-streep" aria-hidden="true"></span>
        <p><span class="header-titel-accent">${escapeHtml(plek.gemeente)}</span> · ${escapeHtml(plek.type || 'Speeltuin')}</p>
      </div>
    </header>
  </div>

  <main class="container subpagina-container">
    <article class="restaurant-detail-kaart">
      ${broodkruimel.html}

      <div class="restaurant-detail-grid">
        <div class="detail-hoofd-kolom">
          ${mediaHtml}

          <div class="detail-titel-balk">
            <h2>Over ${escapeHtml(plek.naam)}</h2>
            <div class="detail-badges-rij">
              <span class="badge-speel speel-${escapeHtml(plek.categorie || 'buiten')}">${escapeHtml(plek.type || 'Speeltuin')}</span>
              <a href="../gemeente/${gemeenteSlug}.html" class="badge-speel badge-link-geen-lijn">Meer in ${escapeHtml(plek.gemeente)}</a>
              <a class="badge-reviews" href="${mapsUrl}" target="_blank" rel="noopener noreferrer">${sterSvg}Google-beoordelingen ↗</a>
            </div>
          </div>

          <p class="detail-beschrijving">${escapeHtml(plek.info)}</p>

          <h3 class="detail-subtitel">Kindvriendelijke voorzieningen</h3>
          <div class="detail-voorzieningen-grid">
            <div class="detail-voorz-tegel voorz-menu ${plek.kindermenu === true ? 'aanwezig' : (plek.kindermenu === false ? 'niet-aanwezig' : '')}">
              <span class="detail-voorz-icoon">${bestekSvg}</span>
              <div class="detail-voorz-tekst">
                <strong>Kindermenu</strong>
                <span>${plek.kindermenu === true ? 'Aanwezig' : (plek.kindermenu === false ? 'Niet aanwezig' : 'Onbekend')}</span>
              </div>
            </div>

            <div class="detail-voorz-tegel voorz-stoel ${plek.kinderstoelen === true ? 'aanwezig' : (plek.kinderstoelen === false ? 'niet-aanwezig' : '')}">
              <span class="detail-voorz-icoon">${stoelSvg}</span>
              <div class="detail-voorz-tekst">
                <strong>Kinderstoelen</strong>
                <span>${plek.kinderstoelen === true ? 'Aanwezig' : (plek.kinderstoelen === false ? 'Niet aanwezig' : 'Onbekend')}</span>
              </div>
            </div>

            <div class="detail-voorz-tegel voorz-luier ${plek.verschoontafel === true ? 'aanwezig' : (plek.verschoontafel === false ? 'niet-aanwezig' : '')}">
              <span class="detail-voorz-icoon">${babySvg}</span>
              <div class="detail-voorz-tekst">
                <strong>Verschoontafel</strong>
                <span>${plek.verschoontafel === true ? 'Aanwezig' : (plek.verschoontafel === false ? 'Niet aanwezig' : 'Onbekend')}</span>
              </div>
            </div>
          </div>
        </div>

        <aside class="detail-zijbalk">
          <div class="zijbalk-blok">
            <div class="zijbalk-status-rij">
              <span id="liveOpenStatus"></span>
            </div>

            <div class="zijbalk-adres-blok">
              <p class="zijbalk-adres">${pinSvg}<span>${escapeHtml(plek.adres || plek.gemeente)}</span></p>
              <button type="button" id="kopieerAdresKnop" class="kopieer-adres-knop" title="Kopieer adres voor Waze of gps">
                ${kopieerSvg}<span>Kopieer</span>
              </button>
            </div>

            ${formatteerOpeningsurenHtml(plek.openingsuren, plek.status)}
          </div>

          <div class="vorkjes-kaartje-warm">
            <div class="vorkjes-kaartje-header">
              <h3>Beoordeling van ouders</h3>
              <span id="titelVorkBadge" class="vorkjes-score-groot${plek.vorkjesAantal > 0 ? '' : ' verborgen'}">
                ${vorkSvg} ${Number(plek.vorkjesGemiddelde).toFixed(1).replace('.', ',')} / 5 (${plek.vorkjesAantal})
              </span>
            </div>
            <div id="vorkjesRij" class="vorkjes-rij"></div>
            <span id="vorkjesTekst" class="vorkjes-tekst">Ben je hier geweest? Geef vorkjes</span>
          </div>

                    <div class="zijbalk-acties">
            <a class="actie-knop primair" href="${mapsUrl}" target="_blank" rel="noopener noreferrer"><span>Open in Google Maps &amp; route ↗</span></a>
            <div class="zijbalk-sub-knoppen">
              ${plek.telefoon ? `<a class="actie-knop" href="tel:${escapeHtml(plek.telefoon.replace(/\s+/g, ''))}">${telSvg}<span>${escapeHtml(plek.telefoon)}</span></a>` : `<span class="actie-knop uitgeschakeld">${telSvg}<span>Geen telefoon</span></span>`}
              ${websiteUrl ? `<a class="actie-knop" href="${websiteUrl}" target="_blank" rel="noopener noreferrer">${webSvg}<span>Website ↗</span></a>` : `<span class="actie-knop uitgeschakeld">${webSvg}<span>Geen website</span></span>`}
            </div>
            <a class="actie-knop zijbalk-kaart-link" href="../index.html#${slug}">Bekijk op de kaart</a>
            <button type="button" id="deelPlekjeKnop" class="actie-knop deel-knop">${deelSvg}<span>Deel dit plekje</span></button>
            <a href="../index.html?wijzig=${encodeURIComponent(slug)}" class="zijbalk-fout-knop">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>
              <span>Foutje melden of wijziging doorgeven</span>
            </a>
          </div>
        </aside>
      </div>
    </article>

    ${(() => {
      const overige = (allePlekken || []).filter(p => (p.slug || maakRestaurantSlug(p)) !== slug);
      const zelfdeGemeente = overige.filter(p => (p.gemeente || '').trim().toLowerCase() === (plek.gemeente || '').trim().toLowerCase());
      const buitenGemeente = overige
        .filter(p => (p.gemeente || '').trim().toLowerCase() !== (plek.gemeente || '').trim().toLowerCase())
        .map(p => ({
          ...p,
          afstandKm: berekenAfstandKm(plek.lat, plek.lng, p.lat, p.lng) * 1.25
        }))
        .sort((a, b) => a.afstandKm - b.afstandKm);

      const aanbevolen = zelfdeGemeente.concat(buitenGemeente).slice(0, 3);
      if (aanbevolen.length === 0) return '';

      const heeftBuitenGemeente = aanbevolen.some(p => p.afstandKm !== undefined);
      const sectieTitel = heeftBuitenGemeente
        ? `Nog meer adresjes in de buurt van ${escapeHtml(plek.gemeente)}`
        : `Nog meer adresjes in ${escapeHtml(plek.gemeente)}`;

      const kaarten = aanbevolen.map(ander => {
        const aSlug = ander.slug || maakRestaurantSlug(ander);
        const aCat = String(ander.categorie || 'buiten').toLowerCase();
        const aFallback = `../images/${aCat === 'binnen' || aCat === 'beide' ? aCat : 'buiten'}.jpg`;
        const aFoto = (ander.fotos && ander.fotos[0]) ? ander.fotos[0] : aFallback;
        const kleinVorkSvg = '<svg width="12" height="12" viewBox="0 0 24 24" fill="#e5a93c" aria-hidden="true"><path d="M11 9H9V2H7v7H5V2H3v7c0 2.12 1.66 3.84 3.75 3.97V22h2.5v-9.03C11.34 12.84 13 11.12 13 9V2h-2v7zm5-3v8h2.5v8H21V2c-2.76 0-5 2.24-5 4z"/></svg>';
        const vorkFotoPilHtml = Number(ander.vorkjesAantal) > 0
          ? `<span class="meer-kaart-score-pil">${kleinVorkSvg} ${Number(ander.vorkjesGemiddelde).toFixed(1).replace('.', ',')}</span>`
          : '';
        const afstandLabel = ander.afstandKm !== undefined
          ? `<span class="meer-kaart-locatie">${escapeHtml(ander.gemeente)} · ~${ander.afstandKm.toFixed(1).replace('.', ',')} km</span>`
          : `<span class="meer-kaart-locatie">${escapeHtml(ander.gemeente)}</span>`;

        return `<a href="${aSlug}.html" class="meer-kaart">
          <div class="meer-kaart-media">
            <img src="${escapeHtml(aFoto)}" alt="${escapeHtml(ander.naam)}" class="meer-kaart-foto" loading="lazy" onerror="this.src='${aFallback}';">
            ${vorkFotoPilHtml}
          </div>
          <div class="meer-kaart-body">
            <div class="meer-kaart-meta">
              <span class="speel-pill speel-${escapeHtml(ander.categorie || 'buiten')}">${escapeHtml(ander.type || 'Speeltuin')}</span>
              ${afstandLabel}
            </div>
            <h3>${escapeHtml(ander.naam)}</h3>
            <p>${escapeHtml(ander.info || '')}</p>
          </div>
        </a>`;
      }).join('\n        ');

      return `<section class="meer-in-gemeente-sectie" aria-label="${sectieTitel}">
      <div class="meer-in-gemeente-header">
        <h2>${sectieTitel}</h2>
        <a href="../index.html?q=${encodeURIComponent(plek.gemeente)}" class="meer-in-gemeente-link">Bekijk deze regio op de kaart →</a>
      </div>
      <div class="meer-in-gemeente-grid">
        ${kaarten}
      </div>
    </section>`;
    })()}
  </main>

  <footer class="container subpagina-footer">
    <div class="subpagina-footer-inner">
            <p class="subpagina-footer-links">
        <a href="../index.html">Interactieve kaart</a> ·
        <a href="../gemeenten.html">Alle gemeenten (A–Z)</a> ·
        <a href="../over-ons.html">Over ons</a> ·
        <a href="../index.html?suggestie=1">Adresje doorgeven</a>
      </p>
      <p class="subpagina-footer-copy">&copy; 2026 Kindvriendelijke Restaurants België — Alle rechten voorbehouden</p>
    </div>
  </footer>

    <div id="fotoLightbox" class="foto-lightbox" role="dialog" aria-modal="true" aria-label="Vergrote foto">
    <button type="button" class="lightbox-sluiten" id="lightboxSluitKnop" aria-label="Sluiten">&times;</button>
    <span class="lightbox-teller" id="lightboxTeller"></span>
    <button type="button" class="lightbox-pijl vorige" id="lightboxVorige" aria-label="Vorige foto">&#8249;</button>
    <div class="lightbox-slider" id="lightboxSlider"></div>
    <button type="button" class="lightbox-pijl volgende" id="lightboxVolgende" aria-label="Volgende foto">&#8250;</button>
    </div>

  <script>
    (function() {
      var plek = ${JSON.stringify(paginaData).replace(/</g, '\\u003c')};

      // 0. Fotocarrousel & fototeller op restaurantpagina
      var pSlider = document.getElementById('paginaFotoSlider');
      var pVorige = document.getElementById('paginaVorigeFoto');
      var pVolgende = document.getElementById('paginaVolgendeFoto');
      var pDots = document.getElementById('paginaFotoDots');
      var pTeller = document.getElementById('paginaFotoTeller');
      if (pSlider && pVorige && pVolgende && pDots) {
        var totaalFotos = pSlider.children.length || 1;
        function bladerPaginaFoto(richting) {
          var breedte = pSlider.clientWidth || 1;
          var huidig = Math.round(pSlider.scrollLeft / breedte);
          var nieuw = (huidig + richting + totaalFotos) % totaalFotos;
          pSlider.scrollTo({ left: nieuw * breedte, behavior: 'smooth' });
        }
        pVorige.addEventListener('click', function() { bladerPaginaFoto(-1); });
        pVolgende.addEventListener('click', function() { bladerPaginaFoto(1); });
        pSlider.addEventListener('scroll', function() {
          var breedte = pSlider.clientWidth || 1;
          var actiefIdx = Math.round(pSlider.scrollLeft / breedte);
          pDots.querySelectorAll('.foto-dot').forEach(function(d, i) {
            d.classList.toggle('actief', i === actiefIdx);
          });
          if (pTeller) {
            pTeller.textContent = (actiefIdx + 1) + ' / ' + totaalFotos + " foto's";
          }
        }, { passive: true });
      }

      // 1. Adres kopiëren
      var kopieerKnop = document.getElementById('kopieerAdresKnop');
      if (kopieerKnop && navigator.clipboard) {
        var origHtml = kopieerKnop.innerHTML;
        kopieerKnop.addEventListener('click', function() {
          navigator.clipboard.writeText(plek.adres).then(function() {
            kopieerKnop.innerHTML = '✓ Gekopieerd';
            kopieerKnop.classList.add('gekopieerd');
            setTimeout(function() {
              kopieerKnop.innerHTML = origHtml;
              kopieerKnop.classList.remove('gekopieerd');
            }, 2000);
          });
        });
      }

      // 2. Deel-knop
      var deelKnop = document.getElementById('deelPlekjeKnop');
      if (deelKnop) {
        var origDeelHtml = deelKnop.innerHTML;
        deelKnop.addEventListener('click', function() {
          var tekst = 'Kijk eens naar ' + plek.naam + ' in ' + plek.gemeente + ' (' + plek.type + '):';
          if (navigator.share) {
            navigator.share({ title: plek.naam + ' - Kindvriendelijk Uit Eten', text: tekst, url: plek.paginaUrl }).catch(function() {});
          } else if (navigator.clipboard) {
            navigator.clipboard.writeText(plek.paginaUrl).then(function() {
              deelKnop.innerHTML = '✓ Link gekopieerd naar klembord!';
              setTimeout(function() { deelKnop.innerHTML = origDeelHtml; }, 2500);
            });
          }
        });
      }

      // 3. Markeer vandaag in tabel + live Nu open / Gesloten status
      var dagenVol = ['zondag', 'maandag', 'dinsdag', 'woensdag', 'donderdag', 'vrijdag', 'zaterdag'];
      var vandaagNaam = dagenVol[new Date().getDay()];
      var vandaagRij = document.querySelector('.uren-tabel tr[data-dag="' + vandaagNaam + '"]');
      if (vandaagRij) {
        vandaagRij.classList.add('vandaag');
      }

      function toonLiveOpenStatus() {
        var statusEl = document.getElementById('liveOpenStatus');
        if (!statusEl || !plek.openingsuren) return;

        var nu = new Date();
        var dagIdx = nu.getDay();
        var gisterenIdx = (dagIdx + 6) % 7;
        var nuMin = nu.getHours() * 60 + nu.getMinutes();

        var dagMap = {
          sun: 0, sunday: 0, zo: 0, zon: 0, zondag: 0,
          mon: 1, monday: 1, ma: 1, maandag: 1,
          tue: 2, tues: 2, tuesday: 2, di: 2, dinsdag: 2,
          wed: 3, wednesday: 3, wo: 3, woe: 3, woensdag: 3,
          thu: 4, thur: 4, thurs: 4, thursday: 4, do: 4, donderdag: 4,
          fri: 5, friday: 5, vr: 5, vrij: 5, vrijdag: 5,
          sat: 6, saturday: 6, za: 6, zat: 6, zaterdag: 6
        };

        var ruw = Array.isArray(plek.openingsuren)
          ? plek.openingsuren.join('\\n')
          : String(plek.openingsuren)
              .replace(/^\\s*\\[|\\]\\s*$/g, '')
              .replace(/"\\s*,\\s*"/g, '\\n')
              .replace(/"/g, '')
              .trim();
        var regels = ruw
          .replace(/\\s*(\\|\\||;|\\n|\\r)\\s*/g, '\\n')
          .replace(/,?\\s*\\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun|maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag|ma|di|wo|woe|do|vr|vrij|za|zat|zo|zon)(?=\\s*:|\\s+\\d|\\s+closed|\\s+gesloten|\\s+open)/gi, '\\n$1')
          .split('\\n');
        var urenPerDag = {};

        regels.forEach(function(r) {
          var tekst = r.replace(/^[,;\\s-]+/, '').trim();
          var m = tekst.match(/^([a-zA-Z]+)\\s*:?\\s*(.*)$/);
          if (m && dagMap[m[1].toLowerCase()] !== undefined) {
            urenPerDag[dagMap[m[1].toLowerCase()]] = m[2].trim();
          }
        });

        if (Object.keys(urenPerDag).length === 0) return;

        function naarMin(u, m, ap) {
          var uur = parseInt(u, 10);
          var min = parseInt(m || '0', 10);
          if (ap) {
            var d = ap.toUpperCase();
            if (d === 'PM' && uur < 12) uur += 12;
            if (d === 'AM' && uur === 12) uur = 0;
          }
          return uur * 60 + min;
        }

        function checkDag(idx, tijdMin) {
          var txt = (urenPerDag[idx] || '').toLowerCase();
          if (!txt || txt.includes('closed') || txt.includes('gesloten')) return false;
          if (txt.includes('24 hours') || txt.includes('24 uur')) {
            return tijdMin >= 0 && tijdMin < 24 * 60;
          }

                    var re = /(\\d{1,2})(?::(\\d{2}))?\\s*(AM|PM)?\\s*(?:-|–|—|tot|to)\\s*(\\d{1,2})(?::(\\d{2}))?\\s*(AM|PM)?/gi;
          var match;
          while ((match = re.exec(txt)) !== null) {
            var eindAp = match[6];
            var startAp = match[3] || eindAp;
            var s = naarMin(match[1], match[2], startAp);
            var e = naarMin(match[4], match[5], eindAp);
            if (e <= s) e += 24 * 60;
            if (tijdMin >= s && tijdMin < e) return true;
          }
          return false;
        }

        var isOpen = checkDag(dagIdx, nuMin) || checkDag(gisterenIdx, nuMin + 24 * 60);
        var stip = '<span class="status-stip ' + (isOpen ? 'open' : 'gesloten') + '"></span>';
        statusEl.className = 'status-badge ' + (isOpen ? 'open' : 'gesloten');
        statusEl.innerHTML = stip + (isOpen ? 'Nu open' : 'Gesloten');
      }
      toonLiveOpenStatus();

      // 4. Interactieve vorkjes-stemfunctie
      var vorkSvgGroot = '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M11 9H9V2H7v7H5V2H3v7c0 2.12 1.66 3.84 3.75 3.97V22h2.5v-9.03C11.34 12.84 13 11.12 13 9V2h-2v7zm5-3v8h2.5v8H21V2c-2.76 0-5 2.24-5 4z"/></svg>';
      var vorkSvgKlein = '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M11 9H9V2H7v7H5V2H3v7c0 2.12 1.66 3.84 3.75 3.97V22h2.5v-9.03C11.34 12.84 13 11.12 13 9V2h-2v7zm5-3v8h2.5v8H21V2c-2.76 0-5 2.24-5 4z"/></svg>';

      var stemSleutel = (plek.paginaUrl.split('/').pop() || '').replace(/\.html$/, '') || plek.naam;

      function haalStemmerId() {
        try {
          var id = localStorage.getItem('mijnStemmerId');
          if (!id) {
            id = 's_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
            localStorage.setItem('mijnStemmerId', id);
          }
          return id;
        } catch (e) { return 's_tijdelijk'; }
      }

      function haalEigenStem() {
        try {
          var map = JSON.parse(localStorage.getItem('mijnVorkStemmen') || '{}');
          if (map[stemSleutel] !== undefined) return map[stemSleutel];
          return map[plek.naam] || 0;
        } catch (e) { return 0; }
      }

      function slaEigenStemOp(score) {
        try {
          var map = JSON.parse(localStorage.getItem('mijnVorkStemmen') || '{}');
          if (score > 0) {
            map[stemSleutel] = score;
          } else {
            delete map[stemSleutel];
            delete map[plek.naam];
          }
          localStorage.setItem('mijnVorkStemmen', JSON.stringify(map));
        } catch (e) {}
      }

      var eigenStem = haalEigenStem();
      var vorkRij = document.getElementById('vorkjesRij');
      var vorkTekst = document.getElementById('vorkjesTekst');
      var titelBadge = document.getElementById('titelVorkBadge');
      var knoppen = [];

      var wisBtn = document.createElement('button');
      wisBtn.type = 'button';
      wisBtn.className = 'vork-wis-knop';
      wisBtn.textContent = 'Score wissen';

      function updateTekst(hover) {
        wisBtn.classList.toggle('verborgen', eigenStem === 0);
        if (hover) {
          var labels = ['', '1 vorkje (Matig)', '2 vorkjes (Oké)', '3 vorkjes (Goed)', '4 vorkjes (Heel goed)', '5 vorkjes (Topplek!)'];
          vorkTekst.textContent = labels[hover];
        } else if (eigenStem > 0) {
          vorkTekst.textContent = 'Jouw score: ' + eigenStem + '/5 (klik om te wijzigen)';
        } else {
          vorkTekst.textContent = 'Ben je hier geweest? Geef vorkjes';
        }
      }

      function stuurScore(nieuweScore) {
        var vorige = eigenStem;
        if (vorkTekst) {
          vorkTekst.textContent = nieuweScore === 0 ? 'Score wissen...' : 'Stem opslaan...';
        }

        fetch(plek.sheetUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({
            restaurant: plek.naam,
            restaurantSlug: stemSleutel,
            stemmerId: haalStemmerId(),
            vorkjes: nieuweScore,
            oudeVorkjes: vorige
          })
        })
          .then(function(res) {
            if (!res.ok) throw new Error('HTTP ' + res.status);
            return res.json();
          })
          .then(function(antwoord) {
            if (!antwoord || antwoord.ok === false) {
              throw new Error('Server weigerde stem');
            }

            plek.vorkjesAantal = Number(antwoord.aantal) || 0;
            plek.vorkjesGemiddelde = Number(antwoord.gemiddelde) || 0;
            eigenStem = nieuweScore;
            slaEigenStemOp(nieuweScore);

            knoppen.forEach(function(k, idx) {
              k.classList.remove('hover-actief');
              k.classList.toggle('gevuld', idx < nieuweScore);
            });
            updateTekst(0);

            if (titelBadge) {
              if (plek.vorkjesAantal > 0) {
                titelBadge.classList.remove('verborgen');
                titelBadge.innerHTML = vorkSvgKlein + ' ' + plek.vorkjesGemiddelde.toFixed(1).replace('.', ',') + ' / 5 (' + plek.vorkjesAantal + ')';
              } else {
                titelBadge.classList.add('verborgen');
              }
            }
          })
          .catch(function() {
            if (vorkTekst) {
              vorkTekst.textContent = 'Kon je wijziging niet opslaan. Probeer straks opnieuw.';
            }
          });
      }

      if (vorkRij && vorkTekst) {
        for (var v = 1; v <= 5; v++) {
          (function(waarde) {
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'vork-knop' + (waarde <= eigenStem ? ' gevuld' : '');
            btn.innerHTML = vorkSvgGroot;
            btn.setAttribute('aria-label', waarde + ' van 5 vorkjes');

            btn.addEventListener('mouseenter', function() {
              knoppen.forEach(function(k, idx) { k.classList.toggle('hover-actief', idx < waarde); });
              updateTekst(waarde);
            });
            btn.addEventListener('mouseleave', function() {
              knoppen.forEach(function(k) { k.classList.remove('hover-actief'); });
              updateTekst(0);
            });
            btn.addEventListener('click', function() {
              if (eigenStem === waarde) return;
              stuurScore(waarde);
            });

            knoppen.push(btn);
            vorkRij.appendChild(btn);
          })(v);
        }

        wisBtn.addEventListener('click', function() {
          if (eigenStem === 0) return;
          stuurScore(0);
        });
        vorkTekst.parentNode.appendChild(wisBtn);

        updateTekst(0);
      }

      // 5. Lightbox voor vergrote foto's
      var lbBox = document.getElementById('fotoLightbox');
      var lbSlider = document.getElementById('lightboxSlider');
      var lbTeller = document.getElementById('lightboxTeller');
      var lbVorige = document.getElementById('lightboxVorige');
      var lbVolgende = document.getElementById('lightboxVolgende');
      var lbSluit = document.getElementById('lightboxSluitKnop');

      function openPaginaLightbox(startIdx) {
        if (!lbBox || !lbSlider || !plek.fotos || plek.fotos.length === 0) return;
        lbSlider.innerHTML = '';
        plek.fotos.forEach(function(url, idx) {
          var slide = document.createElement('div');
          slide.className = 'lightbox-slide';
          var img = document.createElement('img');
          img.src = url;
          img.alt = 'Foto ' + (idx + 1) + ' van ' + plek.naam;
          slide.appendChild(img);
          lbSlider.appendChild(slide);
        });
        var meerdere = plek.fotos.length > 1;
        if (lbTeller) {
          lbTeller.style.display = meerdere ? 'inline-block' : 'none';
          lbTeller.textContent = (startIdx + 1) + ' / ' + plek.fotos.length;
        }
        if (lbVorige) lbVorige.style.display = meerdere ? 'flex' : 'none';
        if (lbVolgende) lbVolgende.style.display = meerdere ? 'flex' : 'none';

        lbBox.classList.add('open');
        document.body.style.overflow = 'hidden';
        setTimeout(function() {
          var breedte = lbSlider.clientWidth || 1;
          lbSlider.scrollTo({ left: startIdx * breedte, behavior: 'auto' });
        }, 10);
        if (lbSluit) lbSluit.focus();
      }

      function bladerPaginaLightbox(richting) {
        if (!lbSlider || !plek.fotos || plek.fotos.length <= 1) return;
        var breedte = lbSlider.clientWidth || 1;
        var huidig = Math.round(lbSlider.scrollLeft / breedte);
        var nieuw = (huidig + richting + plek.fotos.length) % plek.fotos.length;
        lbSlider.scrollTo({ left: nieuw * breedte, behavior: 'smooth' });
      }

      function sluitPaginaLightbox() {
        if (!lbBox || !lbBox.classList.contains('open')) return;
        lbBox.classList.remove('open');
        document.body.style.overflow = '';
      }

      if (pSlider && plek.fotos && plek.fotos.length > 0) {
        pSlider.querySelectorAll('.kaart-slide-img').forEach(function(img, idx) {
          img.addEventListener('click', function() { openPaginaLightbox(idx); });
        });
      }
      if (lbSluit) lbSluit.addEventListener('click', sluitPaginaLightbox);
      if (lbVorige) lbVorige.addEventListener('click', function() { bladerPaginaLightbox(-1); });
      if (lbVolgende) lbVolgende.addEventListener('click', function() { bladerPaginaLightbox(1); });
      if (lbBox) {
        lbBox.addEventListener('click', function(e) {
          if (e.target === lbBox || e.target.classList.contains('lightbox-slide')) {
            sluitPaginaLightbox();
          }
        });
      }
      if (lbSlider) {
        lbSlider.addEventListener('scroll', function() {
          if (!lbTeller || !plek.fotos || plek.fotos.length <= 1) return;
          var breedte = lbSlider.clientWidth || 1;
          var actiefIdx = Math.round(lbSlider.scrollLeft / breedte);
          lbTeller.textContent = (actiefIdx + 1) + ' / ' + plek.fotos.length;
        }, { passive: true });
      }
      document.addEventListener('keydown', function(e) {
        if (!lbBox || !lbBox.classList.contains('open')) return;
        if (e.key === 'Escape') sluitPaginaLightbox();
        if (e.key === 'ArrowRight') bladerPaginaLightbox(1);
        if (e.key === 'ArrowLeft') bladerPaginaLightbox(-1);
      });

      function sluitSubpaginaDrawer() {
        var dropdown = document.querySelector('.header-dropdown');
        if (!dropdown) return;
        var lijst = dropdown.querySelector('.header-dropdown-lijst');
        var backdrop = dropdown.querySelector('.mobiel-menu-backdrop');
        var knop = dropdown.querySelector('.header-menu-knop');
        if (lijst) lijst.classList.remove('open');
        if (backdrop) backdrop.classList.remove('open');
        if (knop) {
          knop.classList.remove('open');
          knop.setAttribute('aria-expanded', 'false');
        }
        if (!document.querySelector('.foto-lightbox.open')) {
          document.body.style.overflow = '';
        }
      }

      document.addEventListener('click', function(e) {
        var dropdown = document.querySelector('.header-dropdown');
        if (dropdown && !dropdown.contains(e.target)) {
          sluitSubpaginaDrawer();
        }
      });

      document.addEventListener('keydown', function(e) {
        if (e.key === 'Escape') {
          sluitSubpaginaDrawer();
        }
      });
    })();
  </script>
</body>
</html>`;
}

function genereerGemeentePagina(gemeente, plekken) {
  const slug = maakSlug(gemeente);
  const paginaUrl = `${SITE_URL}/gemeente/${slug}.html`;
  const pinSvg = '<svg class="tekst-pin-icoon" width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 0 1 0-5 2.5 2.5 0 0 1 0 5z"/></svg>';

  const broodkruimel = maakBroodkruimel([
    { naam: 'Home', url: '../index.html', volledigeUrl: `${SITE_URL}/` },
    { naam: 'Gemeenten', url: '../gemeenten.html', volledigeUrl: `${SITE_URL}/gemeenten.html` },
    { naam: gemeente }
  ]);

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

  const aantalBuiten = plekken.filter(p => p.categorie === 'buiten' || p.categorie === 'beide').length;
  const aantalBinnen = plekken.filter(p => p.categorie === 'binnen' || p.categorie === 'beide').length;
  const aantalKindermenu = plekken.filter(p => p.kindermenu === true).length;
  const aantalVerschoon = plekken.filter(p => p.verschoontafel === true).length;

  const kenmerkenDelen = [];
  if (aantalBuiten > 0) kenmerkenDelen.push(`${aantalBuiten} met buitenspeeltuin`);
  if (aantalBinnen > 0) kenmerkenDelen.push(`${aantalBinnen} met binnenspeeltuin`);
  if (aantalKindermenu > 0) kenmerkenDelen.push(`${aantalKindermenu} met kindermenu`);
  if (aantalVerschoon > 0) kenmerkenDelen.push(`${aantalVerschoon} met verschoontafel`);

  const gemeenteIntroTekst = `Op zoek naar een kindvriendelijk adresje om uit eten te gaan in ${escapeHtml(gemeente)}? In ons overzicht vind je ${aantalTekst}${kenmerkenDelen.length > 0 ? `, waaronder ${kenmerkenDelen.join(', ')}` : ''}. Klik op een zaak voor foto's, actuele openingsuren en de ligging op de kaart.`;

  const kaartjesHtml = plekken.map(p => {
    const rSlug = p.slug || maakRestaurantSlug(p);
    const cat = String(p.categorie || 'buiten').toLowerCase();
    const standaardFoto = `../images/${cat === 'binnen' || cat === 'beide' ? cat : 'buiten'}.jpg`;
    const isPlaceholder = !p.fotos || p.fotos.length === 0;
    const toonFotos = isPlaceholder ? [standaardFoto] : p.fotos;

    const cameraSvg = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path><circle cx="12" cy="13" r="4"></circle></svg>';

    const mediaHtml = `
      <div class="gemeente-media-box">
        <div class="kaart-foto-slider">
          ${toonFotos.map((fotoUrl, i) => `<div class="kaart-slide-item"><img src="${escapeHtml(fotoUrl)}" alt="${isPlaceholder ? `Illustratie ${escapeHtml(p.type || 'Speeltuin')}` : `Foto ${i + 1} van ${escapeHtml(p.naam)}`}" class="kaart-slide-img" loading="lazy" onerror="if(this.src.indexOf('${standaardFoto.replace('..', '')}')===-1){this.src='${standaardFoto}';}else{this.parentElement.remove();}"></div>`).join('')}
        </div>
        ${isPlaceholder ? `
        <a href="../index.html?wijzig=${encodeURIComponent(rSlug)}" class="foto-illustratie-pil" style="text-decoration:none;" title="Heb jij een echte foto van ${escapeHtml(p.naam)}? Klik om door te sturen">
          ${cameraSvg}
          <span class="pil-tekst-standaard">Illustratie</span>
          <span class="pil-tekst-hover">Foto insturen?</span>
        </a>` : ''}
        ${toonFotos.length > 1 ? `
        <div class="foto-dots">
          ${toonFotos.map((_, i) => `<span class="foto-dot${i === 0 ? ' actief' : ''}"></span>`).join('')}
        </div>
        <button type="button" class="foto-pijl vorige" aria-label="Vorige foto">&#8249;</button>
        <button type="button" class="foto-pijl volgende" aria-label="Volgende foto">&#8250;</button>
        ` : ''}
      </div>`;

    const kleinVorkSvg = '<svg width="12" height="12" viewBox="0 0 24 24" fill="#e5a93c" aria-hidden="true"><path d="M11 9H9V2H7v7H5V2H3v7c0 2.12 1.66 3.84 3.75 3.97V22h2.5v-9.03C11.34 12.84 13 11.12 13 9V2h-2v7zm5-3v8h2.5v8H21V2c-2.76 0-5 2.24-5 4z"/></svg>';
    const vorkBadgeHtml = Number(p.vorkjesAantal) > 0
      ? `<span class="vorkjes-lijst-badge">${kleinVorkSvg} ${Number(p.vorkjesGemiddelde).toFixed(1).replace('.', ',')} (${Number(p.vorkjesAantal)})</span>`
      : '';

    return `
      <div class="restaurant-kaart met-foto" style="margin-bottom:12px; cursor:pointer;" onclick="if(!event.target.closest('a,button')){window.location.href='../restaurant/${rSlug}.html';}">
        ${mediaHtml}
        <div class="kaart-inhoud">
          <div class="kaart-titel-rij">
            <h3 style="display:flex; flex-wrap:wrap; align-items:center; gap:6px 8px;">
              <a href="../restaurant/${rSlug}.html" style="color:#2b7a78; text-decoration:none;">${escapeHtml(p.naam)}</a>
              ${vorkBadgeHtml}
            </h3>
            <span class="speel-pill speel-${escapeHtml(p.categorie || 'buiten')}">${escapeHtml(p.type)}</span>
          </div>
          <p class="kaart-adres">${pinSvg}<span>${escapeHtml(p.adres || p.gemeente)}</span></p>
          <p>${escapeHtml(p.info)}</p>
          <a href="../restaurant/${rSlug}.html" class="lijst-meer-knop" style="text-decoration:none;">Bekijk alle details &amp; openingsuren →</a>
        </div>
      </div>`;
  }).join('\n');

  return `<!DOCTYPE html>
<html lang="nl-BE">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Kindvriendelijke Restaurants in ${escapeHtml(gemeente)} | Restaurants met Speeltuin</title>
  <meta name="description" content="${escapeHtml(metaBeschrijving)}">
  <meta name="robots" content="index, follow">
  <link rel="canonical" href="${paginaUrl}">
  <link rel="icon" type="image/svg+xml" href="../favicon.svg?v=3">
  <link rel="apple-touch-icon" sizes="180x180" href="../apple-touch-icon.png">
  <meta property="og:type" content="website">
  <meta property="og:title" content="Kindvriendelijke Restaurants in ${escapeHtml(gemeente)} | Restaurants met Speeltuin">
  <meta property="og:description" content="${escapeHtml(metaBeschrijving)}">
  <meta property="og:url" content="${paginaUrl}">
  <meta property="og:image" content="${SITE_URL}/og-image.jpg">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Nunito:wght@700;800&display=swap">
  <link rel="stylesheet" href="../layout.css?v=2">
  <script defer src="https://cloud.umami.is/script.js" data-website-id="df4acbd6-4e85-40fd-96d8-1c6dec4dfb82"></script>
  ${broodkruimel.schemaScript}
</head>
<body>
    <div class="header-wrapper">
    <header class="site-header site-header--compact">
      <span class="header-decoratie" aria-hidden="true">
        <span class="header-bollen"></span>
      </span>
      ${maakSubpaginaMenuHtml('../')}
      <div class="header-inner">
        <h1>Kindvriendelijke Restaurants in <span class="header-titel-accent">${escapeHtml(gemeente)}</span></h1>
        <span class="header-accent-streep" aria-hidden="true"></span>
        <p>${plekken.length} adresje(s) met binnen- of buitenspeeltuin gevonden in ${escapeHtml(gemeente)}.</p>
      </div>
    </header>
  </div>

  <main class="container subpagina-container subpagina-container--medium">
    <section class="zoek-paneel">
      ${broodkruimel.html}
      <p style="margin: 0 0 14px; font-size: 14.5px; line-height: 1.6; color: #4a5751;">${gemeenteIntroTekst}</p>
      <div class="gemeente-kaart-balk">
        <span>Liever de ligging van deze adresjes bekijken?</span>
        <a href="../index.html?q=${encodeURIComponent(gemeente)}" class="gemeente-kaart-knop">Open ${escapeHtml(gemeente)} op de kaart →</a>
      </div>
      ${kaartjesHtml}
    </section>
  </main>

  <footer class="container subpagina-footer subpagina-footer--medium">
    <div class="subpagina-footer-inner">
      <p class="subpagina-footer-links">
        <a href="../index.html">Interactieve kaart</a> ·
        <a href="../gemeenten.html">Alle gemeenten (A–Z)</a> ·
        <a href="../over-ons.html">Over ons</a> ·
        <a href="../index.html?suggestie=1">Adresje doorgeven</a>
      </p>
      <p class="subpagina-footer-copy">&copy; 2026 Kindvriendelijke Restaurants België — Alle rechten voorbehouden</p>
    </div>
  </footer>
  <script>
    document.querySelectorAll('.gemeente-media-box').forEach(function(box) {
      var slider = box.querySelector('.kaart-foto-slider');
      var vorige = box.querySelector('.foto-pijl.vorige');
      var volgende = box.querySelector('.foto-pijl.volgende');
      var dots = box.querySelectorAll('.foto-dot');
      if (!slider || !vorige || !volgende) return;

      function blader(richting) {
        var breedte = slider.clientWidth || 1;
        var huidig = Math.round(slider.scrollLeft / breedte);
        var totaal = slider.children.length || 1;
        var nieuw = (huidig + richting + totaal) % totaal;
        slider.scrollTo({ left: nieuw * breedte, behavior: 'smooth' });
      }

      vorige.addEventListener('click', function() { blader(-1); });
      volgende.addEventListener('click', function() { blader(1); });
      slider.addEventListener('scroll', function() {
        var breedte = slider.clientWidth || 1;
        var actiefIdx = Math.round(slider.scrollLeft / breedte);
        dots.forEach(function(d, i) {
          d.classList.toggle('actief', i === actiefIdx);
        });
      }, { passive: true });
    });

      function sluitSubpaginaDrawer() {
        var dropdown = document.querySelector('.header-dropdown');
        if (!dropdown) return;
        var lijst = dropdown.querySelector('.header-dropdown-lijst');
        var backdrop = dropdown.querySelector('.mobiel-menu-backdrop');
        var knop = dropdown.querySelector('.header-menu-knop');
        if (lijst) lijst.classList.remove('open');
        if (backdrop) backdrop.classList.remove('open');
        if (knop) {
          knop.classList.remove('open');
          knop.setAttribute('aria-expanded', 'false');
        }
        if (!document.querySelector('.foto-lightbox.open')) {
          document.body.style.overflow = '';
        }
      }

      document.addEventListener('click', function(e) {
        var dropdown = document.querySelector('.header-dropdown');
        if (dropdown && !dropdown.contains(e.target)) {
          sluitSubpaginaDrawer();
        }
      });

      document.addEventListener('keydown', function(e) {
        if (e.key === 'Escape') {
          sluitSubpaginaDrawer();
        }
      });
  </script>
</body>
</html>`;
}

async function controleerLinks(adresjes) {
  console.log('\nControleren van website- en foto-links...');
  const dodeLinks = [];
  const gecontroleerdeUrls = new Map();

  const sluitingsWoorden = [
    'definitief gesloten',
    'permanent gesloten',
    'sluit de deuren',
    'wij stoppen ermee',
    'faillissement',
    'failliet verklaard',
    'over te nemen'
  ];

  async function testUrl(url, isWebsite) {
    // Facebook en Instagram blokkeren geautomatiseerde checks altijd
    if (/^https?:\/\/(www\.|m\.)?(facebook|instagram)\.com/i.test(url)) {
      return null;
    }

    const cacheKey = `${isWebsite ? 'W' : 'F'}_${url}`;
    if (gecontroleerdeUrls.has(cacheKey)) return gecontroleerdeUrls.get(cacheKey);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);

    try {
      let res = await fetch(url, {
        method: isWebsite ? 'GET' : 'HEAD',
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
        }
      });

      if (!isWebsite && (res.status === 405 || res.status === 403)) {
        res = await fetch(url, {
          method: 'GET',
          signal: controller.signal,
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
          }
        });
      }

      // Enkel echte 'niet gevonden' foutcodes melden (geen firewall/bot-codes zoals 403 of 520)
      if (res.status === 404 || res.status === 410) {
        clearTimeout(timeout);
        const fout = `HTTP ${res.status} (pagina bestaat niet meer)`;
        gecontroleerdeUrls.set(cacheKey, fout);
        return fout;
      }

      if (isWebsite && res.ok) {
        const html = (await res.text()).toLowerCase();
        const gevondenTerm = sluitingsWoorden.find(woord => html.includes(woord));
        if (gevondenTerm) {
          clearTimeout(timeout);
          const melding = `Mogelijk gesloten (tekst "${gevondenTerm}" op pagina)`;
          gecontroleerdeUrls.set(cacheKey, melding);
          return melding;
        }
      }

      clearTimeout(timeout);
      gecontroleerdeUrls.set(cacheKey, null);
      return null;
    } catch (err) {
      clearTimeout(timeout);
      gecontroleerdeUrls.set(cacheKey, null);
      return null;
    }
  }

  const taken = [];
  adresjes.forEach(plek => {
    const web = veiligeUrl(plek.website);
    if (web) taken.push({ naam: plek.naam, gemeente: plek.gemeente, type: 'Website', url: web, isWebsite: true });
    (plek.fotos || []).forEach(fotoUrl => {
      taken.push({ naam: plek.naam, gemeente: plek.gemeente, type: 'Foto', url: fotoUrl, isWebsite: false });
    });
  });

  for (let i = 0; i < taken.length; i += 4) {
    const groep = taken.slice(i, i + 4);
    await Promise.all(groep.map(async taak => {
      const fout = await testUrl(taak.url, taak.isWebsite);
      if (fout) {
        dodeLinks.push({ ...taak, fout });
      }
    }));
    await new Promise(r => setTimeout(r, 250));
  }

  if (dodeLinks.length === 0) {
    console.log('✓ Alle website- en foto-links zijn in orde!\n');
  } else {
    console.warn(`\n⚠️  OPGELET: ${dodeLinks.length} onbereikbare link(s) gevonden in je Google Sheet:`);
    dodeLinks.forEach(item => {
      console.warn(`   - [${item.type}] ${item.naam} (${item.gemeente}): ${item.url} -> ${item.fout}`);
    });
    console.warn('');

    const tekst = dodeLinks
      .map(item => `• [${item.type}] ${item.naam} (${item.gemeente}): ${item.url} -> ${item.fout}`)
      .join('\n');

    try {
      const mailRes = await fetch(SHEET_JSON_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          actie: 'stuurLinkMelding',
          secret: BUILD_SECRET,
          subject: `${dodeLinks.length} dode link(s) gevonden op Kindvriendelijk Uit Eten`,
          bericht: `De volgende links in je Google Sheet gaven een foutmelding tijdens het bouwen:\n\n${tekst}`
        })
      });
      const mailData = await mailRes.json();
      if (mailData && mailData.overgeslagen) {
        console.log('ℹ️ E-mailmelding overgeslagen (er is het afgelopen uur al een melding verstuurd).');
      } else if (mailData && mailData.ok) {
        console.log('✓ E-mailmelding verstuurd naar je inbox.');
      } else {
        console.warn('⚠️ Mail versturen via Apps Script mislukt:', mailData);
      }
    } catch (e) {
      console.warn('⚠️ Fout bij versturen van linkchecker-mail:', e.message);
    }
  }
}


async function run() {
  console.log('Ophalen van restaurants uit Google Sheets...');
  const res = await fetch(SHEET_JSON_URL);
  const ruweData = await res.json();
  const adresjes = verwerkData(ruweData);
  console.log(`${adresjes.length} geldige restaurants gevonden.`);

  await controleerLinks(adresjes);

  fs.rmSync('restaurant', { recursive: true, force: true });
  fs.rmSync('gemeente', { recursive: true, force: true });
  fs.mkdirSync('restaurant', { recursive: true });
  fs.mkdirSync('gemeente', { recursive: true });

  const gebruikteSlugs = {};
  adresjes.forEach(plek => {
    const basisSlug = maakRestaurantSlug(plek);
    if (gebruikteSlugs[basisSlug]) {
      gebruikteSlugs[basisSlug] += 1;
      plek.slug = `${basisSlug}-${gebruikteSlugs[basisSlug]}`;
    } else {
      gebruikteSlugs[basisSlug] = 1;
      plek.slug = basisSlug;
    }
  });

  const perGemeente = {};
  const sitemapUrls = [
    { loc: `${SITE_URL}/`, priority: '1.0', changefreq: 'daily' }
  ];

  // 0. Groepeer eerst per gemeente zodat we gerelateerde adresjes kunnen tonen
  adresjes.forEach(plek => {
    const gem = (plek.gemeente || 'Overig').trim();
    if (!perGemeente[gem]) perGemeente[gem] = [];
    perGemeente[gem].push(plek);
  });

  // 1. Bouw pagina per restaurant
  adresjes.forEach(plek => {
    const slug = plek.slug;
    fs.writeFileSync(path.join('restaurant', `${slug}.html`), genereerRestaurantPagina(plek, adresjes), 'utf8');
    sitemapUrls.push({ loc: `${SITE_URL}/restaurant/${slug}.html`, priority: '0.8', changefreq: 'weekly' });
  });

  // 2. Bouw pagina per gemeente
  const gesorteerdeGemeenten = Object.keys(perGemeente).sort((a, b) => a.localeCompare(b, 'nl'));
  gesorteerdeGemeenten.forEach(gem => {
    const gSlug = maakSlug(gem);
    fs.writeFileSync(path.join('gemeente', `${gSlug}.html`), genereerGemeentePagina(gem, perGemeente[gem]), 'utf8');
    sitemapUrls.push({ loc: `${SITE_URL}/gemeente/${gSlug}.html`, priority: '0.7', changefreq: 'weekly' });
  });

  // 3. Werk index.html bij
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
        url: `${SITE_URL}/restaurant/${p.slug}.html`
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

  const gemeentenPerLetter = {};
  gesorteerdeGemeenten.forEach(g => {
    const eersteLetter = g.normalize('NFD').replace(/[\u0300-\u036f]/g, '').charAt(0).toUpperCase();
    const letter = /[A-Z]/.test(eersteLetter) ? eersteLetter : '#';
    if (!gemeentenPerLetter[letter]) gemeentenPerLetter[letter] = [];
    gemeentenPerLetter[letter].push(g);
  });

  const beschikbareLetters = Object.keys(gemeentenPerLetter).sort();

  const letterNavHtml = beschikbareLetters
    .map(letter => `<a href="#letter-${letter}" class="az-letter-knop">${letter}</a>`)
    .join('');

  const letterGroepenHtml = beschikbareLetters.map(letter => {
    const tegels = gemeentenPerLetter[letter].map(g => {
      const zoekNaam = g.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      return `<a href="gemeente/${maakSlug(g)}.html" class="gemeente-tegel" data-naam="${escapeHtml(zoekNaam)}">
        <span>${escapeHtml(g)}</span>
        <span class="gemeente-tegel-aantal">${perGemeente[g].length}</span>
      </a>`;
    }).join('\n          ');

    return `<div class="az-letter-groep" id="letter-${letter}">
        <h2 class="az-letter-kop">${letter}</h2>
        <div class="gemeenten-grid">
          ${tegels}
        </div>
      </div>`;
  }).join('\n      ');

  const overzichtHtml = `<!DOCTYPE html>
<html lang="nl-BE">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Alle gemeenten &amp; kindvriendelijke restaurants (A–Z) | Kindvriendelijke Restaurants</title>
  <meta name="description" content="Bekijk het volledige A-Z overzicht van alle ${gesorteerdeGemeenten.length} Belgische gemeenten met kindvriendelijke restaurants, brasserieën en cafés met speeltuin.">
  <meta name="robots" content="index, follow">
  <link rel="canonical" href="${SITE_URL}/gemeenten.html">
  <link rel="icon" type="image/svg+xml" href="favicon.svg?v=3">
  <link rel="apple-touch-icon" sizes="180x180" href="apple-touch-icon.png">
  <meta property="og:type" content="website">
  <meta property="og:title" content="Alle gemeenten &amp; kindvriendelijke restaurants (A–Z) | Kindvriendelijke Restaurants">
  <meta property="og:description" content="Bekijk het volledige A-Z overzicht van alle ${gesorteerdeGemeenten.length} Belgische gemeenten met kindvriendelijke restaurants, brasserieën en cafés met speeltuin.">
  <meta property="og:url" content="${SITE_URL}/gemeenten.html">
  <meta property="og:image" content="${SITE_URL}/og-image.jpg">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Nunito:wght@700;800&display=swap">
  <link rel="stylesheet" href="layout.css?v=2">
  <script defer src="https://cloud.umami.is/script.js" data-website-id="df4acbd6-4e85-40fd-96d8-1c6dec4dfb82"></script>
  ${overzichtBroodkruimel.schemaScript}
</head>
<body>
  <div class="header-wrapper">
    <header class="site-header site-header--compact">
      <span class="header-decoratie" aria-hidden="true">
        <span class="header-bollen"></span>
      </span>
      ${maakSubpaginaMenuHtml('')}
      <div class="header-inner">
        <h1>Overzicht per gemeente <span class="header-titel-accent">(A–Z)</span></h1>
        <span class="header-accent-streep" aria-hidden="true"></span>
        <p>${gesorteerdeGemeenten.length} gemeenten en ${adresjes.length} kindvriendelijke adresjes in heel België.</p>
      </div>
    </header>
  </div>
  <main class="container subpagina-container subpagina-container--medium">
    <section class="zoek-paneel">
      ${overzichtBroodkruimel.html}

      <div class="az-zoekbalk-wrapper">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="11" cy="11" r="8"></circle>
          <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
        </svg>
        <input type="search" id="azGemeenteZoek" class="az-zoek-input" placeholder="Filter snel op gemeentenaam..." aria-label="Filter snel op gemeentenaam">
      </div>

      <nav class="az-letter-balk" id="azLetterBalk" aria-label="Spring naar beginletter">
        ${letterNavHtml}
      </nav>

      ${letterGroepenHtml}

      <p id="azGeenResultaat" class="az-geen-resultaat">Geen gemeenten gevonden met deze zoekterm.</p>
    </section>
  </main>
  <footer class="container subpagina-footer subpagina-footer--medium">
    <div class="subpagina-footer-inner">
      <p class="subpagina-footer-links">
        <a href="index.html">Interactieve kaart</a> ·
        <a href="over-ons.html">Over ons</a> ·
        <a href="index.html?suggestie=1">Adresje doorgeven</a>
      </p>
      <p class="subpagina-footer-copy">&copy; 2026 Kindvriendelijke Restaurants België — Alle rechten voorbehouden</p>
    </div>
  </footer>
  <script>
    (function() {
      var zoekVeld = document.getElementById('azGemeenteZoek');
      var groepen = document.querySelectorAll('.az-letter-groep');
      var letterBalk = document.getElementById('azLetterBalk');
      var geenRes = document.getElementById('azGeenResultaat');

      if (zoekVeld) {
        zoekVeld.addEventListener('input', function() {
          var term = this.value.toLowerCase().normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').trim();
          var totaalZichtbaar = 0;

          if (letterBalk) letterBalk.style.display = term ? 'none' : 'flex';

          groepen.forEach(function(groep) {
            var tegels = groep.querySelectorAll('.gemeente-tegel');
            var groepZichtbaar = 0;

            tegels.forEach(function(tegel) {
              var match = !term || (tegel.dataset.naam || '').includes(term);
              tegel.style.display = match ? '' : 'none';
              if (match) groepZichtbaar++;
            });

            groep.style.display = groepZichtbaar > 0 ? '' : 'none';
            totaalZichtbaar += groepZichtbaar;
          });

          if (geenRes) geenRes.style.display = totaalZichtbaar === 0 ? 'block' : 'none';
        });
      }

      function sluitSubpaginaDrawer() {
        var dropdown = document.querySelector('.header-dropdown');
        if (!dropdown) return;
        var lijst = dropdown.querySelector('.header-dropdown-lijst');
        var backdrop = dropdown.querySelector('.mobiel-menu-backdrop');
        var knop = dropdown.querySelector('.header-menu-knop');
        if (lijst) lijst.classList.remove('open');
        if (backdrop) backdrop.classList.remove('open');
        if (knop) {
          knop.classList.remove('open');
          knop.setAttribute('aria-expanded', 'false');
        }
        if (!document.querySelector('.foto-lightbox.open')) {
          document.body.style.overflow = '';
        }
      }

      document.addEventListener('click', function(e) {
        var dropdown = document.querySelector('.header-dropdown');
        if (dropdown && !dropdown.contains(e.target)) {
          sluitSubpaginaDrawer();
        }
      });

      document.addEventListener('keydown', function(e) {
        if (e.key === 'Escape') {
          sluitSubpaginaDrawer();
        }
      });
    })();
  </script>
</body>
</html>`;

  fs.writeFileSync('gemeenten.html', overzichtHtml, 'utf8');
  sitemapUrls.push({ loc: `${SITE_URL}/gemeenten.html`, priority: '0.8', changefreq: 'weekly' });
  sitemapUrls.push({ loc: `${SITE_URL}/over-ons.html`, priority: '0.6', changefreq: 'monthly' });


    // Zet op index.html enkel één nette link in de footer
  const netteFooterLink = [
    '<!-- BUILD:GEMEENTELIJST:START -->',
    '          <a href="gemeenten.html">Overzicht per gemeente (A–Z)</a>',
    '          <!-- BUILD:GEMEENTELIJST:END -->'
  ].join('\n');

  indexHtml = indexHtml.replace(
    /<!-- BUILD:GEMEENTELIJST:START -->[\s\S]*?<!-- BUILD:GEMEENTELIJST:END -->/,
    netteFooterLink
  );
  fs.writeFileSync('index.html', indexHtml, 'utf8');

  if (fs.existsSync('over-ons.html')) {
    let overOnsHtml = fs.readFileSync('over-ons.html', 'utf8');
    overOnsHtml = overOnsHtml
      .replace(/https:\/\/jouwdomein\.be/g, SITE_URL)
      .replace(/<!-- BUILD:AANTAL -->[\s\S]*?<!-- \/BUILD:AANTAL -->/, `<!-- BUILD:AANTAL -->${adresjes.length}<!-- /BUILD:AANTAL -->`);
    fs.writeFileSync('over-ons.html', overOnsHtml, 'utf8');
  }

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
