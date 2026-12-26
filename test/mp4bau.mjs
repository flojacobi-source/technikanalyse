// Hilfen, um künstliche MP4-Kopfdaten zu bauen
export const u32 = w => { const b = Buffer.alloc(4); b.writeUInt32BE(w >>> 0); return b; };
export const u64 = w => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(w)); return b; };
export const i64 = w => { const b = Buffer.alloc(8); b.writeBigInt64BE(BigInt(w)); return b; };
export const txt = s => Buffer.from(s, 'latin1');
export const box = (typ, ...teile) => {
  const inhalt = Buffer.concat(teile);
  return Buffer.concat([u32(8 + inhalt.length), txt(typ), inhalt]);
};
export const box64 = (typ, ...teile) => {
  const inhalt = Buffer.concat(teile);
  return Buffer.concat([u32(1), txt(typ), u64(16 + inhalt.length), inhalt]);
};
const paare = (typ, version, liste) => box(typ, u32(version << 24), u32(liste.length), ...liste.flatMap(([a, b]) => [u32(a), u32(b)]));

export function spur({ art = 'vide', skala = 30000, stts, ctts, cttsVersion = 0, elst, elstVersion = 0, id = 1 }) {
  const stbl = [paare('stts', 0, stts)];
  if (ctts) stbl.push(paare('ctts', cttsVersion, ctts));
  const teile = [box('tkhd', u32(0), u32(0), u32(0), u32(id), Buffer.alloc(68))];
  if (elst) {
    teile.push(box('edts', box('elst', u32(elstVersion << 24), u32(elst.length), ...elst.flatMap(([dauer, zeit]) =>
      elstVersion ? [u64(dauer), i64(zeit), u32(0x00010000)] : [u32(dauer), u32(zeit), u32(0x00010000)]))));
  }
  teile.push(box('mdia',
    box('mdhd', u32(0), u32(0), u32(0), u32(skala), u32(0), u32(0)),
    box('hdlr', u32(0), u32(0), txt(art), Buffer.alloc(13)),
    box('minf', box('stbl', ...stbl))));
  return box('trak', ...teile);
}

export const moov = (...spuren) => box('moov', box('mvhd', u32(0), u32(0), u32(0), u32(1000), u32(0), Buffer.alloc(80)), ...spuren);
export const ftyp = box('ftyp', txt('isom'), u32(0), txt('isom'));
export const datei = (...teile) => new Blob([Buffer.concat(teile)]);
