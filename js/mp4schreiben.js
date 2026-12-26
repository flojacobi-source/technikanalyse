// Kleiner MP4-Schreiber: eine H.264-Videospur, moov vorn.
// proben = [{ daten: Uint8Array, schluessel: bool, pts: Anzeige-Nummer }] in Dekodierreihenfolge.

const SKALA = 30000;

export function mp4Bauen({ breite, hoehe, fps, avcC, proben }) {
  if (!proben.length || !avcC?.byteLength) throw new Error('Keine Videodaten');
  const delta = Math.round(SKALA / fps);
  const n = proben.length;
  const dauer = n * delta;
  const ftyp = box('ftyp', text('isom'), u32(512), text('isom'), text('avc1'), text('mp41'));

  const moov = start => {
    const versatz = proben.map((p, i) => (p.pts - i) * delta);
    const tabellen = [
      box('stsd', u32(0), u32(1), box('avc1',
        nullen(6), u16(1), nullen(16), u16(breite), u16(hoehe),
        u32(0x00480000), u32(0x00480000), u32(0), u16(1), nullen(32), u16(24), u16(0xffff),
        box('avcC', new Uint8Array(avcC)))),
      box('stts', u32(0), u32(1), u32(n), u32(delta)),
    ];
    // ctts nur, wenn der Kodierer die Reihenfolge umgestellt hat (Version 1, mit Vorzeichen)
    if (versatz.some(v => v)) {
      tabellen.push(box('ctts', u32(0x01000000), u32(n), ...versatz.flatMap(v => [u32(1), u32(v >>> 0)])));
    }
    const schluessel = proben.flatMap((p, i) => (p.schluessel ? [i + 1] : []));
    tabellen.push(
      box('stss', u32(0), u32(schluessel.length), ...schluessel.map(u32)),
      box('stsc', u32(0), u32(1), u32(1), u32(n), u32(1)),
      box('stsz', u32(0), u32(0), u32(n), ...proben.map(p => u32(p.daten.byteLength))),
      box('stco', u32(0), u32(1), u32(start)),
    );
    return box('moov',
      box('mvhd', u32(0), u32(0), u32(0), u32(SKALA), u32(dauer), u32(0x00010000), u16(0x0100), nullen(10),
        matrix(), nullen(24), u32(2)),
      box('trak',
        box('tkhd', u32(3), u32(0), u32(0), u32(1), u32(0), u32(dauer), nullen(8), u16(0), u16(0), u16(0), u16(0),
          matrix(), u32(breite * 65536), u32(hoehe * 65536)),
        box('mdia',
          box('mdhd', u32(0), u32(0), u32(0), u32(SKALA), u32(dauer), u16(0x55c4), u16(0)),
          box('hdlr', u32(0), u32(0), text('vide'), nullen(12), text('Video\0')),
          box('minf',
            box('vmhd', u32(1), nullen(8)),
            box('dinf', box('dref', u32(0), u32(1), box('url ', u32(1)))),
            box('stbl', ...tabellen)))));
  };

  const vorne = ftyp.length + moov(0).length;
  const summe = proben.reduce((s, p) => s + p.daten.byteLength, 0);
  if (vorne + 8 + summe > 0xffffffff) throw new Error('Video zu groß');
  return [ftyp, moov(vorne + 8), verbinde([u32(8 + summe), text('mdat')]), ...proben.map(p => p.daten)];
}

function box(typ, ...teile) {
  const inhalt = teile.reduce((s, t) => s + t.length, 0);
  return verbinde([u32(8 + inhalt), text(typ), ...teile]);
}

function verbinde(teile) {
  const aus = new Uint8Array(teile.reduce((s, t) => s + t.length, 0));
  let p = 0;
  for (const t of teile) {
    aus.set(t, p);
    p += t.length;
  }
  return aus;
}

const u32 = w => new Uint8Array([w >>> 24, (w >>> 16) & 255, (w >>> 8) & 255, w & 255]);
const u16 = w => new Uint8Array([(w >>> 8) & 255, w & 255]);
const text = s => Uint8Array.from(s, c => c.charCodeAt(0));
const nullen = n => new Uint8Array(n);
const matrix = () => verbinde([u32(0x00010000), u32(0), u32(0), u32(0), u32(0x00010000), u32(0), u32(0), u32(0), u32(0x40000000)]);
