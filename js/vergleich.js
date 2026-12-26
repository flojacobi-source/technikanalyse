// Vergleich Vorher/Nachher: übereinander oder nebeneinander, gemeinsame Zeitachse in Sekunden.
import { $, $$, el, svg, knopf, toast, blatt, schliesseBlatt, reihe, ergebnis, alsJpg } from './ui.js';
import { Z, sichern, jetztSichern, speicherMeldung } from './zustand.js';
import * as DB from './speicher.js';
import { oeffne, schliesse, springe } from './video.js';
import {
  einpassen, ansicht, zumBild, zoomen, bildBeiZeit, sprungZeit, bildDauer, vergleichsAchse, vergleichsBild,
  standardVersatz, poseWinkel, dateiname, datumText, sekundenText,
} from './logik.js';
import { einheit, pose } from './zeichnen.js';
import { setzeAnbieter, zeichneLeiste, geste, flaeche, zieht, ruhig, zeichneFilm } from './leiste.js';
import * as Film from './film.js';
import { chips, karte, schlagText } from './listen.js';
import { playKnopf } from './video-ansicht.js';
import * as Pose from './pose.js';

const TEMPO = 0.5;
const POSEFARBE = ['#4da3ff', '#ff4d5e'];
const c = $('#c');
const elemente = [$('#qa'), $('#qb')];

let seiten = [null, null]; // {video, inhalt, url, el, puffer, bild, bereit, spieler}
let E = null;              // gemerkte Einstellungen dieses Vergleichs
let achse = [0];
let versatz = [0, 0];
let i = 0;
let spielt = false;
let lauf = 0;
let rafId, poseUhr, suchLauf = null;
let bewegt = false, gekniffen = false;
let pickUrls = [];
const zeiger = new Map();

const schluessel = () => Z.video.schlag || '';
const zoomNeu = () => ({ s: 1, x: 0, y: 0 });
const da = () => seiten.filter(s => s?.bereit);
const filmSeite = () => (seiten[1]?.bereit ? 1 : 0);
const merke = () => {
  const sp = Z.spieler;
  (sp.vergleiche ??= {})[schluessel()] = E;
  DB.sichereSpieler(sp).catch(e => toast(speicherMeldung(e)));
};

// Standard: ältestes und neuestes Video mit demselben Schlag
function standardPaar(videos) {
  const gruppe = t => videos.filter(v => v.schlag === t);
  let g = gruppe(Z.video.schlag);
  if (g.length < 2) {
    const andere = [...videos].reverse().find(v => gruppe(v.schlag).length >= 2);
    g = andere ? gruppe(andere.schlag) : videos;
  }
  return g.length >= 2 ? [g[0].id, g[g.length - 1].id] : [g[0]?.id || null, null];
}

export async function betreten() {
  const nr = ++lauf;
  setzeAnbieter({
    pos: () => i,
    letztes: () => achse.length - 1,
    gehe,
    halt: pause,
    marken: () => [0, 1].flatMap(n => {
      const s = seiten[n], b = s?.inhalt.reihe[2];
      return b != null && b < s.video.zeiten.length ? [bildBeiZeit(achse, s.video.zeiten[b] - versatz[n], 0.002)] : [];
    }).slice(0, 1),
    // Der Film zeigt „Nachher“, ohne zweites Video „Vorher“. Außerhalb des Videos bleibt er leer.
    filmBild: n => {
      const s = seiten[filmSeite()];
      if (!s) return null;
      const z = s.video.zeiten, t = achse[n] + versatz[filmSeite()];
      return t < z[0] - 0.002 || t > z[z.length - 1] + bildDauer(z, z.length - 1) ? null : bildBeiZeit(z, t, 0.002);
    },
    sekunden: () => achse[achse.length - 1] - achse[0],
    text: n => sekundenText(achse[n] - achse[0]),
  });
  hinweis('Vergleich wird geladen …');
  await jetztSichern();
  const videos = await DB.videosVon(Z.spieler.id);
  if (nr !== lauf) return;
  const [a, b] = standardPaar(videos);
  E = Z.spieler.vergleiche?.[schluessel()] || { a, b, versatz: null, zoom: [zoomNeu(), zoomNeu()], spiegeln: false, ueber: true, mix: 0.5, mv: 2 };
  // Solange nichts selbst gewählt oder angepasst wurde, gilt das Standardpaar (neue Videos zählen mit)
  if (!E.gewaehlt) { E.a = a; E.b = b; E.versatz = null; }
  // Gelöschte Videos ersetzen
  if (E.a && !(await DB.holeVideo(E.a))) { E.a = a; E.versatz = null; }
  if (E.b && !(await DB.holeVideo(E.b))) { E.b = b; E.versatz = null; }
  if (!E.b) E.b = E.a === b ? a : b;
  if (nr !== lauf) return;
  $('#mix').value = E.mix * 100;
  for (const [n, id] of [E.a, E.b].entries()) {
    try {
      await ladeSeite(n, id, nr);
    } catch {
      if (nr === lauf) toast('Eines der Videos lässt sich nicht öffnen.');
    }
  }
  if (nr !== lauf) return;
  neueAchse();
  i = bildBeiZeit(achse, 0, 0.002);
  zeichne();
  await suche();
  if (nr !== lauf) return;
  filmStarten();
  poseSpaeter();
}

function filmStarten() {
  const s = seiten[filmSeite()];
  if (s?.bereit) Film.waehle(s.video, s.url, () => !spielt && !suchLauf && $('#sheet').hidden && ruhig(), zeichneFilm);
}

async function ladeSeite(n, id, nr) {
  entlade(n);
  if (!id) return;
  const video = await DB.holeVideo(id);
  if (!video) return;
  const [blob, inhalt, spieler] = await Promise.all([DB.holeDatei(id), DB.holeInhalt(id), DB.holeSpieler(video.spieler)]);
  if (nr !== lauf || !blob) return;
  const puffer = document.createElement('canvas');
  puffer.width = video.vw;
  puffer.height = video.vh;
  const s = {
    video, spieler, inhalt: id === Z.video.id ? Z.inhalt : inhalt, url: URL.createObjectURL(blob),
    el: elemente[n], puffer, bild: -1, bereit: false,
  };
  seiten[n] = s;
  await oeffne(s.el, s.url);
  if (seiten[n] === s) s.bereit = true;
}

function entlade(n) {
  const s = seiten[n];
  seiten[n] = null;
  if (!s) return;
  schliesse(s.el);
  URL.revokeObjectURL(s.url);
}

export function verlassen() {
  Film.waehle(null);
  setzeAnbieter(null);
  pause();
  lauf++;
  clearTimeout(poseUhr);
  zeiger.clear();
  entlade(0);
  entlade(1);
  suchLauf = null;
  achse = [0];
  i = 0;
  hinweis('');
}

function hinweis(t) {
  $('#hint').textContent = t;
  $('#hint').hidden = !t;
}

// Versatz: von Hand gesetzt, sonst so, dass die Balltreffpunkte zusammenfallen
function neueAchse() {
  const [A, B] = seiten;
  if (!A) { achse = [0]; return; }
  const b = B || A;
  versatz = E.versatz ?? (B ? standardVersatz(A.video.zeiten, B.video.zeiten, A.inhalt.reihe[2], B.inhalt.reihe[2]) : [0, 0]);
  achse = vergleichsAchse(A.video.zeiten, b.video.zeiten, versatz);
}

const sollBild = n => vergleichsBild(seiten[n].video.zeiten, achse[i], versatz[n]);

function suche() {
  if (suchLauf) return suchLauf;
  const p = (async () => {
    const nr = lauf;
    try {
      let offen = true;
      while (offen && !spielt && nr === lauf) {
        offen = false;
        for (let n = 0; n < 2; n++) {
          const s = seiten[n];
          if (!s?.bereit) continue;
          const ziel = sollBild(n);
          if (s.bild === ziel) continue;
          offen = true;
          await springe(s.el, sprungZeit(s.video.zeiten, ziel, s.el.duration));
          if (seiten[n] !== s) return;
          s.puffer.getContext('2d').drawImage(s.el, 0, 0, s.puffer.width, s.puffer.height);
          s.bild = ziel;
          zeichne();
        }
      }
    } catch {
      if (nr === lauf) toast('Diese Stelle lässt sich nicht anzeigen.');
    }
  })();
  // Erst nach der Zuweisung zurücksetzen: die Schleife kann sofort fertig sein
  suchLauf = p;
  p.finally(() => { if (suchLauf === p) suchLauf = null; });
  return suchLauf;
}

function gehe(n) {
  if (spielt) pause();
  i = Math.max(0, Math.min(achse.length - 1, n));
  clearTimeout(poseUhr);
  zeichne();
  suche().then(poseSpaeter);
}

export function umschalten() {
  if (spielt) pause();
  else spiele();
}

async function spiele() {
  if (!da().length) return;
  const nr = lauf;
  await suche();
  if (nr !== lauf || spielt) return;
  if (i >= achse.length - 1) i = 0;
  spielt = true;
  let t0 = achse[i], start = performance.now();
  const schritt = jetzt => {
    if (!spielt || nr !== lauf) return;
    let t = t0 + Math.max(0, jetzt - start) / 1000 * TEMPO;
    if (t > achse[achse.length - 1]) {
      t = t0 = achse[0];
      start = jetzt;
    }
    for (let n = 0; n < 2; n++) {
      const s = seiten[n];
      if (!s?.bereit) continue;
      const soll = t + versatz[n];
      const q = s.el;
      if (soll >= 0 && soll < q.duration - 0.03) {
        if (q.paused) {
          q.currentTime = soll;
          q.playbackRate = TEMPO;
          q.play().catch(() => {});
        } else if (!q.seeking && Math.abs(q.currentTime - soll) > 0.12) q.currentTime = soll;
      } else {
        // Außerhalb steht das erste bzw. letzte Bild
        if (!q.paused) q.pause();
        const rand = soll < 0 ? 0 : sprungZeit(s.video.zeiten, s.video.zeiten.length - 1, q.duration);
        if (!q.seeking && Math.abs(q.currentTime - rand) > 0.05) q.currentTime = rand;
      }
    }
    i = bildBeiZeit(achse, t);
    zeichne();
    rafId = requestAnimationFrame(schritt);
  };
  zeichne();
  rafId = requestAnimationFrame(schritt);
}

export function pause() {
  cancelAnimationFrame(rafId);
  if (!spielt) return;
  spielt = false;
  for (const s of da()) {
    s.el.pause();
    s.bild = -1;
  }
  zeichne();
  suche().then(poseSpaeter);
}

// --- Zeichnen ---
function flaechen(w, h) {
  if (E.ueber) return [{ x: 0, y: 0, w, h }, { x: 0, y: 0, w, h }];
  const b = (w - 4) / 2;
  return [{ x: 0, y: 0, w: b, h }, { x: b + 4, y: 0, w: b, h }];
}

// Zeichnet beide Videos; gibt die belegten Rechtecke zurück
function male(g, w, h, min = 0.7) {
  const rechtecke = [];
  const areas = flaechen(w, h);
  seiten.forEach((s, n) => {
    if (!s?.bereit || (!spielt && s.bild < 0)) return;
    const r = areas[n], a = s.video.vh / s.video.vw;
    const fit = einpassen(r.w, r.h, a);
    fit.ox += r.x;
    fit.oy += r.y;
    const v = ansicht(fit, a, E.zoom[n]);
    g.save();
    g.beginPath();
    g.rect(r.x, r.y, r.w, r.h);
    g.clip();
    if (n === 1 && E.spiegeln) {
      g.translate(2 * r.x + r.w, 0);
      g.scale(-1, 1);
    }
    g.globalAlpha = E.ueber && n === 1 && seiten[0]?.bereit ? E.mix : 1;
    g.drawImage(spielt && s.el.readyState >= 2 ? s.el : s.puffer, v.X, v.Y, v.S, v.S * a);
    if (Z.poseAn && !spielt) {
      const marken = Pose.gemerkt(s.video.id, s.bild);
      if (marken) {
        g.globalAlpha = E.ueber ? Math.min(1, n ? 2 * E.mix : 2 - 2 * E.mix) : 1;
        pose(g, marken, v, einheit({ S: fit.s }, a, min), a, { farbe: POSEFARBE[n], zahlen: false });
      }
    }
    g.restore();
    const x = n === 1 && E.spiegeln ? 2 * r.x + r.w - v.X - v.S : v.X;
    rechtecke[n] = {
      x: Math.max(r.x, x), y: Math.max(r.y, v.Y),
      r: Math.min(r.x + r.w, x + v.S), u: Math.min(r.y + r.h, v.Y + v.S * a),
    };
  });
  return rechtecke;
}

function feld(n) {
  const b = $('#p' + n), s = seiten[n];
  const titel = n ? 'Nachher' : 'Vorher';
  const teile = [el('i'), document.createTextNode(titel + (s ? ' · ' + datumText(s.video.datum) : ''))];
  if (!s) teile.push(el('small', '', 'Video wählen'));
  else {
    const fremd = s.video.spieler !== Z.spieler.id;
    teile.push(el('small', '', (fremd ? (s.spieler?.name || 'Ohne Namen') + ' · ' : '') + schlagText(s.video)));
    const marken = Z.poseAn && !spielt && Pose.gemerkt(s.video.id, s.bild);
    if (marken) {
      const w = poseWinkel(marken, s.video.vh / s.video.vw);
      const t = x => (x == null ? '–' : x + '°');
      teile.push(el('small', '', `Ellbogen li ${t(w.ellbogenLinks)} re ${t(w.ellbogenRechts)}`),
        el('small', '', `Knie li ${t(w.knieLinks)} re ${t(w.knieRechts)}`));
    }
  }
  const stand = teile.map(t => t.textContent).join('|');
  if (b.dataset.stand !== stand) {
    b.dataset.stand = stand;
    b.replaceChildren(...teile);
  }
}

export function zeichne() {
  if (Z.sicht !== 'vergleich' || !E) return;
  const zwei = da().length === 2;
  $('#cmpTop').hidden = false;
  $('#cmpTools').hidden = $('#cmpRight').hidden = spielt;
  $('#mix').hidden = spielt || !E.ueber || !zwei;
  $('#speed').hidden = true;
  if (spielt) $('#adjBox').hidden = true;

  const { g, w, h } = flaeche(c);
  if (w && h) male(g, w, h);
  feld(0);
  feld(1);
  const side = $('#side');
  const sideText = E.ueber ? 'Nebeneinander' : 'Übereinander';
  if (side.dataset.stand !== sideText) {
    side.dataset.stand = sideText;
    side.replaceChildren(svg(E.ueber ? 'M3 5h7v14H3zM14 5h7v14h-7z' : 'M3 3h12v12H3zM9 9h12v12H9z'), document.createTextNode(sideText));
  }
  $('#adj').classList.toggle('on', !$('#adjBox').hidden);
  $('#mir').classList.toggle('on', E.spiegeln);
  $('#mir').setAttribute('aria-pressed', E.spiegeln);
  for (const b of $$('[data-mv]')) b.classList.toggle('on', +b.dataset.mv === E.mv);
  $('#cpose').classList.toggle('on', Z.poseAn);
  $('#cpose').setAttribute('aria-pressed', Z.poseAn);
  $('#lage').disabled = !E.zoom.some(t => Math.abs(t.s - 1) > 0.02 || Math.hypot(t.x, t.y) > 0.005);
  if (seiten[0]?.bereit && !seiten[1]) {
    hinweis('Für den Vergleich brauchst Du ein zweites Video. Füge eines hinzu oder tippe auf „Nachher“ und wähle eines bei einem anderen Spieler.');
  } else if (da().length) hinweis('');
  playKnopf(spielt);
  zeichneLeiste();
}

function zoomZurueck() {
  E.zoom = [zoomNeu(), zoomNeu()];
  merke();
  zeichne();
}

// --- Finger: verschieben und zoomen; Antippen = Abspielen/Pause ---
const gewaehlt = () => (E.mv === 2 ? [0, 1] : [E.mv]).filter(n => seiten[n]?.bereit);

function verschiebe(G) {
  const areas = flaechen(c.clientWidth, c.clientHeight);
  for (const n of gewaehlt()) {
    const s = seiten[n], r = areas[n], a = s.video.vh / s.video.vw;
    const fit = einpassen(r.w, r.h, a);
    // Beim gespiegelten Video die Fingerbewegung mitspiegeln
    const sp = p => (n === 1 && E.spiegeln ? [2 * r.x + r.w - p[0], p[1]] : p);
    const basis = { S: fit.s, X: fit.ox + r.x, Y: fit.oy + r.y };
    const von = zumBild(basis, ...sp(G.alt)), nach = zumBild(basis, ...sp(G.neu));
    const z = E.zoom[n];
    zoomen(z, G.faktor, von, a, 0.4);
    z.x = Math.max(-z.s, Math.min(z.s, z.x + nach[0] - von[0]));
    z.y = Math.max(-z.s * a, Math.min(z.s * a, z.y + nach[1] - von[1]));
  }
  zeichne();
}

export function unten(e) {
  if (!E) return;
  zeiger.set(e.pointerId, [e.clientX, e.clientY]);
  try { c.setPointerCapture(e.pointerId); } catch {}
  if (zeiger.size === 1) bewegt = gekniffen = false;
  else gekniffen = true;
}

export function bewegen(e) {
  const alt = zeiger.get(e.pointerId);
  if (!alt) return;
  if (!bewegt && zeiger.size === 1 && Math.hypot(e.clientX - alt[0], e.clientY - alt[1]) < 6) return;
  bewegt = true;
  verschiebe(geste(zeiger, e, c));
}

export function oben(e) {
  if (!zeiger.delete(e.pointerId)) return;
  if (zeiger.size) return;
  if (bewegt) { E.gewaehlt = true; merke(); }
  else if (!gekniffen && e.type === 'pointerup') {
    if (!$('#adjBox').hidden) { $('#adjBox').hidden = true; zeichne(); }
    else umschalten();
  }
}

export function rad(e) {
  if (!E) return;
  const r = c.getBoundingClientRect();
  const p = [e.clientX - r.left, e.clientY - r.top];
  verschiebe({ alt: p, neu: p, faktor: Math.exp(-e.deltaY / 500) });
  merke();
}

// --- Pose ---
export function poseSpaeter() {
  clearTimeout(poseUhr);
  if (!Z.poseAn || Z.sicht !== 'vergleich') return;
  poseUhr = setTimeout(async () => {
    if (spielt) return;
    if (zieht() || suchLauf) return poseSpaeter();
    const nr = lauf;
    try {
      let niemand = false;
      for (const s of da()) {
        if (s.bild < 0 || Pose.gemerkt(s.video.id, s.bild) !== undefined) continue;
        $('#cpose span').textContent = 'Lädt …';
        await Pose.lade();
        if (nr !== lauf || spielt || suchLauf || !Z.poseAn) break;
        if (!(await Pose.erkenne(s.video.id, s.bild, s.puffer))) niemand = true;
      }
      if (niemand) toast('Auf einem der Bilder wurde niemand erkannt.');
    } catch {
      Z.poseAn = false;
      toast(Pose.ladeFehler());
    }
    $('#cpose span').textContent = 'Pose';
    zeichne();
  }, 150);
}

// --- Foto vom Vergleich ---
async function foto() {
  pause();
  await suche();
  if (!da().length) return;
  const w = c.clientWidth, h = c.clientHeight;
  // Vergrößern, bis etwa die Videoauflösung erreicht ist
  const areas = flaechen(w, h);
  let f = 1;
  seiten.forEach((s, n) => {
    if (!s?.bereit) return;
    const fit = einpassen(areas[n].w, areas[n].h, s.video.vh / s.video.vw);
    f = Math.max(f, s.video.vw / (fit.s * E.zoom[n].s));
  });
  f = Math.min(f, 4, 2560 / Math.max(w, h));
  const gross = el('canvas');
  gross.width = Math.round(w * f);
  gross.height = Math.round(h * f);
  const g = gross.getContext('2d');
  g.scale(f, f);
  g.imageSmoothingQuality = 'high';
  const rechtecke = male(g, w, h).filter(Boolean);
  const x = Math.max(0, Math.min(...rechtecke.map(r => r.x)));
  const y = Math.max(0, Math.min(...rechtecke.map(r => r.y)));
  const b = Math.min(w, Math.max(...rechtecke.map(r => r.r))) - x;
  const hoehe = Math.min(h, Math.max(...rechtecke.map(r => r.u))) - y;
  if (b <= 0 || hoehe <= 0) return toast('Es ist gerade kein Bild sichtbar.');

  // Zuschneiden, oben eine Zeile mit Vorher und Nachher
  const out = el('canvas');
  out.width = Math.max(720, Math.round(b * f));
  const kopf = Math.round(out.width * 0.06);
  out.height = Math.round(hoehe * f) + kopf;
  const o = out.getContext('2d');
  o.fillStyle = '#000';
  o.fillRect(0, 0, out.width, out.height);
  const links = Math.round((out.width - b * f) / 2);
  o.drawImage(gross, x * f, y * f, b * f, hoehe * f, links, kopf, b * f, hoehe * f);
  o.font = `600 ${Math.round(kopf * 0.45)}px system-ui,sans-serif`;
  o.textBaseline = 'middle';
  seiten.forEach((s, n) => {
    if (!s?.bereit) return;
    o.fillStyle = POSEFARBE[n];
    o.textAlign = n ? 'right' : 'left';
    o.fillText(`${n ? 'Nachher' : 'Vorher'} · ${datumText(s.video.datum)}`, n ? out.width - 12 : 12, kopf / 2, out.width / 2 - 20);
  });
  try {
    const name = dateiname([Z.spieler.name, Z.video.schlag, 'Vergleich', datumText(Date.now())]);
    ergebnis('Foto vom Vergleich', [await alsJpg(out, name)]);
  } catch {
    toast('Das Foto konnte nicht erzeugt werden.');
  }
}

// --- Auswahl Vorher/Nachher ---
async function waehle(n, spieler = null, tag = null) {
  pause();
  const [alle, videos] = await Promise.all([DB.alleSpieler(), DB.alleVideos()]);
  const mit = alle.filter(s => videos.some(v => v.spieler === s.id));
  const von = spieler || mit.find(s => s.id === (seiten[n]?.video.spieler || Z.spieler.id)) || mit[0];
  if (!von || Z.sicht !== 'vergleich') return;
  const meine = videos.filter(v => v.spieler === von.id);
  tag ??= seiten[n]?.video.schlag || Z.video.schlag;
  if (tag && !meine.some(v => v.schlag === tag)) tag = '';
  let urls = [];
  blatt(`${n ? 'Nachher' : 'Vorher'}: ${von.name || 'Ohne Namen'}`, d => {
    chips(d, meine, tag, t => waehle(n, von, t));
    const g = el('div', 'grid vids');
    d.append(g);
    for (const v of meine.filter(v => !tag || v.schlag === tag)) {
      g.append(karte(v, async () => {
        schliesseBlatt();
        if (n) E.b = v.id; else E.a = v.id;
        E.gewaehlt = true;
        E.versatz = null;
        E.zoom = [zoomNeu(), zoomNeu()];
        merke();
        const nr = ++lauf;
        hinweis('Video wird geladen …');
        Film.waehle(null);
        try {
          await ladeSeite(n, v.id, nr);
          // Die andere Seite wurde eventuell beim Laden unterbrochen
          const m = 1 - n;
          if (seiten[m] && !seiten[m].bereit) await ladeSeite(m, m ? E.b : E.a, nr);
        } catch {
          toast('Dieses Video lässt sich nicht öffnen.');
        }
        if (nr !== lauf) return;
        hinweis('');
        suchLauf = null;
        neueAchse();
        i = bildBeiZeit(achse, 0, 0.002);
        zeichne();
        filmStarten();
        suche().then(poseSpaeter);
      }, urls));
    }
    const k = [knopf('cta', 'Abbrechen', schliesseBlatt)];
    if (mit.length > 1) {
      const naechster = mit[(mit.findIndex(s => s.id === von.id) + 1) % mit.length];
      k.unshift(knopf('cta', 'Weiter zu: ' + (naechster.name || 'Ohne Namen'), () => waehle(n, naechster, tag)));
    }
    reihe(d, ...k);
  }, { zu: () => urls.forEach(u => URL.revokeObjectURL(u)) });
}

// --- Knöpfe ---
$('#p0').onclick = () => waehle(0);
$('#p1').onclick = () => waehle(1);
$('#mix').oninput = () => { E.mix = $('#mix').value / 100; zeichne(); };
$('#mix').onchange = merke;
$('#side').onclick = () => { E.ueber = !E.ueber; merke(); zeichne(); };
$('#adj').onclick = () => { $('#adjBox').hidden = !$('#adjBox').hidden; zeichne(); };
$('#lage').onclick = zoomZurueck;
$('#mir').onclick = () => { E.spiegeln = !E.spiegeln; merke(); zeichne(); };
for (const b of $$('[data-mv]')) b.onclick = () => { E.mv = +b.dataset.mv; merke(); zeichne(); };
for (const b of $$('[data-off]')) {
  b.onclick = () => {
    const B = seiten[1];
    if (!B?.bereit) return toast('Wähle zuerst ein Nachher-Video.');
    pause();
    const d = +b.dataset.off; // -1 = früher, +1 = später
    const schritt = bildDauer(B.video.zeiten, Math.max(0, B.bild));
    const t = achse[i];
    versatz = [versatz[0], versatz[1] - d * schritt];
    E.versatz = versatz;
    E.gewaehlt = true;
    merke();
    neueAchse();
    i = bildBeiZeit(achse, t, 0.002);
    zeichne();
    suche().then(poseSpaeter);
    toast(`Nachher 1 Bild ${d < 0 ? 'früher' : 'später'}.`);
  };
}
$('#cpose').onclick = () => { Z.poseAn = !Z.poseAn; zeichne(); poseSpaeter(); };
$('#cshot').onclick = foto;
export const speichereFoto = foto;
