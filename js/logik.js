// Reine Rechenfunktionen ohne DOM (getestet mit node --test).
// Videokoordinaten sind auf die Videobreite normiert: x von 0 bis 1, y von 0 bis a = Höhe / Breite.

export const ZOOM_MAX = 6;

// Video seitenverhältnisgetreu in die Fläche einpassen (contain). s = Pixel je Videobreite.
export function einpassen(breite, hoehe, a) {
  const s = Math.min(breite, hoehe / a);
  return { s, ox: (breite - s) / 2, oy: (hoehe - s * a) / 2 };
}

// Mit Zoom: Bildschirm = X + p * S
export function ansicht(fit, a, z) {
  return {
    S: fit.s * z.s,
    X: fit.ox + fit.s * (z.x + 0.5 * (1 - z.s)),
    Y: fit.oy + fit.s * (z.y + (a / 2) * (1 - z.s)),
  };
}

export const zumBild = (v, x, y) => [(x - v.X) / v.S, (y - v.Y) / v.S];
export const zumSchirm = (v, p) => [v.X + p[0] * v.S, v.Y + p[1] * v.S];

// Um Faktor k zoomen, q = Fingerpunkt in ungezoomten Videokoordinaten
export function zoomen(z, k, q, a, min = 1) {
  k = Math.max(min, Math.min(ZOOM_MAX, z.s * k)) / z.s;
  z.s *= k;
  z.x = q[0] - 0.5 - k * (q[0] - 0.5 - z.x);
  z.y = q[1] - a / 2 - k * (q[1] - a / 2 - z.y);
}

// faktor 1: Video-Ansicht (wie im Entwurf), 0.5: der Ausschnitt bleibt ganz im Bild
export function begrenzen(z, a, faktor = 1) {
  const m = (z.s - 1) * faktor;
  z.x = Math.max(-m, Math.min(m, z.x));
  const n = faktor === 1 ? (a / 2) * m : a * m;
  z.y = Math.max(-n, Math.min(n, z.y));
}

// Sichtbarer Teil des Videos beim gemeinsamen Ausschnitt (normierte Koordinaten)
export const ausschnittRechteck = (z, a) => ({
  x: 0.5 - (z.x + 0.5) / z.s,
  y: a / 2 - (z.y + a / 2) / z.s,
  w: 1 / z.s,
  h: a / z.s,
});

// Winkel am Punkt b in Grad (0 bis 180). Punkte müssen in gleichem Maßstab für x und y sein.
export function winkel(a, b, c) {
  let d = Math.abs(Math.atan2(a[1] - b[1], a[0] - b[0]) - Math.atan2(c[1] - b[1], c[0] - b[0])) * 180 / Math.PI;
  return Math.round(d > 180 ? 360 - d : d);
}

// MediaPipe liefert x je Breite und y je Höhe -> auf die Videobreite normieren
export const poseZuBild = (marken, a) => marken.map(m => ({ p: [m.x, m.y * a], v: m.visibility ?? 1 }));

// Winkel an Ellbogen und Knien; null, wenn ein Punkt zu schwach erkannt ist
export function poseWinkel(marken, a) {
  const m = poseZuBild(marken, a);
  const w = (i, j, k) => ([i, j, k].every(n => m[n] && m[n].v >= 0.5) ? winkel(m[i].p, m[j].p, m[k].p) : null);
  return {
    ellbogenLinks: w(11, 13, 15), ellbogenRechts: w(12, 14, 16),
    knieLinks: w(23, 25, 27), knieRechts: w(24, 26, 28),
  };
}

// Letztes Bild, dessen Anzeigezeit erreicht ist
export function bildBeiZeit(zeiten, t, spiel = 0.0005) {
  let lo = 0, hi = zeiten.length - 1;
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1;
    if (zeiten[m] <= t + spiel) lo = m;
    else hi = m - 1;
  }
  return lo;
}

export function bildDauer(zeiten, n) {
  if (n + 1 < zeiten.length) return zeiten[n + 1] - zeiten[n];
  return n > 0 ? zeiten[n] - zeiten[n - 1] : 1 / 30;
}

// Zeitpunkt zum Anspringen von Bild n: Mitte seiner Anzeigedauer
export function sprungZeit(zeiten, n, dauer) {
  const t = zeiten[n];
  let m = t + bildDauer(zeiten, n) / 2;
  if (Number.isFinite(dauer) && dauer > 0) m = Math.min(m, Math.max(t, dauer - 0.0005));
  return m;
}

export const bilderAusRate = (dauer, fps) =>
  Array.from({ length: Math.max(1, Math.floor(dauer * fps + 0.01)) }, (_, i) => i / fps);

// --- Zeichnungen sind 5 s zu sehen: 1 s vorher, HALT Sekunden Standbild, 1 s danach ---
export const HALT = 3;
// tempo = Wiedergabetempo; 1 s Betrachtungszeit entspricht tempo Sekunden Video.

export const beimAbspielen = (keys, zeiten, t, tempo) =>
  keys.filter(k => Math.abs(zeiten[k] - t) <= tempo + 1e-6).map(k => ({ k, alpha: 1 }));

export const angehalten = (keys, zeiten, bild, tempo) =>
  keys.filter(k => k === bild || Math.abs(zeiten[k] - zeiten[bild]) <= tempo + 1e-6)
    .map(k => ({ k, alpha: k === bild ? 1 : 0.35 }));

// Nächste Haltestelle nach Bild "nach", sobald das laufende Bild sie erreicht (ein Bild Vorlauf)
export function halt(keys, nach, jetzt) {
  const k = keys.find(k => k > nach);
  return k !== undefined && jetzt >= k - 1 ? k : null;
}

// Alle Bilder, die Striche oder Kommentare haben
export function haltestellen(inhalt, anzahl = Infinity) {
  const s = new Set();
  for (const feld of [inhalt.striche, inhalt.texte]) {
    for (const [k, liste] of Object.entries(feld || {})) if (liste.length && +k < anzahl) s.add(+k);
  }
  return [...s].sort((a, b) => a - b);
}

// --- Video speichern: welches Ausgabebild zeigt was ---
export function exportPlan({ zeiten, keys, von, bis, tempo, fps = 30 }) {
  const anfang = zeiten[von];
  const ende = zeiten[bis] + bildDauer(zeiten, bis);
  const anzahl = Math.max(1, Math.round((ende - anfang) / tempo * fps));
  const halte = keys.filter(k => k >= von && k <= bis);
  const marken = t => beimAbspielen(keys, zeiten, t, tempo).map(x => x.k);
  const plan = [];
  let h = 0;
  const standbild = () => {
    const k = halte[h++];
    const bild = { bild: k, marken: marken(zeiten[k]) };
    for (let i = 0; i < fps * HALT; i++) plan.push(bild);
  };
  for (let i = 0; i < anzahl; i++) {
    const t = anfang + i * tempo / fps;
    while (h < halte.length && zeiten[halte[h]] <= t + 0.0005) standbild();
    plan.push({ bild: Math.min(bis, bildBeiZeit(zeiten, t)), marken: marken(t) });
  }
  while (h < halte.length) standbild();
  return plan;
}

// Ausgabegröße: gerade Kantenlängen, lange Kante höchstens 1920
export function exportGroesse(vw, vh, max = 1920) {
  const f = Math.min(1, max / Math.max(vw, vh));
  const gerade = x => Math.max(2, Math.round(x * f / 2) * 2);
  return { breite: gerade(vw), hoehe: gerade(vh) };
}

// --- Steuerung ---
// Der Film läuft gleichmäßig nach Zeit, egal wie viele Bilder je Sekunde das Video hat: ein Vorschaubild je 0,75 s
export const FILM_SEKUNDEN = 0.75;
export const FILM_BREITE = 50; // CSS-Pixel je Vorschaubild

const begrenzt = (n, max) => Math.max(0, Math.min(max, n));

// Zeitleiste: das Video ist immer genau unter dem Finger, auch über die Enden hinaus
export const leisteBild = (x, links, breite, letztes) => Math.round(begrenzt((x - links) / breite, 1) * letztes);

// So breit ist ein Videobild im Film
export const filmPx = (letztes, sekunden) => FILM_BREITE / FILM_SEKUNDEN * sekunden / Math.max(1, letztes);

// Film schieben, nach links geht es vorwärts. Langsam: 8 px je Bild. Schnell: der Film bleibt am Finger. v in px je ms.
export function filmSchieben(pos, dx, v, px, letztes) {
  const fest = 1 / px, langsam = Math.min(1 / 8, fest);
  const k = begrenzt((v - 0.1) / 0.4, 1);
  return begrenzt(pos - dx * (langsam + k * (fest - langsam)), letztes);
}

// Höchstens 240 Vorschaubilder; bei sehr langen Videos gilt eines für mehrere Kästchen. schritt = Videobilder je Vorschaubild
export function filmMasse(bilder, sekunden) {
  const schritt = Math.max(1, bilder / 240, sekunden > 0 ? bilder / sekunden * FILM_SEKUNDEN : bilder);
  return { schritt, anzahl: Math.max(1, Math.ceil(bilder / schritt - 1e-6)) };
}

// --- Vergleich: gemeinsame Zeitachse in Sekunden. Videozeit = Achsenzeit + Versatz ---
export function standardVersatz(zeitenA, zeitenB, trefferA, trefferB) {
  if (trefferA == null || trefferB == null || !(trefferA < zeitenA.length) || !(trefferB < zeitenB.length)) return [0, 0];
  return [0, zeitenB[trefferB] - zeitenA[trefferA]];
}

const mittlererAbstand = z => {
  if (z.length < 2) return 1 / 30;
  const d = z.slice(1).map((t, i) => t - z[i]).sort((x, y) => x - y);
  return d[d.length >> 1];
};

// Schrittraster = Bilder des Videos mit der höheren Bildrate, über den ganzen Bereich verlängert
export function vergleichsAchse(zeitenA, zeitenB, versatz) {
  const paare = [[zeitenA, versatz[0]], [zeitenB, versatz[1]]];
  const bereich = paare.map(([z, v]) => [z[0] - v, z[z.length - 1] - v]);
  const von = Math.min(bereich[0][0], bereich[1][0]);
  const bis = Math.max(bereich[0][1], bereich[1][1]);
  const fein = mittlererAbstand(zeitenA) <= mittlererAbstand(zeitenB) ? 0 : 1;
  const [z, v] = paare[fein];
  const d = mittlererAbstand(z);
  const achse = z.map(t => t - v);
  for (let t = achse[0] - d; t > von - d / 2; t -= d) achse.unshift(t);
  for (let t = achse[achse.length - 1] + d; t < bis + d / 2; t += d) achse.push(t);
  return achse;
}

export const vergleichsBild = (zeiten, t, versatz) => bildBeiZeit(zeiten, t + versatz, 0.002);

// --- Bildreihe ---
export const PHASEN = ['Ausgangsstellung', 'Ausholen', 'Balltreffpunkt', 'Ausschwung', 'Schlagende'];

// Nächsten freien Platz füllen, belegte Plätze bleiben nach Zeitpunkt sortiert
export function reiheEinfuegen(reihe, bild) {
  if (reihe.includes(bild)) return { reihe, platz: reihe.indexOf(bild), schonDa: true };
  const frei = reihe.indexOf(null);
  if (frei < 0) return null;
  const plaetze = reihe.flatMap((b, i) => (b != null || i === frei ? [i] : []));
  const bilder = [...reihe.filter(b => b != null), bild].sort((a, b) => a - b);
  const neu = reihe.map(() => null);
  plaetze.forEach((p, i) => { neu[p] = bilder[i]; });
  return { reihe: neu, platz: neu.indexOf(bild), schonDa: false };
}

// Maße für das gemeinsame Bild: n Zellen nebeneinander
export function reiheLayout(n, seitenHoehe, quellHoehe) {
  const rand = 16, abstand = 8;
  let h = Math.round(Math.max(720, Math.min(1280, quellHoehe)));
  let w = Math.round(h / seitenHoehe);
  const max = (6000 - 2 * rand - (n - 1) * abstand) / n;
  if (w > max) {
    w = Math.floor(max);
    h = Math.round(w * seitenHoehe);
  }
  const breite = Math.max(900, 2 * rand + n * w + (n - 1) * abstand);
  const kopf = Math.round(h * 0.14), fuss = Math.round(h * 0.12);
  const links = Math.round((breite - (n * w + (n - 1) * abstand)) / 2);
  return { breite, hoehe: kopf + h + fuss, w, h, kopf, fuss, x: i => links + i * (w + abstand) };
}

// --- Foto ---
// Sichtbarer Teil des Videos (in Videopixeln) und passende Ausgabegröße
export function ausschnitt(v, breite, hoehe, vw, vh) {
  const a = vh / vw;
  const x0 = Math.max(0, -v.X / v.S), x1 = Math.min(1, (breite - v.X) / v.S);
  const y0 = Math.max(0, -v.Y / v.S), y1 = Math.min(a, (hoehe - v.Y) / v.S);
  const w = Math.max(1, (x1 - x0) * vw), h = Math.max(1, (y1 - y0) * vw);
  const lang = Math.max(w, h);
  const ziel = Math.min(Math.max(vw, vh), 1440);
  const f = lang < ziel ? Math.min(4, ziel / lang) : 1;
  return { x: x0 * vw, y: y0 * vw, w, h, f, aw: Math.round(w * f), ah: Math.round(h * f) };
}

export function dateiname(teile, endung = 'jpg') {
  const name = teile
    .map(t => String(t ?? '').normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '').trim().replace(/\s+/g, '-'))
    .filter(Boolean)
    .join('_')
    .replace(/^\.+/, '')
    .slice(0, 120);
  return (name || 'Foto') + '.' + endung;
}

export function datumText(ms) {
  const d = new Date(ms);
  const z = n => String(n).padStart(2, '0');
  return `${z(d.getDate())}.${z(d.getMonth() + 1)}.${d.getFullYear()}`;
}

export const sekundenText = s => s.toFixed(1).replace('.', ',') + ' s';
