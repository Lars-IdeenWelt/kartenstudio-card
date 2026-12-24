# Kartenstudio für Home Assistant

Eine Dashboard-Karte, die du komplett frei per Drag-and-drop gestaltest.
Der Editor öffnet sich im Vollbild direkt aus Home Assistant. Gespeichert wird alles in deinem Dashboard.

![Fertige Karte: Wohnungsgrundriss mit schaltbaren Lichtern, Uhr, Verbrauch und Reglern](https://raw.githubusercontent.com/Lars-IdeenWelt/kartenstudio-card/main/docs/karte.png)

*Eine fertige Karte mit Grundriss, Lichtern, Messwerten und Reglern (Beispieldaten).*

![Der Editor: links die Elemente, in der Mitte die Karte, rechts die Eigenschaften](https://raw.githubusercontent.com/Lars-IdeenWelt/kartenstudio-card/main/docs/editor.png)

*Der Editor: links Elemente auf die Karte ziehen, rechts Inhalt, Position und Aussehen einstellen.*

## Installation

### Über HACS (empfohlen)

[![In HACS öffnen](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=Lars-IdeenWelt&repository=kartenstudio-card&category=plugin)

Oder von Hand:

1. HACS öffnen → **⋮** oben rechts → **Benutzerdefinierte Repositories**
2. URL `https://github.com/Lars-IdeenWelt/kartenstudio-card`, Typ **Dashboard** → **Hinzufügen**
3. **Kartenstudio** suchen → **Herunterladen**
4. Browser neu laden (Strg+F5)

HACS trägt die Ressource selbst ein und meldet neue Versionen.

### Ohne HACS

1. `kartenstudio-card.js` aus dem [neuesten Release](https://github.com/Lars-IdeenWelt/kartenstudio-card/releases/latest) nach `/config/www/` kopieren (Ordner `www` anlegen, falls er fehlt, und Home Assistant danach einmal neu starten).
2. **Einstellungen → Dashboards → ⋮ → Ressourcen → Ressource hinzufügen**: URL `/local/kartenstudio-card.js?v=1.0.1`, Typ **JavaScript-Modul**. Fehlt „Ressourcen“, im Profil den erweiterten Modus einschalten.
3. Browser neu laden (Strg+F5). Bei Updates die Datei ersetzen und die Zahl hinter `?v=` erhöhen.

## Benutzen

Dashboard bearbeiten → Karte hinzufügen → „Nach Karte“ → **Kartenstudio** → **Editor öffnen**.
Nach **Übernehmen** im Dialog von Home Assistant noch **Speichern** klicken.

Für eine bildschirmfüllende Visualisierung (Wandtablet) den Ansichtstyp **Panel** wählen.

| Element | Zweck |
| --- | --- |
| Text, Wert, Uhr | Beschriftungen, Messwerte, Zeit und Datum |
| Taster, Icon, Schalter, Regler | Bedienen: Licht, Rollladen, Heizung, Lautstärke, Zahlenwerte … |
| Tacho, Füllstand, Verlauf | Messwerte grafisch, mit Farbstufen |
| Bild, Form | Grundriss, Kamera, Symbolbilder je Zustand, Flächen und Linien |
| HA-Karte | Jede andere Karte frei platzieren, auch aus HACS |
| HTML, Webseite | Eigenes HTML, eingebettete Seiten |

### Werte in Texten (Bindings)

Funktioniert in Text, Beschriftung, HTML und Bild-Adresse:

| Schreibweise | Ergebnis |
| --- | --- |
| `{sensor.temperatur}` | Wert mit Einheit |
| `{light.flur:brightness}` | Attribut |
| `{sensor.leistung;/1000;round(2)}` | Rechnen (`* / + -`) und runden |
| `{binary_sensor.tuer;map(on=offen,off=zu)}` | Zustände übersetzen |
| `{sensor.x;time}` `;date` `;upper` `;lower` `;unit` `;raw` | Uhrzeit, Datum, Schreibweise, Einheit anhängen, Rohwert |

### Element löschen

Element anklicken und rechts auf **Löschen** tippen (am Handy zuerst das Regler-Symbol oben rechts), oder im Reiter **Ebenen** auf den Papierkorb.

### Tastenkürzel

Umschalt+Klick Mehrfachauswahl · Pfeiltasten verschieben (Umschalt: 10 px) · Strg+C/X/V/D · Strg+Z/Y · Entf ·
Strg beim Ziehen: ohne Einrasten · Alt beim Ziehen: Kopie · Strg+Mausrad: Zoom

## Entwickeln

```
npm install
npm run build   # danach dist/kartenstudio-card.js nach demo/ kopieren, um die Demo zu öffnen
```

Neue Version veröffentlichen: Version in `package.json` erhöhen, bauen, nach `main` pushen und auf GitHub ein Release mit neuem Tag (z. B. `v1.0.1`) anlegen. Die Kartendatei wird automatisch angehängt.
