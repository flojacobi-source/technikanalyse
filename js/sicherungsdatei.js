// Dateiformat der Sicherung (ohne DOM, getestet mit node --test):
// 8 Byte Kennung, 4 Byte Länge der Übersicht, Übersicht als JSON, danach alle Bilder und Videos hintereinander.
// Die Videos werden nie ganz in den Arbeitsspeicher geladen, nur als Blob weitergereicht.

const KENNUNG = 'TECHNIK1';
const MAX_KOPF = 256 * 1024 * 1024;

export class KeineSicherung extends Error {}
export class Unvollstaendig extends Error {}

// eintraege: [{video, inhalt, blob}]
export function packe({ spieler, eintraege, erstellt }) {
  const daten = [];
  let pos = 0;
  const lege = blob => {
    const ort = [pos, blob.size, blob.type];
    daten.push(blob);
    pos += blob.size;
    return ort;
  };
  const videos = eintraege.map(({ video, inhalt, blob }) => {
    const { bild, ...eintrag } = video;
    return { eintrag, inhalt, bild: lege(bild), datei: lege(blob) };
  });
  const json = new TextEncoder().encode(JSON.stringify({ erstellt, spieler, videos }));
  const kopf = new Uint8Array(12 + json.length);
  kopf.set(new TextEncoder().encode(KENNUNG));
  new DataView(kopf.buffer).setUint32(8, json.length);
  kopf.set(json, 12);
  return { teile: [new Blob([kopf]), ...daten], groesse: kopf.length + pos };
}

const text = (x, max) => (typeof x === 'string' ? x.slice(0, max) : '');
const zahl = x => typeof x === 'number' && Number.isFinite(x);
const objekt = x => !!x && typeof x === 'object' && !Array.isArray(x);
const punkt = p => Array.isArray(p) && zahl(p[0]) && zahl(p[1]);

// Nur bekannte, brauchbare Angaben übernehmen: die Datei kann von jemand anderem stammen.
function saubererInhalt(x, id, anzahl) {
  const i = objekt(x) ? x : {};
  const proBild = (feld, gut) => Object.fromEntries(Object.entries(objekt(feld) ? feld : {})
    .filter(([k, l]) => /^\d+$/.test(k) && +k < anzahl && Array.isArray(l))
    .map(([k, l]) => [k, l.filter(gut)]));
  const lage = z => (objekt(z) && zahl(z.s) && z.s >= 1 && zahl(z.x) && zahl(z.y) ? { s: z.s, x: z.x, y: z.y } : { s: 1, x: 0, y: 0 });
  const reihe = Array.isArray(i.reihe) ? i.reihe : [];
  return {
    id,
    striche: proBild(i.striche, s => objekt(s) && ['linie', 'winkel', 'pfeil', 'kreis', 'rechteck', 'frei'].includes(s.t)
      && typeof s.c === 'string' && Array.isArray(s.p) && s.p.length > 0 && s.p.every(punkt)),
    texte: proBild(i.texte, o => objekt(o) && typeof o.t === 'string' && zahl(o.x) && zahl(o.y)
      && (o.g === undefined || (zahl(o.g) && o.g >= 0.1 && o.g <= 5))),
    zoom: lage(i.zoom),
    ausschnitt: lage(i.ausschnitt),
    tempo: [1, 0.5, 0.25].includes(i.tempo) ? i.tempo : 1,
    reihe: [0, 1, 2, 3, 4].map(n => (Number.isInteger(reihe[n]) && reihe[n] >= 0 && reihe[n] < anzahl ? reihe[n] : null)),
  };
}

function saubereVergleiche(x) {
  const aus = {};
  for (const [schlag, e] of Object.entries(objekt(x) ? x : {})) {
    const lage = z => objekt(z) && zahl(z.s) && z.s > 0 && zahl(z.x) && zahl(z.y);
    if (!objekt(e) || !Array.isArray(e.zoom) || e.zoom.length !== 2 || !e.zoom.every(lage)) continue;
    if (!zahl(e.mix) || ![0, 1, 2].includes(e.mv) || !(e.versatz === null || punkt(e.versatz))) continue;
    aus[schlag] = e;
  }
  return aus;
}

// Liest nur die Übersicht. Wirft KeineSicherung oder Unvollstaendig.
export async function lies(datei) {
  const anfang = new DataView(await datei.slice(0, 12).arrayBuffer());
  if (anfang.byteLength < 12 || new TextDecoder().decode(anfang.buffer.slice(0, 8)) !== KENNUNG) throw new KeineSicherung();
  const laenge = anfang.getUint32(8);
  if (laenge > MAX_KOPF) throw new KeineSicherung();
  const start = 12 + laenge;
  if (start > datei.size) throw new Unvollstaendig();
  let k;
  try {
    k = JSON.parse(await datei.slice(12, start).text());
  } catch {
    throw new KeineSicherung();
  }
  if (!objekt(k) || !Array.isArray(k.spieler) || !Array.isArray(k.videos)) throw new KeineSicherung();

  const id = x => typeof x === 'string' && x.length > 0 && x.length < 100;
  const spieler = k.spieler.filter(s => objekt(s) && id(s.id)).map(s => ({
    id: s.id, name: text(s.name, 60), angelegt: zahl(s.angelegt) ? s.angelegt : 0, vergleiche: saubereVergleiche(s.vergleiche),
  }));
  const bekannt = new Set(spieler.map(s => s.id));
  const hole = (ort, art, ersatz) => {
    if (!Array.isArray(ort) || !Number.isSafeInteger(ort[0]) || !Number.isSafeInteger(ort[1]) || ort[0] < 0 || ort[1] <= 0) throw new KeineSicherung();
    const von = start + ort[0], bis = von + ort[1];
    if (bis > datei.size) throw new Unvollstaendig();
    return datei.slice(von, bis, typeof ort[2] === 'string' && ort[2].startsWith(art) ? ort[2] : ersatz);
  };
  const videos = k.videos.map(v => {
    const e = v?.eintrag;
    if (!objekt(e) || !id(e.id) || !bekannt.has(e.spieler) || !(e.vw > 0) || !(e.vh > 0)
      || !Array.isArray(e.zeiten) || !e.zeiten.length || !e.zeiten.every(zahl)) throw new KeineSicherung();
    return {
      video: {
        id: e.id, spieler: e.spieler, schlag: text(e.schlag, 60), datum: zahl(e.datum) ? e.datum : 0,
        angelegt: zahl(e.angelegt) ? e.angelegt : 0, vw: e.vw, vh: e.vh, zeiten: e.zeiten,
        bild: hole(v.bild, 'image/', 'image/jpeg'),
      },
      inhalt: saubererInhalt(v.inhalt, e.id, e.zeiten.length),
      blob: hole(v.datei, 'video/', 'video/mp4'),
    };
  });
  return { erstellt: zahl(k.erstellt) ? k.erstellt : datei.lastModified || 0, spieler, videos };
}

// --- Erinnerung ---
export const ERINNERN_NACH = 30 * 864e5;

// gesichert: {Spieler-ID: Zeitpunkt}. Es zählen nur Spieler mit Videos.
export const erinnern = (spieler, videos, gesichert, jetzt) =>
  spieler.some(s => videos.some(v => v.spieler === s.id) && !(jetzt - (gesichert[s.id] || 0) <= ERINNERN_NACH));

export function groesseText(b) {
  const z = x => x.toFixed(1).replace('.', ',');
  if (b >= 1e9) return z(b / 1e9) + ' GB';
  if (b >= 1e7) return Math.round(b / 1e6) + ' MB';
  return b >= 1e5 ? z(b / 1e6) + ' MB' : b ? '< 0,1 MB' : '0 MB';
}
