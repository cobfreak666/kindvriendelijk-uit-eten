const fs = require('fs');

async function maakGemeentenBestand() {
  console.log('Bezig met ophalen...');
  
  const host = ['raw', 'githubusercontent', 'com'].join('.');
  const pad = ['jief', 'zipcode-belgium', 'master', 'zipcode-belgium.json'].join('/');
  const url = 'https://' + host + '/' + pad;

  const res = await fetch(url);
  const ruweLijst = await res.json();

  const uniek = new Map();
  ruweLijst.forEach(item => {
    const naam = String(item.city || '').trim();
    if (!naam) return;
    const sleutel = naam.toLowerCase();
    if (!uniek.has(sleutel)) {
      uniek.set(sleutel, {
        naam: naam,
        pc: String(item.zip || ''),
        lat: Number(Number(item.lat).toFixed(4)),
        lng: Number(Number(item.lng).toFixed(4))
      });
    }
  });

  const gesorteerd = Array.from(uniek.values()).sort((a, b) => a.naam.localeCompare(b.naam, 'nl'));
  const jsInhoud = 'var ALLE_BELGISCHE_GEMEENTEN = ' + JSON.stringify(gesorteerd) + ';\n';

  fs.writeFileSync('belgische-gemeenten.js', jsInhoud, 'utf8');
  console.log('Gelukt! Het bestand belgische-gemeenten.js is aangemaakt.');
}

maakGemeentenBestand();
