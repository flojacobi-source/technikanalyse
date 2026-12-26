import test from 'node:test';
import assert from 'node:assert/strict';
import { packe, lies, erinnern, groesseText, KeineSicherung, Unvollstaendig } from '../js/sicherungsdatei.js';

const blob = (t, type) => new Blob([t], { type });
const inhalt = {
  id: 'v1', striche: { 1: [{ t: 'linie', c: '#fff', p: [[0, 0], [1, 1]] }] }, texte: { 0: [{ t: 'Höher', x: 0.1, y: 0.2 }] },
  zoom: { s: 2, x: 0.1, y: 0 }, tempo: 0.5, reihe: [0, null, 2, null, null], ausschnitt: { s: 1, x: 0, y: 0 },
};
const video = (id, spieler = 's1') => ({ id, spieler, schlag: 'Topspin', datum: 5, angelegt: 6, vw: 16, vh: 9, zeiten: [0, 0.1, 0.2], bild: blob('bild' + id, 'image/jpeg') });
const vergleiche = { Topspin: { a: 'v1', b: 'v2', versatz: null, zoom: [{ s: 1, x: 0, y: 0 }, { s: 1, x: 0, y: 0 }], spiegeln: false, ueber: true, mix: 0.5, mv: 2 } };
const s1 = { id: 's1', name: 'Jönas', angelegt: 1, vergleiche };
const beispiel = (aend = {}) => packe({
  erstellt: 1000, spieler: [s1],
  eintraege: [{ video: video('v1'), inhalt, blob: blob('film-eins', 'video/mp4') }, { video: { ...video('v2'), ...aend }, inhalt: { ...inhalt, id: 'v2' }, blob: blob('zwei', 'video/quicktime') }],
});

test('Hin und zurück: alles bleibt gleich', async () => {
  const p = beispiel();
  const datei = new Blob(p.teile);
  assert.equal(datei.size, p.groesse);
  const r = await lies(datei);
  assert.equal(r.erstellt, 1000);
  assert.deepEqual(r.spieler, [s1]);
  assert.deepEqual(r.videos[0].inhalt, inhalt);
  assert.equal(await r.videos[0].blob.text(), 'film-eins');
  assert.equal(await r.videos[1].blob.text(), 'zwei');
  assert.equal(r.videos[1].blob.type, 'video/quicktime');
  assert.equal(await r.videos[1].video.bild.text(), 'bildv2');
  const { bild, ...rest } = r.videos[0].video, { bild: _, ...soll } = video('v1');
  assert.deepEqual(rest, soll);
});

test('Spieler ohne Videos', async () => {
  const r = await lies(new Blob(packe({ erstellt: 1, spieler: [{ id: 'x', name: '', angelegt: 1 }], eintraege: [] }).teile));
  assert.equal(r.spieler.length, 1);
  assert.equal(r.videos.length, 0);
});

test('fremde, leere und abgeschnittene Dateien werden abgelehnt', async () => {
  await assert.rejects(lies(new Blob([])), KeineSicherung);
  await assert.rejects(lies(new Blob(['ein ganz anderer Inhalt'])), KeineSicherung);
  await assert.rejects(lies(new Blob(['TECHNIK1', new Uint8Array([0, 0, 0, 3]), 'abc'])), KeineSicherung);
  const g = new Blob(beispiel().teile);
  await assert.rejects(lies(g.slice(0, g.size - 1)), Unvollstaendig);
  await assert.rejects(lies(g.slice(0, 40)), Unvollstaendig);
});

test('unbrauchbare Angaben: Video abgelehnt, Zeichnungen bereinigt', async () => {
  await assert.rejects(lies(new Blob(beispiel({ zeiten: ['x'] }).teile)), KeineSicherung);
  await assert.rejects(lies(new Blob(beispiel({ spieler: 'fremd' }).teile)), KeineSicherung);
  const kaputt = { striche: { 1: [{ t: 'linie' }, null], 99: [], x: [] }, texte: 'nein', zoom: { s: 'a' }, tempo: 7, reihe: [9, -1, 1] };
  const p = packe({ erstellt: 1, spieler: [{ ...s1, vergleiche: { a: 1, b: { zoom: [] } } }], eintraege: [{ video: video('v1'), inhalt: kaputt, blob: blob('f', 'text/html') }] });
  const r = await lies(new Blob(p.teile));
  assert.deepEqual(r.videos[0].inhalt, { id: 'v1', striche: { 1: [] }, texte: {}, zoom: { s: 1, x: 0, y: 0 }, ausschnitt: { s: 1, x: 0, y: 0 }, tempo: 1, reihe: [null, null, 1, null, null] });
  assert.equal(r.videos[0].blob.type, 'video/mp4');
  assert.deepEqual(r.spieler[0].vergleiche, {});
});

test('Erinnerung: erst weg, wenn alle Spieler mit Videos frisch gesichert sind', () => {
  const sp = [{ id: 'a' }, { id: 'b' }, { id: 'leer' }], v = [{ spieler: 'a' }, { spieler: 'b' }], tag = 864e5, jetzt = 100 * tag;
  assert.equal(erinnern([], [], {}, jetzt), false);
  assert.equal(erinnern(sp, v, {}, jetzt), true);
  assert.equal(erinnern(sp, v, { a: jetzt }, jetzt), true);
  assert.equal(erinnern(sp, v, { a: jetzt, b: jetzt - 30 * tag }, jetzt), false);
  assert.equal(erinnern(sp, v, { a: jetzt, b: jetzt - 31 * tag }, jetzt), true);
});

test('Größenangaben', () => {
  assert.deepEqual([0, 5e4, 2.34e6, 612e6, 1.84e9].map(groesseText), ['0 MB', '< 0,1 MB', '2,3 MB', '612 MB', '1,8 GB']);
});
