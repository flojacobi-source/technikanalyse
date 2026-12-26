// Gemeinsamer Zustand und automatisches Speichern.
import { sichereInhalt } from './speicher.js';
import { toast } from './ui.js';

export const Z = {
  sicht: 'liste',   // liste | spieler | video | reihe | vergleich
  spieler: null,
  video: null,      // Eintrag des geöffneten Videos
  inhalt: null,     // Striche, Kommentare … des geöffneten Videos
  url: null,        // Object-URL des geöffneten Videos
  poseAn: false,
  werkzeug: 'linie',
  farbe: 0,
  quer: false,
  zeichne: () => {},
  nav: null,        // von app.js gesetzt
};

const offen = new Map();
let uhr;

export function sichern(inhalt = Z.inhalt) {
  if (!inhalt) return;
  offen.set(inhalt.id, inhalt);
  clearTimeout(uhr);
  uhr = setTimeout(jetztSichern, 300);
}

export async function jetztSichern() {
  clearTimeout(uhr);
  const liste = [...offen.values()];
  offen.clear();
  for (const i of liste) {
    try {
      await sichereInhalt(i);
    } catch (e) {
      offen.set(i.id, i);
      toast(speicherMeldung(e));
    }
  }
}

export const speicherMeldung = e => e?.name === 'QuotaExceededError'
  ? 'Der Speicher ist voll. Lösche alte Videos oder schaffe Platz auf dem Handy.'
  : 'Speichern hat nicht geklappt. Bitte lade die App neu.';

export const vergiss = id => offen.delete(id);

document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') jetztSichern(); });
addEventListener('pagehide', jetztSichern);
