// Bildreihe: fünf Phasen, gemeinsamer Ausschnitt, als ein Bild oder einzeln speichern.
import { $, el, svg, knopf, toast, toastWeg, ergebnis, alsJpg } from './ui.js';
import { Z, sichern } from './zustand.js';
import { oeffne, schliesse, springe } from './video.js';
import {
  einpassen, ansicht, zumBild, zoomen, begrenzen, sprungZeit, ausschnittRechteck, reiheLayout,
  dateiname, datumText, PHASEN,
} from './logik.js';
import { einheit, inhaltZeichnen, pose } from './zeichnen.js';
import { geste, flaeche } from './leiste.js';
import * as Pose from './pose.js';

const q = $('#qr');
const bilder = new Map(); // Bildnummer -> ImageBitmap
let fuer = null;          // Video-ID der gemerkten Bilder
let ladeLauf = Promise.resolve();
let zuschneiden = false;
const zeiger = new Map();
let gezogen = null;

const a = () => Z.video.vh / Z.video.vw;
const belegt = () => Z.inhalt.reihe.flatMap((bild, i) => (bild != null && bild < Z.video.zeiten.length ? [{ bild, i }] : []));

export async function betreten() {
  zuschneiden = false;
  if (fuer !== Z.video.id) freigeben();
  fuer = Z.video.id;
  aufbauen();
  try {
    await ladeBilder();
    zeichne();
    await ladePose();
  } catch {
    toast('Die Bilder konnten nicht geladen werden.');
  }
}

export function verlassen() {
  zuschneiden = false;
  zeiger.clear();
}

export function freigeben() {
  for (const b of bilder.values()) b.close();
  bilder.clear();
  fuer = null;
}

// Nacheinander laden, auch wenn mehrmals angefragt wird
function ladeBilder() {
  const video = Z.video, url = Z.url;
  ladeLauf = ladeLauf.catch(() => {}).then(async () => {
    const fehlt = belegt().map(x => x.bild).filter(n => !bilder.has(n));
    if (!fehlt.length || Z.video !== video) return;
    try {
      await oeffne(q, url);
      for (const n of fehlt) {
        await springe(q, sprungZeit(video.zeiten, n, q.duration));
        const bm = await createImageBitmap(q);
        if (Z.video !== video) return bm.close();
        bilder.set(n, bm);
        zeichne();
      }
    } finally {
      schliesse(q);
    }
  });
  return ladeLauf;
}

async function ladePose() {
  if (!Z.poseAn || !Z.video) return;
  try {
    for (const { bild } of belegt()) {
      const bm = bilder.get(bild);
      if (!bm) continue;
      await Pose.erkenne(Z.video.id, bild, bm);
      zeichne();
    }
  } catch {
    toast(Pose.ladeFehler());
  }
}

// Ein Bild mit Ausschnitt, Pose, Strichen und Kommentaren zeichnen
function male(g, bild, v, k, kStrich) {
  const bm = bilder.get(bild);
  if (!bm) return;
  g.drawImage(bm, v.X, v.Y, v.S, v.S * a());
  if (Z.poseAn) {
    const marken = Pose.gemerkt(Z.video.id, bild);
    if (marken) pose(g, marken, v, kStrich, a());
  }
  inhaltZeichnen(g, Z.inhalt, bild, v, k, ausschnittRechteck(Z.inhalt.ausschnitt, a()), 1, kStrich);
}

function aufbauen() {
  const l = $('#slots');
  l.replaceChildren();
  PHASEN.forEach((name, i) => {
    const d = el('div', 'slot');
    // Die Fläche bekommt das Format des Videos, damit keine leeren Ränder entstehen
    const format = `${Z.video.vw} / ${Z.video.vh}`;
    l.append(d);
    const s = Z.inhalt.reihe[i];
    if (s != null && s < Z.video.zeiten.length) {
      const cv = el('canvas');
      cv.dataset.bild = s;
      cv.style.aspectRatio = format;
      cv.setAttribute('role', 'button');
      cv.tabIndex = 0;
      cv.setAttribute('aria-label', name + ' im Video öffnen');
      const oeffnen = () => { if (!zuschneiden) Z.nav.zumBild(s); };
      cv.onclick = oeffnen;
      cv.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); oeffnen(); } };
      const pen = knopf('pen', undefined, oeffnen);
      pen.append(svg('M4 20l1-5L16 4l4 4L9 19z'));
      pen.setAttribute('aria-label', name + ' bearbeiten');
      const x = knopf('x', undefined, () => entfernen(i));
      x.append(svg('M6 6l12 12M18 6 6 18'));
      x.setAttribute('aria-label', name + ' entfernen');
      d.append(cv, pen, x);
    } else {
      const leer = knopf('empty', 'Im Video wählen', () => Z.nav.tab('video'));
      leer.style.aspectRatio = format;
      d.append(leer);
    }
    d.append(el('div', 'n', `${i + 1} ${name}`));
  });
  const leer = !belegt().length;
  $('#saverow').disabled = $('#saveeach').disabled = $('#crop').disabled = leer;
  zeichne();
}

export function zeichne() {
  if (!Z.video || Z.sicht !== 'reihe') return;
  $('#v-reihe').classList.toggle('crop', zuschneiden);
  $('#crop span').textContent = zuschneiden ? 'Fertig' : 'Ausschnitt';
  $('#crop').classList.toggle('on', zuschneiden);
  $('#cz').hidden = $('#creset').hidden = !zuschneiden;
  $('#cz').value = Z.inhalt.ausschnitt.s * 100;
  for (const cv of $('#slots').querySelectorAll('canvas')) {
    const { g, w, h } = flaeche(cv);
    if (!w) continue;
    const fit = einpassen(w, h, a());
    const v = ansicht(fit, a(), Z.inhalt.ausschnitt);
    g.save();
    g.beginPath();
    g.rect(fit.ox, fit.oy, fit.s, fit.s * a());
    g.clip();
    male(g, +cv.dataset.bild, v, einheit(v, a(), 0.45), einheit({ S: fit.s }, a(), 0.45));
    g.restore();
  }
}

export function neu() {
  aufbauen();
}

function entfernen(i) {
  const inhalt = Z.inhalt, vorher = [...inhalt.reihe], bild = vorher[i];
  inhalt.reihe = inhalt.reihe.map((b, j) => (j === i ? null : b));
  sichern();
  aufbauen();
  toast(`${PHASEN[i]} entfernt.`, 'Rückgängig', () => {
    if (inhalt.reihe[i] == null && !inhalt.reihe.includes(bild)) {
      inhalt.reihe = inhalt.reihe.map((b, j) => (j === i ? bild : b));
    }
    sichern(inhalt);
    if (Z.inhalt === inhalt && Z.sicht === 'reihe') {
      aufbauen();
      ladeBilder().then(zeichne);
    } else Z.zeichne();
  });
}

// --- Speichern ---
function zelle(g, bild, x, y, w, h) {
  const r = ausschnittRechteck(Z.inhalt.ausschnitt, a());
  const S = w / r.w;
  const v = { S, X: x - r.x * S, Y: y - r.y * S };
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  male(g, bild, v, einheit(v, a(), 0.7 * w / 400), einheit({ S: w }, a(), 0.7 * w / 400));
  g.restore();
}

async function vorbereiten() {
  await ladeBilder();
  await ladePose();
  return belegt().filter(x => bilder.has(x.bild));
}

const kopfzeile = () => [Z.spieler.name, Z.video.schlag, datumText(Z.video.datum)].filter(Boolean).join(' · ');

export async function speichereReihe() {
  try {
    toast('Bild wird erstellt …');
    const liste = await vorbereiten();
    if (!liste.length) return toast('Noch kein Bild in der Reihe.');
    const L = reiheLayout(liste.length, a(), Z.video.vh / Z.inhalt.ausschnitt.s);
    const c = el('canvas');
    c.width = L.breite;
    c.height = L.hoehe;
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.fillStyle = '#000';
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#fff';
    g.textBaseline = 'middle';
    g.font = `600 ${Math.round(L.kopf * 0.52)}px system-ui,sans-serif`;
    g.fillText(kopfzeile(), 16, L.kopf / 2, L.breite - 32);
    liste.forEach(({ bild, i }, n) => {
      zelle(g, bild, L.x(n), L.kopf, L.w, L.h);
      g.fillStyle = '#fff';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = `${Math.round(L.fuss * 0.55)}px system-ui,sans-serif`;
      g.fillText(`${i + 1} ${PHASEN[i]}`, L.x(n) + L.w / 2, L.kopf + L.h + L.fuss / 2, L.w);
    });
    const name = dateiname([Z.spieler.name, Z.video.schlag, datumText(Z.video.datum), 'Bildreihe']);
    const datei = await alsJpg(c, name);
    $('#toast').hidden = true;
    ergebnis('Bildreihe', [datei]);
  } catch {
    toast('Die Bildreihe konnte nicht erstellt werden.');
  }
}

async function speichereEinzeln() {
  try {
    toast('Bilder werden erstellt …');
    const liste = await vorbereiten();
    if (!liste.length) return toast('Noch kein Bild in der Reihe.');
    const L = reiheLayout(1, a(), Z.video.vh / Z.inhalt.ausschnitt.s);
    const dateien = [];
    for (const { bild, i } of liste) {
      const c = el('canvas');
      c.width = L.w;
      c.height = L.h;
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      zelle(g, bild, 0, 0, L.w, L.h);
      dateien.push(await alsJpg(c, dateiname([Z.spieler.name, Z.video.schlag, datumText(Z.video.datum), `${i + 1}-${PHASEN[i]}`])));
    }
    $('#toast').hidden = true;
    ergebnis(dateien.length === 1 ? 'Einzelbild' : `${dateien.length} Einzelbilder`, dateien);
  } catch {
    toast('Die Bilder konnten nicht erstellt werden.');
  }
}

// --- Ausschnitt: ziehen oder zwei Finger, gilt für alle Bilder ---
const slots = $('#slots');
const bewege = (cv, G) => {
  const r = cv.getBoundingClientRect();
  const fit = einpassen(r.width, r.height, a());
  const basis = { S: fit.s, X: fit.ox, Y: fit.oy };
  const von = zumBild(basis, ...G.alt), nach = zumBild(basis, ...G.neu);
  const z = Z.inhalt.ausschnitt;
  zoomen(z, G.faktor, von, a());
  z.x += nach[0] - von[0];
  z.y += nach[1] - von[1];
  begrenzen(z, a(), 0.5);
  sichern();
  zeichne();
};
slots.onpointerdown = e => {
  if (!zuschneiden || e.target.tagName !== 'CANVAS') return;
  if (!zeiger.size) gezogen = e.target;
  zeiger.set(e.pointerId, [e.clientX, e.clientY]);
  try { slots.setPointerCapture(e.pointerId); } catch {}
};
slots.onpointermove = e => {
  if (!zuschneiden || !zeiger.has(e.pointerId)) return;
  bewege(gezogen, geste(zeiger, e, gezogen));
};
slots.onpointerup = slots.onpointercancel = e => zeiger.delete(e.pointerId);
slots.addEventListener('wheel', e => {
  if (!zuschneiden || e.target.tagName !== 'CANVAS') return;
  e.preventDefault();
  const r = e.target.getBoundingClientRect();
  const p = [e.clientX - r.left, e.clientY - r.top];
  bewege(e.target, { alt: p, neu: p, faktor: Math.exp(-e.deltaY / 500) });
}, { passive: false });

$('#crop').onclick = () => {
  zuschneiden = !zuschneiden;
  zeiger.clear();
  zeichne();
  if (zuschneiden) toast('Ein Bild ziehen oder zoomen, es gilt für alle.');
  else toastWeg();
};
$('#cz').oninput = () => {
  const z = Z.inhalt.ausschnitt;
  zoomen(z, $('#cz').value / 100 / z.s, [0.5, a() / 2], a());
  begrenzen(z, a(), 0.5);
  sichern();
  zeichne();
};
$('#creset').onclick = () => {
  Z.inhalt.ausschnitt = { s: 1, x: 0, y: 0 };
  sichern();
  zeichne();
};
$('#saverow').onclick = speichereReihe;
$('#saveeach').onclick = speichereEinzeln;
