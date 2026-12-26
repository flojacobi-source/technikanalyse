import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../js/logik.js';

const zeiten = Array.from({ length: 90 }, (_, i) => i / 30); // 3 s bei 30 Bildern
const fast = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} statt ${b}`);

test('einpassen: seitenverhältnisgetreu', () => {
  assert.deepEqual(L.einpassen(400, 400, 0.5), { s: 400, ox: 0, oy: 100 });
  assert.deepEqual(L.einpassen(400, 400, 2), { s: 200, ox: 100, oy: 0 });
});

test('Bildschirm <-> Video, auch mit Zoom', () => {
  const a = 9 / 16;
  const fit = L.einpassen(390, 600, a);
  const z = { s: 1, x: 0, y: 0 };
  L.zoomen(z, 3, [0.25, 0.1], a);
  const v = L.ansicht(fit, a, z);
  const p = [0.3, 0.2];
  const zurueck = L.zumBild(v, ...L.zumSchirm(v, p));
  fast(zurueck[0], p[0]); fast(zurueck[1], p[1]);
  // Der Punkt unter dem Finger bleibt beim Zoomen stehen
  const vorher = L.zumSchirm(L.ansicht(fit, a, { s: 1, x: 0, y: 0 }), [0.25, 0.1]);
  const nachher = L.zumSchirm(v, [0.25, 0.1]);
  fast(vorher[0], nachher[0]); fast(vorher[1], nachher[1]);
});

test('Zoom ist begrenzt', () => {
  const z = { s: 1, x: 0, y: 0 };
  L.zoomen(z, 100, [0.5, 0.5], 1);
  assert.equal(z.s, L.ZOOM_MAX);
  L.zoomen(z, 0.001, [0.5, 0.5], 1);
  assert.equal(z.s, 1);
  z.x = 3;
  L.begrenzen(z, 1);
  assert.equal(z.x, 0);
});

test('Ausschnitt bleibt ganz im Video', () => {
  const a = 9 / 16, z = { s: 2, x: 9, y: -9 };
  L.begrenzen(z, a, 0.5);
  const r = L.ausschnittRechteck(z, a);
  assert.ok(r.x >= -1e-9 && r.y >= -1e-9 && r.x + r.w <= 1 + 1e-9 && r.y + r.h <= a + 1e-9, JSON.stringify(r));
  assert.deepEqual(L.ausschnittRechteck({ s: 1, x: 0, y: 0 }, a), { x: 0, y: 0, w: 1, h: a });
});

test('Winkel', () => {
  assert.equal(L.winkel([1, 0], [0, 0], [0, 1]), 90);
  assert.equal(L.winkel([-1, 0], [0, 0], [1, 0]), 180);
  assert.equal(L.winkel([1, 0], [0, 0], [1, 1]), 45);
});

test('Posewinkel rechnet in echten Pixelverhältnissen', () => {
  // Video 2:1 quer: normiert sähe es wie 45° aus, in Pixeln sind es ~26,6°
  const marken = Array.from({ length: 33 }, () => ({ x: 0, y: 0, visibility: 0 }));
  marken[11] = { x: 0.6, y: 0.5, visibility: 1 };
  marken[13] = { x: 0.5, y: 0.5, visibility: 1 };
  marken[15] = { x: 0.6, y: 0.6, visibility: 1 };
  const w = L.poseWinkel(marken, 0.5);
  assert.equal(w.ellbogenLinks, 27);
  assert.equal(w.ellbogenRechts, null);
});

test('Bild zur Zeit und Sprungziel, variable Bildrate', () => {
  const z = [0, 0.1, 0.15, 0.4];
  assert.equal(L.bildBeiZeit(z, 0), 0);
  assert.equal(L.bildBeiZeit(z, 0.12), 1);
  assert.equal(L.bildBeiZeit(z, 9), 3);
  for (let n = 0; n < z.length; n++) assert.equal(L.bildBeiZeit(z, L.sprungZeit(z, n, 0.65)), n);
  fast(L.sprungZeit(z, 1, 1), 0.125);
  assert.ok(L.sprungZeit(z, 3, 0.41) < 0.41);
});

test('3-Sekunden-Logik: sichtbar 1 s vorher und nachher, mit Tempo umgerechnet', () => {
  const keys = [45]; // bei 1,5 s
  const s = (t, tempo) => L.beimAbspielen(keys, zeiten, t, tempo).length;
  assert.equal(s(0.49, 1), 0);
  assert.equal(s(0.5, 1), 1);
  assert.equal(s(2.5, 1), 1);
  assert.equal(s(2.51, 1), 0);
  assert.equal(s(1.2, 0.25), 0);
  assert.equal(s(1.25, 0.25), 1);
});

test('angehalten: aktuelles Bild voll, Nachbarn blass', () => {
  assert.deepEqual(L.angehalten([30, 45, 89], zeiten, 45, 1), [{ k: 30, alpha: 0.35 }, { k: 45, alpha: 1 }]);
  assert.deepEqual(L.angehalten([89], zeiten, 0, 0.25), []);
});

test('Halt: ein Bild vorher, nicht beim Start auf dem Bild', () => {
  assert.equal(L.halt([10, 20], 0, 8), null);
  assert.equal(L.halt([10, 20], 0, 9), 10);
  assert.equal(L.halt([10, 20], 0, 14), 10); // übersprungen: trotzdem anhalten
  assert.equal(L.halt([10, 20], 10, 11), null); // auf dem Bild gestartet
  assert.equal(L.halt([10, 20], 10, 19), 20);
});

test('Haltestellen aus Strichen und Kommentaren', () => {
  const inhalt = { striche: { 5: [1], 7: [], 100: [1] }, texte: { 2: [1], 5: [1] } };
  assert.deepEqual(L.haltestellen(inhalt, 90), [2, 5]);
});

test('Export: Länge, Standbild 1 s, Marken 1 s davor und danach', () => {
  const plan = L.exportPlan({ zeiten, keys: [45], von: 0, bis: 89, tempo: 1 });
  assert.equal(plan.length, 90 + 90);
  const start = plan.findIndex((p, i) => p.bild === 45 && plan[i + 89]?.bild === 45);
  assert.equal(start, 45);
  assert.ok(plan.slice(45, 135).every(p => p.bild === 45 && p.marken[0] === 45));
  assert.deepEqual(plan[14].marken, []);
  assert.deepEqual(plan[15].marken, [45]);
});

test('Export mit ¼×, Teilbereich und Halt am Anfang und Ende', () => {
  const plan = L.exportPlan({ zeiten, keys: [30, 59], von: 30, bis: 59, tempo: 0.25 });
  assert.equal(plan.length, 30 * 4 + 2 * 90);
  assert.equal(plan[0].bild, 30);
  assert.equal(plan.at(-1).bild, 59);
  assert.ok(plan.every(p => p.bild >= 30 && p.bild <= 59));
});

test('Export: Bilder außerhalb des Bereichs halten nicht an', () => {
  const plan = L.exportPlan({ zeiten, keys: [5], von: 30, bis: 59, tempo: 1 });
  assert.equal(plan.length, 30);
  assert.deepEqual(plan[0].marken, [5]); // noch innerhalb 1 s danach
});

test('Exportgröße: gerade und höchstens 1920', () => {
  assert.deepEqual(L.exportGroesse(3840, 2160), { breite: 1920, hoehe: 1080 });
  assert.deepEqual(L.exportGroesse(1081, 1921), { breite: 1080, hoehe: 1920 });
  assert.deepEqual(L.exportGroesse(321, 241), { breite: 322, hoehe: 242 });
});

// Zieht den Griff mit gleichmäßigem Tempo (px je ms) in Schritten von 16 ms
const griff = (pos, x) => ({ start: pos, sx: x, x, t: 0, v: 0, pos, anker: x });
const ziehe = (z, bis, tempo, letztes = 900) => {
  while (z.x !== bis) {
    const d = Math.min(Math.abs(bis - z.x), tempo * 16) * Math.sign(bis - z.x);
    L.griffZiehen(z, z.x + d, z.t + 16, 300, letztes);
  }
  return z.pos;
};

test('Griff langsam ziehen: 8 px je Bild, vor und zurück', () => {
  const z = griff(450, 150);
  fast(ziehe(z, 190, 0.08), 455);
  fast(ziehe(z, 110, 0.08), 445);
});

test('Griff schnell und weit ziehen: das Video kommt unter den Finger', () => {
  const z = griff(0, 0);
  fast(ziehe(z, 150, 1), 450);
  fast(ziehe(z, 300, 1), 900);
  fast(ziehe(z, 60, 1), 180);
});

test('Griff kurz und zackig bewegt bleibt fein', () => {
  const z = griff(450, 150);
  ziehe(z, 160, 0.6);
  fast(z.pos, 451.25);
});

test('Griff: nach langsamem Ziehen nie gegen die Fingerrichtung springen', () => {
  const z = griff(100, 30);
  ziehe(z, 250, 0.08);
  const vorher = z.pos;
  let letzte = vorher;
  for (let x = 240; x >= 150; x -= 15) {
    const p = L.griffZiehen(z, x, z.t + 16, 300, 900);
    assert.ok(p <= letzte);
    letzte = p;
  }
  assert.ok(letzte < vorher - 50);
});

test('Wischen: langsam 8 px je Bild, schnell große Schritte, begrenzt', () => {
  fast(L.wischen(10, 16, 0.05, 300, 900), 12);
  assert.ok(L.wischen(10, 30, 2, 300, 900) > 200);
  assert.equal(L.wischen(10, -999, 2, 300, 900), 0);
  assert.equal(L.wischen(5, 999, 2, 300, 20), 20);
});

test('Vergleich: Balltreffpunkte fallen zusammen, auch bei 30 und 60 Bildern', () => {
  const a = zeiten, b = Array.from({ length: 240 }, (_, i) => i / 60);
  const v = L.standardVersatz(a, b, 30, 150); // 1,0 s und 2,5 s
  assert.deepEqual(v, [0, 1.5]);
  const achse = L.vergleichsAchse(a, b, v);
  const t = L.bildBeiZeit(achse, 1, 0.002);
  assert.equal(L.vergleichsBild(a, achse[t], v[0]), 30);
  assert.equal(L.vergleichsBild(b, achse[t], v[1]), 150);
  // Raster = feinere Bildrate, deckt beide Videos ab
  fast(achse[1] - achse[0], 1 / 60);
  fast(achse[0], -1.5);
  assert.ok(achse.at(-1) >= 89 / 30 - 0.01);
  assert.ok(achse.every((x, i) => !i || x > achse[i - 1]));
});

test('Vergleich ohne Treffpunkte: kein Versatz', () => {
  assert.deepEqual(L.standardVersatz(zeiten, zeiten, null, 5), [0, 0]);
  assert.deepEqual(L.standardVersatz(zeiten, zeiten, 500, 5), [0, 0]);
});

test('Bildreihe: nächster freier Platz, nach Zeit sortiert', () => {
  let r = L.reiheEinfuegen([null, null, null, null, null], 40);
  assert.equal(r.platz, 0);
  r = L.reiheEinfuegen(r.reihe, 60);
  r = L.reiheEinfuegen(r.reihe, 10);
  assert.deepEqual(r.reihe, [10, 40, 60, null, null]);
  assert.equal(r.platz, 0);
  assert.equal(L.reiheEinfuegen(r.reihe, 40).schonDa, true);
  assert.deepEqual(L.reiheEinfuegen([10, null, 60, null, null], 80).reihe, [10, 60, 80, null, null]);
  assert.equal(L.reiheEinfuegen([1, 2, 3, 4, 5], 9), null);
});

test('Bildreihen-Layout passt für 1 bis 5 Bilder', () => {
  for (const n of [1, 2, 3, 4, 5]) {
    for (const a of [9 / 16, 16 / 9]) {
      const l = L.reiheLayout(n, a, 1080);
      assert.ok(l.breite <= 6000 && l.x(0) >= 0 && l.x(n - 1) + l.w <= l.breite, `${n} ${a}`);
    }
  }
});

test('Fotoausschnitt: ganzes Bild in Videoauflösung, gezoomt nur der sichtbare Teil', () => {
  const ganz = L.ausschnitt({ S: 390, X: 0, Y: 100 }, 390, 700, 1920, 1080);
  assert.deepEqual([ganz.aw, ganz.ah], [1920, 1080]);
  const z = L.ausschnitt({ S: 1560, X: -585, Y: -100 }, 390, 700, 1920, 1080);
  assert.ok(z.w < 500 && z.aw > z.w);
});

test('Dateiname und Datum', () => {
  assert.equal(L.dateiname(['Anna/B', 'Vorhand: Topspin?', '', '01.02.2026']), 'AnnaB_Vorhand-Topspin_01.02.2026.jpg');
  assert.equal(L.dateiname(['', null], 'mp4'), 'Foto.mp4');
  assert.equal(L.datumText(new Date(2026, 0, 5).getTime()), '05.01.2026');
});
