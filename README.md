# Technikanalyse

Web-App (PWA) für das Android-Handy, um Tischtennis-Technik an eigenen Videos anzusehen: Bild für Bild, Zeichnen,
Kommentare, Körperhaltung (Pose), Bildreihe, Vergleich Vorher/Nachher und neue Videos mit eingezeichneten Strichen.

Videos, Namen und Kommentare bleiben auf dem Gerät. Die App lädt nur beim ersten Einschalten der Pose-Erkennung
Dateien von `cdn.jsdelivr.net` und `storage.googleapis.com`. Die Bibliothek (MediaPipe) möchte außerdem
Nutzungsdaten an Google senden; die Content-Security-Policy in `index.html` blockiert das (die Meldung dazu in der
Entwicklerkonsole ist deshalb gewollt).

Wer die App löscht oder in Chrome die Websitedaten löscht, löscht auch die darin gespeicherten Videos und Zeichnungen.

„Sichern“ in der Spielerliste schreibt gewählte Spieler samt Videos, Strichen und Kommentaren in eine Datei
(`.technik`, unverschlüsselt). Beim Einlesen kommt nur Fehlendes dazu, Vorhandenes bleibt unverändert.

Das Kamerasymbol öffnet die Kamera des Handys. Ohne Spieler liegt die Aufnahme unter „Nicht zugeordnet“ (fester Spieler mit
der ID `eingang`). Über Galerie, „Teilen“, „Technikanalyse“ kommen fertige Videos auf demselben Weg in die App
(`share_target` im Manifest, angenommen vom Service Worker).

## Lokal starten

    py -m http.server 8123

Dann `http://localhost:8123` öffnen. Kein Build-Schritt, keine Abhängigkeiten.

## Tests

    node --test

## Neue Version

Nach Änderungen `VERSION` in `sw.js` erhöhen.
