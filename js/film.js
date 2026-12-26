// Vorschaubilder für den Filmstreifen. Sie entstehen nach und nach im Hintergrund und werden je Video gemerkt.
import { $ } from './ui.js';
import * as DB from './speicher.js';
import { oeffne, schliesse, springe } from './video.js';
import { sprungZeit, filmMasse, FILM_BREITE } from './logik.js';

export const BILD_HOEHE = 44;  // CSS-Pixel
const SCHARF = 2;              // doppelt so fein gespeichert
const SPALTEN = 20;
const q = $('#qf');

const filme = new Map();       // die letzten Filme bleiben im Arbeitsspeicher
let aktuell = null;
let lauf = 0;
let mitte = 0;                 // Bild unter der weißen Linie: dort zuerst füllen

const warte = ms => new Promise(r => setTimeout(r, ms));

function neuerFilm(video) {
  const z = video.zeiten, m = filmMasse(z.length, z[z.length - 1] - z[0]);
  const leinwand = document.createElement('canvas');
  leinwand.width = Math.min(SPALTEN, m.anzahl) * FILM_BREITE * SCHARF;
  leinwand.height = Math.ceil(m.anzahl / SPALTEN) * BILD_HOEHE * SCHARF;
  return { ...m, id: video.id, video, leinwand, da: new Uint8Array(m.anzahl), fertig: false };
}

const platz = (film, k) => {
  const w = FILM_BREITE * SCHARF, h = BILD_HOEHE * SCHARF;
  return { x: k % SPALTEN * w, y: Math.floor(k / SPALTEN) * h, w, h };
};

// video = null beendet das Füllen. ruhig() sagt, ob gerade Zeit dafür ist, neu() zeichnet den Streifen.
export function waehle(video, url, ruhig, neu) {
  const nr = ++lauf;
  schliesse(q);
  aktuell = null;
  if (!video) return;
  aktuell = filme.get(video.id) || neuerFilm(video);
  filme.delete(video.id);
  filme.set(video.id, aktuell);
  if (filme.size > 3) filme.delete(filme.keys().next().value);
  neu();
  if (!aktuell.fertig) fuelle(aktuell, url, nr, ruhig, neu).catch(() => {});
}

export const masse = () => aktuell;

// Ausschnitt mit dem Vorschaubild zum Videobild n, sonst null
export function stueck(n) {
  if (!aktuell) return null;
  const k = Math.min(aktuell.anzahl - 1, Math.floor(n / aktuell.schritt));
  return aktuell.da[k] ? { leinwand: aktuell.leinwand, ...platz(aktuell, k) } : null;
}

export const setzeMitte = n => { mitte = n; };

function naechstes(film) {
  const start = Math.min(film.anzahl - 1, Math.floor(mitte / film.schritt));
  for (let d = 0; d < film.anzahl; d++) {
    for (const k of [start + d, start - d]) if (k >= 0 && k < film.anzahl && !film.da[k]) return k;
  }
  return -1;
}

async function gemerktes(film) {
  const blob = await DB.holeFilm(film.id);
  if (!blob) return false;
  const bild = await createImageBitmap(blob);
  const passt = bild.width === film.leinwand.width && bild.height === film.leinwand.height;
  if (passt) film.leinwand.getContext('2d').drawImage(bild, 0, 0);
  bild.close();
  return passt;
}

async function fuelle(film, url, nr, ruhig, neu) {
  if (await gemerktes(film).catch(() => false)) {
    film.da.fill(1);
    film.fertig = true;
    if (nr === lauf) neu();
    return;
  }
  if (nr !== lauf) return;
  const g = film.leinwand.getContext('2d');
  const { zeiten, vw, vh } = film.video;
  try {
    let offen = false, fehler = 0;
    for (let k; (k = naechstes(film)) >= 0;) {
      while (!ruhig() || document.hidden) {
        await warte(120);
        if (nr !== lauf) return;
      }
      if (!offen) {
        await oeffne(q, url);
        if (nr !== lauf) return;
        offen = true;
      }
      // Bild aus der Mitte des Abschnitts, auf das Format des Streifens beschnitten
      const n = Math.min(zeiten.length - 1, Math.floor((k + 0.5) * film.schritt));
      try {
        await springe(q, sprungZeit(zeiten, n, q.duration));
        fehler = 0;
      } catch {
        if (nr !== lauf || ++fehler > 2) return;
        continue;
      }
      if (nr !== lauf) return;
      const p = platz(film, k), f = Math.max(p.w / vw, p.h / vh);
      g.drawImage(q, (vw - p.w / f) / 2, (vh - p.h / f) / 2, p.w / f, p.h / f, p.x, p.y, p.w, p.h);
      film.da[k] = 1;
      neu();
    }
    film.fertig = true;
    const blob = await new Promise(r => film.leinwand.toBlob(r, 'image/jpeg', 0.75));
    if (blob) await DB.sichereFilm(film.id, blob);
  } finally {
    if (nr === lauf) schliesse(q);
  }
}
