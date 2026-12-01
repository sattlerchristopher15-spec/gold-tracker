# Gold-Tracker

Web-App (PWA) für Edelmetallkäufe: Gold, Silber und Platin erfassen und sehen, was sie heute beim Verkauf in Österreich wert sind.

- Daten bleiben nur auf deinem Gerät (IndexedDB). Kein Login, kein Backend, kein Tracking, die Schriften liegen in der App selbst.
- Preise: Spotpreis in USD von [gold-api.com](https://gold-api.com), umgerechnet mit dem EZB-Kurs über [frankfurter.dev](https://frankfurter.dev). Beide ohne API-Key. Abgefragt wird beim Start und per Button, höchstens alle 5 Minuten.
- Ankaufspreis = Spot/g × (1 − Abschlag), Verkaufspreis = Spot/g × (1 + Aufschlag). Standard: Gold 0,5 % / 0,5 %, Silber und Platin je 5 % / 5 %. In den Einstellungen änderbar oder per Kalibrierung aus dem echten Ankaufspreis deines Händlers.
- Offline öffnet sich die App mit dem zuletzt geladenen Preis und zeigt dessen Zeitstempel („Stand: …“).

**App-Adresse:** https://sattlerchristopher15-spec.github.io/gold-tracker/

## Zum Homescreen hinzufügen

### iPhone (Safari)

1. Die App-Adresse oben in **Safari** öffnen. Andere Browser auf dem iPhone können je nach iOS-Version keine Web-Apps installieren.
2. Unten auf das **Teilen-Symbol** tippen (Quadrat mit Pfeil nach oben).
3. Nach unten scrollen und **„Zum Home-Bildschirm“** wählen.
4. Den Namen „Gold-Tracker“ lassen und oben rechts auf **„Hinzufügen“** tippen.

Danach startet der Gold-Tracker vom Homescreen ohne Browserleiste. Wichtig für iPhone: Nutze die App immer über das Homescreen-Symbol. Daten, die nur im Safari-Tab gespeichert sind, kann iOS nach einigen Wochen ohne Nutzung löschen. Bei installierten Web-Apps passiert das nicht.

### Android (Chrome)

1. Die App-Adresse oben in **Chrome** öffnen.
2. Oben rechts auf das **Drei-Punkte-Menü ⋮** tippen.
3. **„App installieren“** wählen. Bei manchen Geräten heißt der Eintrag **„Zum Startbildschirm hinzufügen“**.
4. Mit **„Installieren“** bestätigen.

Das Symbol liegt danach auf dem Startbildschirm und im App-Menü.

## Sicherung

Die Daten liegen nur in diesem einen Browser auf diesem einen Gerät. Löschst du die App oder die Website-Daten, sind sie weg. Exportiere deshalb regelmäßig unter **Einstellungen → Sicherung exportieren (JSON)**. Die Datei enthält alle Käufe, Verkäufe, Einstellungen und den Kursverlauf und lässt sich auf jedem Gerät wieder einspielen. Käufe und Verkäufe gibt es zusätzlich als CSV für Excel (Semikolon, deutsches Zahlenformat).

## Entwicklung

```bash
npm install
npm test        # Unit-Tests (Rechenmodul, Preisquelle, Sicherung)
npm run dev     # lokaler Server
npm run build   # Produktionsbuild nach dist/
```

| Datei | Inhalt |
|---|---|
| `src/calc.js` | alle Berechnungen und das Datenmodell (Beschreibung oben in der Datei) |
| `src/prices.js` | Preisquelle; zum Wechseln der API nur diese Datei ersetzen |
| `src/products.js` | Produktvorlagen, Feingewichte geprüft gegen muenzeoesterreich.at |
| `src/backup.js` | JSON-Sicherung mit Prüfung beim Import, CSV-Export |
| `src/views.js`, `src/main.js` | Screens, Navigation, Speichern |
| `src/sw.js` | Service Worker für den Offline-Start |

## Deployment

Jeder Push auf `main` testet, baut und veröffentlicht die App über GitHub Actions auf GitHub Pages. Einmalig nötig: **Settings → Pages → Source: „GitHub Actions“**. Mit einem kostenlosen GitHub-Konto muss das Repository dafür öffentlich sein.
