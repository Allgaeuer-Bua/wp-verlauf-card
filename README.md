# WP Verlauf Card

Eine kompakte, responsive Verlaufs- und Diagnosekarte für Wärmepumpen in Home Assistant – komplett lokal ohne externe Abhängigkeiten.

## Features

- **Synchronisierte Verlaufsdiagramme** mit gemeinsamem Fadenkreuz & Hover-/Touch-Tooltip
- **100 % flexibel & dynamisch:** Jeder Sensor ist optional – leer gelassene Felder, KPI-Kacheln, Legenden und komplette Panels werden automatisch ausgeblendet
- **Visueller Karten-Editor** direkt in Home Assistant (inkl. YAML-Unterstützung)
- **Automatische COP- & Energie-Auswertung** (Wärme kWh, Strom kWh, Ø COP und Abtau-Zähler für den gewählten Zeitraum)
- **Automatische Einheitenerkennung** (`W` und `kW` werden automatisch skaliert)
- **Light- & Dark-Mode** über Home-Assistant-Theme-Variablen

## Installation

### Über HACS (empfohlen)

1. HACS öffnen → **Frontend** → Menü oben rechts (`⋮`) → **Benutzerdefinierte Repositories**.
2. URL eintragen: `https://github.com/allgaeuer-bua/wp-verlauf-card`
3. Kategorie **Dashboard** (bzw. *Lovelace*) wählen und hinzufügen.
4. **WP Verlauf Card** installieren und Browser-Cache neu laden.

### Manuell

1. `wp-verlauf-card.js` in `/config/www/` ablegen.
2. Unter **Einstellungen → Dashboards → Ressourcen** hinzufügen:
   - URL: `/local/wp-verlauf-card.js`
   - Typ: `JavaScript-Modul`

## Konfiguration

Die Karte lässt sich vollständig über den **visuellen Editor** konfigurieren. Alternativ per YAML (nur benötigte Sensoren angeben):

```yaml
type: custom:wp-verlauf-card
title: Wärmepumpe Verlauf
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