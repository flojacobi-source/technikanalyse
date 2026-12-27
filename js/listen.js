// Spielerliste und Spieler-Ordner.
import { $, el, svg, knopf, toast, blatt, schliesseBlatt, reihe, rueckfrage } from './ui.js';
import { Z, speicherMeldung, vergiss } from './zustand.js';
import * as DB from './speicher.js';
import { untersuche } from './video.js';
import { datumText } from './logik.js';
import { faellig } from './sicherung.js';

const PFEIL = 'M9 5l7 7-7 7';
const STIFT = 'M4 20l1-5L16 4l4 4L9 19z';
let urls = [];
let lauf = 0;
let importLaeuft = false;
let kameraOffen = false;
export const beschaeftigt = () => importLaeuft || kameraOffen; // dann nicht neu starten
const filter = new Map(); // Spieler-ID -> gewählter Schlag

export function aufraeumen() {
  lauf++;
  urls.forEach(u => URL.revokeObjectURL(u));
  urls = [];
}

const anzahl = n => n + (n === 1 ? ' Video' : ' Videos');
export const schlagText = v => v.schlag || 'Schlag eintragen';

function vorschau(blob, liste) {
  const img = el('img');
  const u = URL.createObjectURL(blob);
  liste.push(u);
  img.src = u;
  img.alt = '';
  return img;
}

// Karte eines Videos; urlListe sammelt Object-URLs zum späteren Freigeben
export function karte(video, tun, urlListe) {
  const b = knopf('open', undefined, tun);
  b.append(vorschau(video.bild, urlListe));
  const n = el('div', 'n');
  n.append(el('span', '', schlagText(video)), el('small', '', datumText(video.datum)));
  b.append(n);
  const d = el('div', 'slot');
  d.append(b);
  return d;
}

export function chips(ziel, videos, gewaehlt, tun) {
  const tags = [...new Set(videos.map(v => v.schlag).filter(Boolean))];
  if (!tags.length) return;
  const d = el('div', 'chips');
  for (const t of ['', ...tags]) {
    const b = knopf(t === gewaehlt ? 'on' : '', t || 'Alle', () => tun(t));
    b.setAttribute('aria-pressed', t === gewaehlt);
    d.append(b);
  }
  ziel.append(d);
}

function aktion(text, tun, klasse = 'cta') {
  const b = knopf(klasse, text, tun);
  $('#facts').append(b);
  return b;
}

// Öffnet die Kamera des Handys; das Ergebnis kommt über #kamera
function aufnehmen(spieler, schlag = '') {
  const b = aktion('', () => {
    Z.importZiel = { spieler, schlag, oeffnen: true };
    kameraOffen = true;
    $('#kamera').click();
  }, 'cta r kamera');
  b.append(svg('M3 6h12v12H3zM15 10.5l6-3.5v10l-6-3.5'));
  b.setAttribute('aria-label', 'Video aufnehmen');
  b.disabled = importLaeuft;
}

export async function zeigeListe() {
  aufraeumen();
  const nr = lauf;
  const [spieler, videos] = await Promise.all([DB.alleSpieler(), DB.alleVideos()]);
  if (nr !== lauf) return;
  Z.sicherungFaellig = faellig(spieler, videos);
  Z.kopf();
  const l = $('#folders');
  l.className = 'scroll folders';
  l.replaceChildren();
  $('#facts').replaceChildren();
  const zeigen = spieler.filter(s => s.id !== DB.EINGANG || videos.some(v => v.spieler === s.id));
  if (!zeigen.length) {
    l.append(el('div', 'note', 'Noch keine Spieler. Lege einen Spieler an und füge Videos aus Deiner Galerie hinzu, oder tippe auf die Kamera, nimm etwas auf und ordne es später zu.'));
  }
  for (const s of zeigen) {
    const meine = videos.filter(v => v.spieler === s.id);
    const b = knopf('folder', undefined, () => Z.nav.zuSpieler(s.id));
    b.append(meine.length ? vorschau(meine[meine.length - 1].bild, urls) : el('span', 'noimg'));
    const t = el('div', 'ft');
    t.append(el('b', '', s.name || 'Ohne Namen'),
      el('small', '', [...new Set(meine.map(v => v.schlag).filter(Boolean))].join(', ')),
      el('small', '', anzahl(meine.length)));
    b.append(t, svg(PFEIL));
    l.append(b);
  }
  aktion('Neuer Spieler', async () => {
    const neu = { id: DB.neueId(), name: freierName(spieler), angelegt: Date.now() };
    try {
      await DB.sichereSpieler(neu);
    } catch (e) {
      return toast(speicherMeldung(e));
    }
    Z.nameMarkieren = neu.id;
    Z.nav.zuSpieler(neu.id);
  });
  aufnehmen(DB.EINGANG);
}

function freierName(spieler) {
  const namen = new Set(spieler.map(s => s.name));
  let name = 'Neuer Spieler';
  for (let i = 2; namen.has(name); i++) name = 'Neuer Spieler ' + i;
  return name;
}

export async function zeigeSpieler() {
  aufraeumen();
  const nr = lauf;
  const sp = Z.spieler;
  const videos = await DB.videosVon(sp.id);
  if (nr !== lauf) return;
  Z.anzahlVideos = videos.length;
  Z.kopf();
  const l = $('#folders');
  const scroll = l.scrollTop;
  l.className = 'scroll';
  l.replaceChildren();
  $('#facts').replaceChildren();

  const eingang = sp.id === DB.EINGANG;
  const name = el('input');
  name.type = 'text';
  name.value = sp.name;
  name.maxLength = 60;
  name.enterKeyHint = 'done';
  name.setAttribute('aria-label', 'Name des Spielers');
  name.oninput = () => {
    sp.name = name.value.trim();
    Z.kopf();
    DB.sichereSpieler(sp).catch(e => toast(speicherMeldung(e)));
  };
  name.onkeydown = e => { if (e.key === 'Enter') name.blur(); };
  if (eingang) l.append(el('p', 'hinweis', 'Tippe auf den Stift, um ein Video einem Spieler zuzuordnen.'));
  else l.append(name);

  let tag = filter.get(sp.id) || '';
  if (tag && !videos.some(v => v.schlag === tag)) tag = '';
  if (videos.length) chips(l, videos, tag, t => { filter.set(sp.id, t); zeigeSpieler(); });

  if (!videos.length) l.append(el('div', 'note', 'Noch keine Videos. Nimm mit der Kamera eines auf oder füge welche aus Deiner Galerie hinzu.'));
  const g = el('div', 'grid vids');
  l.append(g);
  for (const v of videos.filter(v => !tag || v.schlag === tag)) {
    const k = karte(v, () => Z.nav.zuVideo(v.id), urls);
    const stift = knopf('pen', undefined, () => bearbeiten(v));
    stift.append(svg(STIFT));
    stift.setAttribute('aria-label', `Spieler zuordnen, Schlag ändern oder Video löschen: ${schlagText(v)}, ${datumText(v.datum)}`);
    k.append(stift);
    g.append(k);
  }

  if (!eingang) l.append(knopf('cta danger', 'Spieler löschen', () => rueckfrage(
    'Spieler löschen?',
    `„${sp.name || 'Ohne Namen'}“ und ${anzahl(videos.length)} mit allen Strichen und Kommentaren werden aus der App gelöscht. Deine Videos in der Galerie bleiben.`,
    'Löschen',
    async () => {
      videos.forEach(v => vergiss(v.id));
      try {
        await DB.loescheSpieler(sp.id);
      } catch (e) {
        return toast(speicherMeldung(e));
      }
      Z.nav.zurueck();
    })));
  l.scrollTop = scroll;

  const add = aktion('Aus Galerie', () => {
    Z.importZiel = { spieler: sp.id, schlag: filter.get(sp.id) || '' };
    $('#files').click();
  });
  add.disabled = importLaeuft;
  aufnehmen(sp.id, filter.get(sp.id) || '');

  if (Z.nameMarkieren === sp.id) {
    Z.nameMarkieren = null;
    name.focus();
    name.select();
  }
}

export function bearbeiten(video) {
  blatt('Video', async d => {
    // Spieler: antippen ordnet zu, „Neu“ legt einen an
    d.append(el('p', '', 'Spieler'));
    const wahl = el('div', 'chips alle');
    const neuName = el('input');
    neuName.type = 'text';
    neuName.maxLength = 60;
    neuName.placeholder = 'Name des neuen Spielers';
    neuName.enterKeyHint = 'done';
    neuName.setAttribute('aria-label', 'Name des neuen Spielers');
    neuName.hidden = true;
    d.append(wahl, neuName);
    let ziel = video.spieler;
    const waehle = (id, b) => {
      ziel = id;
      for (const x of wahl.children) {
        x.classList.toggle('on', x === b);
        x.setAttribute('aria-pressed', x === b);
      }
      neuName.hidden = id !== null;
      if (id === null) neuName.focus();
    };
    d.append(el('p', '', 'Schlag, zum Beispiel Vorhand-Topspin'));
    const i = el('input');
    i.type = 'text';
    i.value = video.schlag;
    i.maxLength = 60;
    i.enterKeyHint = 'done';
    i.setAttribute('aria-label', 'Schlag');
    d.append(i);
    const vorschlaege = el('div', 'chips');
    d.append(vorschlaege);
    const fertig = async () => {
      const schlag = i.value.trim(), vorher = video.spieler, name = neuName.value.trim();
      schliesseBlatt();
      try {
        if (ziel === null) {
          const neu = { id: DB.neueId(), name: name || freierName(await DB.alleSpieler()), angelegt: Date.now() };
          await DB.sichereSpieler(neu);
          ziel = neu.id;
        }
        await DB.sichereVideo({ ...video, schlag, spieler: ziel });
      } catch (e) {
        return toast(speicherMeldung(e));
      }
      video.schlag = schlag;
      video.spieler = ziel;
      const umgezogen = ziel !== vorher;
      const sp = umgezogen ? await DB.holeSpieler(ziel) : null;
      if (Z.sicht === 'spieler') {
        // Ein im Hintergrund geöffnetes Video gehört jetzt woanders hin
        if (umgezogen) Z.videoWeg(video.id);
        if (umgezogen && vorher === DB.EINGANG && !(await DB.videosVon(vorher)).length) Z.nav.zurueck();
        else zeigeSpieler();
      } else {
        if (sp && Z.video?.id === video.id) Z.spieler = sp;
        Z.kopf();
      }
      if (sp) toast(`Zugeordnet: ${sp.name || 'Ohne Namen'}`);
    };
    i.onkeydown = neuName.onkeydown = e => { if (e.key === 'Enter') fertig(); };
    reihe(d,
      knopf('cta danger', 'Video löschen', () => rueckfrage(
        'Video löschen?',
        'Das Video wird mit Strichen, Kommentaren und Bildreihe aus der App gelöscht. In Deiner Galerie bleibt es.',
        'Löschen',
        async () => {
          vergiss(video.id);
          try {
            await DB.loescheVideo(video.id);
          } catch (e) {
            return toast(speicherMeldung(e));
          }
          const imVideo = Z.sicht === 'video';
          Z.videoWeg(video.id);
          if (imVideo) Z.nav.zurueck();
          else if (Z.sicht === 'spieler') zeigeSpieler();
        })),
      knopf('cta', 'Abbrechen', schliesseBlatt),
      knopf('cta r', 'Fertig', fertig));
    const [spieler, alle] = await Promise.all([DB.alleSpieler(), DB.alleVideos()]);
    for (const s of spieler) {
      if (s.id === DB.EINGANG && video.spieler !== s.id) continue;
      const b = knopf(s.id === ziel ? 'on' : '', s.name || 'Ohne Namen', () => waehle(s.id, b));
      b.setAttribute('aria-pressed', s.id === ziel);
      wahl.append(b);
    }
    const plus = knopf('', 'Neu …', () => waehle(null, plus));
    plus.setAttribute('aria-pressed', 'false');
    wahl.append(plus);
    for (const t of new Set(alle.map(v => v.schlag).filter(Boolean))) {
      vorschlaege.append(knopf('', t, () => { i.value = t; }));
    }
  }, { oben: true });
}

$('#files').onchange = e => {
  const dateien = [...e.target.files];
  e.target.value = '';
  if (dateien.length && Z.importZiel) hinzufuegen(dateien, Z.importZiel);
};

$('#kamera').onchange = async e => {
  const dateien = [...e.target.files];
  e.target.value = '';
  if (dateien.length && Z.importZiel) await hinzufuegen(dateien, Z.importZiel);
  kameraOffen = false;
  Z.neustart();
};
$('#kamera').oncancel = () => { kameraOffen = false; Z.neustart(); };

// Aus der Galerie geteilte Videos übernehmen. Wird die App dabei beendet, geht es beim nächsten Öffnen weiter.
export async function holeGeteilte() {
  let nummern = [];
  try {
    nummern = await DB.geteilteNummern();
    if (!nummern.length) return;
    const dateien = [];
    for (const nr of nummern) dateien.push(await DB.holeGeteilt(nr));
    await hinzufuegen(dateien, { spieler: DB.EINGANG, schlag: '', oeffnen: true }, n => DB.geteiltWeg(nummern[n]));
    // Auch bei vollem Speicher weg: das Original liegt in der Galerie, die Kopie würde nur Platz belegen
    for (const nr of nummern) await DB.geteiltWeg(nr);
  } catch (e) {
    console.error(e);
    toast(speicherMeldung(e));
  }
  Z.neustart();
}

// ziel: {spieler, schlag, oeffnen}; erledigt(n) läuft, sobald Datei n gespeichert oder unbrauchbar ist
async function hinzufuegen(dateien, ziel, erledigt) {
  if (importLaeuft) return;
  importLaeuft = true;
  const fehler = [], neue = [];
  navigator.storage?.persist?.().catch(() => {});
  const neuZeigen = () => {
    if (Z.sicht === 'spieler' && Z.spieler?.id === ziel.spieler) return zeigeSpieler();
    if (Z.sicht === 'liste') return zeigeListe();
  };
  await neuZeigen();
  for (let n = 0; n < dateien.length; n++) {
    const datei = dateien[n];
    toast(dateien.length > 1 ? `Video ${n + 1} von ${dateien.length} wird hinzugefügt …` : 'Video wird hinzugefügt …', null, null, 120000);
    try {
      const info = await untersuche(datei, $('#qi'));
      if (ziel.spieler === DB.EINGANG) await DB.holeEingang();
      // Spieler inzwischen gelöscht?
      else if (!(await DB.holeSpieler(ziel.spieler))) break;
      const video = { id: DB.neueId(), spieler: ziel.spieler, schlag: ziel.schlag, angelegt: Date.now(), ...info };
      await DB.neuesVideo(video, datei);
      neue.push(video.id);
      await erledigt?.(n);
      await neuZeigen();
    } catch (err) {
      const voll = err?.name === 'QuotaExceededError';
      const grund = voll ? 'Der Speicher ist voll.'
        : 'Dieses Format kann Chrome hier nicht abspielen (oft HEVC/H.265). Stelle in der Kamera „HEVC“ aus oder nimm ein anderes Video.';
      fehler.push({ name: datei.name, grund });
      if (voll) break;
      await erledigt?.(n);
    }
  }
  importLaeuft = false;
  await neuZeigen();
  if (fehler.length) {
    blatt('Nicht hinzugefügt', d => {
      for (const f of fehler) d.append(el('p', '', `${f.name}: ${f.grund}`));
      if (fehler.some(f => f.grund === 'Der Speicher ist voll.')) {
        d.append(el('p', '', 'Lösche alte Videos in der App oder schaffe Platz auf dem Handy.'));
      }
      reihe(d, knopf('cta r', 'Verstanden', schliesseBlatt));
    });
  }
  const eingang = ziel.spieler === DB.EINGANG;
  // Aufgenommen oder geteilt: gleich ansehen
  if (ziel.oeffnen && neue.length && !fehler.length && (Z.sicht === 'liste' || Z.sicht === 'spieler') && $('#sheet').hidden) {
    if (neue.length > 1) Z.nav.zuSpieler(ziel.spieler);
    else {
      Z.nav.zuVideo(neue[0]);
      if (eingang) {
        return toast('Liegt unter „Nicht zugeordnet“.', 'Zuordnen', () => {
          if (Z.sicht !== 'video' || Z.video?.id !== neue[0]) return;
          Z.pause();
          bearbeiten(Z.video);
        }, 10000);
      }
    }
  }
  toast(neue.length ? `${anzahl(neue.length)} hinzugefügt.` : 'Kein Video hinzugefügt.');
}
