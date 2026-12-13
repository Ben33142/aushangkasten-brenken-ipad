# Aushangkasten Brenken als iPad-App (Web-App)

Dieser Ordner ist die Web-Fassung der HuV-Kiosk-App. Sie zeigt dieselben Seiten aus dem SiteKiosk-Export
(1920 × 1080, auf dem iPad mit schwarzen Rändern eingepasst), läuft in Safari und wird über
„Zum Home-Bildschirm“ zu einer Vollbild-App mit eigenem Icon (HuV-Wappen).

## Was drin ist

| Datei / Ordner | Zweck |
|---|---|
| `index.html`, `player.js`, `player.css` | der Player (aus der Kiosk-App übernommen, für Safari/Touch angepasst) |
| `sw.js` | speichert alle Inhalte auf dem iPad, damit die App auch ohne Internet läuft |
| `manifest.webmanifest`, `icons/` | Name, Icon und Vollbild-Start für den Home-Bildschirm |
| `content/` | die benutzten Dateien aus dem Export (238 MB, 106 Dateien; ungenutzte Uploads und das Drohnenvideo sind weggelassen) |
| `werkzeuge/veroeffentlichen.ps1` | lädt die App auf GitHub Pages hoch |
| `werkzeuge/inhalt_aktualisieren.py` | übernimmt einen neuen SiteKiosk-Export |
| `werkzeuge/testserver-starten.bat` | startet die App zum Ausprobieren auf dem PC |

## Unterschiede zur Windows-Kiosk-App

* **Kein Beenden-Button, keine PIN.** Das Sperren übernimmt der Geführte Zugriff des iPads (siehe unten).
* **Verwaltung:** 5× schnell in die linke obere Ecke tippen. Dort stehen Inhaltsversion, Offline-Stand und
  belegter Speicher, und man kann neu laden oder den Offline-Speicher leeren.
* **Nutzerzählung** (zaehler-*.html) läuft weiter über das Google-Apps-Script und meldet sich dort mit
  der Quelle **„iPad“** (Stele = „Stele“, Windows-App = „App“). Ohne Internet wird gepuffert und später nachgesendet.
  Die lokale `zaehlung.csv` gibt es auf dem iPad nicht.
* **Videos** starten stumm (Safari erlaubt automatisches Abspielen nur ohne Ton). Ton über den Lautsprecher in der Videoleiste.
* **Webseiten-Popups** öffnen wie gewohnt im Rahmen mit „Schließen“. Fünf Seiten verbieten das Einbetten
  (Google Maps, metallbauer.io, speisekarte.menu, Das Örtliche, Fresha) und die http-Seite „Zum Tannenhof“: Diese öffnen
  in einem Safari-Fenster innerhalb der App, zurück mit „Fertig“.
* **Neue Inhalte** werden beim Start und alle 15 Minuten geprüft. Gibt es eine neue Version, lädt die App neu,
  sobald niemand sie benutzt (Bildschirmschoner oder 2 Minuten Ruhe), und lädt nur geänderte Dateien nach.
* Webseiten und RSS brauchen weiterhin Internet; alles aus dem Export läuft offline.

## 1. Adresse der App

**https://ben33142.github.io/aushangkasten-brenken-ipad/**

Die App liegt auf GitHub Pages im öffentlichen Repository
[Ben33142/aushangkasten-brenken-ipad](https://github.com/Ben33142/aushangkasten-brenken-ipad).
Wer die Adresse kennt, kann die Seiten ansehen, inhaltlich ist das dasselbe wie auf der Stele.
Das Drohnenvideo (DJI_0068) ist in der iPad-App bewusst weggelassen (Liste `WEGLASSEN` in `werkzeuge\inhalt_aktualisieren.py`).

## 2. Auf dem iPad einrichten

1. iPad mit dem WLAN verbinden, **Safari** öffnen und die Adresse der Web-App aufrufen.
2. Teilen-Symbol (Quadrat mit Pfeil) → **„Zum Home-Bildschirm“** → Name „Brenken“ → **Hinzufügen**.
   (Ab iPadOS 26 öffnet das automatisch als Web-App.)
3. Die App **vom Home-Bildschirm** starten (nicht in Safari weiterarbeiten) und mit WLAN etwa 10 bis 20 Minuten offen lassen.
   Unten links steht „Offline-Speicherung … %“. Wenn der Hinweis verschwindet, ist alles gespeichert.
   Kontrolle: 5× oben links tippen → „Offline gespeichert: vollständig“.
4. Empfohlene Einstellungen (App *Einstellungen*):
   * **Anzeige & Helligkeit → Automatische Sperre → Nie** (sonst geht der Bildschirm aus).
   * **Anzeige & Helligkeit → Ausrichtungssperre** im Kontrollzentrum auf Querformat lassen.
   * **Bildschirmzeit/Mitteilungen:** Mitteilungen ausschalten oder „Nicht stören“, damit keine Banner erscheinen.
   * iPad am Netzteil lassen.
5. Mindestens etwa 1 GB freien Speicher auf dem iPad lassen.

## 3. Geführter Zugriff (sperrt das iPad auf diese App)

1. *Einstellungen* → **Bedienungshilfen** → **Geführter Zugriff** → einschalten.
2. **Code-Einstellungen** → **Code für den geführten Zugriff festlegen** (eigenen Code wählen, nicht den iPad-Code verwenden).
   Optional Face ID/Touch ID zum Beenden erlauben.
3. **Display-Autosperre** (in den Einstellungen des Geführten Zugriffs): auf **Nie** stellen.
4. Die Brenken-App vom Home-Bildschirm öffnen.
5. **Dreimal schnell die obere Taste** (bzw. Home-Taste bei älteren iPads) drücken → Geführter Zugriff.
6. Unten links **Optionen**: *Seitentaste* aus, *Lautstärketasten* nach Wunsch, *Bewegung* aus,
   *Tastaturen* aus, **Berühren an**, *Zeitlimit* aus. Dann oben rechts **Starten**.
7. **Beenden:** wieder dreimal die obere Taste drücken → Code eingeben → oben links **Beenden**.

Hinweis: Die Safari-Fenster für die fünf nicht einbettbaren Webseiten bleiben im Geführten Zugriff innerhalb der App.

## 4. Inhalte aktualisieren

1. In SiteKiosk Online neu exportieren (ZIP).
2. Im Ordner `HuV-iPad-WebApp` ausführen:

   ```
   python werkzeuge\inhalt_aktualisieren.py "C:\Pfad\zum\Export.zip"
   ```

   Ohne Pfad nimmt das Skript `..\HuV-Kiosk-App\HuV-Kiosk\content`.
3. Hochladen:

   ```
   powershell -ExecutionPolicy Bypass -File werkzeuge\veroeffentlichen.ps1
   ```

   (braucht Git und GitHub CLI, angemeldet als Ben33142). Nach 1–2 Minuten ist die neue Version online,
   die iPads holen sie sich selbst.

## 5. Auf dem PC ausprobieren

`werkzeuge\testserver-starten.bat` doppelklicken und im Browser `http://localhost:8080` öffnen.
Vom iPad im selben WLAN geht `http://<IP des PCs>:8080` (dann ohne Offline-Speicher, weil kein https).
