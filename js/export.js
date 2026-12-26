// "Speichern" im Video: neues Video mit Strichen und Kommentaren fest im Bild.
import { $, el, knopf, toast, blatt, schliesseBlatt, reihe, ergebnis } from './ui.js';
import { Z } from './zustand.js';
import { oeffne, schliesse, springe } from './video.js';
import {
  exportPlan, exportGroesse, sprungZeit, bildBeiZeit, haltestellen, beimAbspielen, halt, dateiname, datumText, sekundenText, HALT,
} from './logik.js';
import { einheit, inhaltZeichnen } from './zeichnen.js';
import { mp4Bauen } from './mp4schreiben.js';

const FPS = 30;
const abbruch = () => new DOMException('Abgebrochen', 'AbortError');

async function kodiererEinstellung(breite, hoehe) {
  if (!self.VideoEncoder || !self.VideoFrame) return null;
  const bitrate = Math.round(Math.max(1.5e6, Math.min(14e6, breite * hoehe * FPS * 0.14)));
  // High, Main, Baseline; Stufe 3.1 reicht bis 1280×720, 4.0 bis 1920×1080
  const stufen = breite * hoehe <= 921600 ? ['1f', '28', '32'] : ['28', '32'];
  for (const stufe of stufen) {
    for (const profil of ['6400', '4d00', '42e0', '4200']) {
      const e = { codec: 'avc1.' + profil + stufe, width: breite, height: hoehe, bitrate, framerate: FPS, avc: { format: 'avc' } };
      try {
        if ((await VideoEncoder.isConfigSupported(e)).supported) return e;
      } catch {}
    }
  }
  return null;
}

function zeichner(g, video, inhalt, breite, hoehe) {
  const a = video.vh / video.vw;
  const v = { S: breite, X: 0, Y: 0 };
  const k = einheit(v, a, 0);
  return (quelle, marken) => {
    g.drawImage(quelle, 0, 0, breite, hoehe);
    for (const bild of marken) inhaltZeichnen(g, inhalt, bild, v, k, { x: 0, y: 0, w: 1, h: a });
  };
}

// Bildgenau: jedes Ausgabebild wird angesprungen, gezeichnet und kodiert
async function mitKodierer(einstellung, o) {
  const { video, inhalt, q, plan, signal, fortschritt } = o;
  const { width: breite, height: hoehe } = einstellung;
  const c = el('canvas');
  c.width = breite;
  c.height = hoehe;
  const male = zeichner(c.getContext('2d', { alpha: false }), video, inhalt, breite, hoehe);
  const proben = [];
  let avcC = null, fehler = null;
  const kodierer = new VideoEncoder({
    output: (stueck, meta) => {
      const d = meta?.decoderConfig?.description;
      if (d) avcC = new Uint8Array(ArrayBuffer.isView(d) ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d.slice(0));
      const daten = new Uint8Array(stueck.byteLength);
      stueck.copyTo(daten);
      proben.push({ daten, schluessel: stueck.type === 'key', pts: Math.round(stueck.timestamp * FPS / 1e6) });
    },
    error: e => { fehler = e; },
  });
  try {
    kodierer.configure(einstellung);
    let geholt = -1;
    for (let n = 0; n < plan.length; n++) {
      if (signal.aborted) throw abbruch();
      if (fehler) throw fehler;
      const p = plan[n];
      if (p.bild !== geholt) {
        await springe(q, sprungZeit(video.zeiten, p.bild, q.duration));
        geholt = p.bild;
      }
      male(q, p.marken);
      const bild = new VideoFrame(c, { timestamp: Math.round(n * 1e6 / FPS), duration: Math.round(1e6 / FPS) });
      kodierer.encode(bild, { keyFrame: n % (FPS * 2) === 0 });
      bild.close();
      // Rückstau begrenzen
      while (kodierer.encodeQueueSize > 4 && !fehler && !signal.aborted) await new Promise(r => setTimeout(r, 10));
      if (n % 5 === 0) {
        fortschritt(n / plan.length);
        await new Promise(r => setTimeout(r));
      }
    }
    await kodierer.flush();
    if (fehler) throw fehler;
    const teile = mp4Bauen({ breite, hoehe, fps: FPS, avcC, proben });
    return { blob: new Blob(teile, { type: 'video/mp4' }), endung: 'mp4' };
  } finally {
    if (kodierer.state !== 'closed') kodierer.close();
  }
}

// Rückfall ohne H.264-Kodierer: in Echtzeit mitschneiden
async function mitRecorder(o) {
  const { video, inhalt, q, von, bis, tempo, signal, fortschritt } = o;
  const typ = ['video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find(t => self.MediaRecorder?.isTypeSupported(t));
  if (!typ) throw new Error('Dieses Gerät kann keine Videos erstellen.');
  const { breite, hoehe } = exportGroesse(video.vw, video.vh, 1280);
  const c = el('canvas');
  c.width = breite;
  c.height = hoehe;
  const male = zeichner(c.getContext('2d', { alpha: false }), video, inhalt, breite, hoehe);
  const zeiten = video.zeiten;
  const keys = haltestellen(inhalt, zeiten.length);
  const marken = t => beimAbspielen(keys, zeiten, t, tempo).map(x => x.k);
  const warte = ms => new Promise(r => setTimeout(r, ms));
  await springe(q, sprungZeit(zeiten, von, q.duration));
  male(q, marken(zeiten[von]));
  const strom = c.captureStream(FPS);
  const rec = new MediaRecorder(strom, { mimeType: typ, videoBitsPerSecond: 6e6 });
  const teile = [];
  rec.ondataavailable = e => e.data.size && teile.push(e.data);
  const fertig = new Promise(r => { rec.onstop = r; });
  try {
    rec.start(1000);
    let naechster = von - 1;
    const standbild = async k => {
      q.pause();
      await springe(q, sprungZeit(zeiten, k, q.duration));
      for (let i = 0; i < 20 * HALT && !signal.aborted; i++) {
        male(q, marken(zeiten[k]));
        await warte(50);
      }
      naechster = k;
    };
    q.playbackRate = tempo;
    for (;;) {
      if (signal.aborted) throw abbruch();
      const n = bildBeiZeit(zeiten, q.currentTime);
      const k = halt(keys, naechster, Math.min(n, bis));
      if (k != null && k <= bis) {
        await standbild(k);
        if (k >= bis) break;
      }
      if (q.ended || n > bis) break;
      if (q.paused) await q.play();
      male(q, marken(q.currentTime));
      fortschritt(Math.max(0, n - von) / (bis - von + 1));
      await warte(1000 / FPS);
    }
    q.pause();
    rec.stop();
    await fertig;
    const art = typ.split(';')[0];
    return { blob: new Blob(teile, { type: art }), endung: art.endsWith('mp4') ? 'mp4' : 'webm' };
  } finally {
    if (rec.state !== 'inactive') rec.stop();
    strom.getTracks().forEach(t => t.stop());
  }
}

export async function erstelleVideo({ video, inhalt, url, von, bis, tempo, signal, fortschritt, name }) {
  const q = $('#qx');
  let sperre;
  const wach = async () => {
    try { sperre = await navigator.wakeLock?.request('screen'); } catch {}
  };
  const sichtbar = () => { if (document.visibilityState === 'visible') wach(); };
  document.addEventListener('visibilitychange', sichtbar);
  try {
    wach();
    await oeffne(q, url);
    const groesse = exportGroesse(video.vw, video.vh);
    const einstellung = await kodiererEinstellung(groesse.breite, groesse.hoehe);
    const keys = haltestellen(inhalt, video.zeiten.length);
    const plan = exportPlan({ zeiten: video.zeiten, keys, von, bis, tempo, fps: FPS });
    const o = { video, inhalt, q, plan, von, bis, tempo, signal, fortschritt };
    const { blob, endung } = einstellung ? await mitKodierer(einstellung, o) : await mitRecorder(o);
    if (signal.aborted) throw abbruch();
    return new File([blob], dateiname(name, endung), { type: blob.type });
  } finally {
    document.removeEventListener('visibilitychange', sichtbar);
    sperre?.release().catch(() => {});
    schliesse(q);
  }
}

// --- Blatt: Bereich, Tempo, erstellen ---
export function videoSpeichern({ zeige, stelle }) {
  const video = Z.video, inhalt = Z.inhalt, url = Z.url;
  const N = video.zeiten.length - 1;
  let von = 0, bis = N, tempo = inhalt.tempo || 1;
  blatt('Video speichern', d => {
    const bereich = el('p');
    const doppelt = el('div', 'dual');
    const griff = (name, wert) => {
      const i = el('input');
      i.type = 'range';
      i.min = 0;
      i.max = N;
      i.value = wert;
      i.setAttribute('aria-label', name);
      doppelt.append(i);
      return i;
    };
    const anfang = griff('Anfang', 0), ende = griff('Ende', N);
    const tempi = el('div', 'chips');
    const laenge = el('p');
    const stand = () => {
      bereich.textContent = `Bereich: ${sekundenText(video.zeiten[von])} bis ${sekundenText(video.zeiten[bis])}`;
      const n = exportPlan({ zeiten: video.zeiten, keys: haltestellen(inhalt, N + 1), von, bis, tempo, fps: FPS }).length;
      laenge.textContent = `Länge des neuen Videos: etwa ${sekundenText(n / FPS)}` + (n / FPS > 120 ? ' (das Erstellen dauert lange)' : '');
    };
    // Die beiden Griffe dürfen sich nicht überholen; das Bild dahinter zeigt die Stelle
    anfang.oninput = () => { von = Math.min(+anfang.value, bis); anfang.value = von; zeige(von); stand(); };
    ende.oninput = () => { bis = Math.max(+ende.value, von); ende.value = bis; zeige(bis); stand(); };
    for (const [w, t] of [[1, '1×'], [0.5, '½×'], [0.25, '¼×']]) {
      const b = knopf(w === tempo ? 'on' : '', t, () => {
        tempo = w;
        for (const x of tempi.children) x.classList.toggle('on', x === b);
        stand();
      });
      tempi.append(b);
    }
    d.append(bereich, doppelt, tempi, laenge,
      el('p', '', 'Striche und Kommentare sind fest im neuen Video, ohne Ton und ohne Zoom. In der App bleiben sie automatisch gespeichert und änderbar.'));
    reihe(d, knopf('cta', 'Abbrechen', schliesseBlatt), knopf('cta r', 'Video erstellen', () => {
      schliesseBlatt();
      laufen({ video, inhalt, url, von, bis, tempo, name: [Z.spieler.name, video.schlag, datumText(video.datum), 'Video'] });
    }));
    stand();
  }, { klar: true, zu: () => zeige(stelle) });
}

function laufen(auftrag) {
  const steuerung = new AbortController();
  let fertig = false, balken, text;
  blatt('Video wird erstellt', d => {
    balken = el('progress');
    balken.max = 1;
    balken.value = 0;
    text = el('p', '', '0 %');
    text.setAttribute('role', 'status');
    d.append(balken, text, el('p', '', 'Lass die App dabei geöffnet.'));
    reihe(d, knopf('cta', 'Abbrechen', schliesseBlatt));
  }, { fest: true, zu: () => { if (!fertig) { steuerung.abort(); toast('Abgebrochen.'); } } });

  erstelleVideo({
    ...auftrag,
    signal: steuerung.signal,
    fortschritt: p => {
      balken.value = p;
      text.textContent = Math.round(p * 100) + ' %';
    },
  }).then(datei => {
    if (steuerung.signal.aborted) return;
    fertig = true;
    schliesseBlatt();
    ergebnis('Dein Video', [datei]);
  }).catch(e => {
    if (e.name === 'AbortError' || steuerung.signal.aborted) return;
    console.error(e);
    fertig = true;
    schliesseBlatt();
    toast('Das Video konnte nicht erstellt werden. Versuche einen kürzeren Bereich.');
  });
}
