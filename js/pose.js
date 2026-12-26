// Körperhaltung mit MediaPipe. Wird erst beim ersten Einschalten geladen.
const BASIS = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0';
const MODELL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task';

let laden, versuch = 0;
const speicher = new Map(); // "video:bild" -> Punkte oder null

export const gemerkt = (video, bild) => speicher.get(video + ':' + bild);

export function lade() {
  laden ??= (async () => {
    // Ein fehlgeschlagener Import wird vom Browser gemerkt, darum beim neuen Versuch eine andere Adresse
    const { FilesetResolver, PoseLandmarker } = await import(BASIS + '/vision_bundle.mjs' + (versuch ? '?v=' + versuch : ''));
    const dateien = await FilesetResolver.forVisionTasks(BASIS + '/wasm');
    const mit = delegate => PoseLandmarker.createFromOptions(dateien, {
      baseOptions: { modelAssetPath: MODELL, delegate },
      runningMode: 'IMAGE',
      numPoses: 1,
    });
    try {
      return await mit('GPU');
    } catch {
      return await mit('CPU');
    }
  })().catch(e => {
    laden = null;
    versuch++;
    throw e;
  });
  return laden;
}

export async function erkenne(video, bild, quelle) {
  const key = video + ':' + bild;
  if (speicher.has(key)) return speicher.get(key);
  const modell = await lade();
  const marken = modell.detect(quelle).landmarks?.[0] || null;
  if (speicher.size > 3000) speicher.clear();
  speicher.set(key, marken);
  return marken;
}

export const ladeFehler = () => navigator.onLine
  ? 'Die Pose-Erkennung konnte nicht geladen werden. Bitte versuche es noch einmal.'
  : 'Du bist offline. Beim ersten Mal braucht die Pose-Erkennung Internet.';
