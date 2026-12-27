// Alles bleibt auf dem Gerät (IndexedDB).
// spieler: {id, name, angelegt, vergleiche: {Schlag: Einstellungen}}
// videos:  {id, spieler, schlag, datum, angelegt, vw, vh, zeiten, bild}
// dateien: {id, blob}
// inhalt:  {id, striche, texte, zoom, tempo, reihe, ausschnitt}

let dbVersprechen;

function db() {
  dbVersprechen ??= new Promise((ok, fehler) => {
    const r = indexedDB.open('technikanalyse', 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore('spieler', { keyPath: 'id' });
      d.createObjectStore('videos', { keyPath: 'id' }).createIndex('spieler', 'spieler');
      d.createObjectStore('dateien', { keyPath: 'id' });
      d.createObjectStore('inhalt', { keyPath: 'id' });
    };
    r.onsuccess = () => {
      r.result.onversionchange = () => { r.result.close(); dbVersprechen = null; };
      ok(r.result);
    };
    r.onerror = () => { dbVersprechen = null; fehler(r.error); };
  });
  return dbVersprechen;
}

// Führt fn in einer Transaktion aus; erfüllt erst, wenn alles geschrieben ist.
async function tx(namen, modus, fn) {
  const d = await db();
  return new Promise((ok, fehler) => {
    const t = d.transaction(namen, modus);
    let ergebnis;
    t.oncomplete = () => ok(ergebnis?.result);
    t.onabort = () => fehler(t.error || new DOMException('Abgebrochen', 'AbortError'));
    try {
      ergebnis = fn(n => t.objectStore(n));
    } catch (e) {
      try { t.abort(); } catch {}
      fehler(e);
    }
  });
}

export const neueId = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);

export const alleSpieler = async () =>
  (await tx(['spieler'], 'readonly', s => s('spieler').getAll())).sort((a, b) => a.angelegt - b.angelegt);
export const holeSpieler = id => tx(['spieler'], 'readonly', s => s('spieler').get(id));
export const sichereSpieler = sp => tx(['spieler'], 'readwrite', s => s('spieler').put(sp));

// Fester Ordner für Aufnahmen ohne Spieler. Er ist ein Spieler wie jeder andere, damit Sicherung und Vergleich mitlaufen.
export const EINGANG = 'eingang';
export const holeEingang = async () => {
  const da = await holeSpieler(EINGANG);
  if (da) return da;
  const neu = { id: EINGANG, name: 'Nicht zugeordnet', angelegt: 0 };
  await sichereSpieler(neu);
  return neu;
};

export const alleVideos = async () =>
  (await tx(['videos'], 'readonly', s => s('videos').getAll())).sort((a, b) => a.datum - b.datum || a.angelegt - b.angelegt);
export const videosVon = async id => (await alleVideos()).filter(v => v.spieler === id);
export const holeVideo = id => tx(['videos'], 'readonly', s => s('videos').get(id));
export const sichereVideo = v => tx(['videos'], 'readwrite', s => s('videos').put(v));
export const holeDatei = async id => (await tx(['dateien'], 'readonly', s => s('dateien').get(id)))?.blob;

// Eintrag und Datei in einer Transaktion: nie halb gespeichert
export const neuesVideo = (video, blob) => tx(['videos', 'dateien'], 'readwrite', s => {
  s('videos').put(video);
  s('dateien').put({ id: video.id, blob });
});

// Dateigrößen in Bytes je Video (die Blobs sind nur Verweise)
export const dateiGroessen = async () =>
  new Map((await tx(['dateien'], 'readonly', s => s('dateien').getAll())).map(d => [d.id, d.blob.size]));

// Aus einer Sicherung ergänzen: Vorhandenes bleibt immer unverändert
export const ergaenze = (spieler, neu) => tx(['spieler', 'videos', 'dateien', 'inhalt'], 'readwrite', s => {
  s('spieler').count(spieler.id).onsuccess = e => { if (!e.target.result) s('spieler').put(spieler); };
  if (!neu) return;
  s('videos').count(neu.video.id).onsuccess = e => {
    if (e.target.result) return;
    s('videos').put(neu.video);
    s('dateien').put({ id: neu.video.id, blob: neu.blob });
    s('inhalt').put(neu.inhalt);
  };
});

export const holeInhalt = async id => ({
  id, striche: {}, texte: {}, zoom: { s: 1, x: 0, y: 0 }, tempo: 1,
  reihe: [null, null, null, null, null], ausschnitt: { s: 1, x: 0, y: 0 },
  ...(await tx(['inhalt'], 'readonly', s => s('inhalt').get(id))),
});
// Nur speichern, solange das Video noch existiert
export const sichereInhalt = inhalt => tx(['videos', 'inhalt'], 'readwrite', s => {
  s('videos').count(inhalt.id).onsuccess = e => { if (e.target.result) s('inhalt').put(inhalt); };
});

function entferne(s, id) {
  s('videos').delete(id);
  s('dateien').delete(id);
  s('inhalt').delete(id);
}

export const loescheVideo = async id => {
  await tx(['videos', 'dateien', 'inhalt'], 'readwrite', s => entferne(s, id));
  filmeAufraeumen();
};

export const loescheSpieler = async id => {
  await tx(['spieler', 'videos', 'dateien', 'inhalt'], 'readwrite', s => {
    s('videos').index('spieler').getAllKeys(id).onsuccess = e => {
      for (const v of e.target.result) entferne(s, v);
    };
    s('spieler').delete(id);
  });
  filmeAufraeumen();
};

// --- Aus der Galerie geteilte Videos: der Service Worker legt sie hier ab, die App holt sie sich ---
async function geteiltTx(modus, fn) {
  const d = await new Promise((ok, fehler) => {
    const r = indexedDB.open('technikanalyse-geteilt', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('dateien', { autoIncrement: true });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fehler(r.error);
  });
  try {
    return await new Promise((ok, fehler) => {
      const t = d.transaction('dateien', modus);
      const r = fn(t.objectStore('dateien'));
      t.oncomplete = () => ok(r.result);
      t.onabort = () => fehler(t.error);
    });
  } finally {
    d.close();
  }
}
export const geteilteNummern = () => geteiltTx('readonly', s => s.getAllKeys());
export const holeGeteilt = nr => geteiltTx('readonly', s => s.get(nr));
export const geteiltWeg = nr => geteiltTx('readwrite', s => s.delete(nr));

// --- Vorschaubilder des Filmstreifens: eigene Datenbank, jederzeit neu erzeugbar ---
let filmVersprechen;

async function filmTx(modus, fn) {
  filmVersprechen ??= new Promise((ok, fehler) => {
    const r = indexedDB.open('technikanalyse-film', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('film');
    r.onsuccess = () => {
      r.result.onversionchange = () => { r.result.close(); filmVersprechen = null; };
      ok(r.result);
    };
    r.onerror = () => { filmVersprechen = null; fehler(r.error); };
  });
  const d = await filmVersprechen;
  return new Promise((ok, fehler) => {
    const t = d.transaction('film', modus);
    const r = fn(t.objectStore('film'));
    t.oncomplete = () => ok(r.result);
    t.onabort = () => fehler(t.error);
  });
}

const FILM_FORM = ':3'; // erhöhen, wenn sich der Aufbau der Vorschaubilder ändert
export const holeFilm = id => filmTx('readonly', s => s.get(id + FILM_FORM));
// Nur merken, solange das Video noch existiert
export const sichereFilm = async (id, blob) => {
  if (await holeVideo(id)) await filmTx('readwrite', s => s.put(blob, id + FILM_FORM));
  filmeAufraeumen();
};

async function filmeAufraeumen() {
  try {
    const da = new Set((await alleVideos()).map(v => v.id + FILM_FORM));
    for (const id of await filmTx('readonly', s => s.getAllKeys())) {
      if (!da.has(id)) await filmTx('readwrite', s => s.delete(id));
    }
  } catch {}
}
