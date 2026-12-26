import test from 'node:test';
import assert from 'node:assert/strict';
import { mp4Zeiten, mp4Datum } from '../js/mp4zeiten.js';
import { box, box64, u32, u64, txt, spur, moov, ftyp, datei } from './mp4bau.mjs';

const nah = (ist, soll) => {
  assert.ok(ist, 'keine Zeiten gelesen');
  assert.equal(ist.length, soll.length, `Anzahl: ${ist}`);
  soll.forEach((s, i) => assert.ok(Math.abs(ist[i] - s) < 1e-6, `Bild ${i}: ${ist[i]} statt ${s}`));
};
const mdat = box('mdat', Buffer.alloc(100));
const vier = [0, 1, 2, 3].map(i => i / 30);

test('moov am Anfang', async () => {
  nah(await mp4Zeiten(datei(ftyp, moov(spur({ stts: [[4, 1000]] })), mdat)), vier);
});

test('moov am Ende', async () => {
  nah(await mp4Zeiten(datei(ftyp, mdat, moov(spur({ stts: [[4, 1000]] })))), vier);
});

test('64-Bit-Größe und Tonspur vor der Videospur', async () => {
  const ton = spur({ art: 'soun', skala: 48000, stts: [[10, 1024]] });
  const gross = box64('mdat', Buffer.alloc(50));
  nah(await mp4Zeiten(datei(ftyp, gross, moov(ton, spur({ stts: [[4, 1000]] })))), vier);
});

test('ctts Version 0: B-Bilder werden in Anzeigereihenfolge sortiert, elst hebt den Versatz auf', async () => {
  const s = spur({ stts: [[4, 1000]], ctts: [[1, 1000], [1, 3000], [1, 0], [1, 0]], elst: [[133, 1000]] });
  nah(await mp4Zeiten(datei(ftyp, moov(s), mdat)), vier);
});

test('ctts Version 1 mit negativen Werten', async () => {
  const s = spur({ stts: [[4, 1000]], ctts: [[1, 0], [1, 2000], [1, -1000], [1, -1000]], cttsVersion: 1 });
  nah(await mp4Zeiten(datei(ftyp, moov(s), mdat)), vier);
});

test('elst: führende Leerzeit verschiebt alle Bilder (Version 1)', async () => {
  const s = spur({ stts: [[3, 1000]], elst: [[500, -1], [100, 0]], elstVersion: 1 });
  nah(await mp4Zeiten(datei(ftyp, moov(s), mdat)), [0.5, 0.5 + 1 / 30, 0.5 + 2 / 30]);
});

test('elst: Bilder vor dem Schnitt fallen weg', async () => {
  const s = spur({ stts: [[5, 1000]], elst: [[100, 2000]] });
  nah(await mp4Zeiten(datei(ftyp, moov(s), mdat)), [0, 1 / 30, 2 / 30]);
});

test('variable Bildrate', async () => {
  const s = spur({ stts: [[1, 1000], [1, 2500], [2, 500]] });
  nah(await mp4Zeiten(datei(ftyp, moov(s), mdat)), [0, 1000, 3500, 4000].map(t => t / 30000));
});

test('fragmentiertes MP4 (moof/trun)', async () => {
  const trex = box('mvex', box('trex', u32(0), u32(1), u32(1), u32(1000), u32(0), u32(0)));
  const leer = spur({ stts: [] });
  const kopf = box('moov', box('mvhd', u32(0), u32(0), u32(0), u32(1000), u32(0), Buffer.alloc(80)), leer, trex);
  const moof = (start, flags, ...werte) => box('moof', box('traf',
    box('tfhd', u32(0x020000), u32(1)),
    box('tfdt', u32(0x01000000), u64(start)),
    box('trun', u32(flags), u32(2), ...werte.map(u32))));
  const d = datei(ftyp, kopf, moof(0, 0), mdat, moof(2000, 0x100, 2000, 1000), mdat);
  nah(await mp4Zeiten(d), [0, 1000, 2000, 4000].map(t => t / 30000));
});

test('kaputte Dateien: sauberer Rückfall auf null', async () => {
  const faelle = [
    datei(Buffer.alloc(0)),
    datei(Buffer.from('das ist kein Video, sondern Text')),
    datei(ftyp, mdat),
    datei(ftyp, box('moov', u32(999999), txt('trak'))),
    datei(ftyp, moov(spur({ stts: [[4, 1000]] }))).slice(0, 60),
    datei(ftyp, moov(spur({ art: 'soun', stts: [[4, 1000]] }))),
    datei(ftyp, moov(spur({ stts: [[0xffffffff, 1]] }))),
    datei(Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x1f])),
  ];
  for (const f of faelle) assert.equal(await mp4Zeiten(f), null);
});

test('Aufnahmedatum aus dem Filmkopf, sonst null', async () => {
  const ms = Date.UTC(2026, 8, 2, 12), s = ms / 1000 + 2082844800;
  const mit = (...z) => datei(ftyp, mdat, box('moov', box('mvhd', ...z, Buffer.alloc(80))));
  assert.equal(await mp4Datum(mit(u32(0), u32(s))), ms);
  assert.equal(await mp4Datum(mit(u32(1 << 24), u64(s))), ms);
  assert.equal(await mp4Datum(mit(u32(0), u32(0))), null);
  assert.equal(await mp4Datum(new Blob(['kaputt'])), null);
});
