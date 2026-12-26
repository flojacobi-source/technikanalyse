// Umgang mit <video>-Elementen: öffnen, springen, Bildzeiten ermitteln.
import { mp4Zeiten, mp4Datum } from './mp4zeiten.js';
import { bilderAusRate, bildBeiZeit, sprungZeit } from './logik.js';

export class NichtAbspielbar extends Error {}

function warte(el, ereignis, ms, start) {
  return new Promise((ok, fehler) => {
    const fertig = f => {
      clearTimeout(uhr);
      el.removeEventListener(ereignis, gut);
      el.removeEventListener('error', schlecht);
      el.removeEventListener('emptied', schlecht);
      f();
    };
    const gut = () => fertig(ok);
    const schlecht = () => fertig(() => fehler(new NichtAbspielbar()));
    const uhr = setTimeout(schlecht, ms);
    el.addEventListener(ereignis, gut);
    el.addEventListener('error', schlecht);
    start?.();
    if (ereignis !== 'loadedmetadata') el.addEventListener('emptied', schlecht);
  });
}

export async function oeffne(video, url) {
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  await warte(video, 'loadedmetadata', 20000, () => { video.src = url; });
  if (!video.videoWidth || !video.videoHeight) throw new NichtAbspielbar();
  // Manche Aufnahmen (webm) kennen ihre Dauer erst nach einem Sprung ans Ende
  if (!Number.isFinite(video.duration)) {
    await warte(video, 'seeked', 10000, () => { video.currentTime = 1e7; });
  }
  await springe(video, 0);
  if (video.readyState < 2) await warte(video, 'loadeddata', 10000);
}

export function schliesse(video) {
  video.pause();
  video.onended = null;
  if (!video.hasAttribute('src')) return;
  video.removeAttribute('src');
  video.load();
}

export const springe = (video, t) => warte(video, 'seeked', 8000, () => { video.currentTime = t; });

// Bildrate messen, falls die Kopfdaten nicht lesbar sind
async function bildrate(video) {
  if (!video.requestVideoFrameCallback) return 30;
  const zeiten = [];
  let aktiv = true;
  const cb = (_, meta) => {
    zeiten.push(meta.mediaTime);
    if (aktiv && zeiten.length < 40) video.requestVideoFrameCallback(cb);
  };
  await springe(video, 0);
  video.requestVideoFrameCallback(cb);
  video.playbackRate = 0.5;
  try {
    await video.play();
    const ende = Date.now() + 2500;
    while (zeiten.length < 40 && !video.ended && Date.now() < ende) await new Promise(r => setTimeout(r, 50));
  } catch {}
  aktiv = false;
  video.pause();
  video.playbackRate = 1;
  const d = zeiten.slice(1).map((t, i) => t - zeiten[i]).filter(x => x > 0.001).sort((a, b) => a - b);
  if (d.length < 5) return 30;
  const fps = 1 / d[d.length >> 1];
  return fps >= 5 && fps <= 1000 ? Math.round(fps * 100) / 100 : 30;
}

// Prüft die Datei und liefert alles, was gespeichert wird. Wirft NichtAbspielbar.
export async function untersuche(datei, video) {
  const url = URL.createObjectURL(datei);
  try {
    await oeffne(video, url);
    let zeiten = await mp4Zeiten(datei);
    const dauer = video.duration;
    if (zeiten && Number.isFinite(dauer)) zeiten = zeiten.filter(t => t < dauer - 0.0005);
    if (!zeiten?.length) zeiten = bilderAusRate(dauer, await bildrate(video));
    if (!zeiten.length) throw new NichtAbspielbar();

    // Vorschaubild aus dem ersten Viertel
    const n = bildBeiZeit(zeiten, zeiten[zeiten.length - 1] / 4);
    await springe(video, sprungZeit(zeiten, n, dauer));
    const f = Math.min(1, 480 / Math.max(video.videoWidth, video.videoHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(video.videoWidth * f));
    c.height = Math.max(1, Math.round(video.videoHeight * f));
    c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
    const bild = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.8));
    if (!bild) throw new NichtAbspielbar();
    return { zeiten, vw: video.videoWidth, vh: video.videoHeight, bild, datum: (await mp4Datum(datei)) || datei.lastModified || Date.now() };
  } finally {
    schliesse(video);
    URL.revokeObjectURL(url);
  }
}
