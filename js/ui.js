// Kleine Bausteine: Elemente, Symbole, Meldungen, Blätter, Speichern und Teilen.
export const $ = s => document.querySelector(s);
export const $$ = s => [...document.querySelectorAll(s)];

export function el(tag, klasse = '', text) {
  const e = document.createElement(tag);
  if (klasse) e.className = klasse;
  if (text !== undefined) e.textContent = text;
  return e;
}

export function knopf(klasse, text, tun) {
  const b = el('button', klasse, text);
  b.type = 'button';
  if (tun) b.onclick = tun;
  return b;
}

export function svg(d) {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', d);
  s.append(p);
  return s;
}

let toastUhr;
export function toast(text, aktion, tun, dauer) {
  const t = $('#toast'), b = t.querySelector('button');
  t.querySelector('span').textContent = text;
  b.hidden = !aktion;
  b.textContent = aktion || '';
  b.onclick = () => { t.hidden = true; tun?.(); };
  t.hidden = false;
  clearTimeout(toastUhr);
  toastUhr = setTimeout(() => { t.hidden = true; }, dauer || (aktion ? 6000 : Math.max(2800, text.length * 55)));
}
export const toastWeg = () => { $('#toast').hidden = true; };

// --- Blatt (Dialog von unten bzw. oben) ---
let offenesBlatt = null;

export const blattOffen = () => !!offenesBlatt;

export function schliesseBlatt() {
  if (!offenesBlatt) return false;
  const { zu, vorher } = offenesBlatt;
  offenesBlatt = null;
  $('#sheet').hidden = true;
  $('#sheet>div').replaceChildren();
  zu?.();
  vorher?.focus?.({ preventScroll: true });
  return true;
}

// bauen(inhaltsElement) füllt das Blatt; zu() läuft beim Schließen
export function blatt(titel, bauen, { oben = false, klar = false, zu, fest = false } = {}) {
  schliesseBlatt();
  toastWeg();
  const s = $('#sheet'), d = $('#sheet>div');
  s.className = 'sheet' + (oben ? ' top' : '') + (klar ? ' clear' : '');
  d.replaceChildren(el('h2', '', titel));
  d.setAttribute('aria-label', titel);
  offenesBlatt = { zu, fest, vorher: document.activeElement };
  s.hidden = false;
  bauen(d);
  s.onclick = e => { if (e.target === s && !offenesBlatt?.fest) schliesseBlatt(); };
  if (!d.contains(document.activeElement)) d.querySelector('button')?.focus({ preventScroll: true });
}

export function reihe(d, ...knoepfe) {
  const a = el('div', 'acts');
  a.append(...knoepfe);
  d.append(a);
  return a;
}

export function rueckfrage(titel, text, ja, tun) {
  blatt(titel, d => {
    d.append(el('p', '', text));
    reihe(d, knopf('cta', 'Abbrechen', schliesseBlatt), knopf('cta r', ja, () => { schliesseBlatt(); tun(); }));
  });
}

// --- Speichern und Teilen fertiger Dateien ---
export function herunterladen(datei) {
  const url = URL.createObjectURL(datei);
  const a = el('a');
  a.href = url;
  a.download = datei.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

const kannTeilen = dateien => !!navigator.canShare?.({ files: dateien });

// Dateien sind schon fertig, damit "Teilen" direkt aus dem Antippen heraus läuft
export function ergebnis(titel, dateien) {
  const urls = dateien.map(f => URL.createObjectURL(f));
  blatt(titel, d => {
    if (dateien[0].type.startsWith('video')) {
      const v = el('video', 'preview');
      v.src = urls[0];
      v.controls = true;
      v.muted = true;
      v.playsInline = true;
      d.append(v);
    } else {
      const box = el('div', dateien.length > 1 ? 'thumbs' : '');
      urls.forEach((u, i) => {
        const img = el('img', dateien.length > 1 ? '' : 'preview');
        img.src = u;
        img.alt = 'Vorschau ' + (i + 1);
        box.append(img);
      });
      d.append(box);
    }
    const mb = dateien.reduce((s, f) => s + f.size, 0) / 1e6;
    d.append(el('p', '', dateien.map(f => f.name).join(', ') + ' · ' + (mb < 0.1 ? '< 0,1' : mb.toFixed(1).replace('.', ',')) + ' MB'));
    const speichern = knopf('cta r', 'Speichern', async () => {
      for (const f of dateien) {
        herunterladen(f);
        await new Promise(r => setTimeout(r, 400));
      }
      toast(dateien.length > 1 ? 'Gespeichert unter Downloads. Falls Chrome fragt: mehrere Downloads zulassen.' : 'Gespeichert unter Downloads.');
    });
    const knoepfe = [knopf('cta', 'Schließen', schliesseBlatt)];
    if (kannTeilen(dateien)) {
      knoepfe.push(knopf('cta', 'Teilen', async () => {
        try {
          await navigator.share({ files: dateien });
        } catch (e) {
          if (e.name !== 'AbortError') toast('Teilen hat nicht geklappt. Tippe auf „Speichern“ und teile die Datei aus der Galerie.');
        }
      }));
    } else {
      d.append(el('p', '', 'Direktes Teilen geht hier nicht. Speichere zuerst und teile dann aus der Galerie.'));
    }
    knoepfe.push(speichern);
    reihe(d, ...knoepfe);
  }, { fest: true, zu: () => urls.forEach(u => URL.revokeObjectURL(u)) });
}

export const alsJpg = (canvas, name) => new Promise((ok, fehler) => canvas.toBlob(
  b => (b ? ok(new File([b], name, { type: 'image/jpeg' })) : fehler(new Error('Bild zu groß'))), 'image/jpeg', 0.92));
