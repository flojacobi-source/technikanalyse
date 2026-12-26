// Videoansicht: anzeigen, springen, abspielen, zeichnen, Kommentare, Pose, Foto.
import { $, $$, el, svg, knopf, toast, blatt, schliesseBlatt, reihe, ergebnis, alsJpg } from './ui.js';
import { Z, sichern } from './zustand.js';
import { oeffne, schliesse, springe } from './video.js';
import {
  einpassen, ansicht, zumBild, zumSchirm, zoomen, begrenzen, bildBeiZeit, sprungZeit, beimAbspielen, angehalten,
  halt, haltestellen, ausschnitt, reiheEinfuegen, dateiname, HALT, datumText, sekundenText, PHASEN,
} from './logik.js';
import { FARBEN, FARBNAMEN, WERKZEUGE, einheit, ZAHL_MIN, form, inhaltZeichnen, pose } from './zeichnen.js';
import { setzeAnbieter, zeichneLeiste, geste, flaeche, zieht, ruhig, zeichneFilm } from './leiste.js';
import * as Film from './film.js';
import * as Pose from './pose.js';

const q = $('#q0');
const c = $('#c');
const puffer = document.createElement('canvas'); // das angehaltene Bild

let geladen = null;       // id des Videos im Element
let f = 0;                // gewünschtes Bild
let gezeigt = -1;         // Bild im Puffer
let spielt = false;
let haltend = false;
let lauf = 0;             // macht alte Wiedergabe-Schleifen ungültig
let haltUhr, rafId, poseUhr;
let letzterHalt = -1;
let suchLauf = null;
let cur = null;           // begonnene Zeichnung
let ziehen = null;        // Kommentar wird verschoben
let kneif = null;         // Kommentar, dessen Größe zwei Finger ändern
let malt = false, bewegt = false, gekniffen = false;
let lagen = [];           // Kommentar-Lagen im aktuellen Bild
let V = null, F = null;   // Ansicht und Einpassung
let poseLaedt = false;
const zeiger = new Map();

const a = () => Z.video.vh / Z.video.vw;
const N = () => Z.video.zeiten.length - 1;
const liste = feld => Z.inhalt[feld][f] || [];

export async function betreten(startBild) {
  const video = Z.video;
  setzeAnbieter({
    pos: () => f,
    letztes: N,
    gehe,
    halt: pause,
    bereiche,
    marken: () => Z.inhalt.reihe.filter(b => b != null && b <= N()),
    filmBild: n => n,
    sekunden: () => Z.video.zeiten[N()] - Z.video.zeiten[0],
    text: n => `Bild ${n + 1} von ${N() + 1}, ${sekundenText(Z.video.zeiten[n])}`,
  });
  if (startBild != null) f = startBild;
  if (geladen !== video.id) {
    geladen = null;
    f = startBild ?? 0;
    gezeigt = -1;
    cur = null;
    puffer.width = video.vw;
    puffer.height = video.vh;
    hinweis('Video wird geladen …');
    zeichne();
    try {
      await oeffne(q, Z.url);
    } catch {
      if (Z.video === video) hinweis('Dieses Video lässt sich nicht öffnen. Lösche es und füge es neu hinzu.');
      return;
    }
    if (Z.video !== video) return;
    geladen = video.id;
    hinweis('');
  }
  gezeigt = -1;
  f = Math.max(0, Math.min(N(), f));
  zeichne();
  await suche();
  if (Z.video !== video || Z.sicht !== 'video') return;
  Film.waehle(video, Z.url, () => !spielt && !suchLauf && !poseLaedt && $('#sheet').hidden && ruhig(), zeichneFilm);
  poseSpaeter();
}

export function verlassen() {
  Film.waehle(null);
  setzeAnbieter(null);
  pause();
  cur = null;
  ziehen = null;
  zeiger.clear();
  $('#stage').classList.remove('draw');
  clearTimeout(poseUhr);
  hinweis('');
}

export function freigeben() {
  verlassen();
  schliesse(q);
  geladen = null;
  gezeigt = -1;
  suchLauf = null;
  puffer.width = puffer.height = 1;
}

function hinweis(t) {
  $('#hint').textContent = t;
  $('#hint').hidden = !t;
}

// --- Springen: immer nur ein Sprung gleichzeitig, danach zum neuesten Ziel ---
function suche() {
  if (!geladen) return Promise.resolve();
  if (suchLauf) return suchLauf;
  const p = (async () => {
    const id = geladen;
    try {
      while (geladen === id && !(spielt && !haltend) && gezeigt !== f) {
        const ziel = f;
        await springe(q, sprungZeit(Z.video.zeiten, ziel, q.duration));
        if (geladen !== id) return;
        puffer.getContext('2d').drawImage(q, 0, 0, puffer.width, puffer.height);
        gezeigt = ziel;
        zeichne();
      }
    } catch {
      if (geladen === id) toast('Diese Stelle im Video lässt sich nicht anzeigen.');
    }
  })();
  // Erst nach der Zuweisung zurücksetzen: die Schleife kann sofort fertig sein
  suchLauf = p;
  p.finally(() => { if (suchLauf === p) suchLauf = null; });
  return suchLauf;
}

export function gehe(n) {
  if (spielt) pause();
  n = Math.max(0, Math.min(N(), n));
  if (n !== f) cur = null;
  f = n;
  clearTimeout(poseUhr);
  zeichne();
  suche().then(poseSpaeter);
}

// --- Abspielen ---
export function umschalten() {
  if (spielt) pause();
  else spiele();
}

async function spiele() {
  if (!geladen) return;
  cur = null;
  $('#fly').hidden = true;
  const nr = ++lauf;
  if (f >= N()) f = 0;
  await suche();
  if (nr !== lauf) return;
  spielt = true;
  haltend = false;
  letzterHalt = f;
  q.playbackRate = Z.inhalt.tempo;
  q.onended = () => {
    if (!spielt || haltend || nr !== lauf) return;
    const k = halt(haltestellen(Z.inhalt, N() + 1), letzterHalt, N());
    if (k != null) anhalten(k, nr);
    else ende(nr);
  };
  zeichne();
  try {
    await q.play();
  } catch {
    if (nr === lauf) { pause(); toast('Abspielen hat nicht geklappt.'); }
    return;
  }
  if (nr !== lauf) return;
  const schritt = () => {
    if (!spielt || nr !== lauf) return;
    rafId = requestAnimationFrame(schritt);
    if (haltend || q.seeking || q.ended) return;
    const n = bildBeiZeit(Z.video.zeiten, q.currentTime);
    const k = halt(haltestellen(Z.inhalt, N() + 1), letzterHalt, n);
    if (k != null) return anhalten(k, nr);
    f = n;
    zeichne();
  };
  rafId = requestAnimationFrame(schritt);
}

async function anhalten(k, nr) {
  haltend = true;
  q.pause();
  f = k;
  gezeigt = -1;
  await suche();
  if (nr !== lauf) return;
  zeichne();
  haltUhr = setTimeout(async () => {
    if (nr !== lauf) return;
    letzterHalt = k;
    if (k >= N()) return ende(nr);
    haltend = false;
    try { await q.play(); } catch { pause(); }
  }, HALT * 1000);
}

function ende(nr) {
  if (nr !== lauf) return;
  pause();
  gehe(N());
}

export function pause() {
  clearTimeout(haltUhr);
  cancelAnimationFrame(rafId);
  lauf++;
  if (!spielt) return;
  const stand = haltend ? f : bildBeiZeit(Z.video.zeiten, q.currentTime);
  q.pause();
  spielt = false;
  haltend = false;
  f = stand;
  gezeigt = -1;
  zeichne();
  suche().then(poseSpaeter);
}

export function tempoWechseln() {
  Z.inhalt.tempo = { 1: 0.5, 0.5: 0.25, 0.25: 1 }[Z.inhalt.tempo] || 1;
  q.playbackRate = Z.inhalt.tempo;
  sichern();
  zeichne();
}

// --- Zeichnen ---
function bereiche() {
  const z = Z.video.zeiten, t = Z.inhalt.tempo;
  return haltestellen(Z.inhalt, N() + 1).map(k => [bildBeiZeit(z, Math.max(0, z[k] - t)), bildBeiZeit(z, z[k] + t)]);
}

function setze(b, stand, bauen) {
  if (b.dataset.stand === stand) return;
  b.dataset.stand = stand;
  b.replaceChildren(...bauen());
}

export function zeichne() {
  if (!Z.video || Z.sicht !== 'video') return;
  const bereit = geladen === Z.video.id;
  $('#left').hidden = $('#right').hidden = spielt;
  if (spielt) $('#fly').hidden = true;
  $('#speed').hidden = false;

  const { g, w, h } = flaeche(c);
  lagen = [];
  if (bereit && w && h) {
    F = einpassen(w, h, a());
    V = ansicht(F, a(), Z.inhalt.zoom);
    const direkt = spielt && !haltend && q.readyState >= 2;
    if (direkt || gezeigt >= 0 || spielt) g.drawImage(direkt ? q : puffer, V.X, V.Y, V.S, V.S * a());
    const bild = spielt ? f : gezeigt >= 0 ? gezeigt : f;
    const k = einheit(V, a()), kStrich = einheit({ S: F.s }, a()), kZahl = Math.max(kStrich, ZAHL_MIN);
    if (Z.poseAn && !spielt && gezeigt === f) {
      const marken = Pose.gemerkt(Z.video.id, f);
      if (marken) pose(g, marken, V, kStrich, a(), { kZahl });
    }
    const z = Z.video.zeiten, tempo = Z.inhalt.tempo;
    const keys = haltestellen(Z.inhalt, N() + 1);
    const sichtbar = !spielt ? angehalten(keys, z, bild, tempo)
      : beimAbspielen(keys, z, haltend ? z[f] : q.currentTime, tempo);
    const rahmen = { x: 0, y: 0, w: 1, h: a() };
    // Das aktuelle Bild zuletzt, damit es oben liegt
    for (const s of sichtbar.sort((x, y) => x.alpha - y.alpha)) {
      const l = inhaltZeichnen(g, Z.inhalt, s.k, V, k, rahmen, s.alpha, kStrich, kZahl);
      if (s.k === bild && !spielt) lagen = l;
    }
    if (cur) form(g, cur, V, kStrich, kZahl);
  }

  const [name, pfad] = WERKZEUGE[Z.werkzeug];
  const tool = $('#tool');
  setze(tool, Z.werkzeug + Z.farbe, () => {
    const s = svg(pfad);
    s.style.color = FARBEN[Z.farbe];
    return [s, el('span', '', name)];
  });
  tool.setAttribute('aria-label', `Werkzeug: ${name}, ${FARBNAMEN[Z.farbe]}`);
  const p = $('#pose');
  p.classList.toggle('on', Z.poseAn);
  p.setAttribute('aria-pressed', Z.poseAn);
  p.querySelector('span').textContent = poseLaedt ? 'Lädt …' : 'Pose';
  const tempoText = { 1: '1×', 0.5: '½×', 0.25: '¼×' }[Z.inhalt?.tempo] || '1×';
  setze($('#speed'), tempoText, () => [svg('M4.5 18a9.5 9.5 0 1 1 15 0M12 14l4-5'), document.createTextNode(tempoText)]);
  $('#speed').setAttribute('aria-label', 'Wiedergabetempo ' + tempoText);
  $('#undo').disabled = !cur && !liste('striche').length;
  $('#clear').disabled = !liste('striche').length && !liste('texte').length;
  playKnopf(spielt);
  zeichneLeiste();
}

export function playKnopf(laeuft) {
  const b = $('#play');
  setze(b, String(laeuft), () => [svg(laeuft ? 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z' : 'M8 5v14l11-7z')]);
  b.setAttribute('aria-label', laeuft ? 'Pause' : 'Abspielen');
}

// --- Finger: einer malt, zwei zoomen und verschieben ---
const punkt = e => {
  const r = c.getBoundingClientRect();
  return zumBild(V, e.clientX - r.left, e.clientY - r.top);
};
const ablegen = () => {
  (Z.inhalt.striche[f] ??= []).push(cur);
  cur = null;
  sichern();
};
const kommentarBei = e => {
  const r = c.getBoundingClientRect();
  const x = e.clientX - r.left, y = e.clientY - r.top;
  return [...lagen].reverse().find(l => {
    // mindestens 40 px Tippfläche
    const [sx, sy] = zumSchirm(V, [l.x, l.y]);
    const w = l.w * V.S, h = l.h * V.S;
    const px = Math.max(0, (40 - w) / 2), py = Math.max(0, (40 - h) / 2);
    return x >= sx - px && x <= sx + w + px && y >= sy - py && y <= sy + h + py;
  });
};

export function unten(e) {
  if (!geladen || !V) return;
  zeiger.set(e.pointerId, [e.clientX, e.clientY]);
  try { c.setPointerCapture(e.pointerId); } catch {}
  if (zeiger.size === 1) bewegt = gekniffen = false;
  else {
    malt = false;
    // Liegt der erste Finger oder die Mitte auf einem Kommentar, ändert sich dessen Größe statt des Zooms
    const [p, q2] = [...zeiger.values()];
    kneif = spielt || gezeigt !== f || cur ? null : (ziehen?.l
      || kommentarBei({ clientX: (p[0] + q2[0]) / 2, clientY: (p[1] + q2[1]) / 2 }))?.o || null;
    ziehen = null;
    if (cur && cur.t !== 'winkel') cur = null;
    gekniffen = true;
    if (spielt) pause();
    zeichne();
    return;
  }
  if (spielt) { bewegt = true; pause(); return; }
  if (!$('#fly').hidden) { $('#fly').hidden = true; bewegt = true; return; }
  if (gezeigt !== f) return;
  const p = punkt(e);
  const l = !cur && kommentarBei(e);
  if (l) { ziehen = { l, p, x: l.x, y: l.y, bewegt: false, sx: e.clientX, sy: e.clientY }; return; }
  // Nur im Videobild malen
  if (p[0] < 0 || p[0] > 1 || p[1] < 0 || p[1] > a()) return;
  if (Z.werkzeug === 'winkel') {
    (cur ??= { t: 'winkel', p: [], c: FARBEN[Z.farbe] }).p.push(p);
    if (cur.p.length === 3) ablegen();
    zeichne();
    return;
  }
  malt = true;
  cur = { t: Z.werkzeug, p: [p], c: FARBEN[Z.farbe] };
}

export function bewegen(e) {
  if (!zeiger.has(e.pointerId)) return;
  if (zeiger.size > 1) {
    bewegt = true;
    const G = geste(zeiger, e, c);
    if (kneif) {
      textGroesse(kneif, (kneif.g || 1) * G.faktor);
      return;
    }
    const basis = { S: F.s, X: F.ox, Y: F.oy };
    const von = zumBild(basis, ...G.alt), nach = zumBild(basis, ...G.neu);
    const z = Z.inhalt.zoom;
    zoomen(z, G.faktor, von, a());
    z.x += nach[0] - von[0];
    z.y += nach[1] - von[1];
    begrenzen(z, a());
    V = ansicht(F, a(), z);
    sichern();
    zeichne();
    return;
  }
  if (gekniffen) return;
  const p = punkt(e);
  if (ziehen) {
    if (Math.hypot(e.clientX - ziehen.sx, e.clientY - ziehen.sy) > 6) ziehen.bewegt = true;
    if (!ziehen.bewegt) return;
    $('#stage').classList.add('draw');
    const o = ziehen.l.o;
    o.x = Math.max(0, Math.min(1 - ziehen.l.w, ziehen.x + p[0] - ziehen.p[0]));
    o.y = Math.max(0, Math.min(a() - ziehen.l.h, ziehen.y + p[1] - ziehen.p[1]));
    sichern();
    zeichne();
    return;
  }
  if (!malt || !cur) return;
  $('#stage').classList.add('draw');
  const imBild = [Math.max(0, Math.min(1, p[0])), Math.max(0, Math.min(a(), p[1]))];
  if (cur.t === 'frei') cur.p.push(imBild);
  else cur.p[1] = imBild;
  zeichne();
}

export function oben(e) {
  if (!zeiger.delete(e.pointerId)) return;
  $('#stage').classList.remove('draw');
  if (ziehen) {
    const d = ziehen;
    ziehen = null;
    if (!d.bewegt && e.type === 'pointerup') notiz(d.l.o);
    return;
  }
  if (!malt) return;
  malt = false;
  if (!cur) return;
  const p = cur.p;
  if (e.type === 'pointerup' && p.some(x => Math.hypot(x[0] - p[0][0], x[1] - p[0][1]) * V.S > 6)) ablegen();
  else cur = null;
  zeichne();
}

export function rad(e) {
  if (!V || spielt) return;
  const r = c.getBoundingClientRect();
  const z = Z.inhalt.zoom;
  zoomen(z, Math.exp(-e.deltaY / 500), zumBild({ S: F.s, X: F.ox, Y: F.oy }, e.clientX - r.left, e.clientY - r.top), a());
  begrenzen(z, a());
  sichern();
  zeichne();
}

// --- Kommentare ---
const TEXT_MIN = 0.3, TEXT_MAX = 2;
let letzteGroesse = 1; // gilt für den nächsten neuen Kommentar

// Größe ändern, die Mitte bleibt an ihrer Stelle
function textGroesse(o, g, inhalt = Z.inhalt) {
  g = Math.max(TEXT_MIN, Math.min(TEXT_MAX, g));
  const l = lagen.find(l => l.o === o), n = g / (o.g || 1);
  if (l) {
    o.x = Math.max(0, l.x - l.w * (n - 1) / 2);
    o.y = Math.max(0, l.y - l.h * (n - 1) / 2);
  }
  o.g = letzteGroesse = g;
  sichern(inhalt);
  zeichne();
}

function notiz(o) {
  pause();
  const bild = f, inhalt = Z.inhalt;
  const raum = V ? ausschnitt(V, c.clientWidth, c.clientHeight, Z.video.vw, Z.video.vh) : null;
  const vorher = o && { x: o.x, y: o.y, g: o.g }, groesseVorher = letzteGroesse;
  let gilt = false;
  blatt(o ? 'Kommentar ändern' : 'Kommentar', d => {
    const t = el('textarea');
    t.value = o?.t || '';
    t.maxLength = 300;
    t.placeholder = 'Kommentar';
    t.setAttribute('aria-label', 'Kommentar');
    // Beim Ändern sieht man die neue Größe sofort im Bild
    const zeile = el('label', 'regler', 'Größe');
    const s = el('input');
    s.type = 'range';
    s.min = TEXT_MIN * 100;
    s.max = TEXT_MAX * 100;
    s.value = (o ? o.g || 1 : letzteGroesse) * 100;
    s.oninput = () => { if (o) textGroesse(o, s.value / 100, inhalt); else letzteGroesse = s.value / 100; };
    zeile.append(s);
    d.append(t, zeile);
    const weg = () => {
      inhalt.texte[bild] = (inhalt.texte[bild] || []).filter(x => x !== o);
      sichern(inhalt);
      zeichne();
    };
    const fertig = () => {
      const text = t.value.trim();
      gilt = true;
      schliesseBlatt();
      if (o) {
        if (text) { o.t = text; sichern(inhalt); zeichne(); }
        else weg();
      } else if (text) {
        const vw = Z.video.vw, n = (inhalt.texte[bild] || []).length;
        const r = raum || { x: 0, y: 0, w: vw, h: Z.video.vh };
        (inhalt.texte[bild] ??= []).push({ t: text, g: letzteGroesse, x: (r.x + r.w * 0.05) / vw, y: (r.y + r.h * (0.72 - (n % 4) * 0.16)) / vw });
        sichern(inhalt);
        zeichne();
      }
    };
    const k = [knopf('cta', 'Abbrechen', schliesseBlatt), knopf('cta r', 'Fertig', fertig)];
    if (o) k.unshift(knopf('cta danger', 'Löschen', () => { schliesseBlatt(); weg(); }));
    reihe(d, ...k);
    t.focus();
  }, {
    oben: true,
    klar: true,
    zu: () => {
      if (gilt) return;
      letzteGroesse = groesseVorher;
      if (!o) return;
      Object.assign(o, vorher);
      sichern(inhalt);
      Z.zeichne();
    },
  });
}

// --- Pose ---
export function poseSpaeter() {
  clearTimeout(poseUhr);
  if (!Z.poseAn || Z.sicht !== 'video' || !geladen) return;
  poseUhr = setTimeout(async () => {
    if (spielt) return;
    if (zieht() || gezeigt !== f) return poseSpaeter();
    const id = Z.video.id, bild = f;
    if (Pose.gemerkt(id, bild) !== undefined) return;
    try {
      poseLaedt = true;
      zeichne();
      await Pose.lade();
      poseLaedt = false;
      // Inzwischen weitergeblättert? Dann nicht für ein veraltetes Bild rechnen.
      if (!Z.poseAn || Z.video?.id !== id || f !== bild || gezeigt !== bild || spielt) {
        zeichne();
        return poseSpaeter();
      }
      const marken = await Pose.erkenne(id, bild, puffer);
      if (!marken) toast('Auf diesem Bild wurde niemand erkannt.');
      zeichne();
    } catch {
      poseLaedt = false;
      Z.poseAn = false;
      zeichne();
      toast(Pose.ladeFehler());
    }
  }, 150);
}

// --- Foto ---
async function foto() {
  pause();
  cur = null;
  await suche();
  if (!V || gezeigt !== f) return;
  const id = Z.video.id, bild = f, video = Z.video, inhalt = Z.inhalt;
  let marken = null;
  if (Z.poseAn) {
    try {
      toast('Pose wird berechnet …');
      marken = await Pose.erkenne(id, bild, puffer);
      $('#toast').hidden = true;
    } catch {
      toast(Pose.ladeFehler() + ' Das Foto ist ohne Pose.');
    }
  }
  if (Z.video !== video || f !== bild) return;
  const r = ausschnitt(V, c.clientWidth, c.clientHeight, video.vw, video.vh);
  const out = document.createElement('canvas');
  out.width = r.aw;
  out.height = r.ah;
  const g = out.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(puffer, r.x, r.y, r.w, r.h, 0, 0, r.aw, r.ah);
  const v = { S: video.vw * r.f, X: -r.x * r.f, Y: -r.y * r.f };
  const k = einheit(v, a(), 0.7 * r.aw / 400);
  const kStrich = einheit({ S: v.S / inhalt.zoom.s }, a(), 0.7 * r.aw / 400);
  if (marken) pose(g, marken, v, kStrich, a());
  inhaltZeichnen(g, inhalt, bild, v, k, { x: 0, y: 0, w: 1, h: a() }, 1, kStrich);
  try {
    const name = dateiname([Z.spieler.name, video.schlag, datumText(video.datum), 'Bild' + (bild + 1)]);
    ergebnis('Foto', [await alsJpg(out, name)]);
  } catch {
    toast('Das Foto konnte nicht erzeugt werden.');
  }
}

// --- Knöpfe ---
function werkzeugAuswahl() {
  const l = $('#fly');
  if (!l.hidden) { l.hidden = true; return; }
  l.replaceChildren();
  for (const [k, [name, pfad]] of Object.entries(WERKZEUGE)) {
    const b = knopf('b' + (k === Z.werkzeug ? ' on' : ''), undefined, () => {
      Z.werkzeug = k;
      cur = null;
      l.hidden = true;
      zeichne();
      if (k === 'winkel') toast('3 Punkte antippen, das Gelenk als zweites');
    });
    b.append(svg(pfad), document.createTextNode(name));
    l.append(b);
  }
  FARBEN.forEach((farbe, i) => {
    const b = knopf('dotb' + (i === Z.farbe ? ' on' : ''), undefined, () => {
      Z.farbe = i;
      if (cur) cur.c = farbe;
      l.hidden = true;
      zeichne();
    });
    const punktEl = el('i');
    punktEl.style.background = farbe;
    b.append(punktEl);
    b.setAttribute('aria-label', FARBNAMEN[i]);
    l.append(b);
  });
  l.hidden = false;
}

$('#tool').onclick = werkzeugAuswahl;
$('#undo').onclick = () => {
  if (cur) cur = null;
  else {
    Z.inhalt.striche[f]?.pop();
    sichern();
  }
  zeichne();
};
$('#clear').onclick = () => {
  cur = null;
  const inhalt = Z.inhalt, bild = f;
  const striche = inhalt.striche[bild], texte = inhalt.texte[bild];
  delete inhalt.striche[bild];
  delete inhalt.texte[bild];
  sichern();
  zeichne();
  toast('Bild geleert.', 'Rückgängig', () => {
    if (striche) inhalt.striche[bild] = [...striche, ...(inhalt.striche[bild] || [])];
    if (texte) inhalt.texte[bild] = [...texte, ...(inhalt.texte[bild] || [])];
    sichern(inhalt);
    Z.zeichne();
  });
};
$('#pose').onclick = () => {
  Z.poseAn = !Z.poseAn;
  poseLaedt = false;
  zeichne();
  if (Z.poseAn && Pose.gemerkt(Z.video.id, f) === null) toast('Auf diesem Bild wurde niemand erkannt.');
  poseSpaeter();
};
$('#comment').onclick = () => { cur = null; if (gezeigt >= 0) notiz(null); };
$('#keep').onclick = () => {
  const r = reiheEinfuegen(Z.inhalt.reihe, f);
  if (!r) return toast('Die Bildreihe ist voll. Entferne dort zuerst ein Bild.');
  if (r.schonDa) return toast(`Dieses Bild ist schon in der Reihe: ${r.platz + 1} ${PHASEN[r.platz]}`);
  Z.inhalt.reihe = r.reihe;
  sichern();
  zeichne();
  toast(`In der Bildreihe: ${r.platz + 1} ${PHASEN[r.platz]}`);
};
$('#shot').onclick = foto;
