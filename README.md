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

## Geräte-Sync (optional)

Gleicht Käufe, Verkäufe, Einstellungen und Kursverlauf zwischen deinen Geräten ab. Einrichten unter **Einstellungen → Geräte-Sync**: am ersten Gerät „Neuen Sync starten“ mit einem Passwort, an jedem weiteren Gerät „Verbinden“ mit dem angezeigten Sync-Code und demselben Passwort.

So sind die Daten geschützt:

- Die App verschlüsselt alles auf dem Gerät (AES-256-GCM), bevor es gesendet wird. Den Schlüssel leitet sie aus deinem Passwort ab (PBKDF2-SHA-256, 600.000 Durchläufe). Passwort und Schlüssel verlassen das Gerät nie.
- Der Server speichert nur verschlüsselte Daten und einen Hashwert des Zugangsschlüssels. Wer an den Server herankommt, auch der Betreiber, sieht nur unlesbare Daten.
- Ohne Passwort kann niemand lesen, schreiben oder löschen. Nach 10 Fehlversuchen sperrt der Server diesen Sync für 15 Minuten.
- Der Browser darf nur mit den Preis-APIs und dem Sync-Server sprechen und nur Skripte der App selbst ausführen (Content Security Policy).
- Beispieldaten werden nie synchronisiert.

Wichtig: Geht das Passwort verloren, kann niemand die Daten auf dem Server wiederherstellen. Die Daten auf deinen Geräten bleiben davon unberührt. Schütze außerdem dein GitHub-Konto mit Zwei-Faktor-Anmeldung, denn von dort wird die App ausgeliefert.

Abgleich: Die zuletzt gespeicherte Änderung einer Position gewinnt. Ändern zwei Geräte dieselbe Position gleichzeitig, bleibt die spätere Änderung. Neue Käufe auf beiden Geräten bleiben immer beide erhalten.

### Sync-Server einrichten (einmalig)

Der Server läuft als Cloudflare Worker mit Durable Objects im kostenlosen Tarif (`worker/`, `wrangler.toml`).

1. Kostenloses Konto auf [dash.cloudflare.com](https://dash.cloudflare.com) anlegen und einmal **Workers & Pages** öffnen. Dort eine workers.dev-Subdomain wählen, falls gefragt.
2. Unter **My Profile → API Tokens → Create Token** die Vorlage **„Edit Cloudflare Workers“** verwenden und den Token kopieren.
3. Die **Account ID** steht auf der Workers-&-Pages-Übersicht rechts.
4. Im GitHub-Repo unter **Settings → Secrets and variables → Actions** zwei Secrets anlegen: `CLOUDFLARE_API_TOKEN` und `CLOUDFLARE_ACCOUNT_ID`.
5. Unter **Actions → Deploy to GitHub Pages → Run workflow** starten. Der Workflow veröffentlicht den Server und baut die App mit seiner Adresse.

Ohne diese Secrets läuft die App wie bisher, nur ohne Sync.

## Entwicklung

```bash
npm install
npm test        # Unit-Tests (Rechenmodul, Preisquelle, Sicherung)
npm run dev     # lokaler Server
npm run build   # Produktionsbuild nach dist/
npx wrangler@4 dev --var ALLOWED_ORIGIN:http://localhost:4173   # Sync-Server lokal
VITE_SYNC_URL=http://127.0.0.1:8787 npm run build && npm run preview   # App gegen lokalen Sync-Server
```

| Datei | Inhalt |
|---|---|
| `src/calc.js` | alle Berechnungen und das Datenmodell (Beschreibung oben in der Datei) |
| `src/prices.js` | Preisquelle; zum Wechseln der API nur diese Datei ersetzen |
| `src/products.js` | Produktvorlagen, Feingewichte geprüft gegen muenzeoesterreich.at |
| `src/backup.js` | JSON-Sicherung mit Prüfung beim Import, CSV-Export |
| `src/views.js`, `src/main.js` | Screens, Navigation, Speichern |
| `src/sw.js` | Service Worker für den Offline-Start |
| `src/crypto.js`, `src/sync.js` | Verschlüsselung und Abgleich für den Geräte-Sync |
| `worker/` | Sync-Server (Cloudflare Worker) |

## Deployment

Jeder Push auf `main` testet, baut und veröffentlicht die App über GitHub Actions auf GitHub Pages. Einmalig nötig: **Settings → Pages → Source: „GitHub Actions“**. Mit einem kostenlosen GitHub-Konto muss das Repository dafür öffentlich sein.
