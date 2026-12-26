// Liest aus MP4/MOV nur die Kopfdaten und liefert die Anzeigezeiten aller Bilder in Sekunden.
// Gibt null zurück, wenn die Datei nicht lesbar ist (z. B. webm oder beschädigt).

const MAX_KOPF = 64 * 1024 * 1024;
const MAX_BILDER = 2_000_000;

export async function mp4Zeiten(blob) {
  try {
    return await lesen(blob);
  } catch {
    return null;
  }
}

// Aufnahmezeitpunkt aus dem Filmkopf (Sekunden seit 1904) in Millisekunden, sonst null
export async function mp4Datum(blob) {
  try {
    const { moov } = await kopfdaten(blob);
    const { a } = kind(moov, ganz(moov), 'mvhd');
    const ms = ((moov.getUint8(a) === 1 ? u64(moov, a + 4) : moov.getUint32(a + 4)) - 2082844800) * 1000;
    return ms > Date.UTC(2000, 0) && ms < Date.now() + 864e5 ? ms : null;
  } catch {
    return null;
  }
}

async function lesen(blob) {
  const { moov, moofs } = await kopfdaten(blob);
  return moov ? auswerten(moov, moofs) : null;
}

async function kopfdaten(blob) {
  let moov = null;
  const moofs = [];
  let pos = 0;
  while (pos + 8 <= blob.size) {
    const kopf = new DataView(await blob.slice(pos, pos + 16).arrayBuffer());
    let laenge = kopf.getUint32(0);
    const typ = vierZeichen(kopf, 4);
    let vorspann = 8;
    if (laenge === 1) {
      laenge = u64(kopf, 8);
      vorspann = 16;
    } else if (laenge === 0) laenge = blob.size - pos;
    if (laenge < vorspann) break;
    if (typ === 'moov' || typ === 'moof') {
      if (laenge > MAX_KOPF || pos + laenge > blob.size) break;
      const sicht = new DataView(await blob.slice(pos + vorspann, pos + laenge).arrayBuffer());
      if (typ === 'moov') {
        moov = sicht;
        // Ohne "mvex" ist die Datei nicht fragmentiert, dann reicht moov.
        if (!kind(sicht, ganz(sicht), 'mvex')) break;
      } else moofs.push(sicht);
    }
    pos += laenge;
  }
  return { moov, moofs };
}

function auswerten(moov, moofs) {
  const mvhd = kind(moov, ganz(moov), 'mvhd');
  const filmSkala = mvhd ? moov.getUint32(mvhd.a + (moov.getUint8(mvhd.a) === 1 ? 20 : 12)) : 1000;

  for (const trak of kinder(moov, ganz(moov)).filter(b => b.typ === 'trak')) {
    const mdia = kind(moov, trak, 'mdia');
    const hdlr = mdia && kind(moov, mdia, 'hdlr');
    if (!hdlr || vierZeichen(moov, hdlr.a + 8) !== 'vide') continue;

    const mdhd = kind(moov, mdia, 'mdhd');
    const skala = moov.getUint32(mdhd.a + (moov.getUint8(mdhd.a) === 1 ? 20 : 12));
    if (!skala) return null;
    const minf = kind(moov, mdia, 'minf');
    const stbl = minf && kind(moov, minf, 'stbl');
    let bilder = stbl ? ausTabellen(moov, stbl) : [];

    if (!bilder.length && moofs.length) {
      const tkhd = kind(moov, trak, 'tkhd');
      const spur = moov.getUint32(tkhd.a + (moov.getUint8(tkhd.a) === 1 ? 20 : 12));
      bilder = ausFragmenten(moov, moofs, spur);
    }
    if (!bilder.length) return null;

    // Schnittliste (elst): führende Leerzeit und Startpunkt in den Mediendaten
    let leer = 0, start = 0, dauer = 0;
    const edts = kind(moov, trak, 'edts');
    const elst = edts && kind(moov, edts, 'elst');
    if (elst) {
      const v1 = moov.getUint8(elst.a) === 1;
      const anzahl = moov.getUint32(elst.a + 4);
      let p = elst.a + 8;
      for (let i = 0; i < anzahl; i++, p += v1 ? 20 : 12) {
        const seg = v1 ? u64(moov, p) : moov.getUint32(p);
        const zeit = v1 ? i64(moov, p + 8) : moov.getInt32(p + 4);
        if (zeit === -1) leer += seg / filmSkala;
        else {
          start = zeit;
          dauer = seg / filmSkala;
          break;
        }
      }
    }

    const zeiten = [];
    for (const b of bilder) {
      if (b.zeit + b.dauer - start <= 0) continue; // liegt vor dem Schnitt
      const t = leer + Math.max(0, (b.zeit - start) / skala);
      if (dauer > 0 && !moofs.length && t >= leer + dauer - 0.002) continue; // hinter dem Schnitt
      zeiten.push(t);
    }
    zeiten.sort((x, y) => x - y);
    const eindeutig = zeiten.filter((t, i) => i === 0 || t - zeiten[i - 1] > 1e-6);
    return eindeutig.length ? eindeutig : null;
  }
  return null;
}

// zeit = Dekodierzeit + Versatz (ctts), in Einheiten der Medien-Zeitskala
function ausTabellen(d, stbl) {
  const stts = kind(d, stbl, 'stts');
  if (!stts) return [];
  const bilder = [];
  let dts = 0;
  const n = d.getUint32(stts.a + 4);
  for (let i = 0; i < n; i++) {
    const anzahl = d.getUint32(stts.a + 8 + i * 8);
    const delta = d.getUint32(stts.a + 12 + i * 8);
    if (bilder.length + anzahl > MAX_BILDER) throw new Error('zu viele Bilder');
    for (let j = 0; j < anzahl; j++, dts += delta) bilder.push({ zeit: dts, dauer: delta });
  }
  const ctts = kind(d, stbl, 'ctts');
  if (ctts) {
    const m = d.getUint32(ctts.a + 4);
    for (let i = 0, k = 0; i < m; i++) {
      const anzahl = d.getUint32(ctts.a + 8 + i * 8);
      // Version 1 ist vorzeichenbehaftet; manche Programme schreiben auch in Version 0 negative Werte.
      const versatz = d.getInt32(ctts.a + 12 + i * 8);
      for (let j = 0; j < anzahl && k < bilder.length; j++, k++) bilder[k].zeit += versatz;
    }
  }
  return bilder;
}

function ausFragmenten(moov, moofs, spur) {
  let standard = 0;
  const mvex = kind(moov, ganz(moov), 'mvex');
  if (mvex) {
    for (const trex of kinder(moov, mvex).filter(b => b.typ === 'trex')) {
      if (moov.getUint32(trex.a + 4) === spur) standard = moov.getUint32(trex.a + 12);
    }
  }
  const bilder = [];
  let dts = 0;
  for (const d of moofs) {
    for (const traf of kinder(d, ganz(d)).filter(b => b.typ === 'traf')) {
      const tfhd = kind(d, traf, 'tfhd');
      if (!tfhd || d.getUint32(tfhd.a + 4) !== spur) continue;
      const kopfFlags = d.getUint32(tfhd.a) & 0xffffff;
      let p = tfhd.a + 8;
      if (kopfFlags & 0x01) p += 8;
      if (kopfFlags & 0x02) p += 4;
      const vorgabe = kopfFlags & 0x08 ? d.getUint32(p) : standard;
      const tfdt = kind(d, traf, 'tfdt');
      if (tfdt) dts = d.getUint8(tfdt.a) === 1 ? u64(d, tfdt.a + 4) : d.getUint32(tfdt.a + 4);

      for (const trun of kinder(d, traf).filter(b => b.typ === 'trun')) {
        const flags = d.getUint32(trun.a) & 0xffffff;
        const anzahl = d.getUint32(trun.a + 4);
        if (bilder.length + anzahl > MAX_BILDER) throw new Error('zu viele Bilder');
        let q = trun.a + 8;
        if (flags & 0x01) q += 4;
        if (flags & 0x04) q += 4;
        for (let i = 0; i < anzahl; i++) {
          let dauer = vorgabe, versatz = 0;
          if (flags & 0x100) { dauer = d.getUint32(q); q += 4; }
          if (flags & 0x200) q += 4;
          if (flags & 0x400) q += 4;
          if (flags & 0x800) { versatz = d.getInt32(q); q += 4; }
          bilder.push({ zeit: dts + versatz, dauer });
          dts += dauer;
        }
      }
    }
  }
  return bilder;
}

const ganz = d => ({ a: 0, e: d.byteLength });

function kinder(d, box) {
  const liste = [];
  let p = box.a;
  while (p + 8 <= box.e) {
    let laenge = d.getUint32(p);
    let vorspann = 8;
    if (laenge === 1) {
      laenge = u64(d, p + 8);
      vorspann = 16;
    } else if (laenge === 0) laenge = box.e - p;
    if (laenge < vorspann || p + laenge > box.e) throw new Error('beschädigte Kopfdaten');
    liste.push({ typ: vierZeichen(d, p + 4), a: p + vorspann, e: p + laenge });
    p += laenge;
  }
  return liste;
}

const kind = (d, box, typ) => kinder(d, box).find(b => b.typ === typ);
const vierZeichen = (d, p) => String.fromCharCode(d.getUint8(p), d.getUint8(p + 1), d.getUint8(p + 2), d.getUint8(p + 3));
const u64 = (d, p) => d.getUint32(p) * 2 ** 32 + d.getUint32(p + 4);
const i64 = (d, p) => d.getInt32(p) * 2 ** 32 + d.getUint32(p + 4);
