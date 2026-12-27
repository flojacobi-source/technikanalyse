// Start, Navigation (mit Zurück-Taste), Aufbau für Hoch- und Querformat.
import { $, $$, el, svg, toast, blattOffen, schliesseBlatt } from './ui.js';
import { Z, jetztSichern } from './zustand.js';
import * as DB from './speicher.js';
import * as VideoAnsicht from './video-ansicht.js';
import * as Reihe from './reihe.js';
import * as Vergleich from './vergleich.js';
import * as Listen from './listen.js';
import * as Sicherung from './sicherung.js';
import { videoSpeichern } from './export.js';
import { starteLeiste } from './leiste.js';
import { datumText } from './logik.js';

const ANSICHTEN = { video: VideoAnsicht, reihe: Reihe, vergleich: Vergleich };
const IM_VIDEO = Object.keys(ANSICHTEN);
let lauf = 0;
let ignoriere = false;

for (const b of $$('[data-i]')) b.prepend(svg(b.dataset.i));

const aktiv = () => ANSICHTEN[Z.sicht];

// --- Kopfzeile, Sichtbarkeit ---
// Text im Hochformat, Symbol im Querformat (per CSS)
function beschrifte(b, text, pfad) {
  b.replaceChildren(svg(pfad), el('span', '', text));
  b.setAttribute('aria-label', text);
}

function kopf() {
  const s = Z.sicht;
  const name = Z.spieler?.name || 'Ohne Namen';
  let titel = name, unter = '';
  if (s === 'liste') titel = 'Spieler';
  else if (s === 'spieler') unter = Z.anzahlVideos + (Z.anzahlVideos === 1 ? ' Video' : ' Videos');
  else if (s === 'vergleich') unter = 'Vergleich';
  else if (Z.video) unter = (Z.video.schlag || 'Schlag eintragen') + ' · ' + datumText(Z.video.datum);
  $('#ttl').textContent = titel;
  $('#sub').textContent = unter;
  // Im Video: Titel antippen, um den Schlag einzutragen
  $('#titel').disabled = s !== 'video';
  beschrifte($('#open'), s === 'spieler' ? 'Zurück' : 'Öffnen', 'M3 6h6l2 2h10v11H3z');
  $('#open').style.visibility = s === 'liste' ? 'hidden' : '';
  $('#save').style.visibility = s === 'spieler' ? 'hidden' : '';
  beschrifte($('#save'), s === 'liste' ? 'Sichern' : 'Speichern', 'M12 3v12M7 10l5 5 5-5M4 20h16');
  // Punkt: seit über 30 Tagen nicht alles gesichert
  const punkt = s === 'liste' && !!Z.sicherungFaellig;
  $('#save').classList.toggle('punkt', punkt);
  if (punkt) $('#save').setAttribute('aria-label', 'Sichern, Sicherung ist fällig');
}
Z.kopf = kopf;
Z.pause = () => aktiv()?.pause?.();

function rahmen() {
  const s = Z.sicht;
  const buehne = s === 'video' || s === 'vergleich';
  $('#phone').classList.toggle('imvideo', IM_VIDEO.includes(s));
  $('#stage').hidden = $('#tl').hidden = !buehne;
  $('#v-reihe').hidden = s !== 'reihe';
  $('#v-ordner').hidden = s !== 'liste' && s !== 'spieler';
  const nav = $('nav');
  nav.hidden = !(IM_VIDEO.includes(s) || (s === 'spieler' && Z.video?.spieler === Z.spieler?.id));
  nav.classList.toggle('seite', !buehne);
  for (const b of $$('nav button')) {
    const an = b.dataset.view === s;
    b.classList.toggle('on', an);
    if (an) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  if (s !== 'video') $('#left').hidden = $('#right').hidden = $('#fly').hidden = true;
  if (s !== 'vergleich') $('#cmpTop').hidden = $('#cmpTools').hidden = $('#cmpRight').hidden = $('#mix').hidden = $('#adjBox').hidden = true;
  kopf();
}

// --- Aufbau Hoch-/Querformat (wie im Entwurf) ---
function aufbau(erzwingen) {
  const quer = innerWidth > innerHeight;
  const gewechselt = quer !== Z.quer;
  if (gewechselt || erzwingen) {
    Z.quer = quer;
    $('#phone').classList.toggle('land', quer);
  }
  if (gewechselt && Z.sicht === 'reihe') Reihe.neu();
  else aktiv()?.zeichne();
}
Z.listeNeu = () => { if (Z.sicht === 'liste') Listen.zeigeListe(); };
Z.zeichne = () => aktiv()?.zeichne();
// Das geöffnete Video wurde gelöscht
Z.videoWeg = id => {
  if (Z.video?.id !== id) return;
  schliesseVideo();
  rahmen();
};

// --- Geöffnetes Video ---
function schliesseVideo() {
  if (!Z.video) return;
  VideoAnsicht.freigeben();
  Reihe.freigeben();
  URL.revokeObjectURL(Z.url);
  Z.video = Z.inhalt = Z.url = null;
}

async function oeffneVideo(id, nr) {
  if (Z.video?.id === id) {
    const frisch = await DB.holeVideo(id);
    if (!frisch) return false;
    Z.video.schlag = frisch.schlag;
    Z.video.spieler = frisch.spieler;
    Z.spieler = await DB.holeSpieler(frisch.spieler);
    return true;
  }
  await jetztSichern();
  const video = await DB.holeVideo(id);
  if (!video) return false;
  const [blob, inhalt, spieler] = await Promise.all([DB.holeDatei(id), DB.holeInhalt(id), DB.holeSpieler(video.spieler)]);
  if (nr !== lauf || !blob || !spieler) return false;
  schliesseVideo();
  Object.assign(Z, { video, inhalt, spieler, url: URL.createObjectURL(blob) });
  return true;
}

async function zeige(route) {
  const nr = ++lauf;
  schliesseBlatt();
  aktiv()?.verlassen();
  Listen.aufraeumen();
  jetztSichern();
  $('#hint').hidden = true;
  let { v } = route;

  try {
    if (IM_VIDEO.includes(v)) {
      const da = await oeffneVideo(route.id, nr);
      if (nr !== lauf) return;
      if (!da) v = 'liste';
    } else if (v === 'spieler') {
      const spieler = await DB.holeSpieler(route.p);
      if (nr !== lauf) return;
      // Alles zugeordnet: den leeren Ordner nicht mehr zeigen
      const leer = route.p === DB.EINGANG && !(await DB.videosVon(route.p)).length;
      if (nr !== lauf) return;
      if (spieler && !leer) Z.spieler = spieler;
      else v = 'liste';
    }
  } catch (e) {
    console.error(e);
    toast('Der Speicher des Browsers lässt sich nicht öffnen. Im privaten Modus funktioniert die App nicht.');
    v = 'liste';
  }
  if (v !== route.v) history.replaceState({ v: 'liste' }, '');
  // Auf dem Weg zur Liste oder zu einem anderen Spieler das Video freigeben
  if (v === 'liste' || (v === 'spieler' && Z.video && Z.video.spieler !== Z.spieler.id)) schliesseVideo();
  Z.sicht = v;
  rahmen();
  try {
    if (v === 'liste') {
      await Listen.zeigeListe();
      neustart();
    }
    else if (v === 'spieler') await Listen.zeigeSpieler();
    else {
      const bild = v === 'video' ? Z.startBild : null;
      Z.startBild = null;
      await aktiv().betreten(bild);
    }
  } catch (e) {
    console.error(e);
    toast('Das hat nicht geklappt. Bitte lade die App neu.');
  }
}

// --- Navigation: Liste -> Spieler -> Video -> Bildreihe/Vergleich ---
const gehe = route => {
  history.pushState(route, '');
  zeige(route);
};

Z.nav = {
  zuSpieler: p => gehe({ v: 'spieler', p }),
  zuVideo: id => gehe({ v: 'video', id, p: Z.spieler?.id }),
  zurueck: () => history.back(),
  tab(x) {
    const s = Z.sicht;
    if (x === s || !Z.video) return;
    const route = { v: x, id: Z.video.id, p: Z.video.spieler };
    if (s === 'spieler') {
      const video = { ...route, v: 'video' };
      history.pushState(video, '');
      if (x !== 'video') history.pushState(route, '');
      zeige(route);
    } else if (s === 'video') gehe(route);
    else if (x === 'video') history.back();
    else {
      history.replaceState(route, '');
      zeige(route);
    }
  },
  zumBild(n) {
    Z.startBild = n;
    Z.nav.tab('video');
  },
};

addEventListener('popstate', e => {
  if (ignoriere) { ignoriere = false; return; }
  // Zurück-Taste schließt zuerst ein offenes Blatt
  if (blattOffen()) {
    schliesseBlatt();
    ignoriere = true;
    history.forward();
    return;
  }
  zeige(e.state || { v: 'liste' });
});

$('#open').onclick = () => {
  if (Z.sicht === 'reihe' || Z.sicht === 'vergleich') history.go(-2);
  else history.back();
};
$('#titel').onclick = () => {
  if (Z.sicht !== 'video' || !Z.video) return;
  VideoAnsicht.pause();
  Listen.bearbeiten(Z.video);
};
$('#save').onclick = () => {
  if (Z.sicht === 'liste') Sicherung.oeffnen();
  else if (Z.sicht === 'video') {
    VideoAnsicht.pause();
    const stelle = +$('#bar').getAttribute('aria-valuenow') || 0;
    videoSpeichern({ zeige: VideoAnsicht.gehe, stelle });
  } else if (Z.sicht === 'reihe') Reihe.speichereReihe();
  else if (Z.sicht === 'vergleich') Vergleich.speichereFoto();
};
for (const b of $$('nav button')) b.onclick = () => Z.nav.tab(b.dataset.view);

// --- Bühne ---
const c = $('#c');
c.onpointerdown = e => aktiv()?.unten?.(e);
c.onpointermove = e => aktiv()?.bewegen?.(e);
c.onpointerup = c.onpointercancel = e => aktiv()?.oben?.(e);
c.onwheel = e => { e.preventDefault(); aktiv()?.rad?.(e); };
c.oncontextmenu = e => e.preventDefault();
$('#play').onclick = () => aktiv()?.umschalten?.();
$('#speed').onclick = () => VideoAnsicht.tempoWechseln();
starteLeiste(() => aktiv()?.poseSpaeter?.());

addEventListener('resize', () => aufbau());
new ResizeObserver(() => aktiv()?.zeichne()).observe($('#stage'));
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') aktiv()?.pause?.();
});

// --- Ganzer Bildschirm im Querformat (nur Handy) ---
// Beim Drehen erlaubt Chrome das ohne Tippen; klappt es nicht, holt es die nächste Berührung von Bild oder Steuerung nach.
// Bewusst nicht bei anderen Knöpfen: Vollbild verbraucht die Erlaubnis für Teilen, Speichern und Dateiauswahl.
const handy = matchMedia('(pointer: coarse)');
function vollbild() {
  const quer = innerWidth > innerHeight || screen.orientation?.type.startsWith('landscape');
  if (!handy.matches || Math.min(screen.width, screen.height) > 600) return;
  if (quer && !document.fullscreenElement) document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {});
}
screen.orientation?.addEventListener('change', () => {
  if (screen.orientation.type.startsWith('landscape')) vollbild();
  else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
});
for (const s of ['#c', '#bar', '#film', '#play']) $(s).addEventListener('pointerup', vollbild);

// --- Updates: neue Version sofort nutzen, aber nur in der Spielerliste neu starten, nie mitten in der Arbeit ---
let neueVersion = false;
Z.neustart = neustart;
function neustart() {
  if (neueVersion && !Listen.beschaeftigt() && Z.sicht === 'liste' && $('#sheet').hidden && document.visibilityState === 'visible') location.reload();
}
if ('serviceWorker' in navigator) {
  const sw = navigator.serviceWorker;
  // Beim allerersten Öffnen gibt es nichts zu erneuern
  let vorher = !!sw.controller;
  sw.addEventListener('controllerchange', () => { neueVersion = vorher; vorher = true; neustart(); });
  sw.register('sw.js', { updateViaCache: 'none' }).then(r => {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') r.update().catch(() => {});
    });
  }).catch(() => {});
}

aufbau(true);
const start = history.state?.v ? history.state : { v: 'liste' };
const geteilt = new URLSearchParams(location.search).get('geteilt');
if (geteilt !== null) {
  start.v = 'liste';
  history.replaceState(start, '', location.pathname);
} else history.replaceState(start, '');
zeige(start).then(() => {
  if (geteilt === 'fehler') toast('Das geteilte Video konnte nicht übernommen werden. Prüfe den freien Speicher auf dem Handy.', null, null, 8000);
  else Listen.holeGeteilte();
});
