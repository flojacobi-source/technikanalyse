import test from 'node:test';
import assert from 'node:assert/strict';
import { mp4Bauen } from '../js/mp4schreiben.js';
import { mp4Zeiten } from '../js/mp4zeiten.js';

const proben = (pts) => pts.map((p, i) => ({ daten: new Uint8Array([i, i, i + 1]), schluessel: i === 0, pts: p }));
const bau = pts => mp4Bauen({ breite: 320, hoehe: 240, fps: 30, avcC: new Uint8Array([1, 100, 0, 40, 255, 225, 0, 0]), proben: proben(pts) });
const alles = teile => Buffer.concat(teile.map(t => Buffer.from(t)));
const stelle = (b, typ) => b.indexOf(Buffer.from(typ, 'latin1'));

test('eigener Leser liest die Zeiten wieder ein', async () => {
  const z = await mp4Zeiten(new Blob(bau([0, 1, 2, 3, 4])));
  assert.equal(z.length, 5);
  z.forEach((t, i) => assert.ok(Math.abs(t - i / 30) < 1e-9));
});

test('umsortierte Bilder (B-Bilder) bekommen ctts', async () => {
  const b = alles(bau([0, 3, 1, 2]));
  assert.ok(stelle(b, 'ctts') > 0);
  const z = await mp4Zeiten(new Blob([b]));
  z.forEach((t, i) => assert.ok(Math.abs(t - i / 30) < 1e-9));
  assert.equal(stelle(alles(bau([0, 1, 2])), 'ctts'), -1);
});

test('moov vorn, stco zeigt auf die Daten, Größen stimmen', () => {
  const b = alles(bau([0, 1, 2]));
  assert.ok(stelle(b, 'moov') < stelle(b, 'mdat'));
  const start = b.readUInt32BE(stelle(b, 'stco') + 12);
  assert.equal(start, stelle(b, 'mdat') + 4);
  assert.deepEqual([...b.subarray(start)], [0, 0, 1, 1, 1, 2, 2, 2, 3]);
  const stsz = stelle(b, 'stsz');
  assert.equal(b.readUInt32BE(stsz + 12), 3);
  assert.equal(b.readUInt32BE(stsz + 16), 3);
  assert.equal(b.readUInt32BE(stelle(b, 'mdat') - 4), 8 + 9);
  for (const typ of ['ftyp', 'avc1', 'avcC', 'stts', 'stsc', 'stss']) assert.ok(stelle(b, typ) >= 0, typ);
});

test('ohne Daten gibt es einen Fehler', () => {
  assert.throws(() => mp4Bauen({ breite: 2, hoehe: 2, fps: 30, avcC: new Uint8Array(1), proben: [] }));
  assert.throws(() => mp4Bauen({ breite: 2, hoehe: 2, fps: 30, avcC: null, proben: proben([0]) }));
});
