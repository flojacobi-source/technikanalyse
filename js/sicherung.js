// Sicherung: Spieler auswählen, alles in eine Datei schreiben und wieder einlesen.
import { $, el, svg, knopf, toast, blatt, schliesseBlatt, reihe, herunterladen } from './ui.js';
import { Z, jetztSichern, speicherMeldung } from './zustand.js';
import * as DB from './speicher.js';
import { dateiname, datumText } from './logik.js';
import { packe, lies, erinnern, groesseText, KeineSicherung, Unvollstaendig } from './sicherungsdatei.js';

const MERKER = 'technikanalyse-gesichert';
const STUECK = 8 * 1024 * 1024;
const anzahl = n => n + (n === 1 ? ' Video' : ' Videos');
const abbruch = () => new DOMException('Abgebrochen', 'AbortError');

function gesichert() {
  try {
    return JSON.parse(localStorage.getItem(MERKER)) || {};
  } catch {
    return {};
  }
}
function merke(ids, zeit) {
  try {
    localStorage.setItem(MERKER, JSON.stringify({ ...gesichert(), ...Object.fromEntries(ids.map(i => [i, zeit])) }));
  } catch {}
}

// Nicht zugeordnete Videos sind meist nur kurz da: erst erinnern, wenn das älteste 30 Tage liegt
export const faellig = (spieler, videos) => erinnern(spieler, videos, {
  [DB.EINGANG]: Math.min(...videos.filter(v => v.spieler === DB.EINGANG).map(v => v.angelegt)),
  ...gesichert(),
}, Date.now());

export async function oeffnen() {
  let spieler, videos, groessen;
  try {
    [spieler, videos, groessen] = await Promise.all([DB.alleSpieler(), DB.alleVideos(), DB.dateiGroessen()]);
  } catch (e) {
    return toast(speicherMeldung(e));
  }
  if (Z.sicht !== 'liste') return;
  const zeilen = spieler.map(s => {
    const meine = videos.filter(v => v.spieler === s.id);
    return { s, meine, groesse: meine.reduce((n, v) => n + (groessen.get(v.id) || 0), 0), an: true };
  }).filter(z => z.s.id !== DB.EINGANG || z.meine.length);
  blatt('Sicherung', d => {
    const einlesen = knopf('cta', 'Sicherung einlesen', () => $('#sicherungsdatei').click());
    const zu = knopf('cta', 'Schließen', schliesseBlatt);
    if (!zeilen.length) {
      d.append(el('p', '', 'Noch nichts zu sichern. Hast Du schon eine Sicherung, kannst Du sie hier einlesen.'));
      einlesen.classList.add('r');
      reihe(d, zu, einlesen);
      return;
    }
    const los = knopf('cta r ganz', '', () => erstelle(zeilen.filter(z => z.an), zeilen.every(z => z.an)));
    const stand = () => {
      const an = zeilen.filter(z => z.an);
      los.disabled = !an.length;
      los.textContent = an.length ? 'Sicherung erstellen · ' + groesseText(an.reduce((n, z) => n + z.groesse, 0)) : 'Wähle mindestens einen Spieler';
    };
    for (const z of zeilen) {
      const b = knopf('wahl', undefined, () => {
        z.an = !z.an;
        b.setAttribute('aria-checked', z.an);
        stand();
      });
      b.setAttribute('role', 'checkbox');
      b.setAttribute('aria-checked', 'true');
      const haken = el('i');
      haken.append(svg('M5 13l4 4L19 7'));
      b.append(haken, el('span', '', z.s.name || 'Ohne Namen'), el('small', '', `${anzahl(z.meine.length)} · ${groesseText(z.groesse)}`));
      d.append(b);
    }
    const g = gesichert();
    const wann = zeilen.map(z => g[z.s.id]).filter(Boolean);
    const nie = zeilen.filter(z => z.meine.length && !g[z.s.id]).map(z => z.s.name || 'Ohne Namen');
    d.append(el('p', '', 'Zuletzt gesichert: ' + (wann.length ? datumText(Math.max(...wann)) + (nie.length ? ' · noch nie: ' + nie.join(', ') : '') : 'noch nie')));
    stand();
    reihe(d, los, zu, einlesen);
  });
}

// Fortschrittsblatt. tun(signal, zeige) läuft, bis es fertig ist oder abgebrochen wird.
async function mitFortschritt(titel, tun) {
  const steuerung = new AbortController();
  let fertig = false, balken, text, sperre;
  blatt(titel, d => {
    balken = el('progress');
    balken.max = 1;
    balken.value = 0;
    text = el('p', '', 'Einen Moment …');
    text.setAttribute('role', 'status');
    d.append(balken, text, el('p', '', 'Lass die App dabei geöffnet.'));
    reihe(d, knopf('cta', 'Abbrechen', schliesseBlatt));
  }, { fest: true, zu: () => { if (!fertig) steuerung.abort(); } });
  const wach = async () => {
    if (document.visibilityState === 'visible') sperre = await navigator.wakeLock?.request('screen').catch(() => null);
  };
  document.addEventListener('visibilitychange', wach);
  wach();
  try {
    return await tun(steuerung.signal, (anteil, t) => {
      balken.value = anteil;
      if (text.textContent !== t) text.textContent = t;
    });
  } finally {
    document.removeEventListener('visibilitychange', wach);
    sperre?.release().catch(() => {});
    fertig = true;
    if (!steuerung.signal.aborted) schliesseBlatt();
  }
}

async function erstelle(zeilen, alle) {
  const jetzt = Date.now();
  const name = dateiname(['Technikanalyse', 'Sicherung', ...(alle ? [] : [zeilen.map(z => z.s.name).filter(Boolean).join('-').slice(0, 60)]), datumText(jetzt)], 'technik');
  // Kann Chrome direkt in eine Datei schreiben, sind Fortschritt und Ende echt. Sonst normaler Download.
  let ziel = null;
  if (self.showSaveFilePicker) {
    try {
      ziel = await showSaveFilePicker({ suggestedName: name });
    } catch (e) {
      if (e.name === 'AbortError') return;
      ziel = null;
    }
  }
  // Nach einem Abbruch nur eine neu angelegte, leere Datei wegräumen, nie eine ältere Sicherung
  const neueDatei = ziel ? await ziel.getFile().then(f => f.size === 0, () => false) : false;
  let ausgabe = null, groesse = 0;
  try {
    await mitFortschritt('Sicherung wird erstellt', async (signal, zeige) => {
      await jetztSichern();
      const eintraege = [], spieler = [];
      for (const z of zeilen) {
        const s = await DB.holeSpieler(z.s.id);
        if (!s) continue;
        spieler.push(s);
        for (const video of await DB.videosVon(s.id)) {
          const [blob, inhalt] = await Promise.all([DB.holeDatei(video.id), DB.holeInhalt(video.id)]);
          if (!blob) throw new Error('Video fehlt');
          eintraege.push({ video, inhalt, blob });
        }
      }
      const p = packe({ spieler, eintraege, erstellt: jetzt });
      groesse = p.groesse;
      if (signal.aborted) throw abbruch();
      if (!ziel) {
        herunterladen(new File(p.teile, name, { type: 'application/octet-stream' }));
        return;
      }
      ausgabe = await ziel.createWritable();
      let geschrieben = 0;
      for (const [i, teil] of p.teile.entries()) {
        for (let von = 0; von < teil.size; von += STUECK) {
          if (signal.aborted) throw abbruch();
          const stueck = teil.slice(von, von + STUECK);
          await ausgabe.write(stueck);
          geschrieben += stueck.size;
          // Teil 0 ist die Übersicht, danach je Video Vorschaubild und Datei
          zeige(geschrieben / groesse, eintraege.length ? `Video ${Math.max(1, Math.ceil(i / 2))} von ${eintraege.length}` : '');
        }
      }
      if (signal.aborted) throw abbruch();
      await ausgabe.close();
      ausgabe = null;
      if ((await ziel.getFile()).size !== groesse) throw new Error('Datei unvollständig');
    });
  } catch (e) {
    await ausgabe?.abort().catch(() => {});
    if (neueDatei) await ziel.remove?.().catch(() => {});
    if (e.name === 'AbortError') return toast('Abgebrochen.');
    console.error(e);
    return toast(e.name === 'QuotaExceededError'
      ? 'Zu wenig freier Speicher. Schaffe Platz oder sichere weniger Spieler auf einmal.'
      : 'Die Sicherung konnte nicht erstellt werden. Prüfe den freien Speicher oder sichere weniger Spieler auf einmal.');
  }
  merke(zeilen.map(z => z.s.id), jetzt);
  Z.listeNeu();
  blatt(ziel ? 'Sicherung ist fertig' : 'Sicherung wird heruntergeladen', d => {
    const p = el('p');
    p.append(el('b', '', ziel?.name || name), el('br'), groesseText(groesse) + (ziel ? '' : ', Ziel: Downloads'));
    d.append(p);
    if (!ziel) d.append(el('p', '', 'Lass die App geöffnet, bis Chrome den Download als fertig meldet.'));
    d.append(el('p', '', 'Kopiere sie auf den PC oder in Deine Cloud. Nur dann hilft sie auch, wenn das Handy kaputtgeht.'));
    reihe(d, knopf('cta r', 'Verstanden', schliesseBlatt));
  });
}

// --- Einlesen ---
$('#sicherungsdatei').onchange = async e => {
  const datei = e.target.files[0];
  e.target.value = '';
  if (!datei) return;
  let inhalt, neu, neueSpieler;
  try {
    inhalt = await lies(datei);
    const [spieler, videos] = await Promise.all([DB.alleSpieler(), DB.alleVideos()]);
    const da = new Set(videos.map(v => v.id)), bekannt = new Set(spieler.map(s => s.id));
    neu = inhalt.videos.filter(v => !da.has(v.video.id));
    neueSpieler = inhalt.spieler.filter(s => !bekannt.has(s.id));
  } catch (f) {
    if (f instanceof Unvollstaendig) return toast('Diese Sicherung ist unvollständig. Kopiere oder lade die Datei noch einmal.');
    if (f instanceof KeineSicherung) return toast('Das ist keine Sicherung der Technikanalyse. Die Datei endet auf „.technik“.');
    console.error(f);
    return toast('Die Datei lässt sich nicht lesen.');
  }
  const schonDa = inhalt.videos.length - neu.length;
  blatt('Sicherung vom ' + datumText(inhalt.erstellt), d => {
    const p = el('p');
    p.append(el('b', '', `${inhalt.spieler.length} Spieler, ${anzahl(inhalt.videos.length)}`));
    d.append(p);
    if (!neu.length && !neueSpieler.length) {
      d.append(el('p', '', 'Alles daraus ist schon da. Es gibt nichts einzulesen.'));
      reihe(d, knopf('cta r', 'Verstanden', schliesseBlatt));
      return;
    }
    const saetze = [];
    if (neu.length) saetze.push(`${anzahl(neu.length)} ${neu.length === 1 ? 'fehlt hier und kommt' : 'fehlen hier und kommen'} dazu.`);
    if (schonDa) saetze.push(schonDa === 1 ? '1 ist schon da und bleibt, wie es ist.' : `${schonDa} sind schon da und bleiben, wie sie sind.`);
    if (!neu.length) saetze.push(`Neu: ${neueSpieler.map(s => s.name || 'Ohne Namen').join(', ')}`);
    d.append(el('p', '', saetze.join(' ')));
    reihe(d, knopf('cta', 'Abbrechen', schliesseBlatt), knopf('cta r', neu.length ? anzahl(neu.length) + ' einlesen' : 'Einlesen',
      () => einlesen(inhalt, neu, neueSpieler)));
  });
};

async function einlesen(inhalt, neu, neueSpieler) {
  let gut = 0, fehler = null;
  navigator.storage?.persist?.().catch(() => {});
  try {
    await mitFortschritt('Sicherung wird eingelesen', async (signal, zeige) => {
      const spieler = new Map(inhalt.spieler.map(s => [s.id, s]));
      for (const [i, v] of neu.entries()) {
        if (signal.aborted) throw abbruch();
        zeige(i / neu.length, `Video ${i + 1} von ${neu.length}`);
        await DB.ergaenze(spieler.get(v.video.spieler), v);
        gut++;
      }
      for (const s of neueSpieler) await DB.ergaenze(s);
      // Neu angelegte Spieler sind mit dieser Datei schon gesichert
      merke(neueSpieler.map(s => s.id), inhalt.erstellt);
    });
  } catch (e) {
    fehler = e;
  }
  Z.listeNeu();
  const bisher = gut ? ` ${anzahl(gut)} ${gut === 1 ? 'ist' : 'sind'} schon übernommen.` : '';
  if (!fehler) toast(gut ? `${anzahl(gut)} hinzugefügt.` : 'Sicherung eingelesen.');
  else if (fehler.name === 'AbortError') toast('Abgebrochen.' + bisher);
  else {
    console.error(fehler);
    toast((fehler.name === 'QuotaExceededError' ? speicherMeldung(fehler) : 'Das Einlesen hat nicht geklappt.') + bisher);
  }
}
