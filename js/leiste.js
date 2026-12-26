// Zeitleiste, Filmstreifen und Schrittknöpfe, gemeinsam für Video und Vergleich.
// Zeitleiste: das Video springt unter den Finger. Film: langsam schieben für Bild für Bild, schnell geschoben bleibt er am Finger.
import { $, $$, el } from './ui.js';
import { leisteBild, filmSchieben, filmPx, FILM_BREITE, FILM_SEKUNDEN } from './logik.js';
import * as Film from './film.js';

// anbieter: { pos(), letztes(), gehe(n), halt(), bereiche(), marken(), text(n), filmBild(n), sekunden() }
let anbieter = null;
let zug = null;       // Finger auf der Zeitleiste oder auf dem Film
let fein = 0;         // Stelle des Films mit Nachkommastellen
let bewegt = 0;       // Zeitpunkt der letzten Änderung
let zuletzt = -1;
let spur, fuellung, kopf, stand = '';

export const zieht = () => !!zug;
// Zeit für Hintergrundarbeit: niemand steuert gerade
export const ruhig = () => !zieht() && performance.now() - bewegt > 250;

export function setzeAnbieter(a) {
  zug = null;
  anbieter = a;
  stand = '';
}

export function zeichneLeiste() {
  if (!anbieter) return;
  const bar = $('#bar');
  const n = Math.max(1, anbieter.letztes());
  const bereiche = anbieter.bereiche?.() || [];
  const marken = anbieter.marken?.() || [];
  const neu = JSON.stringify([n, bereiche, marken]);
  if (neu !== stand) {
    stand = neu;
    spur = el('div', 'track');
    fuellung = el('div', 'fill');
    spur.append(fuellung);
    bar.replaceChildren(spur);
    for (const [a, b] of bereiche) {
      const s = el('div', 'span');
      s.style.left = a / n * 100 + '%';
      s.style.width = (b - a) / n * 100 + '%';
      bar.append(s);
    }
    kopf = el('div', 'head');
    for (const m of marken) {
      const e = el('div', 'mark');
      e.style.left = m / n * 100 + '%';
      bar.append(e);
    }
    bar.append(kopf);
  }
  const pos = anbieter.pos();
  if (pos !== zuletzt) {
    zuletzt = pos;
    bewegt = performance.now();
  }
  if (Math.round(fein) !== pos) fein = pos;
  const p = pos / n * 100 + '%';
  fuellung.style.width = p;
  kopf.style.left = p;
  bar.setAttribute('aria-valuemin', 0);
  bar.setAttribute('aria-valuemax', anbieter.letztes());
  bar.setAttribute('aria-valuenow', pos);
  bar.setAttribute('aria-valuetext', anbieter.text?.(pos) || '');
  zeichneFilm();
}

export function zeichneFilm() {
  if (!anbieter) return;
  const { g, w, h } = flaeche($('#film'));
  if (!w || !h) return;
  const letztes = anbieter.letztes(), m = w / 2, px = filmPx(letztes, anbieter.sekunden());
  const links = m - fein * px, ende = links + (letztes + 1) * px; // Anfang und Ende des Films
  const skala = h > 45 ? 8 : 0;
  if (Film.masse()) {
    const mitte = anbieter.filmBild(Math.round(fein));
    if (mitte != null) Film.setzeMitte(mitte);
    const hoch = h - skala;
    for (let j = Math.max(0, Math.floor(-links / FILM_BREITE)); ; j++) {
      const x = links + j * FILM_BREITE;
      if (x > w || x >= ende) break;
      const b = Math.min(FILM_BREITE - 1.5, ende - x);
      const n = anbieter.filmBild(Math.min(letztes, Math.floor((j + 0.5) * FILM_BREITE / px)));
      const s = n == null ? null : Film.stueck(n);
      if (s) {
        const quer = s.w * b / FILM_BREITE, hoehe = Math.min(s.h, s.w * hoch / FILM_BREITE);
        g.drawImage(s.leinwand, s.x, s.y + (s.h - hoehe) / 2, quer, hoehe, x, 0, b, hoch);
      } else {
        g.fillStyle = '#292b30';
        g.fillRect(x, 0, b, hoch);
      }
    }
  }
  if (skala) {
    // Striche für Zehntelsekunden, länger bei jeder halben
    g.fillStyle = '#fff6';
    const zehntel = FILM_BREITE / FILM_SEKUNDEN / 10;
    for (let i = Math.max(0, Math.ceil(-links / zehntel)); links + i * zehntel <= Math.min(w, ende); i++) {
      const l = i % 5 ? 4 : 7;
      g.fillRect(links + i * zehntel - 0.5, h - l, 1, l);
    }
  }
  g.fillStyle = '#fff';
  g.fillRect(m - 1.5, 0, 3, h);
}

export function starteLeiste(nachZug) {
  const bar = $('#bar'), film = $('#film');
  const fasse = (feld, e, art) => {
    if (!anbieter || zug) return false;
    anbieter.halt();
    zug = { art, finger: e.pointerId, x: e.clientX, t: e.timeStamp, v: 0 };
    try { feld.setPointerCapture(e.pointerId); } catch {}
    return true;
  };
  const meiner = (e, art) => zug?.art === art && zug.finger === e.pointerId;
  const gehe = n => { if (n !== anbieter.pos()) anbieter.gehe(n); };

  const hin = e => {
    const r = bar.getBoundingClientRect();
    gehe(leisteBild(e.clientX, r.left, r.width, anbieter.letztes()));
  };
  bar.onpointerdown = e => {
    if (!fasse(bar, e, 'leiste')) return;
    bar.classList.add('an');
    hin(e);
  };
  bar.onpointermove = e => { if (meiner(e, 'leiste')) hin(e); };
  bar.onpointerup = bar.onpointercancel = e => {
    if (!meiner(e, 'leiste')) return;
    zug = null;
    bar.classList.remove('an');
    nachZug?.();
  };
  bar.onkeydown = e => {
    const d = { ArrowLeft: -1, ArrowRight: 1, Home: -1e9, End: 1e9 }[e.key];
    if (!d || !anbieter) return;
    e.preventDefault();
    anbieter.halt();
    anbieter.gehe(anbieter.pos() + d);
  };

  const rolle = pos => {
    fein = pos;
    if (Math.round(pos) !== anbieter.pos()) anbieter.gehe(Math.round(pos));
    else zeichneFilm();
  };
  film.onpointerdown = e => {
    if (fasse(film, e, 'film')) fein = anbieter.pos();
  };
  film.onpointermove = e => {
    if (!meiner(e, 'film')) return;
    const dx = e.clientX - zug.x;
    zug.v = zug.v * 0.6 + Math.abs(dx) / Math.max(4, e.timeStamp - zug.t) * 0.4;
    zug.x = e.clientX;
    zug.t = e.timeStamp;
    rolle(filmSchieben(fein, dx, zug.v, filmPx(anbieter.letztes(), anbieter.sekunden()), anbieter.letztes()));
  };
  film.onpointerup = film.onpointercancel = e => {
    if (!meiner(e, 'film')) return;
    zug = null;
    rolle(Math.round(fein));
    nachZug?.();
  };

  // Pfeile: ein Bild, bei gedrückt halten wiederholen
  for (const b of $$('[data-step]')) {
    const d = +b.dataset.step;
    let uhr;
    const schritt = () => { anbieter.halt(); anbieter.gehe(anbieter.pos() + d); };
    const los = () => { clearTimeout(uhr); };
    b.onpointerdown = e => {
      if (e.button > 0 || !anbieter) return;
      try { b.setPointerCapture(e.pointerId); } catch {}
      schritt();
      const weiter = () => { schritt(); uhr = setTimeout(weiter, 90); };
      uhr = setTimeout(weiter, 400);
    };
    b.onpointerup = b.onpointercancel = b.onlostpointercapture = los;
    b.onclick = e => { if (e.detail === 0 && anbieter) schritt(); }; // Tastatur
    b.oncontextmenu = e => e.preventDefault();
  }
}

// Zwei Finger zoomen/verschieben, ein Finger verschieben. Liefert alte und neue Mitte in Pixeln.
export function geste(zeiger, e, flaeche) {
  const r = flaeche.getBoundingClientRect();
  const mitte = () => {
    const a = [...zeiger.values()];
    return a.length > 1
      ? [(a[0][0] + a[1][0]) / 2, (a[0][1] + a[1][1]) / 2, Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1])]
      : [a[0][0], a[0][1], 1];
  };
  const alt = mitte();
  zeiger.set(e.pointerId, [e.clientX, e.clientY]);
  const neu = mitte();
  return { alt: [alt[0] - r.left, alt[1] - r.top], neu: [neu[0] - r.left, neu[1] - r.top], faktor: neu[2] / (alt[2] || 1) };
}

// Canvas auf die Anzeigegröße bringen; gezeichnet wird in CSS-Pixeln
export function flaeche(c) {
  const r = c.getBoundingClientRect(), d = Math.min(3, devicePixelRatio || 1);
  const w = Math.round(r.width * d), h = Math.round(r.height * d);
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  const g = c.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, w, h);
  g.setTransform(d, 0, 0, d, 0, 0);
  return { g, w: r.width, h: r.height };
}
