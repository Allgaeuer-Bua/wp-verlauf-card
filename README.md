# WP Verlauf Card

Eine kompakte, responsive Verlaufs- und Diagnosekarte für Wärmepumpen in Home Assistant – komplett lokal ohne externe Abhängigkeiten.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="preview-dark.png">
    <source media="(prefers-color-scheme: light)" srcset="preview-light.png">
    <img alt="WP Verlauf Card Vorschau" src="preview-light.png" width="100%">
  </picture>
</p>

<details>
  <summary>Beide Designs (Hell & Dunkel) im Vergleich ansehen</summary>
  <br>
  <strong>Light Mode</strong>
  <img src="preview-light.png" alt="WP Verlauf Card Light Mode" width="100%">
  <br><br>
  <strong>Dark Mode</strong>
  <img src="preview-dark.png" alt="WP Verlauf Card Dark Mode" width="100%">
</details>

## Features

- **Synchronisierte Verlaufsdiagramme** mit gemeinsamem Fadenkreuz & Hover-/Touch-Tooltip
- **100 % flexibel & dynamisch:** Jeder Sensor ist optional – leer gelassene Felder, KPI-Kacheln, Legenden und komplette Panels werden automatisch ausgeblendet
- **Visueller Karten-Editor** direkt in Home Assistant (inkl. YAML-Unterstützung)
- **Automatische COP- & Energie-Auswertung** (Wärme kWh, Strom kWh, Ø COP und Abtau-Zähler für den gewählten Zeitraum)
- **Automatische Einheitenerkennung** (`W` und `kW` werden automatisch skaliert)
- **Light- & Dark-Mode** über Home-Assistant-Theme-Variablen

## Installation

### Über HACS (empfohlen)

[![Open your Home Assistant instance and open a repository inside the Home Assistant Community Store.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=allgaeuer-bua&repository=wp-verlauf-card&category=plugin)

1. HACS öffnen → **Frontend** → Menü oben rechts (`⋮`) → **Benutzerdefinierte Repositories**.
2. Repository-URL eintragen: `https://github.com/allgaeuer-bua/wp-verlauf-card`
3. Kategorie **Dashboard** (bzw. *Lovelace*) wählen und hinzufügen.
4. **WP Verlauf Card** installieren und Browser-Cache neu laden.

### Manuell

1. `wp-verlauf-card.js` in `/config/www/` ablegen.
2. Unter **Einstellungen → Dashboards → Ressourcen** hinzufügen:
   - URL: `/local/wp-verlauf-card.js`
   - Typ: `JavaScript-Modul`

## Konfiguration

Die Karte lässt sich vollständig über den **visuellen Editor** konfigurieren. Alle Sensoren sind optional – alles, was leer bleibt, wird automatisch ausgeblendet.

Alternativ ist die Konfiguration per YAML möglich:

```yaml
type: custom:wp-verlauf-card
title: WP Verlauf
hours_to_show: 6
refresh_interval: 60
entities:
  vl_ist: sensor.wp_vorlauf_ist
  vl_soll: sensor.wp_vorlauf_soll
  rl_ist: sensor.wp_ruecklauf_ist
  leistung: sensor.wp_leistung_elektrisch
  waermeleistung: sensor.wp_waermeleistung
  lpc_limit: number.wp_lpc_limit
  modulation: sensor.wp_kompressor_modulation
  at_aktuell: sensor.wp_aussentemperatur
  at_geglattet: sensor.wp_aussentemperatur_geglattet
  lufteintritt: sensor.wp_lufteintritt
  zustand: sensor.wp_betriebszustand
