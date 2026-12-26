import { winkel, zumSchirm, poseZuBild } from './logik.js';

export const FARBEN = ['#ffe14d', '#ff4d5e', '#5fd0ff', '#ffffff'];
export const FARBNAMEN = ['Gelb', 'Rot', 'Blau', 'Weiß'];
export const WERKZEUGE = {
  linie: ['Linie', 'M4 20 20 4'],
  winkel: ['Winkel', 'M18 4 4 20h17M12 11a11 11 0 0 1 4 9'],
  pfeil: ['Pfeil', 'M4 20 20 4M10 4h10v10'],
  kreis: ['Kreis', 'M12 3a9 9 0 1 0 .01 0'],
  rechteck: ['Rechteck', 'M4 6h16v12H4z'],
  frei: ['Frei', 'M3 17c4-12 7 6 10-3s5-6 8-6'],
};

// Größe einer Zeicheneinheit in Zielpixeln (kurze Videoseite = 360 Einheiten),
// mit Mindestgröße, damit Striche auf dem Schirm sichtbar bleiben.
// Striche und Pose wachsen beim Zoomen nicht mit: dafür v mit der ungezoomten Breite S übergeben.
// Winkelzahlen auf dem Handy nie kleiner als 11 px
export const ZAHL_MIN = 11 / 9;
export const einheit = (v, a, min = 0.7) => Math.max(min, v.S * Math.min(1, a) / 360);

// Die Ausrichtung kann vom Aufrufer verstellt sein (z. B. Beschriftung der Bildreihe)
function textStart(g) {
  g.textAlign = 'start';
  g.textBaseline = 'alphabetic';
}

function strecke(g, a, b) {
  g.beginPath();
  g.moveTo(...a);
  g.lineTo(...b);
  g.stroke();
}

function zahl(g, text, p, farbe, k, links = false) {
  const x = p[0] + (links ? -8 : 8) * k, y = p[1] + 3 * k;
  g.textAlign = links ? 'right' : 'left';
  g.font = `600 ${9 * k}px system-ui,sans-serif`;
  g.lineJoin = 'round';
  g.lineWidth = 2 * k;
  g.strokeStyle = '#0c0d11';
  g.strokeText(text, x, y);
  g.fillStyle = farbe;
  g.fillText(text, x, y);
  g.textAlign = 'start';
}

// s = {t: Werkzeug, c: Farbe, p: Punkte in Videokoordinaten}
export function form(g, s, v, k, kZahl = k) {
  textStart(g);
  const p = s.p.map(q => zumSchirm(v, q));
  const a = p[0], b = p[p.length - 1];
  g.lineCap = g.lineJoin = 'round';
  g.strokeStyle = s.c;
  g.lineWidth = 4 * k;
  if (s.t === 'frei') {
    g.beginPath();
    p.forEach((q, i) => (i ? g.lineTo(...q) : g.moveTo(...q)));
    g.stroke();
  } else if (s.t === 'kreis') {
    g.beginPath();
    g.arc(a[0], a[1], Math.hypot(b[0] - a[0], b[1] - a[1]), 0, 7);
    g.stroke();
  } else if (s.t === 'rechteck') {
    g.strokeRect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
  } else if (s.t === 'winkel') {
    p.forEach((q, i) => {
      if (i) strecke(g, p[i - 1], q);
      g.beginPath();
      g.arc(q[0], q[1], 5 * k, 0, 7);
      g.fillStyle = s.c;
      g.fill();
    });
    if (p.length === 3) zahl(g, winkel(...s.p) + '°', p[1], s.c, kZahl);
  } else {
    strecke(g, a, b);
    if (s.t === 'pfeil') {
      const w = Math.atan2(b[1] - a[1], b[0] - a[0]);
      for (const d of [2.6, -2.6]) strecke(g, b, [b[0] + 18 * k * Math.cos(w + d), b[1] + 18 * k * Math.sin(w + d)]);
    }
  }
}

// Kommentarkasten. Er bleibt innerhalb von "rahmen" (Videokoordinaten); die gespeicherte
// Position wird nicht verändert. Gibt die Lage zurück (für das Antippen).
// o.g = eigene Textgröße (1 = normal)
export function kommentar(g, o, v, k, rahmen) {
  k *= o.g || 1;
  textStart(g);
  g.font = `${15 * k}px system-ui,sans-serif`;
  const zeilen = [];
  const max = Math.min(150 * k, Math.max(40, rahmen.w * v.S - 24 * k));
  for (const absatz of o.t.split('\n')) {
    let z = '';
    for (let wort of absatz.split(' ')) {
      // Überlange Wörter umbrechen
      while (g.measureText(wort).width > max && wort.length > 1) {
        let n = wort.length - 1;
        while (n > 1 && g.measureText(wort.slice(0, n)).width > max) n--;
        if (z) zeilen.push(z);
        zeilen.push(wort.slice(0, n));
        z = '';
        wort = wort.slice(n);
      }
      const neu = z ? z + ' ' + wort : wort;
      if (z && g.measureText(neu).width > max) {
        zeilen.push(z);
        z = wort;
      } else z = neu;
    }
    zeilen.push(z);
  }
  const w = Math.max(...zeilen.map(z => g.measureText(z).width)) + 24 * k;
  const h = (zeilen.length * 19 + 13) * k;
  const x = Math.max(rahmen.x, Math.min(rahmen.x + rahmen.w - w / v.S, o.x));
  const y = Math.max(rahmen.y, Math.min(rahmen.y + rahmen.h - h / v.S, o.y));
  const [sx, sy] = zumSchirm(v, [x, y]);
  g.fillStyle = '#fff';
  g.beginPath();
  g.roundRect(sx, sy, w, h, 4 * k);
  g.fill();
  g.fillStyle = '#f0283c';
  g.fillRect(sx, sy, 5 * k, h);
  g.fillStyle = '#111';
  zeilen.forEach((z, i) => g.fillText(z, sx + 14 * k, sy + (21 + i * 19) * k));
  return { o, x, y, w: w / v.S, h: h / v.S };
}

// Striche und Kommentare eines Bildes. Gibt die Kommentar-Lagen zurück.
export function inhaltZeichnen(g, inhalt, bild, v, k, rahmen, alpha = 1, kStrich = k, kZahl = kStrich) {
  g.globalAlpha = alpha;
  for (const s of inhalt.striche[bild] || []) form(g, s, v, kStrich, kZahl);
  const lagen = (inhalt.texte[bild] || []).map(o => kommentar(g, o, v, k, rahmen));
  g.globalAlpha = 1;
  return lagen;
}

const KNOCHEN = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [24, 26], [26, 28], [27, 29], [29, 31], [27, 31], [28, 30], [30, 32], [28, 32],
];
const GELENKE = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
const WINKEL = [[11, 13, 15], [12, 14, 16], [23, 25, 27], [24, 26, 28]];

export function pose(g, marken, v, k, a, { farbe = '#fff', zahlen = true, kZahl = k } = {}) {
  textStart(g);
  const m = poseZuBild(marken, a);
  const da = i => m[i] && m[i].v >= 0.5;
  const s = i => zumSchirm(v, m[i].p);
  g.lineCap = g.lineJoin = 'round';
  for (const [c, breite] of [['#0c0d11', 3.6], [farbe, 1.8]]) {
    g.strokeStyle = c;
    g.lineWidth = breite * k;
    for (const [x, y] of KNOCHEN) if (da(x) && da(y)) strecke(g, s(x), s(y));
  }
  for (const i of GELENKE) {
    if (!da(i)) continue;
    const p = s(i);
    g.beginPath();
    g.arc(p[0], p[1], 4.5 * k, 0, 7);
    g.fillStyle = farbe;
    g.fill();
    g.lineWidth = k;
    g.strokeStyle = '#0c0d11';
    g.stroke();
  }
  if (!zahlen) return;
  // Zahlen nach außen setzen, damit sie den Körper nicht verdecken und nicht zusammenstoßen
  WINKEL.forEach(([x, y, z], i) => {
    if (!da(x) || !da(y) || !da(z)) return;
    const anderes = WINKEL[i ^ 1][1];
    const mitte = da(anderes) ? m[anderes].p[0] : m[x].p[0];
    zahl(g, winkel(m[x].p, m[y].p, m[z].p) + '°', s(y), farbe, kZahl, m[y].p[0] < mitte);
  });
}
