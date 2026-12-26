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

function aktion(text, tun) {
  const b = knopf('cta r', text, tun);
  $('#facts').append(b);
  return b;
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
  if (!spieler.length) {
    l.append(el('div', 'note', 'Noch keine Spieler. Lege zuerst einen Spieler an, dann fügst Du Videos aus Deiner Galerie hinzu.'));
  }
  for (const s of spieler) {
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
    const namen = new Set(spieler.map(s => s.name));
    let name = 'Neuer Spieler';
    for (let i = 2; namen.has(name); i++) name = 'Neuer Spieler ' + i;
    const neu = { id: DB.neueId(), name, angelegt: Date.now() };
    try {
      await DB.sichereSpieler(neu);
    } catch (e) {
      return toast(speicherMeldung(e));
    }
    Z.nameMarkieren = neu.id;
    Z.nav.zuSpieler(neu.id);
  });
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
  l.append(name);

  let tag = filter.get(sp.id) || '';
  if (tag && !videos.some(v => v.schlag === tag)) tag = '';
  if (videos.length) chips(l, videos, tag, t => { filter.set(sp.id, t); zeigeSpieler(); });

  if (!videos.length) l.append(el('div', 'note', 'Noch keine Videos. Füge unten welche aus Deiner Galerie hinzu.'));
  const g = el('div', 'grid vids');
  l.append(g);
  for (const v of videos.filter(v => !tag || v.schlag === tag)) {
    const k = karte(v, () => Z.nav.zuVideo(v.id), urls);
    const stift = knopf('pen', undefined, () => bearbeiten(v));
    stift.append(svg(STIFT));
    stift.setAttribute('aria-label', `Schlag ändern oder Video löschen: ${schlagText(v)}, ${datumText(v.datum)}`);
    k.append(stift);
    g.append(k);
  }

  l.append(knopf('cta danger', 'Spieler löschen', () => rueckfrage(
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

  const add = aktion('Videos aus Galerie hinzufügen', () => {
    Z.importZiel = { spieler: sp.id, schlag: filter.get(sp.id) || '' };
    $('#files').click();
  });
  add.disabled = importLaeuft;

  if (Z.nameMarkieren === sp.id) {
    Z.nameMarkieren = null;
    name.focus();
    name.select();
  }
}

export function bearbeiten(video) {
  blatt('Video', async d => {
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
      video.schlag = i.value.trim();
      schliesseBlatt();
      try {
        await DB.sichereVideo(video);
      } catch (e) {
        toast(speicherMeldung(e));
      }
      if (Z.sicht === 'spieler') zeigeSpieler();
      else Z.kopf();
    };
    i.onkeydown = e => { if (e.key === 'Enter') fertig(); };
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
    const alle = await DB.alleVideos();
    for (const t of new Set(alle.map(v => v.schlag).filter(Boolean))) {
      vorschlaege.append(knopf('', t, () => { i.value = t; }));
    }
  }, { oben: true });
}

$('#files').onchange = async e => {
  const dateien = [...e.target.files];
  e.target.value = '';
  const ziel = Z.importZiel;
  if (!dateien.length || !ziel || importLaeuft) return;
  importLaeuft = true;
  const fehler = [];
  let gut = 0;
  navigator.storage?.persist?.().catch(() => {});
  const neuZeigen = () => { if (Z.sicht === 'spieler' && Z.spieler?.id === ziel.spieler) return zeigeSpieler(); };
  await neuZeigen();
  for (let n = 0; n < dateien.length; n++) {
    const datei = dateien[n];
    toast(`Video ${n + 1} von ${dateien.length} wird hinzugefügt …`, null, null, 120000);
    try {
      const info = await untersuche(datei, $('#qi'));
      // Spieler inzwischen gelöscht?
      if (!(await DB.holeSpieler(ziel.spieler))) break;
      await DB.neuesVideo({
        id: DB.neueId(), spieler: ziel.spieler, schlag: ziel.schlag,
        angelegt: Date.now(), ...info,
      }, datei);
      gut++;
      await neuZeigen();
    } catch (err) {
      const grund = err?.name === 'QuotaExceededError' ? 'Der Speicher ist voll.'
        : 'Dieses Format kann Chrome hier nicht abspielen (oft HEVC/H.265). Stelle in der Kamera „HEVC“ aus oder nimm ein anderes Video.';
      fehler.push({ name: datei.name, grund });
      if (err?.name === 'QuotaExceededError') break;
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
  toast(gut ? `${anzahl(gut)} hinzugefügt.` : 'Kein Video hinzugefügt.');
};
