const fs = require('fs');

async function maakGemeentenBestand() {
  console.log('Ophalen van alle Belgische gemeenten en postcodes...');
  const url = 'https://' + 'https://githubusercontent.com';
  const res = await fetch(url);
  const ruweLijst = await res.json();

  // Groepeer op unieke plaatsnaam (inclusief deelgemeenten zoals Linden, Pellenberg, Binkom, Lubbeek...)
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
  console.log(`Klaar! ${gesorteerd.length} Belgische gemeenten & deelgemeenten opgeslagen in belgische-gemeenten.js`);
}

maakGemeentenBestand();
