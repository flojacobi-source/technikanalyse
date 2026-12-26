// Leiste und Schrittknöpfe, gemeinsam für Video und Vergleich.
// Griff ziehen = das Video folgt dem Finger. Daneben: antippen springt, langsam wischen = Bild für Bild, schnell wischen = große Schritte.
import { $, $$, el } from './ui.js';
import { wischen, griffZiehen } from './logik.js';

// anbieter: { pos(), letztes(), gehe(n), halt(), bereiche(), marken(), text(n) }
let anbieter = null;
let zug = null;
let spur, fuellung, kopf, stand = '';

export const zieht = () => !!zug;
export function setzeAnbieter(a) { anbieter = a; stand = ''; }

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
    for (const [a, b] of bereiche) {
      const s = el('div', 'span');
      s.style.left = a / n * 100 + '%';
      s.style.width = (b - a) / n * 100 + '%';
      spur.append(s);
    }
    kopf = el('div', 'head');
    bar.replaceChildren(spur);
    for (const m of marken) {
      const e = el('div', 'mark');
      e.style.left = m / n * 100 + '%';
      bar.append(e);
    }
    bar.append(kopf);
  }
  const p = anbieter.pos() / n * 100 + '%';
  fuellung.style.width = p;
  kopf.style.left = p;
  bar.setAttribute('aria-valuemin', 0);
  bar.setAttribute('aria-valuemax', anbieter.letztes());
  bar.setAttribute('aria-valuenow', anbieter.pos());
  bar.setAttribute('aria-valuetext', anbieter.text?.(anbieter.pos()) || '');
}

export function starteLeiste(nachZug) {
  const bar = $('#bar');
  const bei = e => {
    const r = bar.getBoundingClientRect();
    return Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * anbieter.letztes());
  };
  bar.onpointerdown = e => {
    if (!anbieter) return;
    anbieter.halt();
    // Etwas größer als der sichtbare Griff, damit er sich mit dem Daumen leicht fassen lässt
    const r = kopf?.getBoundingClientRect();
    const griff = !!r && Math.abs(e.clientX - (r.left + r.right) / 2) <= 24;
    kopf?.classList.toggle('fest', griff);
    zug = { griff, start: anbieter.pos(), sx: e.clientX, x: e.clientX, t: e.timeStamp, pos: anbieter.pos(), bewegt: false, v: 0 };
    try { bar.setPointerCapture(e.pointerId); } catch {}
  };
  bar.onpointermove = e => {
    if (!zug) return;
    if (zug.griff) {
      if (!zug.bewegt && Math.abs(e.clientX - zug.sx) < 3) return;
      zug.bewegt = true;
      anbieter.gehe(Math.round(griffZiehen(zug.start, e.clientX - zug.sx, bar.getBoundingClientRect().width, anbieter.letztes())));
      return;
    }
    if (!zug.bewegt) {
      if (Math.abs(e.clientX - zug.sx) < 6) return;
      zug.bewegt = true;
      zug.x = e.clientX;
      zug.t = e.timeStamp;
      return;
    }
    const dx = e.clientX - zug.x, dt = Math.max(4, e.timeStamp - zug.t);
    zug.v = zug.v * 0.6 + Math.abs(dx) / dt * 0.4;
    zug.x = e.clientX;
    zug.t = e.timeStamp;
    zug.pos = wischen(zug.pos, dx, zug.v, bar.getBoundingClientRect().width, anbieter.letztes());
    anbieter.gehe(Math.round(zug.pos));
  };
  bar.onpointerup = e => {
    const z = zug;
    zug = null;
    kopf?.classList.remove('fest');
    if (z && !z.bewegt && !z.griff) anbieter.gehe(bei(e));
    nachZug?.();
  };
  bar.onpointercancel = () => { zug = null; kopf?.classList.remove('fest'); nachZug?.(); };
  bar.onkeydown = e => {
    const d = { ArrowLeft: -1, ArrowRight: 1, Home: -1e9, End: 1e9 }[e.key];
    if (!d || !anbieter) return;
    e.preventDefault();
    anbieter.halt();
    anbieter.gehe(anbieter.pos() + d);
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
