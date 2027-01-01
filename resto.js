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
  var schoon = String(url).trim();
  if (/^https?:\/\//i.test(schoon)) return schoon;
  return '';
}

var isTouchToestel = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);

var kaart = L.map('kaart', {
  scrollWheelZoom: false,
  dragging: !isTouchToestel,
  tap: !isTouchToestel
}).setView(
  L.latLng(50.5039, 4.4699), window.innerWidth <= 850 ? 7 : 8
);

(function() {
  var kaartEl = document.getElementById('kaart');
  var meldingEl = document.getElementById('kaartScrollMelding');
  if (!kaartEl) return;

  var isMac = /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);
  var desktopTekst = isMac
    ? 'Gebruik ⌘ + scroll om op de kaart in te zoomen'
    : 'Gebruik Ctrl + scroll om op de kaart in te zoomen';
  var mobielTekst = 'Gebruik twee vingers om de kaart te verplaatsen';

  var meldingTimer = null;

  function toonKaartMelding(tekst) {
    if (!meldingEl) return;
    meldingEl.textContent = tekst;
    meldingEl.classList.add('zichtbaar');
    clearTimeout(meldingTimer);
    meldingTimer = setTimeout(function() {
      meldingEl.classList.remove('zichtbaar');
    }, 1400);
  }

  // Desktop: scrollen met Ctrl / Cmd
  kaartEl.addEventListener('wheel', function(e) {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      if (!kaart.scrollWheelZoom.enabled()) {
        kaart.scrollWheelZoom.enable();
      }
      if (meldingEl) meldingEl.classList.remove('zichtbaar');
    } else {
      if (kaart.scrollWheelZoom.enabled()) {
        kaart.scrollWheelZoom.disable();
      }
      toonKaartMelding(desktopTekst);
    }
  }, { passive: false });

  document.addEventListener('keyup', function(e) {
    if (e.key === 'Control' || e.key === 'Meta') {
      kaart.scrollWheelZoom.disable();
    }
  });

  // Mobiel / Tablet: 1 vinger = pagina scrollen, 2 vingers = kaart bewegen & zoomen
  if (isTouchToestel) {
    var startY = 0;

    kaartEl.addEventListener('touchstart', function(e) {
      if (e.touches.length >= 2) {
        kaart.dragging.enable();
        if (meldingEl) meldingEl.classList.remove('zichtbaar');
      } else {
        kaart.dragging.disable();
        startY = e.touches[0].clientY;
      }
    }, { passive: true });

    kaartEl.addEventListener('touchmove', function(e) {
      if (e.touches.length === 1) {
        var afstandY = Math.abs(e.touches[0].clientY - startY);
        if (afstandY > 12) {
          toonKaartMelding(mobielTekst);
        }
      }
    }, { passive: true });

    kaartEl.addEventListener('touchend', function(e) {
      if (e.touches.length < 2) {
        kaart.dragging.disable();
      }
    }, { passive: true });
  }
})();

L.tileLayer(
  'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
  {
    attribution: '&copy; OpenStreetMap'
  }
).addTo(kaart);


// =====================================
// SPEELTUIN-ICOON & STATUSVARIABELEN
// =====================================

function maakSpeeltuinIcoon(categorie) {
  var catKlasse = 'pin-' + (categorie || 'buiten');
  return L.divIcon({
    className: 'eigen-pin ' + catKlasse,
    iconSize: L.point(28, 34),
    iconAnchor: L.point(14, 34),
    popupAnchor: L.point(0, -32),
    html: '<svg viewBox="0 0 24 28" width="28" height="34" aria-hidden="true">' +
      '<path d="M12 1.5C7.3 1.5 3.5 5.3 3.5 10c0 6.3 8.5 15.8 8.5 15.8S20.5 16.3 20.5 10c0-4.7-3.8-8.5-8.5-8.5zm0 11.5a3 3 0 1 1 0-6 3 3 0 0 1 0 6z" fill="currentColor" stroke="#ffffff" stroke-width="2" stroke-linejoin="round"/>' +
      '</svg>'
  });
}

var pinnetjesLaag = L.markerClusterGroup({
  showCoverageOnHover: false,
  maxClusterRadius: 30,          // Was 45: kleinere straal (in pixels) zodat pinnetjes minder snel samensmelten
  disableClusteringAtZoom: 12,  
  spiderfyOnMaxZoom: true,
  iconCreateFunction: function(cluster) {
    var aantal = cluster.getChildCount();
    return L.divIcon({
      html: '<div><span>' + aantal + '</span></div>',
      className: 'eigen-cluster',
      iconSize: L.point(38, 38)
    });
  }
}).addTo(kaart);

var gebruikerLaag = L.layerGroup().addTo(kaart);

var gekozenSpeelFilter = 'alles';
var filterOpKaartGebied = false;
var opgeslagenZoekterm = '';
var automatischeKaartBeweging = false;
var geselecteerdRestaurantSlug = null;
var gefocusdRestaurantNaam = null;
var laatstActiefElement = null;
var referentieLocatie = null;

// =====================================
// RESTAURANTGEGEVENS (MET SNELLE CACHE)
// =====================================

var SHEET_JSON_URL = "https://script.google.com/macros/s/AKfycbzF2RTp4sI_nB-QS27R0Aj8noBg4Zob8CiWBH1TvoOWkMJHqgB4rkLPbXdk4abwAag7/exec";
var CACHE_SLEUTEL = "kindvriendelijk_adresjes_v1";
var adresjes = [];
var hashAlAfgehandeld = false;

function parseOptioneleBool(waarde) {
  if (waarde === true) return true;
  if (waarde === false) return false;
  var tekst = String(waarde === null || waarde === undefined ? '' : waarde).trim().toUpperCase();
  if (tekst === 'TRUE') return true;
  if (tekst === 'FALSE') return false;
  return null;
}

function verwerkRuweData(data) {
  var gebruikteSlugs = {};

  return data.map(function(rij) {
    var plek = {
      ...rij,
      adres: String(rij.adres || '').replace(/,\s*(Belgium|België|Belgique)\s*$/i, '').trim(),
      lat: parseFloat(String(rij.lat).replace(',', '.')),
      lng: parseFloat(String(rij.lng).replace(',', '.')),
      kindermenu: parseOptioneleBool(rij.kindermenu),
      kinderstoelen: parseOptioneleBool(rij.kinderstoelen),
      verschoontafel: parseOptioneleBool(rij.verschoontafel),
      telefoon: rij.telefoon ? String(rij.telefoon) : '',
      fotos: String(rij.foto || '')
        .split(/[\n,]+/)
        .map(function(u) { return veiligeUrl(u); })
        .filter(Boolean)
    };

    if (!isNaN(plek.lat) && !isNaN(plek.lng) && plek.naam) {
      var basisSlug = maakSlug(plek.naam) + '-' + maakSlug(plek.gemeente);
      if (gebruikteSlugs[basisSlug]) {
        gebruikteSlugs[basisSlug] += 1;
        plek.slug = basisSlug + '-' + gebruikteSlugs[basisSlug];
      } else {
        gebruikteSlugs[basisSlug] = 1;
        plek.slug = basisSlug;
      }
    }

    return plek;
  }).filter(function(plek) {
    return !isNaN(plek.lat) && !isNaN(plek.lng) && plek.naam;
  });
}

function verwerkStartActies() {
  if (hashAlAfgehandeld) return;
  hashAlAfgehandeld = true;

  var urlParams = new URLSearchParams(window.location.search);
  var zoekQuery = urlParams.get('q');
  if (zoekQuery) {
    var schoonQuery = zoekQuery.trim();
    if (history.replaceState) {
      history.replaceState(null, '', window.location.pathname);
    }

    var gevondenGem = (typeof ALLE_BELGISCHE_GEMEENTEN !== 'undefined')
      ? ALLE_BELGISCHE_GEMEENTEN.find(function(item) {
          return normaliseerZoektekst(item.naam) === normaliseerZoektekst(schoonQuery);
        })
      : null;

    if (gevondenGem) {
      stelLocatieInOpKaart(gevondenGem.lat, gevondenGem.lng, gevondenGem.naam, false);
      setTimeout(scrollNaarResultaten, 150);
    } else {
      var plekInGem = adresjes.find(function(p) {
        return normaliseerZoektekst(p.gemeente) === normaliseerZoektekst(schoonQuery);
      });
      if (plekInGem) {
        stelLocatieInOpKaart(plekInGem.lat, plekInGem.lng, plekInGem.gemeente, false);
        setTimeout(scrollNaarResultaten, 150);
      } else {
        opgeslagenZoekterm = schoonQuery.toLowerCase();
        pasFiltersToe(false);
        setTimeout(scrollNaarResultaten, 150);
      }
    }
  }

  if (urlParams.get('contact') === '1') {
    openSuggestieVoorContact();
    if (history.replaceState) {
      history.replaceState(null, '', window.location.pathname);
    }
    return;
  }

  if (urlParams.get('suggestie') === '1') {
    openSuggestieModal();
    if (history.replaceState) {
      history.replaceState(null, '', window.location.pathname);
    }
    return;
  }

  var wijzigSlug = urlParams.get('wijzig');
  if (wijzigSlug) {
    var teWijzigen = adresjes.find(function(plek) {
      return maakRestaurantSlug(plek) === wijzigSlug || maakSlug(plek.naam) === wijzigSlug;
    });
    if (teWijzigen) {
      openSuggestieVoorWijziging(teWijzigen);
      if (history.replaceState) {
        history.replaceState(null, '', window.location.pathname);
      }
      return;
    }
  }

  var hash = window.location.hash.replace('#', '');
  var restaurantGeopendViaLink = false;

    if (hash) {
    var gevonden = adresjes.find(function(plek) {
      return maakRestaurantSlug(plek) === hash || maakSlug(plek.naam) === hash;
    });
    if (gevonden) {
      var gevondenSlug = maakRestaurantSlug(gevonden);
      verplaatsKaartAutomatisch(function() {
        kaart.setView([gevonden.lat, gevonden.lng], 14);
      });
      markeerKaartjeInLijst(gevondenSlug, true);
      pinnetjesLaag.eachLayer(function(marker) {
        if (marker.plekSlug === gevondenSlug) {
          pinnetjesLaag.zoomToShowLayer(marker, function() {
            marker.openPopup();
          });
        }
      });
      openRestaurantModal(gevonden);
      restaurantGeopendViaLink = true;
    }
  }

  if (!restaurantGeopendViaLink) {
    controleerStartMelding();
  }
}

function toonSkeletonLijst(aantal) {
  var lijst = document.getElementById('restaurantLijst');
  if (!lijst) return;
  lijst.innerHTML = '';

  for (var i = 0; i < (aantal || 4); i++) {
    var kaart = document.createElement('div');
    kaart.className = 'skeleton-kaart';
    kaart.setAttribute('aria-hidden', 'true');
    kaart.innerHTML =
      '<div class="skeleton-kolom">' +
        '<div class="skeleton-blok skeleton-titel"></div>' +
        '<div class="skeleton-blok skeleton-sub"></div>' +
        '<div class="skeleton-blok skeleton-badge"></div>' +
      '</div>' +
      '<div class="skeleton-blok skeleton-foto"></div>';
    lijst.appendChild(kaart);
  }
}

async function laadRestaurantsUitSheet() {
  var hadCache = false;
  var opgeslagenString = null;
  kaart.invalidateSize(true);

  // 1. Toon direct opgeslagen gegevens als die er zijn (0 ms wachttijd)
  try {
    opgeslagenString = localStorage.getItem(CACHE_SLEUTEL);
    if (opgeslagenString) {
      var cacheData = JSON.parse(opgeslagenString);
      if (Array.isArray(cacheData) && cacheData.length > 0) {
        adresjes = verwerkRuweData(cacheData);
        var heeftStartActie = window.location.search.includes('q=') || window.location.hash.length > 1;
        if (!heeftStartActie) {
          pasFiltersToe(false);
        }
        verwerkStartActies();
        hadCache = true;
      }
    }
  } catch (e) {}

  if (!hadCache) {
    toonSkeletonLijst(4);
  }

  // 2. Haal op de achtergrond (of voor eerste bezoekers) de nieuwste data op
  try {
    const response = await fetch(SHEET_JSON_URL);
    const data = await response.json();

    if (Array.isArray(data) && data.length > 0) {
      var nieuweString = JSON.stringify(data);

      // Als de data identiek is aan de cache, hoeven we de lijst en kaart niet opnieuw op te bouwen
      if (hadCache && nieuweString === opgeslagenString) {
        return;
      }

      adresjes = verwerkRuweData(data);
      try {
        localStorage.setItem(CACHE_SLEUTEL, nieuweString);
      } catch (e) {}

      toonStatusMelding('');
      kaart.invalidateSize(true);
      var heeftStartActieNu = window.location.search.includes('q=') || window.location.hash.length > 1;
      if (hashAlAfgehandeld || !heeftStartActieNu) {
        pasFiltersToe(hadCache || hashAlAfgehandeld);
      }
      verwerkStartActies();
    }
  } catch (error) {
    console.error('Fout bij ophalen uit Google Sheets:', error);
    if (!hadCache) {
      toonStatusMelding('Kon de restaurants momenteel niet laden. Vernieuw de pagina om opnieuw te proberen.');
    }
  }
}

// =====================================
// HULPFUNCTIES
// =====================================

var kleinePinSvg = '<svg class="tekst-pin-icoon" width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' +
  '<path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 0 1 0-5 2.5 2.5 0 0 1 0 5z"/>' +
  '</svg>';
var iconen = {
  bestek: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px; margin-right:4px;" aria-hidden="true"><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2v0a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/></svg>',
  stoel: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px; margin-right:4px;" aria-hidden="true"><path d="M6 19v-8a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8"/><path d="M6 14h12"/><path d="M8 9V4h8v5"/></svg>',
  baby: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px; margin-right:4px;" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M6 20v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2"/></svg>',
  auto: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px; margin-right:4px;" aria-hidden="true"><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/></svg>',
  ster: '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" style="vertical-align:-2px; margin-right:4px;" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>'
};

function locatieTekst(plek) {
  return kleinePinSvg + '<span>' + escapeHtml(plek.adres || plek.gemeente) + '</span>';
}

function kopieerTekstNaarKlembord(tekst, klaarCallback) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(tekst).then(klaarCallback).catch(function() {
      kopieerFallback(tekst, klaarCallback);
    });
  } else {
    kopieerFallback(tekst, klaarCallback);
  }
}

function kopieerFallback(tekst, klaarCallback) {
  var hulpVeld = document.createElement('textarea');
  hulpVeld.value = tekst;
  hulpVeld.style.position = 'fixed';
  hulpVeld.style.opacity = '0';
  document.body.appendChild(hulpVeld);
  hulpVeld.select();
  try {
    document.execCommand('copy');
    if (klaarCallback) klaarCallback();
  } catch (e) {}
  document.body.removeChild(hulpVeld);
}

function toonStatusMelding(tekst, isInfo) {
  var melding = document.getElementById('statusMelding');
  if (!melding) return;

  if (!tekst) {
    melding.style.display = 'none';
    melding.textContent = '';
    melding.className = 'status-melding';
    return;
  }

  melding.textContent = tekst;
  melding.className = 'status-melding' + (isInfo ? ' info' : '');
  melding.style.display = 'block';
}

function verplaatsKaartAutomatisch(actie) {
  automatischeKaartBeweging = true;
  actie();
  setTimeout(function() {
    automatischeKaartBeweging = false;
  }, 400);
}

function updateRegioResetKnop() {
  var knop = document.getElementById('regioResetKnop');
  if (!knop) return;
  knop.style.display = filterOpKaartGebied ? 'inline-flex' : 'none';
}

function maakActieveTag(tekst, ariaLabel, wisActie) {
  var tag = document.createElement('span');
  tag.className = 'zoek-tag';
  tag.textContent = tekst + ' ';

  var wisKnop = document.createElement('button');
  wisKnop.type = 'button';
  wisKnop.setAttribute('aria-label', ariaLabel);
  wisKnop.textContent = '✕';
  wisKnop.addEventListener('click', wisActie);

  tag.appendChild(wisKnop);
  return tag;
}

function updateActieveZoekTags() {
  var container = document.getElementById('actieveTags');
  if (!container) return;
  container.innerHTML = '';

  // 1. Locatie (GPS of gekozen gemeente/adres) of tekstzoekterm
  if (referentieLocatie) {
    var locTekst = referentieLocatie.isGps
      ? 'In jouw buurt (GPS)'
      : 'In de buurt van: ' + referentieLocatie.label;

    container.appendChild(maakActieveTag(locTekst, 'Locatiefilter wissen', function() {
      referentieLocatie = null;
      gebruikerLaag.clearLayers();
      filterOpKaartGebied = false;
      pasFiltersToe(false);
    }));
  } else if (gefocusdRestaurantNaam) {
    container.appendChild(maakActieveTag('Restaurant: ' + gefocusdRestaurantNaam, 'Restaurantfilter wissen', function() {
      gefocusdRestaurantNaam = null;
      geselecteerdRestaurantSlug = null;
      filterOpKaartGebied = false;
      pasFiltersToe(false);
    }));
  } else if (opgeslagenZoekterm !== '') {
    container.appendChild(maakActieveTag('Zoekterm: "' + opgeslagenZoekterm + '"', 'Zoekterm wissen', function() {
      opgeslagenZoekterm = '';
      document.getElementById('zoekGemeente').value = '';
      pasFiltersToe();
    }));
  }

  // 2. Speelmogelijkheid (Buiten / Binnen / Binnen & buiten)
  if (gekozenSpeelFilter !== 'alles') {
    var speelLabels = {
      buiten: 'Buitenspeeltuin',
      binnen: 'Binnenspeeltuin',
      beide: 'Binnen & buiten'
    };
    container.appendChild(maakActieveTag(speelLabels[gekozenSpeelFilter] || gekozenSpeelFilter, 'Speelfilter wissen', function() {
      gekozenSpeelFilter = 'alles';
      document.querySelectorAll('.filter-knop').forEach(function(b, idx) {
        b.classList.toggle('actief', idx === 0);
      });
      pasFiltersToe(true);
    }));
  }

  // 3. Checkbox-voorzieningen & Nu geopend
  var checkboxFilters = [
    { id: 'kindermenu', label: 'Kindermenu' },
    { id: 'kinderstoelen', label: 'Kinderstoelen' },
    { id: 'verschoontafel', label: 'Verschoontafel' },
    { id: 'nuOpen', label: 'Nu geopend' }
  ];

  checkboxFilters.forEach(function(f) {
    var el = document.getElementById(f.id);
    if (el && el.checked) {
      container.appendChild(maakActieveTag(f.label, f.label + ' wissen', function() {
        el.checked = false;
        pasFiltersToe(true);
      }));
    }
  });
}

function berekenAfstandKm(lat1, lon1, lat2, lon2) {
  var R = 6371;
  var dLat = (lat2 - lat1) * Math.PI / 180;
  var dLon = (lon2 - lon1) * Math.PI / 180;
  var a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return R * (2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

var routeAfstandCache = {};
var routeAanvraagTeller = 0;

function formatteerAfstandTekst(plek) {
  if (plek.afstand === undefined) return '';
  var prefix = plek.isRouteAfstand ? '' : '~';
  return prefix + plek.afstand.toFixed(1).replace('.', ',') + ' km';
}

async function verfijnRijAfstanden(startLocatie, kandidaten) {
  var teBerekenen = kandidaten.slice(0, 25);
  if (!startLocatie || teBerekenen.length === 0) return;

  var startKey = startLocatie.lat.toFixed(4) + ',' + startLocatie.lng.toFixed(4);
  var ontbrekend = teBerekenen.filter(function(p) {
    var sleutel = startKey + '->' + maakRestaurantSlug(p);
    if (routeAfstandCache[sleutel] !== undefined) {
      p.afstand = routeAfstandCache[sleutel];
      p.isRouteAfstand = true;
      return false;
    }
    return true;
  });

  if (ontbrekend.length === 0) return;

  var huidigeAanvraag = ++routeAanvraagTeller;
  var coords = [startLocatie.lng + ',' + startLocatie.lat]
    .concat(ontbrekend.map(function(p) { return p.lng + ',' + p.lat; }))
    .join(';');

  try {
    var url = 'https://' + 'router.project-osrm.org/table/v1/driving/' + coords + '?sources=0&annotations=distance';
    var res = await fetch(url);
    var data = await res.json();

    if (huidigeAanvraag !== routeAanvraagTeller || !referentieLocatie) return;

    if (data && data.code === 'Ok' && Array.isArray(data.distances) && Array.isArray(data.distances[0])) {
      var afstandenMeter = data.distances[0].slice(1);
      var gewijzigd = false;

      ontbrekend.forEach(function(plek, idx) {
        var meters = afstandenMeter[idx];
        if (typeof meters === 'number' && meters > 0) {
          var km = meters / 1000;
          plek.afstand = km;
          plek.isRouteAfstand = true;
          routeAfstandCache[startKey + '->' + maakRestaurantSlug(plek)] = km;
          gewijzigd = true;
        }
      });

      if (gewijzigd) {
        kandidaten.sort(function(a, b) {
          return a.afstand - b.afstand;
        });
        var lijstEl = document.getElementById('restaurantLijst');
        var oudeScroll = lijstEl ? lijstEl.scrollTop : 0;

        toonLijst(kandidaten);
        toonPinnetjes(kandidaten);

        if (lijstEl) {
          lijstEl.scrollTop = oudeScroll;
        }
      }
    }
  } catch (e) {
    // Valt stil terug op de geschatte afstand bij een netwerkfout
  }
}

function maakTijdInMinuten(uurStr, minStr, ampm) {
  var u = parseInt(uurStr, 10);
  var m = parseInt(minStr || '0', 10);
  if (ampm) {
    var d = ampm.toUpperCase();
    if (d === 'PM' && u < 12) u += 12;
    if (d === 'AM' && u === 12) u = 0;
  }
  return u * 60 + m;
}

function haalOpenStatus(openingsurenTekst) {
  if (!openingsurenTekst || String(openingsurenTekst).trim() === '') {
    return null;
  }

  var nu = new Date();
  var huidigeDagIndex = nu.getDay();
  var gisterenDagIndex = (huidigeDagIndex + 6) % 7;
  var huidigeMinuten = nu.getHours() * 60 + nu.getMinutes();

  var dagNaarIndex = {
    'sun': 0, 'sunday': 0, 'zo': 0, 'zon': 0, 'zondag': 0,
    'mon': 1, 'monday': 1, 'ma': 1, 'maandag': 1,
    'tue': 2, 'tues': 2, 'tuesday': 2, 'di': 2, 'dinsdag': 2,
    'wed': 3, 'wednesday': 3, 'wo': 3, 'woe': 3, 'woensdag': 3,
    'thu': 4, 'thur': 4, 'thurs': 4, 'thursday': 4, 'do': 4, 'donderdag': 4,
    'fri': 5, 'friday': 5, 'vr': 5, 'vrij': 5, 'vrijdag': 5,
    'sat': 6, 'saturday': 6, 'za': 6, 'zat': 6, 'zaterdag': 6
  };

  var ruweTekst = String(openingsurenTekst)
    .replace(/^\s*\[|\]\s*$/g, '')
    .replace(/"\s*,\s*"/g, '\n')
    .replace(/"/g, '')
    .trim();

  var regels = ruweTekst
    .replace(/\s*(\||;|\n|\r)\s*/g, '\n')
    .replace(/,?\s*\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun|maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag|ma|di|wo|woe|do|vr|vrij|za|zat|zo|zon)(?=\s*:|\s+\d|\s+closed|\s+gesloten|\s+open)/gi, '\n$1')
    .split('\n');

  var urenPerDag = {};

  regels.forEach(function(regel) {
    var tekst = regel.replace(/^[,;\s-]+/, '').trim();
    var match = tekst.match(/^(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun|maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag|ma|di|wo|woe|do|vr|vrij|za|zat|zo|zon)\s*:?\s*(.*)$/i);
    if (match) {
      var dagIdx = dagNaarIndex[match[1].toLowerCase()];
      if (dagIdx !== undefined) {
        urenPerDag[dagIdx] = match[2].trim();
      }
    }
  });

  if (Object.keys(urenPerDag).length === 0) return null;

    function isActiefOpDag(dagIdx, tijdOpDagMinuten) {
    var tekst = urenPerDag[dagIdx];
    if (!tekst) return false;
    var laag = tekst.toLowerCase();
    if (laag.includes('closed') || laag.includes('gesloten')) return false;
    if (laag.includes('24 hours') || laag.includes('24 uur')) {
      return tijdOpDagMinuten >= 0 && tijdOpDagMinuten < 24 * 60;
    }

    var regex = /(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?\s*(?:-|–|—|tot|to)\s*(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?/gi;
    var m;
    while ((m = regex.exec(tekst)) !== null) {
            var eindAmPm = m[6];
      var startAmPm = m[3] || eindAmPm;

      var startMin = maakTijdInMinuten(m[1], m[2], startAmPm);
      var eindMin = maakTijdInMinuten(m[4], m[5], eindAmPm);

      if (eindMin <= startMin) {
        eindMin += 24 * 60;
      }

      if (tijdOpDagMinuten >= startMin && tijdOpDagMinuten < eindMin) {
        return true;
      }
    }
    return false;
  }

  var nuOpen =
    isActiefOpDag(huidigeDagIndex, huidigeMinuten) ||
    isActiefOpDag(gisterenDagIndex, huidigeMinuten + 24 * 60);

  var stipKleur = nuOpen ? '#1e8e54' : '#c93b3b';
  var stipHtml = '<span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:' + stipKleur + '; margin-right:5px; vertical-align:middle;"></span>';

  return {
    open: nuOpen,
    tekst: stipHtml + (nuOpen ? 'Nu open' : 'Gesloten')
  };
}

function maakStatusBadgeHtml(plek) {
  var status = haalOpenStatus(plek.openingsuren);
  if (!status) return '';
  return '<span class="status-badge ' + (status.open ? 'open' : 'gesloten') + '">' + status.tekst + '</span>';
}

function haalVakantieOfFeestdagNaam(datum) {
  var jaar = datum.getFullYear();
  var maand = datum.getMonth() + 1;
  var dag = datum.getDate();
  var mmdd = (maand < 10 ? '0' + maand : maand) + '-' + (dag < 10 ? '0' + dag : dag);
  var yyyymmdd = jaar + '-' + mmdd;

  var vasteFeestdagen = {
    '01-01': 'Nieuwjaarsdag',
    '05-01': 'Dag van de Arbeid',
    '07-21': 'de Nationale Feestdag',
    '08-15': 'O.L.V. Hemelvaart',
    '11-01': 'Allerheiligen',
    '11-11': 'Wapenstilstand',
    '12-25': 'Kerstmis'
  };

  if (vasteFeestdagen[mmdd]) {
    return vasteFeestdagen[mmdd];
  }

  var periodes = [
    { start: '2026-02-16', eind: '2026-02-22', naam: 'de krokusvakantie' },
    { start: '2026-04-06', eind: '2026-04-19', naam: 'de paasvakantie' },
    { start: '2026-05-14', eind: '2026-05-14', naam: 'O.H. Hemelvaart' },
    { start: '2026-05-25', eind: '2026-05-25', naam: 'Pinkstermaandag' },
    { start: '2026-07-01', eind: '2026-08-31', naam: 'de zomervakantie' },
    { start: '2026-11-02', eind: '2026-11-08', naam: 'de herfstvakantie' },
    { start: '2026-12-21', eind: '2027-01-03', naam: 'de kerstvakantie' },
    { start: '2027-02-08', eind: '2027-02-14', naam: 'de krokusvakantie' },
    { start: '2027-03-29', eind: '2027-04-11', naam: 'de paasvakantie' },
    { start: '2027-05-06', eind: '2027-05-06', naam: 'O.H. Hemelvaart' },
    { start: '2027-05-17', eind: '2027-05-17', naam: 'Pinkstermaandag' },
    { start: '2027-07-01', eind: '2027-08-31', naam: 'de zomervakantie' },
    { start: '2027-11-01', eind: '2027-11-07', naam: 'de herfstvakantie' },
    { start: '2027-12-27', eind: '2028-01-09', naam: 'de kerstvakantie' }
  ];

  for (var i = 0; i < periodes.length; i++) {
    if (yyyymmdd >= periodes[i].start && yyyymmdd <= periodes[i].eind) {
      return periodes[i].naam;
    }
  }

  return null;
}

function maakVorkSvg(grootte) {
  var px = grootte || 20;
  return '<svg width="' + px + '" height="' + px + '" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' +
    '<path d="M11 9H9V2H7v7H5V2H3v7c0 2.12 1.66 3.84 3.75 3.97V22h2.5v-9.03C11.34 12.84 13 11.12 13 9V2h-2v7zm5-3v8h2.5v8H21V2c-2.76 0-5 2.24-5 4z"/>' +
    '</svg>';
}

function haalStemmerId() {
  try {
    var id = localStorage.getItem('mijnStemmerId');
    if (!id) {
      id = 's_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
      localStorage.setItem('mijnStemmerId', id);
    }
    return id;
  } catch (e) {
    return 's_tijdelijk';
  }
}

function haalEigenVorkStem(restaurantNaam, slug) {
  try {
    var opgeslagen = JSON.parse(localStorage.getItem('mijnVorkStemmen') || '{}');
    if (slug && opgeslagen[slug] !== undefined) return opgeslagen[slug];
    return opgeslagen[restaurantNaam] || 0;
  } catch (e) {
    return 0;
  }
}

function slaEigenVorkStemOp(restaurantNaam, score, slug) {
  try {
    var opgeslagen = JSON.parse(localStorage.getItem('mijnVorkStemmen') || '{}');
    var sleutel = slug || restaurantNaam;
    if (score > 0) {
      opgeslagen[sleutel] = score;
    } else {
      delete opgeslagen[sleutel];
      delete opgeslagen[restaurantNaam];
    }
    localStorage.setItem('mijnVorkStemmen', JSON.stringify(opgeslagen));
  } catch (e) {}
}

function verstuurVorkStem(plek, score, callback) {
  var slug = maakRestaurantSlug(plek);
  var vorigeStem = haalEigenVorkStem(plek.naam, slug);
  var tekstEl = document.querySelector('#restaurantDetails .vorkjes-tekst');
  if (tekstEl) {
    tekstEl.textContent = score === 0 ? 'Score wissen...' : 'Stem opslaan...';
  }

  fetch(SHEET_JSON_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      restaurant: plek.naam,
      restaurantSlug: slug,
      stemmerId: haalStemmerId(),
      vorkjes: score,
      oudeVorkjes: vorigeStem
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

      try {
        var opgeslagenCache = JSON.parse(localStorage.getItem(CACHE_SLEUTEL) || '[]');
        if (Array.isArray(opgeslagenCache) && opgeslagenCache.length > 0) {
          opgeslagenCache.forEach(function(item) {
            if (maakRestaurantSlug(item) === slug) {
              item.vorkjesAantal = plek.vorkjesAantal;
              item.vorkjesGemiddelde = plek.vorkjesGemiddelde;
            }
          });
          localStorage.setItem(CACHE_SLEUTEL, JSON.stringify(opgeslagenCache));
        }
      } catch (e) {}

      slaEigenVorkStemOp(plek.naam, score, slug);
      pasFiltersToe(true);
      if (callback) callback();
    })
    .catch(function(err) {
      console.error('Fout bij opslaan vorkjes-stem:', err);
      if (tekstEl) {
        tekstEl.textContent = 'Kon je wijziging niet opslaan. Probeer straks opnieuw.';
      }
    });
}



// =====================================
// FILTERS OPHALEN
// =====================================

function haalGefilterdeAdressen() {
  var zoekterm = opgeslagenZoekterm;

  var kindermenu = document.getElementById('kindermenu').checked;
  var kinderstoelen = document.getElementById('kinderstoelen').checked;
  var verschoontafel = document.getElementById('verschoontafel').checked;
  var alleenNuOpen = document.getElementById('nuOpen') && document.getElementById('nuOpen').checked;

  var kaartGrenzen = kaart.getBounds();

  var gefilterd = adresjes.filter(function(plek) {
    var zoekMatch = referentieLocatie !== null ||
      (plek.naam || '').toLowerCase().includes(zoekterm) ||
      (plek.gemeente || '').toLowerCase().includes(zoekterm) ||
      (plek.adres || '').toLowerCase().includes(zoekterm);

    var speelMatch =
      gekozenSpeelFilter === 'alles' ||
      (
        gekozenSpeelFilter === 'beide'
          ? plek.categorie === 'beide'
          : plek.categorie === gekozenSpeelFilter ||
            plek.categorie === 'beide'
      );

    var voorzieningenMatch =
      (!kindermenu || plek.kindermenu === true) &&
      (!kinderstoelen || plek.kinderstoelen === true) &&
      (!verschoontafel || plek.verschoontafel === true);

    var inKaartGebied = !filterOpKaartGebied || kaartGrenzen.contains([plek.lat, plek.lng]);

    var status = haalOpenStatus(plek.openingsuren);
    var openMatch = !alleenNuOpen || (status !== null && status.open === true);

    return zoekMatch && speelMatch && voorzieningenMatch && inKaartGebied && openMatch;
  });

  if (referentieLocatie) {
    var startKey = referentieLocatie.lat.toFixed(4) + ',' + referentieLocatie.lng.toFixed(4);
    gefilterd.forEach(function(plek) {
      var sleutel = startKey + '->' + maakRestaurantSlug(plek);
      if (routeAfstandCache[sleutel] !== undefined) {
        plek.afstand = routeAfstandCache[sleutel];
        plek.isRouteAfstand = true;
      } else {
        plek.afstand = berekenAfstandKm(referentieLocatie.lat, referentieLocatie.lng, plek.lat, plek.lng) * 1.25;
        plek.isRouteAfstand = false;
      }
    });
    gefilterd.sort(function(a, b) {
      return a.afstand - b.afstand;
    });

    var huidigeLocatie = referentieLocatie;
    setTimeout(function() {
      verfijnRijAfstanden(huidigeLocatie, gefilterd);
    }, 0);
  }

  return gefilterd;
}
// =====================================
// FILTERS TOEPASSEN
// =====================================

function pasFiltersToe(behoudKaartPositie) {
  var blijfInHuidigGebied =
    behoudKaartPositie === true || filterOpKaartGebied === true;

  if (!blijfInHuidigGebied) {
    filterOpKaartGebied = false;
  }

  updateRegioResetKnop();
  updateActieveZoekTags();
  updateActieveFilterTeller();

  var resultaten = haalGefilterdeAdressen();
  vorigeLijstHandtekening = resultaten.map(function(p) { return maakRestaurantSlug(p); }).join('|');

  toonLijst(resultaten);
  toonPinnetjes(resultaten);

  document.getElementById('resultaatAantal').textContent =
    resultaten.length + ' adresje(s) gevonden';

  var mobielKaartTekst = document.getElementById('mobielKaartTekst');
  var mobielLijstTekst = document.getElementById('mobielLijstTekst');
  if (mobielKaartTekst) mobielKaartTekst.textContent = 'Kaart (' + resultaten.length + ')';
  if (mobielLijstTekst) mobielLijstTekst.textContent = 'Lijst (' + resultaten.length + ')';

  if (!blijfInHuidigGebied && resultaten.length > 0) {
    verplaatsKaartAutomatisch(function() {
      if (resultaten.length === 1) {
        kaart.setView([resultaten[0].lat, resultaten[0].lng], 13);
      } else {
        var locaties = resultaten.map(function(plek) {
          return [plek.lat, plek.lng];
        });
        kaart.fitBounds(L.latLngBounds(locaties), {
          padding:[40, 40],
          maxZoom: 13
        });
      }
    });
  }
}

// =====================================
// RESTAURANTLIJST WEERGEVEN (STAPSGEWIJS)
// =====================================

var huidigeLijstResultaten = [];
var aantalGerenderdeKaartjes = 0;
var KAARTJES_PER_STAP = 25;
var lijstLaadObserver = null;

function markeerKaartjeInLijst(restaurantSlug, scrollNaarKaartje) {
  geselecteerdRestaurantSlug = restaurantSlug;

  if (restaurantSlug && huidigeLijstResultaten.length > aantalGerenderdeKaartjes) {
    var doelIndex = huidigeLijstResultaten.findIndex(function(p) {
      return maakRestaurantSlug(p) === restaurantSlug;
    });
    if (doelIndex >= aantalGerenderdeKaartjes) {
      renderVolgendeKaartjesStap(doelIndex + 5);
    }
  }

  document.querySelectorAll('.restaurant-kaart').forEach(function(kaartje) {
    if (kaartje.dataset.slug === restaurantSlug) {
      kaartje.classList.add('geselecteerd');
      if (scrollNaarKaartje === true) {
        kaartje.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    } else {
      kaartje.classList.remove('geselecteerd');
    }
  });
}

function toonLijst(resultaten) {
  var lijst = document.getElementById('restaurantLijst');
  lijst.innerHTML = '';
  huidigeLijstResultaten = resultaten;
  aantalGerenderdeKaartjes = 0;

    if (resultaten.length === 0) {
    var leegBlok = document.createElement('div');

    var leegTekst = document.createElement('p');
    leegTekst.textContent = 'Geen restaurants gevonden in dit gebied of met deze filters.';

    var herstelKnop = document.createElement('button');
    herstelKnop.type = 'button';
    herstelKnop.className = 'reset-knop';
    herstelKnop.textContent = 'Alle filters wissen & heel België tonen';
    herstelKnop.addEventListener('click', resetFilters);

    leegBlok.appendChild(leegTekst);
    leegBlok.appendChild(herstelKnop);
    lijst.appendChild(leegBlok);
    return;
  }

  if (lijstLaadObserver) {
    lijstLaadObserver.disconnect();
  }

  if ('IntersectionObserver' in window) {
    var scrollRoot = window.innerWidth > 850 ? lijst : null;
    lijstLaadObserver = new IntersectionObserver(function(entries) {
      if (entries && entries.some(function(e) { return e.isIntersecting; })) {
        renderVolgendeKaartjesStap();
      }
    }, { root: scrollRoot, rootMargin: '300px' });
  }

  var startAantal = KAARTJES_PER_STAP;
  if (geselecteerdRestaurantSlug) {
    var geselecteerdIdx = resultaten.findIndex(function(p) {
      return maakRestaurantSlug(p) === geselecteerdRestaurantSlug;
    });
    if (geselecteerdIdx >= startAantal) {
      startAantal = geselecteerdIdx + 5;
    }
  }

  renderVolgendeKaartjesStap(startAantal);
}

function renderVolgendeKaartjesStap(totIndex) {
  var lijst = document.getElementById('restaurantLijst');
  if (!lijst || aantalGerenderdeKaartjes >= huidigeLijstResultaten.length) return;

  var oudeSentinel = document.getElementById('lijstLaadSentinel');
  if (oudeSentinel) oudeSentinel.remove();

  var eind = Math.min(
    totIndex || (aantalGerenderdeKaartjes + KAARTJES_PER_STAP),
    huidigeLijstResultaten.length
  );

  var fragment = document.createDocumentFragment();
  for (var i = aantalGerenderdeKaartjes; i < eind; i++) {
    fragment.appendChild(bouwRestaurantKaartElement(huidigeLijstResultaten[i]));
  }
  lijst.appendChild(fragment);
  aantalGerenderdeKaartjes = eind;

  if (aantalGerenderdeKaartjes < huidigeLijstResultaten.length) {
    var sentinel = document.createElement('div');
    sentinel.id = 'lijstLaadSentinel';
    sentinel.style.height = '10px';
    sentinel.style.flexShrink = '0';
    sentinel.setAttribute('aria-hidden', 'true');
    lijst.appendChild(sentinel);

    if (lijstLaadObserver) {
      lijstLaadObserver.disconnect();
      lijstLaadObserver.observe(sentinel);
    }
  }
}

(function() {
  var lijstEl = document.getElementById('restaurantLijst');
  if (!lijstEl) return;

  function checkBijladenBijScroll() {
    if (aantalGerenderdeKaartjes >= huidigeLijstResultaten.length) return;
    if (window.innerWidth > 850) {
      if (lijstEl.scrollTop + lijstEl.clientHeight >= lijstEl.scrollHeight - 400) {
        renderVolgendeKaartjesStap();
      }
    } else {
      var resEl = document.getElementById('resultaten');
      if (resEl && resEl.classList.contains('toon-lijst')) {
        if (window.innerHeight + window.scrollY >= document.body.offsetHeight - 500) {
          renderVolgendeKaartjesStap();
        }
      }
    }
  }

  lijstEl.addEventListener('scroll', checkBijladenBijScroll, { passive: true });
  window.addEventListener('scroll', checkBijladenBijScroll, { passive: true });
})();

function bouwRestaurantKaartElement(plek) {
  var plekSlug = maakRestaurantSlug(plek);
    var kaartje = document.createElement('div');
    kaartje.className = 'restaurant-kaart';
    kaartje.dataset.slug = plekSlug;
    kaartje.tabIndex = 0;
    kaartje.setAttribute('role', 'button');
    kaartje.setAttribute('aria-label', plek.naam + ' in ' + plek.gemeente);

    kaartje.addEventListener('keydown', function(e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        kaartje.click();
      }
    });

    if (geselecteerdRestaurantSlug === plekSlug) {
      kaartje.classList.add('geselecteerd');
    }

    // 1. LINKERKOLOM: Rustige, beperkte gegevens
    var infoKolom = document.createElement('div');
    infoKolom.className = 'kaart-info-kolom';

    var titel = document.createElement('h3');
    titel.textContent = plek.naam;
    infoKolom.appendChild(titel);

    // Rij met vorkjes-score + gemeente
    var subRij = document.createElement('div');
    subRij.className = 'kaart-sub-rij';

    if (plek.vorkjesAantal > 0) {
      var vorkSpan = document.createElement('span');
      vorkSpan.className = 'kaart-score';
      vorkSpan.innerHTML = maakVorkSvg(13) + ' ' + plek.vorkjesGemiddelde.toFixed(1).replace('.', ',') + ' <span class="score-aantal">(' + plek.vorkjesAantal + ')</span>';
      subRij.appendChild(vorkSpan);
    }

    var gemSpan = document.createElement('span');
    gemSpan.className = 'kaart-gemeente-tekst';
    gemSpan.innerHTML = kleinePinSvg + '<span>' + escapeHtml(plek.gemeente) + '</span>';
    subRij.appendChild(gemSpan);

    infoKolom.appendChild(subRij);

    // Badges onder elkaar (Speeltype + Nu open)
    var badgesKolom = document.createElement('div');
    badgesKolom.className = 'kaart-badges-stack';

    var speelSpan = document.createElement('span');
    speelSpan.className = 'speel-pill speel-' + (plek.categorie || 'buiten');
    speelSpan.textContent = plek.type;
    badgesKolom.appendChild(speelSpan);

    var statusHtml = maakStatusBadgeHtml(plek);
    if (statusHtml) {
      badgesKolom.insertAdjacentHTML('beforeend', statusHtml);
    }

    infoKolom.appendChild(badgesKolom);

    // Mini-icoontjes voor aanwezige kindvriendelijke voorzieningen
    var miniVoorzLijst = [];
    if (plek.kindermenu === true) {
      miniVoorzLijst.push({
        label: 'Kindermenu aanwezig',
        svg: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2v0a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7"/></svg>'
      });
    }
    if (plek.kinderstoelen === true) {
      miniVoorzLijst.push({
        label: 'Kinderstoelen aanwezig',
        svg: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 19v-8a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8"/><path d="M6 14h12"/><path d="M8 9V4h8v5"/></svg>'
      });
    }
    if (plek.verschoontafel === true) {
      miniVoorzLijst.push({
        label: 'Verschoontafel aanwezig',
        svg: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M6 20v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2"/></svg>'
      });
    }

    if (miniVoorzLijst.length > 0) {
      var miniRij = document.createElement('div');
      miniRij.className = 'kaart-mini-voorz';
      miniVoorzLijst.forEach(function(item) {
        var span = document.createElement('span');
        span.className = 'mini-voorz-icoon';
        span.title = item.label;
        span.setAttribute('aria-label', item.label);
        span.innerHTML = item.svg;
        miniRij.appendChild(span);
      });
      infoKolom.appendChild(miniRij);
    }

    kaartje.appendChild(infoKolom);

    // 2. RECHTERKOLOM: Swipebare fotocarrousel (of eigen placeholder-afbeelding) + afstand-pil
    var cat = (plek.categorie || 'buiten').toLowerCase();
    var standaardFoto = 'images/' + (cat === 'binnen' || cat === 'beide' ? cat : 'buiten') + '.jpg';
    var echteFotos = plek.fotos || [];
    var isPlaceholder = echteFotos.length === 0;
    var geldigeFotos = isPlaceholder ? [standaardFoto] : echteFotos;

    kaartje.classList.add('met-foto-rechts');

    var mediaBox = document.createElement('div');
    mediaBox.className = 'kaart-media-box' + (isPlaceholder ? ' is-placeholder' : '');

    var slider = document.createElement('div');
    slider.className = 'kaart-foto-slider';

    geldigeFotos.forEach(function(fotoUrl, index) {
      var slideItem = document.createElement('div');
      slideItem.className = 'kaart-slide-item';

      var img = document.createElement('img');
      img.src = fotoUrl;
      img.alt = isPlaceholder ? ('Illustratie ' + plek.type) : (plek.naam + ' foto ' + (index + 1));
      img.className = 'kaart-slide-img';
      img.loading = 'lazy';
      img.decoding = 'async';
      img.onerror = function() {
        if (!isPlaceholder && this.src.indexOf(standaardFoto) === -1) {
          this.src = standaardFoto;
        } else {
          slideItem.remove();
          if (slider.children.length === 0) {
            mediaBox.remove();
            kaartje.classList.remove('met-foto-rechts');
          }
        }
      };
      slideItem.appendChild(img);
      slider.appendChild(slideItem);
    });

    // Voorkom dat swipen/slepen op de foto het kaartje opent
    slider.addEventListener('click', function(e) {
      if (geldigeFotos.length > 1) {
        e.stopPropagation();
      }
    });

    mediaBox.appendChild(slider);

    if (isPlaceholder) {
      var illustratiePil = document.createElement('button');
      illustratiePil.type = 'button';
      illustratiePil.className = 'foto-illustratie-pil';
      illustratiePil.title = 'Heb jij een echte foto van ' + plek.naam + '? Klik om door te sturen';
      illustratiePil.innerHTML =
        '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path><circle cx="12" cy="13" r="4"></circle></svg>' +
        '<span class="pil-tekst-standaard">Illustratie</span>' +
        '<span class="pil-tekst-hover">Foto insturen?</span>';
      illustratiePil.addEventListener('click', function(e) {
        e.stopPropagation();
        openSuggestieVoorWijziging(plek);
      });
      mediaBox.appendChild(illustratiePil);
    }

    // Bolletjes + klikbare pijltjes (‹ en ›) voor op desktop
    if (geldigeFotos.length > 1) {
      var dots = document.createElement('div');
      dots.className = 'foto-dots';
      geldigeFotos.forEach(function(_, idx) {
        var dot = document.createElement('span');
        dot.className = 'foto-dot' + (idx === 0 ? ' actief' : '');
        dots.appendChild(dot);
      });
      mediaBox.appendChild(dots);

      var vorigeKnop = document.createElement('button');
      vorigeKnop.type = 'button';
      vorigeKnop.className = 'foto-pijl vorige';
      vorigeKnop.setAttribute('aria-label', 'Vorige foto');
      vorigeKnop.innerHTML = '&#8249;';

      var volgendeKnop = document.createElement('button');
      volgendeKnop.type = 'button';
      volgendeKnop.className = 'foto-pijl volgende';
      volgendeKnop.setAttribute('aria-label', 'Volgende foto');
      volgendeKnop.innerHTML = '&#8250;';

      function bladerFoto(richting, e) {
        e.stopPropagation();
        var breedte = slider.clientWidth || 1;
        var huidig = Math.round(slider.scrollLeft / breedte);
        var nieuw = (huidig + richting + geldigeFotos.length) % geldigeFotos.length;
        slider.scrollTo({ left: nieuw * breedte, behavior: 'smooth' });
      }

      vorigeKnop.addEventListener('click', function(e) { bladerFoto(-1, e); });
      volgendeKnop.addEventListener('click', function(e) { bladerFoto(1, e); });

      mediaBox.appendChild(vorigeKnop);
      mediaBox.appendChild(volgendeKnop);

      slider.addEventListener('scroll', function() {
        var breedte = slider.clientWidth || 1;
        var actiefIdx = Math.round(slider.scrollLeft / breedte);
        dots.querySelectorAll('.foto-dot').forEach(function(d, i) {
          d.classList.toggle('actief', i === actiefIdx);
        });
      }, { passive: true });
    }

    // Witte afstand-pil onderaan rechts in de foto
    if (referentieLocatie && plek.afstand !== undefined) {
      var afstandPil = document.createElement('span');
      afstandPil.className = 'foto-afstand-pil';
      afstandPil.innerHTML = kleinePinSvg + ' ' + formatteerAfstandTekst(plek);
      mediaBox.appendChild(afstandPil);
    }

    kaartje.appendChild(mediaBox);


    // Hover & Klik interactie (met korte vertraging zodat scrollen niet hapert)
    var kaartHoverTimer = null;

    kaartje.addEventListener('mouseenter', function() {
      clearTimeout(kaartHoverTimer);
      kaartHoverTimer = setTimeout(function() {
        pinnetjesLaag.eachLayer(function(marker) {
          if (marker.plekSlug !== plekSlug) return;
          var zichtbaar = pinnetjesLaag.getVisibleParent(marker);
          if (!zichtbaar || !zichtbaar._icon) return;

          if (zichtbaar === marker) {
            zichtbaar._icon.classList.add('pin-actief');
          } else {
            zichtbaar._icon.classList.add('cluster-actief');
          }
        });
      }, 80);
    });

    kaartje.addEventListener('mouseleave', function() {
      clearTimeout(kaartHoverTimer);
      pinnetjesLaag.eachLayer(function(marker) {
        if (marker.plekSlug !== plekSlug) return;
        var zichtbaar = pinnetjesLaag.getVisibleParent(marker);
        if (!zichtbaar || !zichtbaar._icon) return;

        zichtbaar._icon.classList.remove('pin-actief', 'cluster-actief');
      });
    });

    kaartje.addEventListener('click', function() {
    markeerKaartjeInLijst(plekSlug, false);

      if (window.innerWidth <= 850) {
        openRestaurantModal(plek);
        return;
      }

      pinnetjesLaag.eachLayer(function(marker) {
        if (marker.plekSlug === plekSlug) {
          automatischeKaartBeweging = true;
          pinnetjesLaag.zoomToShowLayer(marker, function() {
            marker.openPopup();
            setTimeout(function() {
              automatischeKaartBeweging = false;
            }, 150);
          });
        }
      });
    });

  return kaartje;
}

// =====================================
// PINNETJES OP DE KAART
// =====================================

function haalStandaardFoto(plek) {
  var cat = (plek.categorie || 'buiten').toLowerCase();
  return 'images/' + (cat === 'binnen' || cat === 'beide' ? cat : 'buiten') + '.jpg';
}

function toonPinnetjes(resultaten) {
  markersWordenVerverst = true;
  pinnetjesLaag.clearLayers();
  markersWordenVerverst = false;

  resultaten.forEach(function(plek) {
    var marker = L.marker(
      [plek.lat, plek.lng],
      {
        icon: maakSpeeltuinIcoon(plek.categorie)
      }
    );

        var plekSlug = maakRestaurantSlug(plek);
    marker.plekSlug = plekSlug;

    var statusHtml = maakStatusBadgeHtml(plek);

    var vorkjesPopupHtml = '';
    if (plek.vorkjesAantal > 0) {
      vorkjesPopupHtml = ' <span class="vorkjes-lijst-badge">' +
        maakVorkSvg(12) + ' ' + plek.vorkjesGemiddelde.toFixed(1).replace('.', ',') +
        ' (' + plek.vorkjesAantal + ')</span>';
    }

        var afstandHtml = '';
    if (referentieLocatie && plek.afstand !== undefined) {
      afstandHtml = ' <span class="afstand-badge">' + iconen.auto + formatteerAfstandTekst(plek) + '</span>';
    }

    var popupInhoud = document.createElement('div');
    popupInhoud.className = 'kaart-popup';

    var popupStandaardFoto = haalStandaardFoto(plek);
    var echtePopupFotos = plek.fotos || [];
    var isPopupPlaceholder = echtePopupFotos.length === 0;
    var popupFotos = isPopupPlaceholder ? [popupStandaardFoto] : echtePopupFotos;

    var popupMediaBox = document.createElement('div');
    popupMediaBox.className = 'popup-media-box';

    var popupSlider = document.createElement('div');
    popupSlider.className = 'kaart-foto-slider';

    popupFotos.forEach(function(fotoUrl, index) {
      var popupImg = document.createElement('img');
      popupImg.src = fotoUrl;
      popupImg.alt = isPopupPlaceholder ? ('Illustratie ' + plek.type) : ('Foto ' + (index + 1) + ' van ' + plek.naam);
      popupImg.className = 'kaart-slide-img';
      popupImg.onerror = function() {
        if (!isPopupPlaceholder && this.src.indexOf(popupStandaardFoto) === -1) {
          this.src = popupStandaardFoto;
        } else {
          this.remove();
          if (popupSlider.children.length === 0) {
            popupMediaBox.remove();
          }
        }
      };
      popupSlider.appendChild(popupImg);
    });

    popupMediaBox.appendChild(popupSlider);

    if (isPopupPlaceholder) {
      var popupIllustratiePil = document.createElement('button');
      popupIllustratiePil.type = 'button';
      popupIllustratiePil.className = 'foto-illustratie-pil';
      popupIllustratiePil.title = 'Heb jij een echte foto van ' + plek.naam + '? Klik om door te sturen';
      popupIllustratiePil.innerHTML =
        '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path><circle cx="12" cy="13" r="4"></circle></svg>' +
        '<span class="pil-tekst-standaard">Illustratie</span>' +
        '<span class="pil-tekst-hover">Foto insturen?</span>';
      popupIllustratiePil.addEventListener('click', function(e) {
        e.stopPropagation();
        openSuggestieVoorWijziging(plek);
      });
      popupMediaBox.appendChild(popupIllustratiePil);
    }

    if (popupFotos.length > 1) {
      var popupDots = document.createElement('div');
      popupDots.className = 'foto-dots';
      popupFotos.forEach(function(_, idx) {
        var dot = document.createElement('span');
        dot.className = 'foto-dot' + (idx === 0 ? ' actief' : '');
        popupDots.appendChild(dot);
      });
      popupMediaBox.appendChild(popupDots);

      var popupVorige = document.createElement('button');
      popupVorige.type = 'button';
      popupVorige.className = 'foto-pijl vorige';
      popupVorige.setAttribute('aria-label', 'Vorige foto');
      popupVorige.innerHTML = '&#8249;';

      var popupVolgende = document.createElement('button');
      popupVolgende.type = 'button';
      popupVolgende.className = 'foto-pijl volgende';
      popupVolgende.setAttribute('aria-label', 'Volgende foto');
      popupVolgende.innerHTML = '&#8250;';

      function bladerPopupFoto(richting, e) {
        e.stopPropagation();
        var breedte = popupSlider.clientWidth || 1;
        var huidig = Math.round(popupSlider.scrollLeft / breedte);
        var nieuw = (huidig + richting + popupFotos.length) % popupFotos.length;
        popupSlider.scrollTo({ left: nieuw * breedte, behavior: 'smooth' });
      }

      popupVorige.addEventListener('click', function(e) { bladerPopupFoto(-1, e); });
      popupVolgende.addEventListener('click', function(e) { bladerPopupFoto(1, e); });

      popupMediaBox.appendChild(popupVorige);
      popupMediaBox.appendChild(popupVolgende);

      popupSlider.addEventListener('scroll', function() {
        var breedte = popupSlider.clientWidth || 1;
        var actiefIdx = Math.round(popupSlider.scrollLeft / breedte);
        popupDots.querySelectorAll('.foto-dot').forEach(function(d, i) {
          d.classList.toggle('actief', i === actiefIdx);
        });
      }, { passive: true });
    }

    popupInhoud.appendChild(popupMediaBox);


    var popupBody = document.createElement('div');
    popupBody.className = 'popup-body';

    popupBody.innerHTML =
      '<div class="popup-top">' +
        '<span class="popup-gemeente">' + kleinePinSvg + '<span>' + escapeHtml(plek.gemeente) + '</span>' + afstandHtml + '</span>' +
        '<h3>' + escapeHtml(plek.naam) + vorkjesPopupHtml + '</h3>' +
        '<div style="display:flex; flex-wrap:wrap; gap:5px; align-items:center;">' +
          '<span class="popup-speel-badge speel-' + escapeHtml(plek.categorie || 'buiten') + '">' + escapeHtml(plek.type) + '</span>' +
          statusHtml +
        '</div>' +
      '</div>' +
      '<p class="popup-info">' + escapeHtml(plek.info) + '</p>';

    var infoKnop = document.createElement('button');
    infoKnop.type = 'button';
    infoKnop.className = 'popup-knop';
    infoKnop.textContent = 'Meer informatie →';
    infoKnop.addEventListener('click', function() {
      openRestaurantModal(plek);
    });

    popupBody.appendChild(infoKnop);
    popupInhoud.appendChild(popupBody);

        marker.bindPopup(popupInhoud, {
      maxWidth: window.innerWidth <= 500 ? 235 : 295,
      autoPanPaddingTopLeft: L.point(16, 56),
      autoPanPaddingBottomRight: L.point(16, 16),
      className: 'custom-leaflet-popup'
    });


    var hoverScrollTimer = null;

    marker.on('mouseover', function() {
      document.querySelectorAll('.restaurant-kaart').forEach(function(kaartje) {
        if (kaartje.dataset.slug === plekSlug) {
          kaartje.classList.add('kaart-hover');
          clearTimeout(hoverScrollTimer);
          hoverScrollTimer = setTimeout(function() {
            kaartje.scrollIntoView({ behavior: 'auto', block: 'nearest' });
          }, 250);
        }
      });
    });

    marker.on('mouseout', function() {
      clearTimeout(hoverScrollTimer);
      document.querySelectorAll('.restaurant-kaart.kaart-hover').forEach(function(kaartje) {
        kaartje.classList.remove('kaart-hover');
      });
    });

    marker.on('click', function() {
      markeerKaartjeInLijst(plekSlug, true);
    });

    marker.addTo(pinnetjesLaag);

    if (geselecteerdRestaurantSlug === plekSlug) {
      setTimeout(function() {
        if (kaart.getBounds().contains([plek.lat, plek.lng])) {
          marker.openPopup();
        }
      }, 0);
    }
  });
}


// =====================================
// IN MIJN BUURT (GPS) & HEEL DE REGIO
// =====================================

function stelLocatieInOpKaart(lat, lng, label, isGps) {
  referentieLocatie = { lat: lat, lng: lng, label: label, isGps: isGps };
  gefocusdRestaurantNaam = null;
  toonStatusMelding('');

  gebruikerLaag.clearLayers();
  var blauwIcoon = L.divIcon({
    className: 'gebruiker-pin',
    iconSize: L.point(18, 18),
    iconAnchor: L.point(9, 9)
  });
  L.marker([lat, lng], { icon: blauwIcoon })
    .bindPopup('<b>' + (isGps ? 'Jouw huidige locatie' : escapeHtml(label)) + '</b>')
    .addTo(gebruikerLaag);

  var resultatenSectie = document.getElementById('resultaten');
  var isMobielLijst = window.innerWidth <= 850 && resultatenSectie && resultatenSectie.classList.contains('toon-lijst');

  verplaatsKaartAutomatisch(function() {
    kaart.invalidateSize(true);
    kaart.setView([lat, lng], 12, { animate: false });
  });

  filterOpKaartGebied = !isMobielLijst;
  pasFiltersToe(true);

  setTimeout(function() {
    verplaatsKaartAutomatisch(function() {
      kaart.invalidateSize(true);
      kaart.setView([lat, lng], 12, { animate: false });
    });
    if (!isMobielLijst) {
      pasFiltersToe(true);
    }
  }, 250);
}

function zoekInMijnBuurt() {
  if (!navigator.geolocation) {
    toonStatusMelding('Je browser ondersteunt geen locatiebepaling.');
    return;
  }

  toonStatusMelding('Bezig met het ophalen van je locatie...', true);

  navigator.geolocation.getCurrentPosition(
    function(positie) {
      opgeslagenZoekterm = '';
      var invoerVeld = document.getElementById('zoekGemeente');
      if (invoerVeld) invoerVeld.value = '';

      stelLocatieInOpKaart(positie.coords.latitude, positie.coords.longitude, 'Jouw locatie', true);
    },
    function() {
      toonStatusMelding('Kon je locatie niet ophalen. Controleer of je locatietoegang hebt toegestaan.');
    }
  );
}

function toonHeelDeRegio() {
  filterOpKaartGebied = false;
  gefocusdRestaurantNaam = null;
  geselecteerdRestaurantSlug = null;
  pasFiltersToe(false);
}

// =====================================
// FILTERVENSTER, KNOPPEN & RESET
// =====================================

function openFilterVenster() {
  var venster = document.getElementById('filterVenster');
  if (!venster) return;
  laatstActiefElement = document.activeElement;
  venster.classList.add('open');
  document.body.style.overflow = 'hidden';
  updateFilterVensterKnopTekst();

  var sluitKnop = document.getElementById('filterVensterSluitKnop');
  if (sluitKnop) sluitKnop.focus();
}

function sluitFilterVenster() {
  var venster = document.getElementById('filterVenster');
  if (!venster || !venster.classList.contains('open')) return;
  venster.classList.remove('open');
  document.body.style.overflow = '';

  if (laatstActiefElement && typeof laatstActiefElement.focus === 'function') {
    laatstActiefElement.focus();
  }
}

function wisselFiltersPaneel() {
  openFilterVenster();
}

function updateFilterVensterKnopTekst() {
  var knop = document.getElementById('filterVensterToonKnop');
  if (!knop) return;
  var aantal = haalGefilterdeAdressen().length;
  knop.textContent = 'Toon ' + aantal + ' adresje' + (aantal === 1 ? '' : 's');
}

function updateActieveFilterTeller() {
  var aantal = 0;
  if (gekozenSpeelFilter !== 'alles') aantal++;
  if (document.getElementById('kindermenu').checked) aantal++;
  if (document.getElementById('kinderstoelen').checked) aantal++;
  if (document.getElementById('verschoontafel').checked) aantal++;
  if (document.getElementById('nuOpen') && document.getElementById('nuOpen').checked) aantal++;

  ['actieveFilterTeller', 'mobielFilterTeller'].forEach(function(id) {
    var teller = document.getElementById(id);
    if (!teller) return;
    if (aantal > 0) {
      teller.textContent = aantal;
      teller.style.display = 'inline-block';
    } else {
      teller.style.display = 'none';
    }
  });

  var mobHoofdKnop = document.getElementById('mobielFilterHoofdKnop');
  if (mobHoofdKnop) {
    mobHoofdKnop.classList.toggle('heeft-filters', aantal > 0);
  }

  document.querySelectorAll('[data-legenda-filter]').forEach(function(knop) {
    knop.classList.toggle('actief', knop.dataset.legendaFilter === gekozenSpeelFilter);
  });

  updateFilterVensterKnopTekst();
}

function toggleLegendaFilter(categorie) {
  var nieuwFilter = (gekozenSpeelFilter === categorie) ? 'alles' : categorie;
  var doelKnop = document.querySelector('.filter-knop[data-speel-optie="' + nieuwFilter + '"]');
  wijzigSpeelFilter(nieuwFilter, doelKnop);
}

function wijzigSpeelFilter(filter, knop) {
  gekozenSpeelFilter = filter;
  document.querySelectorAll('.filter-knop').forEach(function(b) {
    b.classList.remove('actief');
  });
  if (knop) knop.classList.add('actief');
  pasFiltersToe(true);
}

function resetFilters() {
  referentieLocatie = null;
  gebruikerLaag.clearLayers();
  filterOpKaartGebied = false;
  opgeslagenZoekterm = '';
  gefocusdRestaurantNaam = null;
  geselecteerdRestaurantSlug = null;
  toonStatusMelding('');

  document.getElementById('zoekGemeente').value = '';
  updateZoekWisKnop();
  document.getElementById('kindermenu').checked = false;
  document.getElementById('kinderstoelen').checked = false;
  document.getElementById('verschoontafel').checked = false;
    var nuOpenBox = document.getElementById('nuOpen');
  if (nuOpenBox) nuOpenBox.checked = false;


  gekozenSpeelFilter = 'alles';

  document.querySelectorAll('.filter-knop')
    .forEach(function(knop) {
      knop.classList.remove('actief');
    });

    var eersteKnop = document.querySelector('.filter-knop');
  if (eersteKnop) {
    eersteKnop.classList.add('actief');
  }

  pasFiltersToe(false);
}

// =====================================
// DETAILVENSTER OPENEN & SLUITEN
// =====================================

function openRestaurantModal(plek) {
  laatstActiefElement = document.activeElement;

  var details = document.getElementById('restaurantDetails');
  details.innerHTML = '';

  var modalStandaardFoto = haalStandaardFoto(plek);
  var echteModalFotos = plek.fotos || [];
  var isModalPlaceholder = echteModalFotos.length === 0;
  var modalFotos = isModalPlaceholder ? [modalStandaardFoto] : echteModalFotos;

  var modalMediaBox = document.createElement('div');
  modalMediaBox.className = 'modal-media-box';

  var modalSlider = document.createElement('div');
  modalSlider.className = 'kaart-foto-slider';

  modalFotos.forEach(function(fotoUrl, index) {
    var modalImg = document.createElement('img');
    modalImg.src = fotoUrl;
    modalImg.alt = isModalPlaceholder ? ('Illustratie ' + plek.type) : ('Foto ' + (index + 1) + ' van ' + plek.naam);
    modalImg.className = 'kaart-slide-img';
    if (!isModalPlaceholder) {
      modalImg.addEventListener('click', function() {
        openFotoLightbox(modalFotos, index, plek.naam);
      });
    }
    modalImg.onerror = function() {
      if (!isModalPlaceholder && this.src.indexOf(modalStandaardFoto) === -1) {
        this.src = modalStandaardFoto;
      } else {
        this.remove();
        if (modalSlider.children.length === 0) {
          modalMediaBox.remove();
        }
      }
    };
    modalSlider.appendChild(modalImg);
  });

  modalMediaBox.appendChild(modalSlider);

  if (isModalPlaceholder) {
    var cameraSvg = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"></path><circle cx="12" cy="13" r="4"></circle></svg>';
    var placeholderBadge = document.createElement('button');
    placeholderBadge.type = 'button';
    placeholderBadge.className = 'placeholder-foto-badge';
    placeholderBadge.innerHTML = cameraSvg + '<span>Illustratieve foto · <strong>Heb jij een echte foto?</strong></span>';
    placeholderBadge.addEventListener('click', function() {
      sluitRestaurantModal();
      openSuggestieVoorWijziging(plek);
    });
    modalMediaBox.appendChild(placeholderBadge);
  } else {
    var vergrotenHint = document.createElement('span');
    vergrotenHint.className = 'detail-vergroten-hint modal-vergroten-hint';
    vergrotenHint.setAttribute('aria-hidden', 'true');
    vergrotenHint.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line><line x1="11" y1="8" x2="11" y2="14"></line><line x1="8" y1="11" x2="14" y2="11"></line></svg><span>Vergroten</span>';
    modalMediaBox.appendChild(vergrotenHint);
  }

  if (modalFotos.length > 1) {
    var modalDots = document.createElement('div');
    modalDots.className = 'foto-dots';
    modalFotos.forEach(function(_, idx) {
      var dot = document.createElement('span');
      dot.className = 'foto-dot' + (idx === 0 ? ' actief' : '');
      modalDots.appendChild(dot);
    });
    modalMediaBox.appendChild(modalDots);

    var modalVorige = document.createElement('button');
    modalVorige.type = 'button';
    modalVorige.className = 'foto-pijl vorige';
    modalVorige.setAttribute('aria-label', 'Vorige foto');
    modalVorige.innerHTML = '&#8249;';

    var modalVolgende = document.createElement('button');
    modalVolgende.type = 'button';
    modalVolgende.className = 'foto-pijl volgende';
    modalVolgende.setAttribute('aria-label', 'Volgende foto');
    modalVolgende.innerHTML = '&#8250;';

    function bladerModalFoto(richting) {
      var breedte = modalSlider.clientWidth || 1;
      var huidig = Math.round(modalSlider.scrollLeft / breedte);
      var nieuw = (huidig + richting + modalFotos.length) % modalFotos.length;
      modalSlider.scrollTo({ left: nieuw * breedte, behavior: 'smooth' });
    }

    modalVorige.addEventListener('click', function() { bladerModalFoto(-1); });
    modalVolgende.addEventListener('click', function() { bladerModalFoto(1); });

    modalMediaBox.appendChild(modalVorige);
    modalMediaBox.appendChild(modalVolgende);

    modalSlider.addEventListener('scroll', function() {
      var breedte = modalSlider.clientWidth || 1;
      var actiefIdx = Math.round(modalSlider.scrollLeft / breedte);
      modalDots.querySelectorAll('.foto-dot').forEach(function(d, i) {
        d.classList.toggle('actief', i === actiefIdx);
      });
    }, { passive: true });
  }

  details.appendChild(modalMediaBox);

  var header = document.createElement('div');
  header.className = 'modal-header';

  var titel = document.createElement('h2');
  titel.textContent = plek.naam;

  var titelVorkBadge = document.createElement('span');
  titelVorkBadge.className = 'vorkjes-lijst-badge';
  titelVorkBadge.style.fontSize = '13px';
  titelVorkBadge.style.padding = '3px 10px';

  function updateTitelVorkBadge() {
    if (plek.vorkjesAantal > 0) {
      titelVorkBadge.style.display = 'inline-flex';
      titelVorkBadge.innerHTML = maakVorkSvg(14) + ' ' + plek.vorkjesGemiddelde.toFixed(1).replace('.', ',') + ' (' + plek.vorkjesAantal + ')';
    } else {
      titelVorkBadge.style.display = 'none';
    }
  }
  updateTitelVorkBadge();
  titel.appendChild(titelVorkBadge);

  var adresRij = document.createElement('div');
  adresRij.className = 'modal-adres-rij';

  var adres = document.createElement('p');
  adres.className = 'modal-adres';
  adres.innerHTML = locatieTekst(plek);


    var kopieerSvg = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>';
  var vinkSvg = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>';

  var kopieerKnop = document.createElement('button');
  kopieerKnop.type = 'button';
  kopieerKnop.className = 'kopieer-adres-knop';
  kopieerKnop.innerHTML = kopieerSvg + '<span>Kopieer</span>';
  kopieerKnop.title = 'Kopieer adres voor Waze of gps';

kopieerKnop.addEventListener('click', function() {
  var ruwAdres = plek.adres || plek.gemeente;
  kopieerTekstNaarKlembord(ruwAdres, function() {
    kopieerKnop.innerHTML = vinkSvg + '<span>Gekopieerd</span>';
    kopieerKnop.classList.add('gekopieerd');
    setTimeout(function() {
      kopieerKnop.innerHTML = kopieerSvg + '<span>Kopieer</span>';
      kopieerKnop.classList.remove('gekopieerd');
    }, 2000);
  });
});


  adresRij.appendChild(adres);
  adresRij.appendChild(kopieerKnop);

  var badges = document.createElement('div');
  badges.className = 'modal-badges';

  var speelBadge = document.createElement('span');
speelBadge.className = 'badge-speel speel-' + (plek.categorie || 'buiten');
speelBadge.textContent = plek.type;

  var mapsUrl = veiligeUrl(plek.googleMaps) ||
    'https://google.com/maps/search/' + '?api=1&query=' +
    encodeURIComponent(plek.naam + ' ' + plek.gemeente);

  var reviewBadge = document.createElement('a');
  reviewBadge.className = 'badge-reviews';
  reviewBadge.href = mapsUrl;
  reviewBadge.target = '_blank';
  reviewBadge.rel = 'noopener noreferrer';
  reviewBadge.innerHTML = iconen.ster + 'Google-beoordelingen ↗';

  badges.appendChild(speelBadge);

  var openStatus = haalOpenStatus(plek.openingsuren);
  if (openStatus) {
    var statusBadge = document.createElement('span');
    statusBadge.className = 'status-badge ' + (openStatus.open ? 'open' : 'gesloten');
    statusBadge.innerHTML = openStatus.tekst;
    badges.appendChild(statusBadge);
  }

    if (referentieLocatie && plek.afstand !== undefined) {
    var afstandBadge = document.createElement('span');
    afstandBadge.className = 'badge-speel';
    var vanafTekst = referentieLocatie.isGps ? ' van jou' : ' van ' + escapeHtml(referentieLocatie.label);
    afstandBadge.innerHTML = iconen.auto + formatteerAfstandTekst(plek) + vanafTekst;
    badges.appendChild(afstandBadge);
  }
  badges.appendChild(reviewBadge);

  header.appendChild(titel);
  header.appendChild(adresRij);
  header.appendChild(badges);
  details.appendChild(header);



  var infoSectie = document.createElement('div');
  infoSectie.className = 'modal-sectie';

  var infoTitel = document.createElement('h3');
  infoTitel.textContent = 'Over deze locatie';

  var infoTekst = document.createElement('p');
  infoTekst.textContent = plek.info;

  infoSectie.appendChild(infoTitel);
  infoSectie.appendChild(infoTekst);
  details.appendChild(infoSectie);

  var voorzSectie = document.createElement('div');
  voorzSectie.className = 'modal-sectie';

  var voorzTitel = document.createElement('h3');
  voorzTitel.textContent = 'Kindvriendelijke voorzieningen';

  var grid = document.createElement('div');
  grid.className = 'voorzieningen-grid';

  function maakTegel(icoon, naam, waarde) {
    var extraKlasse = waarde === true ? ' aanwezig' : (waarde === false ? ' niet-aanwezig' : '');
    var tegel = document.createElement('div');
    tegel.className = 'voorziening-tegel' + extraKlasse;

    var status = waarde === true ? 'Aanwezig' : (waarde === false ? 'Niet aanwezig' : 'Onbekend');
    var icoonKleur = waarde === false ? '#b84a4a' : '#2b7a78';
    tegel.innerHTML = '<span style="color:' + icoonKleur + '; display:inline-block; margin-bottom:2px;">' + icoon + '</span><strong>' + naam + '</strong><span>' + status + '</span>';
    return tegel;
  }

  grid.appendChild(maakTegel(iconen.bestek.replace(/13/g, '22').replace('margin-right:4px;', ''), 'Kindermenu', plek.kindermenu));
  grid.appendChild(maakTegel(iconen.stoel.replace(/13/g, '22').replace('margin-right:4px;', ''), 'Kinderstoelen', plek.kinderstoelen));
  grid.appendChild(maakTegel(iconen.baby.replace(/13/g, '22').replace('margin-right:4px;', ''), 'Verschoontafel', plek.verschoontafel));


  voorzSectie.appendChild(voorzTitel);
  voorzSectie.appendChild(grid);
  details.appendChild(voorzSectie);

        // ---> NIEUW: Openingsuren (schoonmaken, Engels -> Nederlands + 24u notatie) <---
  if (plek.openingsuren && String(plek.openingsuren).trim() !== '') {
    var urenSectie = document.createElement('div');
    urenSectie.className = 'modal-sectie';

    var urenTitel = document.createElement('h3');
    urenTitel.textContent = 'Openingsuren';

    var urenLijst = document.createElement('div');
    urenLijst.className = 'openingsuren-lijst';

    var dagenKort = ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'];
    var vandaagKort = dagenKort[new Date().getDay()];

    // Zet 12-uurs AM/PM tijden (bijv. 11:30 AM - 10:00 PM) om naar 24-uurs notatie
        function formatteerTijden(tekst) {
      return tekst
        .replace(/(\d{1,2}):(\d{2})\s*(AM|PM)?\s*(?:-|–|—)\s*(\d{1,2}):(\d{2})\s*(AM|PM)?/gi,
          function(_, u1, m1, ap1, u2, m2, ap2) {
            var startUur = parseInt(u1, 10);
            var eindUur = parseInt(u2, 10);
            var eindAp = (ap2 || '').toUpperCase();
            var startAp = (ap1 || eindAp).toUpperCase();

            if (startAp === 'PM' && startUur < 12) startUur += 12;
            if (startAp === 'AM' && startUur === 12) startUur = 0;

            if (eindAp === 'PM' && eindUur < 12) eindUur += 12;
            if (eindAp === 'AM' && eindUur === 12) eindUur = 0;

            return (startUur < 10 ? '0' + startUur : startUur) + ':' + m1 + ' - ' +
                   (eindUur < 10 ? '0' + eindUur : eindUur) + ':' + m2;
          }
        )
        .replace(/Open 24 hours/gi, '24 uur geopend');
    }


    // Maak ruwe JSON-array tekst (zoals ["Monday: ...","Tuesday: ..."]) eerst helemaal schoon
    var ruweTekst = String(plek.openingsuren)
      .replace(/^\s*\[|\]\s*$/g, '') // Verwijder [ aan het begin en ] op het einde
      .replace(/"\s*,\s*"/g, '\n')    // Vervang "," tussen twee dagen door een nieuwe regel
      .replace(/"/g, '')              // Verwijder alle overige aanhalingstekens
      .trim();

    // Knip de tekst netjes op vóór elke Engelse of Nederlandse dagnaam
    var regels = ruweTekst
      .replace(/\s*(\||;|\n|\r)\s*/g, '\n')
      .replace(/,?\s*\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun|maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag|ma|di|wo|woe|do|vr|vrij|za|zat|zo|zon)(?=\s*:|\s+\d|\s+closed|\s+gesloten|\s+open)/gi, '\n$1')
      .split('\n');

    regels.forEach(function(regel) {
      var tekst = regel.replace(/^[,;\s-]+/, '').trim();
      if (!tekst) return;

      var rij = document.createElement('div');
      rij.className = 'openingsuur-rij';

      var match = tekst.match(/^(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun|maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag|ma|di|wo|woe|do|vr|vrij|za|zat|zo|zon)\s*:?\s*(.*)$/i);

      if (match) {
                var gevondenDag = match[1].toLowerCase();
        var tijdTekst = match[2].trim();


        var dagMap = {
          'mon': 'Maandag', 'monday': 'Maandag', 'ma': 'Maandag', 'maandag': 'Maandag',
          'tue': 'Dinsdag', 'tues': 'Dinsdag', 'tuesday': 'Dinsdag', 'di': 'Dinsdag', 'dinsdag': 'Dinsdag',
          'wed': 'Woensdag', 'wednesday': 'Woensdag', 'wo': 'Woensdag', 'woe': 'Woensdag', 'woensdag': 'Woensdag',
          'thu': 'Donderdag', 'thur': 'Donderdag', 'thurs': 'Donderdag', 'thursday': 'Donderdag', 'do': 'Donderdag', 'donderdag': 'Donderdag',
          'fri': 'Vrijdag', 'friday': 'Vrijdag', 'vr': 'Vrijdag', 'vrij': 'Vrijdag', 'vrijdag': 'Vrijdag',
          'sat': 'Zaterdag', 'saturday': 'Zaterdag', 'za': 'Zaterdag', 'zat': 'Zaterdag', 'zaterdag': 'Zaterdag',
          'sun': 'Zondag', 'sunday': 'Zondag', 'zo': 'Zondag', 'zon': 'Zondag', 'zondag': 'Zondag'
        };

        var mooieDagNaam = dagMap[gevondenDag] || (gevondenDag.charAt(0).toUpperCase() + gevondenDag.slice(1));

        if (mooieDagNaam.toLowerCase().startsWith(vandaagKort)) {
          rij.classList.add('vandaag');
        }

        var dagSpan = document.createElement('span');
        dagSpan.className = 'uur-dag';
        dagSpan.textContent = mooieDagNaam;

        var tijdSpan = document.createElement('span');
        tijdSpan.className = 'uur-tijd';

        if (!tijdTekst || tijdTekst.toLowerCase().includes('closed') || tijdTekst.toLowerCase().includes('gesloten')) {
          tijdSpan.classList.add('gesloten');
          tijdSpan.textContent = 'Gesloten';
        } else {
          var netteTijd = formatteerTijden(tijdTekst);
          tijdSpan.innerHTML = netteTijd.replace(/,\s*/g, '<br>');
        }

        rij.appendChild(dagSpan);
        rij.appendChild(tijdSpan);
      } else {
        rij.textContent = formatteerTijden(tekst);
      }

      urenLijst.appendChild(rij);
    });

            var infoSvg = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#2b7a78" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0; margin-top:1px;" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>';

    var urenOpmerking = document.createElement('p');
    urenOpmerking.className = 'openingsuren-opmerking';
    urenOpmerking.innerHTML = infoSvg + '<span>Opgelet: tijdens schoolvakanties en op feestdagen kunnen de openingsuren afwijken.</span>';


    urenSectie.appendChild(urenTitel);
    urenSectie.appendChild(urenLijst);
    urenSectie.appendChild(urenOpmerking);
    details.appendChild(urenSectie);

  }
  // ---> EINDE NIEUW <---




    // Eigen sectie voor het geven of wijzigen van vorkjes-score
  var vorkSectie = document.createElement('div');
  vorkSectie.className = 'modal-sectie';

  var vorkTitel = document.createElement('h3');
  vorkTitel.textContent = 'Jouw ervaring';

  var vorkBox = document.createElement('div');
  vorkBox.className = 'vorkjes-box';

  var vorkRij = document.createElement('div');
  vorkRij.className = 'vorkjes-rij';

  var vorkTekst = document.createElement('span');
  vorkTekst.className = 'vorkjes-tekst';

    var eigenStem = haalEigenVorkStem(plek.naam, maakRestaurantSlug(plek));

  var wisStemKnop = document.createElement('button');
  wisStemKnop.type = 'button';
  wisStemKnop.className = 'vork-wis-knop';
  wisStemKnop.textContent = 'Score wissen';

  function updateVorkTekst(hoverScore) {
    wisStemKnop.style.display = eigenStem > 0 ? 'inline-block' : 'none';
    if (hoverScore) {
      var labels = ['', '1 vorkje (Matig)', '2 vorkjes (Oké)', '3 vorkjes (Goed)', '4 vorkjes (Heel goed)', '5 vorkjes (Topplek!)'];
      vorkTekst.textContent = labels[hoverScore];
      return;
    }
    if (eigenStem > 0) {
      vorkTekst.textContent = 'Jouw score: ' + eigenStem + '/5 (klik om te wijzigen)';
    } else {
      vorkTekst.textContent = 'Geef dit plekje een score';
    }
  }

  var knoppen = [];
  for (var v = 1; v <= 5; v++) {
    (function(waarde) {
      var knop = document.createElement('button');
      knop.type = 'button';
      knop.className = 'vork-knop' + (waarde <= eigenStem ? ' gevuld' : '');
      knop.innerHTML = maakVorkSvg(22);
      knop.setAttribute('aria-label', waarde + ' van 5 vorkjes');

      knop.addEventListener('mouseenter', function() {
        knoppen.forEach(function(k, idx) {
          k.classList.toggle('hover-actief', idx < waarde);
        });
        updateVorkTekst(waarde);
      });

      knop.addEventListener('mouseleave', function() {
        knoppen.forEach(function(k) {
          k.classList.remove('hover-actief');
        });
        updateVorkTekst(0);
      });

      knop.addEventListener('click', function() {
        if (eigenStem === waarde) return;
        verstuurVorkStem(plek, waarde, function() {
          eigenStem = waarde;
          knoppen.forEach(function(k, idx) {
            k.classList.remove('hover-actief');
            k.classList.toggle('gevuld', idx < waarde);
          });
          updateVorkTekst(0);
          updateTitelVorkBadge();
        });
      });

      knoppen.push(knop);
      vorkRij.appendChild(knop);
    })(v);
  }

  wisStemKnop.addEventListener('click', function() {
    if (eigenStem === 0) return;
    verstuurVorkStem(plek, 0, function() {
      eigenStem = 0;
      knoppen.forEach(function(k) {
        k.classList.remove('hover-actief', 'gevuld');
      });
      updateVorkTekst(0);
      updateTitelVorkBadge();
    });
  });

  updateVorkTekst(0);
  vorkBox.appendChild(vorkRij);
  vorkBox.appendChild(vorkTekst);
  vorkBox.appendChild(wisStemKnop);
  vorkSectie.appendChild(vorkTitel);
  vorkSectie.appendChild(vorkBox);
  details.appendChild(vorkSectie);

    var telSvg = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"></path></svg>';
  var webSvg = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><line x1="2" y1="12" x2="22" y2="12"></line><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path></svg>';
  var routeSvg = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 0 1 0-5 2.5 2.5 0 0 1 0 5z"/></svg>';
  var deelSvg = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"></circle><circle cx="6" cy="12" r="3"></circle><circle cx="18" cy="19" r="3"></circle><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line></svg>';

  var knoppenGroep = document.createElement('div');
  knoppenGroep.className = 'actie-knoppen';

  var belKnop = document.createElement('a');
  belKnop.className = 'actie-knop' + (plek.telefoon ? '' : ' uitgeschakeld');
  belKnop.href = plek.telefoon ? 'tel:' + plek.telefoon.replace(/\s+/g, '') : '#';
  belKnop.innerHTML = telSvg + '<span>' + (plek.telefoon ? plek.telefoon : 'Geen telefoon') + '</span>';

    var geldigeWebsite = veiligeUrl(plek.website);
  var webKnop = document.createElement('a');
  webKnop.className = 'actie-knop' + (geldigeWebsite ? '' : ' uitgeschakeld');
  webKnop.href = geldigeWebsite || '#';
  webKnop.target = '_blank';
  webKnop.rel = 'noopener noreferrer';
  webKnop.innerHTML = webSvg + '<span>' + (geldigeWebsite ? 'Website ↗' : 'Geen website') + '</span>';


  var routeKnop = document.createElement('a');
  routeKnop.className = 'actie-knop primair';
  routeKnop.href = mapsUrl;
  routeKnop.target = '_blank';
  routeKnop.rel = 'noopener noreferrer';
  routeKnop.innerHTML = routeSvg + '<span>Open in Google Maps &amp; route ↗</span>';

  knoppenGroep.appendChild(belKnop);
  knoppenGroep.appendChild(webKnop);
  knoppenGroep.appendChild(routeKnop);

  var deelKnop = document.createElement('button');
  deelKnop.type = 'button';
  deelKnop.className = 'actie-knop deel-knop';
  deelKnop.innerHTML = deelSvg + '<span>Deel dit plekje</span>';
  deelKnop.addEventListener('click', function() {
    deelRestaurant(plek, deelKnop, deelSvg, vinkSvg);
  });

  knoppenGroep.appendChild(deelKnop);
  details.appendChild(knoppenGroep);

  var meldFoutLink = document.createElement('button');
  meldFoutLink.type = 'button';
  meldFoutLink.className = 'meld-fout-link';
  meldFoutLink.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg><span>Foutje melden of wijziging doorgeven</span>';
  meldFoutLink.addEventListener('click', function() {
    sluitRestaurantModal();
    openSuggestieVoorWijziging(plek);
  });
  details.appendChild(meldFoutLink);

  document.getElementById('restaurantModal').style.display = 'flex';
  document.body.style.overflow = 'hidden';

  var sluitKnop = document.getElementById('modalSluitKnop');
  if (sluitKnop) sluitKnop.focus();
}

function sluitRestaurantModal() {
  var modal = document.getElementById('restaurantModal');
  if (modal.style.display === 'none' || modal.style.display === '') return;

  modal.style.display = 'none';
  document.body.style.overflow = '';

  if (window.location.hash && history.replaceState) {
    history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  if (laatstActiefElement && typeof laatstActiefElement.focus === 'function') {
    laatstActiefElement.focus();
  }
}

document.getElementById('restaurantModal')
  .addEventListener('click', function(e) {
    if (e.target === this) {
      sluitRestaurantModal();
    }
  });


// =====================================
// ZOEKACTIE & AUTOCOMPLETE SUGGESTIES
// =====================================

var geselecteerdeSuggestieIndex = -1;
var suggestieZoekTimer = null;
var suggestieCache = {};

function sluitZoekSuggesties() {
  clearTimeout(suggestieZoekTimer);
  var lijst = document.getElementById('zoekSuggesties');
  var invoer = document.getElementById('zoekGemeente');
  if (lijst) {
    lijst.classList.remove('open');
    lijst.innerHTML = '';
  }
  if (invoer) {
    invoer.setAttribute('aria-expanded', 'false');
  }
  geselecteerdeSuggestieIndex = -1;
}

function normaliseerZoektekst(tekst) {
  return String(tekst || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[-']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function haalLokaleSuggesties(zoektekst) {
  var term = normaliseerZoektekst(zoektekst);
  if (term.length < 2) return [];

  var gemeentenStart = [];
  var gemeentenBevat = [];
  var gezieneGemeenten = {};

  // Alle Belgische gemeenten & postcodes uit belgische-gemeenten.js
  if (typeof ALLE_BELGISCHE_GEMEENTEN !== 'undefined') {
    ALLE_BELGISCHE_GEMEENTEN.forEach(function(item) {
      var gem = item.naam;
      var laag = normaliseerZoektekst(gem);
      var uniekeSleutel = laag + '_' + (item.pc || '');
      var postcodeMatch = item.pc && String(item.pc).startsWith(term);
      if (gezieneGemeenten[uniekeSleutel]) return;

      if (laag.startsWith(term) || postcodeMatch) {
        gezieneGemeenten[uniekeSleutel] = true;
        gemeentenStart.push({ tekst: gem, type: item.pc ? 'Gemeente (' + item.pc + ')' : 'Gemeente', lat: item.lat, lng: item.lng });
      } else if (laag.includes(term)) {
        gezieneGemeenten[uniekeSleutel] = true;
        gemeentenBevat.push({ tekst: gem, type: item.pc ? 'Gemeente (' + item.pc + ')' : 'Gemeente', lat: item.lat, lng: item.lng });
      }
    });
  }

  gemeentenStart.sort(function(a, b) { return a.tekst.localeCompare(b.tekst, 'nl'); });
  gemeentenBevat.sort(function(a, b) { return a.tekst.localeCompare(b.tekst, 'nl'); });

  var zakenStart = [];
  var zakenBevat = [];
  var gezieneZaken = {};

  adresjes.forEach(function(plek) {
    var naam = (plek.naam || '').trim();
    if (!naam) return;
    var laag = normaliseerZoektekst(naam);
    if (gezieneZaken[laag]) return;
    gezieneZaken[laag] = true;

    if (laag.startsWith(term)) {
      zakenStart.push({ tekst: naam, type: plek.gemeente || 'Restaurant' });
    } else if (laag.includes(term)) {
      zakenBevat.push({ tekst: naam, type: plek.gemeente || 'Restaurant' });
    }
  });

    return gemeentenStart
    .concat(gemeentenBevat)
    .concat(zakenStart)
    .concat(zakenBevat)
    .slice(0, 7);
}

function renderSuggestieLijst(suggesties) {
  var lijst = document.getElementById('zoekSuggesties');
  var invoer = document.getElementById('zoekGemeente');
  if (!lijst || !invoer) return;

  lijst.innerHTML = '';
  geselecteerdeSuggestieIndex = -1;

  if (suggesties.length === 0) {
    lijst.classList.remove('open');
    invoer.setAttribute('aria-expanded', 'false');
    return;
  }

  suggesties.forEach(function(item) {
    var li = document.createElement('li');
    li.className = 'zoek-suggestie-item';
    li.setAttribute('role', 'option');

    var tekstSpan = document.createElement('span');
    tekstSpan.textContent = item.tekst;

    var labelSpan = document.createElement('span');
    labelSpan.className = 'zoek-suggestie-label';
    labelSpan.textContent = item.type;

    li.appendChild(tekstSpan);
    li.appendChild(labelSpan);

    li.addEventListener('mousedown', function(e) {
      e.preventDefault();
      invoer.blur();
      invoer.value = item.tekst;
      if (item.lat !== undefined && item.lng !== undefined) {
        sluitZoekSuggesties();
        invoer.value = '';
        opgeslagenZoekterm = '';
        stelLocatieInOpKaart(item.lat, item.lng, item.tekst, false);
        scrollNaarResultaten();
      } else {
        var gevondenPlek = adresjes.find(function(p) {
          return (p.naam || '').toLowerCase() === item.tekst.toLowerCase();
        });
        if (gevondenPlek) {
          sluitZoekSuggesties();
          invoer.value = '';
          focusOpRestaurant(gevondenPlek);
        } else {
          sluitZoekSuggesties();
          voerZoekactieUit();
        }
      }
    });

    lijst.appendChild(li);
  });

  lijst.classList.add('open');
  invoer.setAttribute('aria-expanded', 'true');
}

async function haalExtraGemeenteSuggesties(zoektekst, lokaleSuggesties) {
  var term = zoektekst.toLowerCase().trim();
  if (term.length < 3) return;

  var alGezien = {};
  lokaleSuggesties.forEach(function(s) {
    alGezien[s.tekst.toLowerCase()] = true;
  });

  var extraLijst = suggestieCache[term];

  if (!extraLijst) {
    try {
      var url = 'https://' + 'nominatim.openstreetmap.org/search?format=json&addressdetails=1&countrycodes=be&accept-language=nl&limit=6&q=' + encodeURIComponent(zoektekst);
      var res = await fetch(url);
      var data = await res.json();

      extraLijst = [];
      if (Array.isArray(data)) {
        data.forEach(function(plaats) {
          var adr = plaats.address || {};
          var naam = adr.municipality || adr.city || adr.town || adr.village || (plaats.display_name || '').split(',')[0].trim();
          if (!naam) return;

          var laag = naam.toLowerCase();
          if (extraLijst.some(function(x) { return x.tekst.toLowerCase() === laag; })) return;

          var provincie = adr.state || adr.county || 'België';
          extraLijst.push({
            tekst: naam,
            type: provincie,
            lat: parseFloat(plaats.lat),
            lng: parseFloat(plaats.lon)
          });
        });
      }
      suggestieCache[term] = extraLijst;
    } catch (e) {
      return;
    }
  }

  var huidigVeld = document.getElementById('zoekGemeente');
  if (!huidigVeld || huidigVeld.value.toLowerCase().trim() !== term) return;

  var aangevuld = lokaleSuggesties.slice();
  extraLijst.forEach(function(item) {
    if (!alGezien[item.tekst.toLowerCase()] && aangevuld.length < 7) {
      alGezien[item.tekst.toLowerCase()] = true;
      aangevuld.push(item);
    }
  });

  renderSuggestieLijst(aangevuld);
}

function toonZoekSuggesties(zoektekst) {
  clearTimeout(suggestieZoekTimer);
  var lokale = haalLokaleSuggesties(zoektekst);
  renderSuggestieLijst(lokale);

  // Alleen als er lokaal echt niets gevonden is (bijv. een straatnaam), vraag Nominatim
  if (zoektekst.trim().length >= 3 && lokale.length === 0) {
    suggestieZoekTimer = setTimeout(function() {
      haalExtraGemeenteSuggesties(zoektekst, lokale);
    }, 250);
  }
}

function scrollNaarResultaten() {
  var tagsEl = document.getElementById('actieveTags');
  var doelEl = (tagsEl && tagsEl.children.length > 0) ? tagsEl : document.getElementById('resultaten');

  if (doelEl) {
    doelEl.scrollIntoView({
      behavior: 'smooth',
      block: 'start'
    });
  }

  setTimeout(function() {
    kaart.invalidateSize();
  }, 500);
}

function focusOpRestaurant(plek) {
  var plekSlug = maakRestaurantSlug(plek);
  referentieLocatie = null;
  gebruikerLaag.clearLayers();
  opgeslagenZoekterm = '';
  gefocusdRestaurantNaam = plek.naam;
  toonStatusMelding('');
  geselecteerdRestaurantSlug = plekSlug;

  var resultatenSectie = document.getElementById('resultaten');
  var isMobielLijst = window.innerWidth <= 850 && resultatenSectie && resultatenSectie.classList.contains('toon-lijst');

  verplaatsKaartAutomatisch(function() {
    if (!isMobielLijst) kaart.invalidateSize(true);
    kaart.setView([plek.lat, plek.lng], 14, { animate: false });
  });

  filterOpKaartGebied = !isMobielLijst;
  pasFiltersToe(true);
  scrollNaarResultaten();

  setTimeout(function() {
    if (!isMobielLijst) {
      verplaatsKaartAutomatisch(function() {
        kaart.invalidateSize(true);
        kaart.setView([plek.lat, plek.lng], 14, { animate: false });
        pinnetjesLaag.eachLayer(function(marker) {
          if (marker.plekSlug === plekSlug) {
            pinnetjesLaag.zoomToShowLayer(marker, function() {
              marker.openPopup();
            });
          }
        });
      });
    }
    markeerKaartjeInLijst(plekSlug, true);
  }, 300);
}

async function voerZoekactieUit() {
  sluitZoekSuggesties();
  var invoerVeld = document.getElementById('zoekGemeente');
  if (invoerVeld) invoerVeld.blur();
  var ruweInvoer = invoerVeld.value.trim();
  var term = ruweInvoer.toLowerCase();
  invoerVeld.value = '';
  updateZoekWisKnop();

  if (!term) {
    opgeslagenZoekterm = '';
    referentieLocatie = null;
    gebruikerLaag.clearLayers();
    filterOpKaartGebied = false;
    pasFiltersToe(false);
    return;
  }

  // 1A. Check eerst op een EXACTE restaurantnaam
  var exactRestaurant = adresjes.find(function(p) {
    return normaliseerZoektekst(p.naam) === normaliseerZoektekst(term);
  });
  if (exactRestaurant) {
    focusOpRestaurant(exactRestaurant);
    return;
  }

  // 1B. Check daarna op een EXACTE gemeentenaam of postcode
  if (typeof ALLE_BELGISCHE_GEMEENTEN !== 'undefined') {
    var exacteGemeente = ALLE_BELGISCHE_GEMEENTEN.find(function(item) {
      return normaliseerZoektekst(item.naam) === normaliseerZoektekst(term) || String(item.pc) === term;
    });

    if (exacteGemeente) {
      opgeslagenZoekterm = '';
      stelLocatieInOpKaart(exacteGemeente.lat, exacteGemeente.lng, exacteGemeente.naam, false);
      scrollNaarResultaten();
      return;
    }
  }

  // 1C. Check pas daarna op een GEDEELTELIJKE restaurantnaam
  var deelRestaurant = adresjes.find(function(p) {
    return normaliseerZoektekst(p.naam).includes(normaliseerZoektekst(term));
  });
  if (deelRestaurant) {
    focusOpRestaurant(deelRestaurant);
    return;
  }

  toonStatusMelding('Bezig met zoeken rond ' + ruweInvoer + '...', true);

  // 3. Zoek elke Belgische gemeente/postcode op via OpenStreetMap Nominatim
  try {
    var url = 'https://nominatim.openstreetmap.org/search?format=json&countrycodes=be&accept-language=nl&limit=1&q=' + encodeURIComponent(ruweInvoer);
    var res = await fetch(url);
    var resultaten = await res.json();

    if (Array.isArray(resultaten) && resultaten.length > 0) {
      var plaats = resultaten[0];
      var mooieNaam = ruweInvoer.charAt(0).toUpperCase() + ruweInvoer.slice(1);
      opgeslagenZoekterm = '';
      stelLocatieInOpKaart(parseFloat(plaats.lat), parseFloat(plaats.lon), mooieNaam, false);
      scrollNaarResultaten();
      return;
    }
  } catch (e) {
    // Valt terug op gewone tekstzoekopdracht bij netwerkfout
  }

  // 4. Fallback: zoek op restaurantnaam of straatnaam
  referentieLocatie = null;
  gebruikerLaag.clearLayers();
  toonStatusMelding('');
  opgeslagenZoekterm = term;
  filterOpKaartGebied = false;
  pasFiltersToe(false);
  scrollNaarResultaten();
}

var zoekVeldEl = document.getElementById('zoekGemeente');
var zoekWisKnopEl = document.getElementById('zoekWisKnop');

function updateZoekWisKnop() {
  if (!zoekWisKnopEl || !zoekVeldEl) return;
  zoekWisKnopEl.classList.toggle('zichtbaar', zoekVeldEl.value.length > 0);
}

if (zoekWisKnopEl) {
  zoekWisKnopEl.addEventListener('click', function() {
    zoekVeldEl.value = '';
    updateZoekWisKnop();
    sluitZoekSuggesties();
    zoekVeldEl.focus();
  });
}

zoekVeldEl.addEventListener('input', function() {
  updateZoekWisKnop();
  toonZoekSuggesties(this.value);
});

zoekVeldEl.addEventListener('blur', function() {
  setTimeout(sluitZoekSuggesties, 150);
});

zoekVeldEl.addEventListener('keydown', function(e) {
  var lijst = document.getElementById('zoekSuggesties');
  var items = lijst ? lijst.querySelectorAll('.zoek-suggestie-item') : [];

  if (e.key === 'ArrowDown' && items.length > 0) {
    e.preventDefault();
    geselecteerdeSuggestieIndex = (geselecteerdeSuggestieIndex + 1) % items.length;
    items.forEach(function(el, i) { el.classList.toggle('actief', i === geselecteerdeSuggestieIndex); });
  } else if (e.key === 'ArrowUp' && items.length > 0) {
    e.preventDefault();
    geselecteerdeSuggestieIndex = (geselecteerdeSuggestieIndex - 1 + items.length) % items.length;
    items.forEach(function(el, i) { el.classList.toggle('actief', i === geselecteerdeSuggestieIndex); });
  } else if (e.key === 'Escape') {
    sluitZoekSuggesties();
  } else if (e.key === 'Enter') {
    e.preventDefault();
    if (geselecteerdeSuggestieIndex >= 0 && items[geselecteerdeSuggestieIndex]) {
      items[geselecteerdeSuggestieIndex].dispatchEvent(new MouseEvent('mousedown'));
      return;
    }
    voerZoekactieUit();
  }
});


// =====================================
// MOBIELE WEERGAVE WISSELEN
// =====================================

function wisselMobielWeergave(weergave, knop) {
  var resultatenSectie = document.getElementById('resultaten');

  document.querySelectorAll('.wissel-knop').forEach(function(b) {
    b.classList.remove('actief');
    b.setAttribute('aria-pressed', 'false');
  });
  knop.classList.add('actief');
  knop.setAttribute('aria-pressed', 'true');

  if (weergave === 'lijst') {
    var wasAlLijst = resultatenSectie.classList.contains('toon-lijst');
    resultatenSectie.classList.add('toon-lijst');
    if (wasAlLijst) {
      resultatenSectie.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    window.dispatchEvent(new Event('scroll'));
  }
 else {
    resultatenSectie.classList.remove('toon-lijst');
    window.dispatchEvent(new Event('scroll'));
    setTimeout(function() {
      verplaatsKaartAutomatisch(function() {
        kaart.invalidateSize(true);
        if (referentieLocatie) {
          kaart.setView([referentieLocatie.lat, referentieLocatie.lng], 12, { animate: false });
        } else if (geselecteerdRestaurantSlug) {
          var gekozen = adresjes.find(function(p) { return maakRestaurantSlug(p) === geselecteerdRestaurantSlug; });
          if (gekozen) {
            kaart.setView([gekozen.lat, gekozen.lng], 14, { animate: false });
          }
        }
      });
    }, 100);
  }
}


// =====================================
// KAART HERSTELLEN BIJ RESIZE
// =====================================

function herstelKaart() {
  kaart.invalidateSize(true);
}

window.addEventListener('resize', herstelKaart);


// =====================================
// KAARTBEWEGINGEN & STARTWEERGAVE
// =====================================

var markersWordenVerverst = false;

kaart.on('popupclose', function(e) {
  if (markersWordenVerverst) return;

  var geslotenSlug = e && e.popup && e.popup._source && e.popup._source.plekSlug;
  if (geslotenSlug && geselecteerdRestaurantSlug && geslotenSlug !== geselecteerdRestaurantSlug) {
    return;
  }

  geselecteerdRestaurantSlug = null;
  document.querySelectorAll('.restaurant-kaart.geselecteerd').forEach(function(kaartje) {
    kaartje.classList.remove('geselecteerd');
  });
});

kaart.on('autopanstart', function() {
  automatischeKaartBeweging = true;
  setTimeout(function() {
    automatischeKaartBeweging = false;
  }, 500);
});

var kaartBeweegTimer = null;
var vorigeLijstHandtekening = '';

function werkLijstVoorKaartGebiedBij() {
  var kaartEl = document.getElementById('kaart');
  if (!kaartEl || kaartEl.offsetParent === null) return;

  filterOpKaartGebied = true;
  updateRegioResetKnop();

  var resultaten = haalGefilterdeAdressen();
    var nieuweHandtekening = resultaten.map(function(p) { return maakRestaurantSlug(p); }).join('|');

  if (nieuweHandtekening !== vorigeLijstHandtekening) {
    vorigeLijstHandtekening = nieuweHandtekening;
    var lijstEl = document.getElementById('restaurantLijst');
    var oudeScroll = lijstEl ? lijstEl.scrollTop : 0;

    toonLijst(resultaten);
    toonPinnetjes(resultaten);

    if (lijstEl) {
      lijstEl.scrollTop = oudeScroll;
    }
  }

  document.getElementById('resultaatAantal').textContent =
    resultaten.length + ' adresje(s) gevonden';

  var mobielKaartTekst = document.getElementById('mobielKaartTekst');
  var mobielLijstTekst = document.getElementById('mobielLijstTekst');
  if (mobielKaartTekst) mobielKaartTekst.textContent = 'Kaart (' + resultaten.length + ')';
  if (mobielLijstTekst) mobielLijstTekst.textContent = 'Lijst (' + resultaten.length + ')';
}

kaart.on('dragend zoomend', function() {
  if (automatischeKaartBeweging) return;
  clearTimeout(kaartBeweegTimer);
  kaartBeweegTimer = setTimeout(werkLijstVoorKaartGebiedBij, 180);
});

// Maak een nette URL-slug van een tekst (ook met accenten zoals é, è, ë)
function maakSlug(tekst) {
  return String(tekst || '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

function maakRestaurantSlug(plek) {
  if (plek && plek.slug) return plek.slug;
  return maakSlug(plek.naam) + '-' + maakSlug(plek.gemeente);
}


// Deel een specifiek restaurant via WhatsApp/deelmenu of klembord
function deelRestaurant(plek, knop, deelSvg, vinkSvg) {
  var basisPad = window.location.pathname.replace(/index\.html$/, '');
  var deelUrl = window.location.origin + basisPad + 'restaurant/' + maakRestaurantSlug(plek) + '.html';

  var deelTekst = 'Kijk eens naar ' + plek.naam + ' in ' + plek.gemeente + ' (' + plek.type + '):';

  if (navigator.share) {
    navigator.share({
      title: plek.naam + ' - Kindvriendelijk Uit Eten',
      text: deelTekst,
      url: deelUrl
    }).catch(function() {});
} else {
  kopieerTekstNaarKlembord(deelUrl, function() {
    if (knop) {
      knop.innerHTML = (vinkSvg || '') + '<span>Link gekopieerd naar klembord!</span>';
      setTimeout(function() {
        knop.innerHTML = (deelSvg || '') + '<span>Deel dit plekje</span>';
      }, 2500);
    }
  });
}
}



// =====================================
// HEADER DROPDOWN MENU
// =====================================

function wisselHeaderMenu() {
  var lijst = document.getElementById('headerMenuLijst');
  var knop = document.getElementById('headerMenuKnop');
  var backdrop = document.getElementById('mobielMenuBackdrop');
  if (!lijst || !knop) return;
  var isOpen = lijst.classList.toggle('open');
  if (backdrop) backdrop.classList.toggle('open', isOpen);
  knop.classList.toggle('open', isOpen);
  knop.setAttribute('aria-expanded', String(isOpen));
  document.body.style.overflow = isOpen ? 'hidden' : '';
}

function sluitHeaderMenu() {
  var lijst = document.getElementById('headerMenuLijst');
  var knop = document.getElementById('headerMenuKnop');
  var backdrop = document.getElementById('mobielMenuBackdrop');
  if (lijst) lijst.classList.remove('open');
  if (backdrop) backdrop.classList.remove('open');
  if (knop) {
    knop.classList.remove('open');
    knop.setAttribute('aria-expanded', 'false');
  }
  document.body.style.overflow = '';
}

document.addEventListener('click', function(e) {
  var dropdown = document.querySelector('.header-dropdown');
  if (dropdown && !dropdown.contains(e.target)) {
    sluitHeaderMenu();
  }
});

// =====================================
// SUGGESTIEFORMULIER & MODAL SLUITEN
// =====================================

function openSuggestieVoorContact() {
  openSuggestieModal();
  var contactRadio = document.querySelector('input[name="sugActieType"][value="Vraag of samenwerking"]');
  if (contactRadio) {
    contactRadio.checked = true;
    werkSuggestieModusBij();
  }
  var onderwerpVeld = document.getElementById('sugOnderwerp');
  if (onderwerpVeld) onderwerpVeld.focus();
}

function openSuggestieModal() {
  laatstActiefElement = document.activeElement;
  werkSuggestieModusBij();
  var modal = document.getElementById('suggestieModal');
  modal.style.display = 'flex';
  document.body.style.overflow = 'hidden';

  var scrollContainer = modal.querySelector('.suggestie-scroll');
  if (scrollContainer) {
    scrollContainer.scrollTop = 0;
  }

  if (window.innerWidth > 850) {
    var eersteVeld = document.getElementById('sugNaam');
    if (eersteVeld) eersteVeld.focus();
  }
}

var sugOpmerkingVeld = document.getElementById('sugOpmerking');
if (sugOpmerkingVeld) {
  sugOpmerkingVeld.addEventListener('input', function() {
    this.style.height = 'auto';
    this.style.height = this.scrollHeight + 'px';
  });
}

function openSuggestieVoorWijziging(plek) {
  openSuggestieModal();

  var wijzigRadio = document.querySelector('input[name="sugActieType"][value="Wijziging bestaande locatie"]');
  if (wijzigRadio) {
    wijzigRadio.checked = true;
    werkSuggestieModusBij();
  }

  var naamVeld = document.getElementById('sugNaam');
  var gemeenteVeld = document.getElementById('sugGemeente');
  var opmerkingVeld = document.getElementById('sugOpmerking');

  if (naamVeld) naamVeld.value = plek.naam || '';
  if (gemeenteVeld) gemeenteVeld.value = plek.gemeente || '';
  if (opmerkingVeld) opmerkingVeld.focus();
}

var sugGemeentenDatalist = document.getElementById('sugGemeentenLijst');
if (sugGemeentenDatalist && typeof ALLE_BELGISCHE_GEMEENTEN !== 'undefined') {
  var optiesFragment = document.createDocumentFragment();
  ALLE_BELGISCHE_GEMEENTEN.forEach(function(gem) {
    var opt = document.createElement('option');
    opt.value = gem.naam;
    optiesFragment.appendChild(opt);
  });
  sugGemeentenDatalist.appendChild(optiesFragment);
}

function werkSuggestieModusBij() {
  var gekozenActie = document.querySelector('input[name="sugActieType"]:checked');
  var actie = gekozenActie ? gekozenActie.value : 'Nieuw adresje';
  var isWijziging = actie === 'Wijziging bestaande locatie';
  var isContact = actie === 'Vraag of samenwerking';

  var modalTitel = document.getElementById('suggestieModalTitel');
  var subTitel = document.getElementById('suggestieModalSub');
  var onderwerpGroep = document.getElementById('sugOnderwerpGroep');
  var naamGroep = document.getElementById('sugNaamGroep');
  var gemeenteGroep = document.getElementById('sugGemeenteGroep');
  var speelGroep = document.getElementById('sugSpeelGroep');
  var voorzGroep = document.getElementById('sugVoorzieningenGroep');

  var naamVeld = document.getElementById('sugNaam');
  var gemeenteVeld = document.getElementById('sugGemeente');
  var opmerkingLabel = document.getElementById('sugOpmerkingLabel');
  var emailVeld = document.getElementById('sugEmail');
  var emailLabel = document.getElementById('sugEmailLabel');
  var verzendBtn = document.querySelector('#suggestieForm button[type="submit"]');

  if (modalTitel) {
    modalTitel.textContent = isContact ? 'Contact & samenwerking' : 'Tip of wijziging doorgeven';
  }
  if (subTitel) {
    if (isContact) {
      subTitel.textContent = 'Heb je een vraag of wil je samenwerken? Stuur ons gerust een bericht.';
    } else if (isWijziging) {
      subTitel.textContent = 'Klopt er iets niet bij een bestaand adresje? Geef het hieronder door.';
    } else {
      subTitel.textContent = 'Help andere ouders door een leuk plekje in België toe te voegen.';
    }
  }

  if (onderwerpGroep) onderwerpGroep.style.display = isContact ? '' : 'none';
  if (naamGroep) naamGroep.style.display = isContact ? 'none' : '';
  if (gemeenteGroep) gemeenteGroep.style.display = isContact ? 'none' : '';
  if (speelGroep) speelGroep.style.display = (isWijziging || isContact) ? 'none' : '';
  if (voorzGroep) voorzGroep.style.display = isContact ? 'none' : '';

  if (naamVeld) naamVeld.required = !isContact;
  if (gemeenteVeld) gemeenteVeld.required = !isContact;

  if (opmerkingLabel) {
    opmerkingLabel.textContent = isContact ? 'Je bericht *' : 'Extra opmerkingen (optioneel)';
  }
  if (sugOpmerkingVeld) {
    sugOpmerkingVeld.required = isContact;
    sugOpmerkingVeld.placeholder = isContact
      ? 'Typ hier je vraag of voorstel...'
      : (isWijziging
          ? 'Wat is er gewijzigd of klopt er niet meer? (bijv. gesloten, andere openingsuren, ...)'
          : 'Bijv. omheinde tuin, speelhoek zichtbaar vanaf het terras, ...');
  }

  if (emailVeld) emailVeld.required = isContact;
  if (emailLabel) {
    emailLabel.textContent = isContact
      ? 'Je e-mailadres *'
      : 'Je e-mailadres (optioneel)';
  }

  if (verzendBtn && !verzendBtn.disabled) {
    verzendBtn.textContent = isContact
      ? 'Verstuur bericht →'
      : (isWijziging ? 'Verstuur wijziging →' : 'Verstuur suggestie →');
  }
}

document.querySelectorAll('input[name="sugActieType"]').forEach(function(radio) {
  radio.addEventListener('change', werkSuggestieModusBij);
});

function sluitSuggestieModal() {
  var modal = document.getElementById('suggestieModal');
  if (!modal || modal.style.display === 'none' || modal.style.display === '') return;

  if (sugOpmerkingVeld && !sugOpmerkingVeld.value.trim()) {
    sugOpmerkingVeld.style.height = '';
  }

  modal.style.display = 'none';
  document.body.style.overflow = '';

  if (laatstActiefElement && typeof laatstActiefElement.focus === 'function') {
    laatstActiefElement.focus();
  }
}

// Sluit het suggestievenster door naast het witte vak te klikken
document.getElementById('suggestieModal')
  .addEventListener('click', function(e) {
    if (e.target === this) {
      sluitSuggestieModal();
    }
  });

var lightboxFotosLijst = [];

function openFotoLightbox(fotos, startIndex, naam) {
  var box = document.getElementById('fotoLightbox');
  var slider = document.getElementById('lightboxSlider');
  var teller = document.getElementById('lightboxTeller');
  var vorige = document.getElementById('lightboxVorige');
  var volgende = document.getElementById('lightboxVolgende');
  if (!box || !slider) return;

  lightboxFotosLijst = fotos;
  slider.innerHTML = '';

  fotos.forEach(function(url, idx) {
    var slide = document.createElement('div');
    slide.className = 'lightbox-slide';
    var img = document.createElement('img');
    img.src = url;
    img.alt = 'Foto ' + (idx + 1) + ' van ' + (naam || 'restaurant');
    slide.appendChild(img);
    slider.appendChild(slide);
  });

  var heeftMeerdere = fotos.length > 1;
  if (teller) {
    teller.style.display = heeftMeerdere ? 'inline-block' : 'none';
    teller.textContent = ((startIndex || 0) + 1) + ' / ' + fotos.length;
  }
  if (vorige) vorige.style.display = heeftMeerdere ? 'flex' : 'none';
  if (volgende) volgende.style.display = heeftMeerdere ? 'flex' : 'none';

  box.classList.add('open');
  document.body.style.overflow = 'hidden';

  setTimeout(function() {
    var breedte = slider.clientWidth || 1;
    slider.scrollTo({ left: (startIndex || 0) * breedte, behavior: 'auto' });
  }, 10);

  var sluitKnop = document.getElementById('lightboxSluitKnop');
  if (sluitKnop) sluitKnop.focus();
}

function bladerFotoLightbox(richting) {
  var slider = document.getElementById('lightboxSlider');
  if (!slider || lightboxFotosLijst.length <= 1) return;
  var breedte = slider.clientWidth || 1;
  var huidig = Math.round(slider.scrollLeft / breedte);
  var nieuw = (huidig + richting + lightboxFotosLijst.length) % lightboxFotosLijst.length;
  slider.scrollTo({ left: nieuw * breedte, behavior: 'smooth' });
}

function sluitFotoLightbox() {
  var box = document.getElementById('fotoLightbox');
  if (!box || !box.classList.contains('open')) return;
  box.classList.remove('open');
  var restModal = document.getElementById('restaurantModal');
  if (!restModal || restModal.style.display !== 'flex') {
    document.body.style.overflow = '';
  }
}

(function() {
  var box = document.getElementById('fotoLightbox');
  var slider = document.getElementById('lightboxSlider');
  var teller = document.getElementById('lightboxTeller');
  var vorige = document.getElementById('lightboxVorige');
  var volgende = document.getElementById('lightboxVolgende');
  if (!box || !slider) return;

  if (vorige) vorige.addEventListener('click', function() { bladerFotoLightbox(-1); });
  if (volgende) volgende.addEventListener('click', function() { bladerFotoLightbox(1); });

  box.addEventListener('click', function(e) {
    if (e.target === box || e.target.classList.contains('lightbox-slide')) {
      sluitFotoLightbox();
    }
  });

  slider.addEventListener('scroll', function() {
    if (!teller || lightboxFotosLijst.length <= 1) return;
    var breedte = slider.clientWidth || 1;
    var actiefIdx = Math.round(slider.scrollLeft / breedte);
    teller.textContent = (actiefIdx + 1) + ' / ' + lightboxFotosLijst.length;
  }, { passive: true });
})();

// Houd focus binnen geopende modals (WCAG focus-trap) & sluit met Escape
document.addEventListener('keydown', function(e) {
  var lightbox = document.getElementById('fotoLightbox');
  if (lightbox && lightbox.classList.contains('open')) {
    if (e.key === 'Escape') {
      sluitFotoLightbox();
      return;
    }
    if (e.key === 'ArrowRight') {
      bladerFotoLightbox(1);
      return;
    }
    if (e.key === 'ArrowLeft') {
      bladerFotoLightbox(-1);
      return;
    }
  }

  if (e.key === 'Escape') {
    sluitHeaderMenu();
    sluitRestaurantModal();
    sluitSuggestieModal();
    sluitVakantieModal();
    sluitFilterVenster();
    ['privacyModal', 'disclaimerModal'].forEach(function(id) {
      var m = document.getElementById(id);
      if (m && m.style.display === 'flex') {
        m.style.display = 'none';
        document.body.style.overflow = '';
      }
    });

    return;
  }

  if (e.key === 'Tab') {
    var openModals = ['restaurantModal', 'suggestieModal', 'vakantieModal', 'privacyModal', 'disclaimerModal', 'filterVenster']
      .map(function(id) { return document.getElementById(id); })
      .filter(function(el) { return el && (el.style.display === 'flex' || el.classList.contains('open')); });

    if (openModals.length === 0) return;
    var actieveModal = openModals[openModals.length - 1];
    var focusbaar = actieveModal.querySelectorAll('button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
    if (focusbaar.length === 0) return;

    var eerste = focusbaar[0];
    var laatste = focusbaar[focusbaar.length - 1];

    if (e.shiftKey && document.activeElement === eerste) {
      e.preventDefault();
      laatste.focus();
    } else if (!e.shiftKey && document.activeElement === laatste) {
      e.preventDefault();
      eerste.focus();
    }
  }
});

function verkleinFotoNaarBase64(bestand, maxBreedte) {
  return new Promise(function(resolve, reject) {
    var reader = new FileReader();
    reader.onload = function(ev) {
      var img = new Image();
      img.onload = function() {
        var schaal = Math.min(1, (maxBreedte || 1200) / img.width);
        var canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * schaal);
        canvas.height = Math.round(img.height * schaal);
        var ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        var dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        resolve({
          naam: bestand.name.replace(/\.[^.]+$/, '') + '.jpg',
          mimeType: 'image/jpeg',
          base64: dataUrl.split(',')[1]
        });
      };
      img.onerror = reject;
      img.src = ev.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(bestand);
  });
}

var geselecteerdeSuggestieFotos = [];
var MAX_SUGGESTIE_FOTOS = 4;
var MAX_BESTANDSGROOTTE_MB = 15;

function renderSuggestieFotoPreview() {
  var previewEl = document.getElementById('sugFotoPreview');
  var infoEl = document.getElementById('sugFotosInfo');
  if (!previewEl) return;

  previewEl.innerHTML = '';

  geselecteerdeSuggestieFotos.forEach(function(bestand, idx) {
    var item = document.createElement('div');
    item.className = 'foto-preview-item';

    var img = document.createElement('img');
    img.alt = 'Voorbeeld ' + (idx + 1);
    var objectUrl = URL.createObjectURL(bestand);
    img.src = objectUrl;
    img.onload = function() {
      URL.revokeObjectURL(objectUrl);
    };

    var wisKnop = document.createElement('button');
    wisKnop.type = 'button';
    wisKnop.className = 'foto-preview-verwijder';
    wisKnop.setAttribute('aria-label', 'Foto verwijderen');
    wisKnop.innerHTML = '&times;';
    wisKnop.addEventListener('click', function() {
      geselecteerdeSuggestieFotos.splice(idx, 1);
      renderSuggestieFotoPreview();
    });

    item.appendChild(img);
    item.appendChild(wisKnop);
    previewEl.appendChild(item);
  });

  var dropzoneEl = document.getElementById('sugFotoDropzone');
  if (dropzoneEl) {
    dropzoneEl.classList.toggle('vol', geselecteerdeSuggestieFotos.length >= MAX_SUGGESTIE_FOTOS);
  }

  if (infoEl) {
    if (geselecteerdeSuggestieFotos.length >= MAX_SUGGESTIE_FOTOS) {
      infoEl.textContent = 'Maximum van 4 foto\'s bereikt (verwijder er eerst één om te wisselen).';
    } else if (geselecteerdeSuggestieFotos.length > 0) {
      infoEl.textContent = geselecteerdeSuggestieFotos.length + ' van ' + MAX_SUGGESTIE_FOTOS + ' foto\'s geselecteerd — tik om er nog toe te voegen.';
    } else {
      infoEl.textContent = 'Max. 4 foto\'s (JPG, PNG of WebP, max. 15 MB per foto)';
    }
  }
}

function verwerkNieuweSuggestieBestanden(bestandenLijst) {
  var nieuweBestanden = Array.from(bestandenLijst || []);
  var meldingen = [];

  nieuweBestanden.forEach(function(bestand) {
    if (!bestand.type || !bestand.type.startsWith('image/')) {
      meldingen.push('"' + bestand.name + '" is geen geldige afbeelding en werd overgeslagen.');
      return;
    }
    if (bestand.size > MAX_BESTANDSGROOTTE_MB * 1024 * 1024) {
      meldingen.push('"' + bestand.name + '" is groter dan ' + MAX_BESTANDSGROOTTE_MB + ' MB en werd overgeslagen.');
      return;
    }
    if (geselecteerdeSuggestieFotos.length >= MAX_SUGGESTIE_FOTOS) {
      meldingen.push('Je kunt maximaal ' + MAX_SUGGESTIE_FOTOS + ' foto\'s toevoegen.');
      return;
    }
    geselecteerdeSuggestieFotos.push(bestand);
  });

  renderSuggestieFotoPreview();

  if (meldingen.length > 0) {
    alert(Array.from(new Set(meldingen)).join('\n'));
  }
}

var sugFotosInput = document.getElementById('sugFotos');
var sugDropzone = document.getElementById('sugFotoDropzone');

if (sugFotosInput) {
  sugFotosInput.addEventListener('change', function() {
    verwerkNieuweSuggestieBestanden(this.files);
    this.value = '';
  });
}

if (sugDropzone) {
  ['dragenter', 'dragover'].forEach(function(evtNaam) {
    sugDropzone.addEventListener(evtNaam, function(e) {
      e.preventDefault();
      if (geselecteerdeSuggestieFotos.length < MAX_SUGGESTIE_FOTOS) {
        sugDropzone.classList.add('sleep-actief');
      }
    });
  });

  ['dragleave', 'drop'].forEach(function(evtNaam) {
    sugDropzone.addEventListener(evtNaam, function(e) {
      e.preventDefault();
      sugDropzone.classList.remove('sleep-actief');
    });
  });

  sugDropzone.addEventListener('drop', function(e) {
    if (e.dataTransfer && e.dataTransfer.files) {
      verwerkNieuweSuggestieBestanden(e.dataTransfer.files);
    }
  });
}

// Verstuur suggestie rechtstreeks op de achtergrond via Web3Forms
async function verstuurSuggestie(e) {
  e.preventDefault();

  var gekozenActie = document.querySelector('input[name="sugActieType"]:checked');
  var actieWaarde = gekozenActie ? gekozenActie.value : 'Nieuw adresje';
  var isWijziging = actieWaarde === 'Wijziging bestaande locatie';
  var isContact = actieWaarde === 'Vraag of samenwerking';

  var naamVeld = document.getElementById('sugNaam');
  var gemeenteVeld = document.getElementById('sugGemeente');
  var emailInvoer = document.getElementById('sugEmail');
  var ingevuldEmail = emailInvoer ? emailInvoer.value.trim() : '';

  if (isContact) {
    if (!sugOpmerkingVeld.value.trim() || !ingevuldEmail) {
      alert('Vul je bericht en je e-mailadres in zodat we kunnen antwoorden.');
      return;
    }
  } else if (!naamVeld.value.trim() || !gemeenteVeld.value.trim()) {
    alert('Vul zowel de naam van het restaurant als de gemeente in.');
    return;
  }

  var verzendKnop = e.target.querySelector('button[type="submit"]');
  var origineleTekst = verzendKnop.textContent;
  verzendKnop.disabled = true;

  var bestanden = geselecteerdeSuggestieFotos.slice(0, MAX_SUGGESTIE_FOTOS);
  var fotoUrls = [];

  if (bestanden.length > 0) {
    verzendKnop.textContent = 'Foto\'s uploaden (' + bestanden.length + ')...';
    try {
      var verwerkteFotos = await Promise.all(bestanden.map(function(f) {
        return verkleinFotoNaarBase64(f, 1200);
      }));

      var uploadRes = await fetch(SHEET_JSON_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          actie: 'uploadFotos',
          restaurant: isContact ? 'Contactbericht' : naamVeld.value.trim(),
          fotos: verwerkteFotos
        })
      });

      var uploadData = await uploadRes.json();
      if (uploadData && Array.isArray(uploadData.urls)) {
        fotoUrls = uploadData.urls;
      }
    } catch (err) {
      console.error('Foto-upload mislukt:', err);
      alert('Het uploaden van de foto\'s is mislukt. Probeer het opnieuw of verstuur zonder foto.');
      verzendKnop.textContent = origineleTekst;
      verzendKnop.disabled = false;
      return;
    }
  }

  verzendKnop.textContent = 'Bezig met versturen...';

  function haalKeuzeWaarde(naam) {
    var gekozen = document.querySelector('input[name="' + naam + '"]:checked');
    return gekozen ? gekozen.value : 'Onbekend';
  }

  var onderwerpKeuze = document.getElementById('sugOnderwerp') ? document.getElementById('sugOnderwerp').value : 'Algemene vraag';

  var gegevens = isContact ? {
    access_key: '3f11c7a8-3034-4ac0-85cb-63071f2c0e09',
    subject: 'Contactbericht (' + onderwerpKeuze + ')',
    from_name: 'Kindvriendelijk Uit Eten Website',
    replyto: ingevuldEmail,
    Melding: actieWaarde,
    Onderwerp: onderwerpKeuze,
    Bericht: sugOpmerkingVeld.value.trim(),
    Fotos: fotoUrls.length > 0 ? fotoUrls.join('\n') : 'Geen bijlagen',
    Email_inzender: ingevuldEmail
  } : {
    access_key: '3f11c7a8-3034-4ac0-85cb-63071f2c0e09',
    subject: (isWijziging ? 'Wijziging doorgegeven: ' : 'Nieuwe tip: ') + naamVeld.value.trim(),
    from_name: 'Kindvriendelijk Uit Eten Website',
    replyto: ingevuldEmail || undefined,
    Melding: actieWaarde,
    Restaurant: naamVeld.value.trim(),
    Gemeente: gemeenteVeld.value.trim(),
    Speelmogelijkheid: isWijziging ? 'Niet van toepassing (wijziging)' : document.getElementById('sugSpeel').value,
    Kindermenu: haalKeuzeWaarde('sugKindermenu'),
    Kinderstoelen: haalKeuzeWaarde('sugKinderstoelen'),
    Verschoontafel: haalKeuzeWaarde('sugVerschoontafel'),
    Opmerking: sugOpmerkingVeld.value || 'Geen extra opmerking',
    Fotos: fotoUrls.length > 0 ? fotoUrls.join('\n') : 'Geen foto\'s meegestuurd',
    Email_inzender: ingevuldEmail || 'Niet opgegeven'
  };

  fetch('https://api.web3forms.com/submit', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json'
    },
    body: JSON.stringify(gegevens)
  })
    .then(function(response) {
      return response.json();
    })
    .then(function(resultaat) {
      if (resultaat.success) {
        verzendKnop.textContent = isContact ? '✓ Bedankt! Je bericht is verstuurd' : '✓ Bedankt! Tip is verstuurd';
        setTimeout(function() {
          sluitSuggestieModal();
          document.getElementById('suggestieForm').reset();
          werkSuggestieModusBij();
          if (sugOpmerkingVeld) sugOpmerkingVeld.style.height = '';
          geselecteerdeSuggestieFotos = [];
          renderSuggestieFotoPreview();
          verzendKnop.disabled = false;
        }, 1800);
      }
 else {
        throw new Error('Verzenden mislukt');
      }
    })
    .catch(function() {
      verzendKnop.textContent = origineleTekst;
      verzendKnop.disabled = false;
      alert('Er ging iets mis bij het versturen. Probeer het later opnieuw.');
    });
}

function controleerStartMelding() {
  var reden = haalVakantieOfFeestdagNaam(new Date());
  if (!reden) return; // Op gewone dagen niets tonen

  // Toon de pop-up maar 1 keer per browsersessie
  if (sessionStorage.getItem('vakantieMeldingGetoond') === 'ja') return;

  var titelEl = document.getElementById('vakantieModalTitel');
  var tekstEl = document.getElementById('vakantieModalTekst');
  var modalEl = document.getElementById('vakantieModal');

    if (titelEl && tekstEl && modalEl) {
    laatstActiefElement = document.activeElement;
    titelEl.textContent = 'Let op: ' + reden;
    tekstEl.innerHTML =
      'Vandaag is het <strong>' + reden + '</strong>. ' +
      'De weergegeven openingsuren en de <strong>"Nu open"</strong>-status kunnen hierdoor afwijken van de normale uren.';
    modalEl.style.display = 'flex';
    document.body.style.overflow = 'hidden';
    sessionStorage.setItem('vakantieMeldingGetoond', 'ja');

    var okKnop = modalEl.querySelector('.vakantie-ok-knop');
    if (okKnop) okKnop.focus();
  }
}

function sluitVakantieModal() {
  var modalEl = document.getElementById('vakantieModal');
  if (!modalEl || modalEl.style.display === 'none' || modalEl.style.display === '') return;

  modalEl.style.display = 'none';
  document.body.style.overflow = '';

  if (laatstActiefElement && typeof laatstActiefElement.focus === 'function') {
    laatstActiefElement.focus();
  }
}

// Sluit ook bij klikken naast het venster
var vakantieModalEl = document.getElementById('vakantieModal');
if (vakantieModalEl) {
  vakantieModalEl.addEventListener('click', function(e) {
    if (e.target === this) {
      sluitVakantieModal();
    }
  });
}

// =====================================
// TERUG NAAR BOVEN KNOP IN DE LIJST
// =====================================

(function() {
  var bovenKnop = document.getElementById('terugNaarBovenKnop');
  var lijstEl = document.getElementById('restaurantLijst');
  var resultatenSectie = document.getElementById('resultaten');
  if (!bovenKnop || !lijstEl) return;

  var vorigeScrollY = window.scrollY || 0;
  var verbergTimer = null;

  function controleerScrollPositie() {
    if (window.innerWidth <= 850) {
      var isLijstActief = resultatenSectie && resultatenSectie.classList.contains('toon-lijst');
      var huidigeScrollY = window.scrollY || document.documentElement.scrollTop || 0;
      var scroltOmhoog = huidigeScrollY < vorigeScrollY - 8;

      if (!isLijstActief || huidigeScrollY <= 350) {
        bovenKnop.classList.remove('zichtbaar');
        clearTimeout(verbergTimer);
      } else if (scroltOmhoog) {
        bovenKnop.classList.add('zichtbaar');
        clearTimeout(verbergTimer);
        verbergTimer = setTimeout(function() {
          bovenKnop.classList.remove('zichtbaar');
        }, 3000);
      } else if (huidigeScrollY > vorigeScrollY + 12) {
        bovenKnop.classList.remove('zichtbaar');
      }

      vorigeScrollY = huidigeScrollY;
    } else {
      bovenKnop.classList.toggle('zichtbaar', lijstEl.scrollTop > 300);
    }
  }

  lijstEl.addEventListener('scroll', controleerScrollPositie, { passive: true });
  window.addEventListener('scroll', controleerScrollPositie, { passive: true });
  window.addEventListener('resize', controleerScrollPositie);

  bovenKnop.addEventListener('click', function() {
    if (window.innerWidth <= 850) {
      var doelEl = resultatenSectie || document.body;
      doelEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      lijstEl.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });
})();


laadRestaurantsUitSheet();

