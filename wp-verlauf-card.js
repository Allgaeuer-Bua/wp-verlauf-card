/**
 * WP Verlauf Card (wp-verlauf-card.js)
 * Version: 2.0.1
 * Kompakte, responsive Verlaufs- und Diagnosekarte für Wärmepumpen in Home Assistant.
 * Läuft komplett lokal ohne externe Abhängigkeiten.
 * Neu in 2.0.1: Einheitliche COP-Mindestleistung (120 W), Frostschutz-Erkennung, lückensicheres Downsampling, vollständige Zustands-Zeitberechnung.
 */

const WP_VERLAUF_VERSION = '2.0.1';
const COP_MIN_POWER_W = 120;

console.info(
  `%c WP VERLAUF CARD %c v${WP_VERLAUF_VERSION} `,
  'color:#fff;background:#2563eb;font-weight:700;padding:2px 6px;border-radius:4px 0 0 4px;',
  'color:#2563eb;background:#eff6ff;font-weight:700;padding:2px 6px;border-radius:0 4px 4px 0;'
);

const ENTITY_KEYS = [
  'vl_ist',
  'vl_soll',
  'rl_ist',
  'leistung',
  'waermeleistung',
  'lpc_limit',
  'modulation',
  'zustand',
  'at_aktuell',
  'at_geglattet',
  'lufteintritt',
];

const PRESET_HOURS = [
  { label: '1h', hours: 1 },
  { label: '3h', hours: 3 },
  { label: '6h', hours: 6 },
  { label: '12h', hours: 12 },
  { label: '24h', hours: 24 },
  { label: '48h', hours: 48 },
  { label: '7T', hours: 168 },
];

const SERIES_META = {
  vl_ist:         { label: 'VL Ist',        color: '#ef4444', unit: '°C', panel: 'temp',  step: false, dashed: false },
  vl_soll:        { label: 'VL Soll',       color: '#f97316', unit: '°C', panel: 'temp',  step: true,  dashed: true  },
  rl_ist:         { label: 'RL Ist',        color: '#2563eb', unit: '°C', panel: 'temp',  step: false, dashed: false },
  waermeleistung: { label: 'Wärmeleistung', color: '#f59e0b', unit: 'W',  panel: 'power', step: false, dashed: false },
  leistung:       { label: 'El. Leistung',  color: '#10b981', unit: 'W',  panel: 'power', step: false, dashed: false, area: true },
  lpc_limit:      { label: 'LPC-Limit',     color: '#dc2626', unit: 'W',  panel: 'power', step: true,  dashed: true  },
  modulation:     { label: 'Modulation',    color: '#7c3aed', unit: '%',  panel: 'power', step: false, dashed: false, rightAxis: true },
  cop:            { label: 'COP',           color: '#0d9488', unit: '',   panel: 'power', step: false, dashed: false, copAxis: true, computed: true },
  at_aktuell:     { label: 'AT aktuell',    color: '#0ea5e9', unit: '°C', panel: 'at',    step: false, dashed: false },
  at_geglattet:   { label: 'AT geglättet',  color: '#1e3a8a', unit: '°C', panel: 'at',    step: false, dashed: false },
  lufteintritt:   { label: 'Lufteintritt',  color: '#14b8a6', unit: '°C', panel: 'at',    step: false, dashed: true  },
};

function classifyState(raw) {
  if (!raw || raw === 'unknown' || raw === 'unavailable') {
    return { key: 'unknown', label: 'Unbekannt', color: '#94a3b8', textColor: '#475569', band: null };
  }
  const s = String(raw).toLowerCase().trim();

  if (s.includes('error') || s.includes('fault') || s.includes('fehler') || s.includes('störung')) {
    return { key: 'error', label: 'Störung', color: '#ef4444', textColor: '#b91c1c', band: 'rgba(239, 68, 68, 0.14)' };
  }
  if (s.includes('deic') || s.includes('defrost') || s.includes('abtau')) {
    return { key: 'defrost', label: 'Abtauen', color: '#06b6d4', textColor: '#0e7490', band: 'rgba(6, 182, 212, 0.16)' };
  }
  if (s.includes('frost')) {
    return { key: 'frost', label: 'Frostschutz', color: '#38bdf8', textColor: '#0369a1', band: 'rgba(56, 189, 248, 0.12)' };
  }
  if (
    s.includes('hwc') ||
    s.includes('hot_water') ||
    s.includes('hotwater') ||
    s.includes('dhw') ||
    s.includes('warmwasser') ||
    s.includes('water_heat') ||
    s === 'ww' ||
    s.startsWith('ww_')
  ) {
    if (s.includes('overrun') || s.includes('pre_run') || s.includes('nachlauf') || s.includes('vorlauf')) {
      return { key: 'ww_overrun', label: 'WW Vor-/Nachlauf', color: '#fbbf24', textColor: '#b45309', band: 'rgba(245, 158, 11, 0.08)' };
    }
    return { key: 'ww', label: 'Warmwasser', color: '#f59e0b', textColor: '#b45309', band: 'rgba(245, 158, 11, 0.13)' };
  }
  if (s.includes('backup') || s.includes('immersion') || s.includes('heizstab') || s.includes('aux')) {
    return { key: 'aux', label: 'Heizstab', color: '#e11d48', textColor: '#be123c', band: 'rgba(225, 29, 72, 0.12)' };
  }
  if (s.includes('cool') || s.includes('kühl')) {
    return { key: 'cooling', label: 'Kühlen', color: '#0ea5e9', textColor: '#0369a1', band: 'rgba(14, 165, 233, 0.10)' };
  }
  if (s.includes('overrun') || s.includes('nachlauf') || s.includes('pre_run') || s.includes('vorlauf') || s.includes('pump')) {
    return { key: 'overrun', label: 'Vor-/Nachlauf', color: '#8b5cf6', textColor: '#6d28d9', band: null };
  }
  if (s.includes('wait') || s.includes('block') || s.includes('sperr') || s.includes('pause') || s.includes('anti_cycling') || s.includes('shutdown')) {
    return { key: 'wait', label: 'Sperrzeit / Pause', color: '#94a3b8', textColor: '#475569', band: null };
  }
  if (s.includes('heat') || s.includes('heiz')) {
    return { key: 'heating', label: 'Heizen', color: '#3b82f6', textColor: '#1d4ed8', band: null };
  }
  if (s.includes('standby') || s.includes('ready') || s.includes('bereit') || s.includes('idle') || s.includes('off') || s.includes('aus') || s.includes('init')) {
    return { key: 'standby', label: 'Standby', color: '#cbd5e1', textColor: '#475569', band: null };
  }
  return { key: `other_${s}`, label: String(raw), color: '#ec4899', textColor: '#be185d', band: null };
}

function fmtNum(val, decimals = 1) {
  if (val === null || val === undefined || Number.isNaN(val)) return '–';
  return Number(val).toLocaleString('de-DE', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function fmtWatts(val) {
  if (val === null || val === undefined || Number.isNaN(val)) return '–';
  if (Math.abs(val) >= 1000) return `${fmtNum(val / 1000, 2)} kW`;
  return `${fmtNum(val, 0)} W`;
}

function fmtDuration(ms) {
  const totalMin = Math.max(0, Math.round(ms / 60000));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h >= 24) {
    const d = Math.floor(h / 24);
    const rh = h % 24;
    return `${d}T ${rh}h`;
  }
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

function fmtTickTime(ms, hours) {
  const d = new Date(ms);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  if (hours <= 24) return `${hh}:${mm}`;
  const dd = String(d.getDate()).padStart(2, '0');
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  return `${dd}.${mo}. ${hh}:${mm}`;
}

function fmtTooltipTime(ms) {
  const d = new Date(ms);
  return d.toLocaleString('de-DE', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function downsampleMinMax(points, maxPoints = 420) {
  if (!points || points.length <= maxPoints) return points;

  // In zusammenhängende Segmente ohne null-Werte aufteilen, damit Datenlücken erhalten bleiben
  const segments = [];
  let cur = [];
  for (const p of points) {
    if (p.v === null) {
      if (cur.length > 0) {
        segments.push(cur);
        cur = [];
      }
      segments.push([p]);
    } else {
      cur.push(p);
    }
  }
  if (cur.length > 0) segments.push(cur);

  const validTotal = segments.reduce((sum, seg) => sum + (seg[0].v === null ? 0 : seg.length), 0);
  if (validTotal <= maxPoints) return points;

  const out = [];
  for (const seg of segments) {
    if (seg[0].v === null) {
      if (out.length === 0 || out[out.length - 1].v !== null) out.push(seg[0]);
      continue;
    }

    const segBudget = Math.max(4, Math.round((seg.length / validTotal) * maxPoints));
    if (seg.length <= segBudget) {
      out.push(...seg);
      continue;
    }

    const buckets = Math.max(1, Math.floor(segBudget / 2));
    const tStart = seg[0].t;
    const tEnd = seg[seg.length - 1].t;
    const span = Math.max(1, tEnd - tStart);

    let idx = 0;
    for (let b = 0; b < buckets; b++) {
      const bEnd = tStart + ((b + 1) / buckets) * span;
      let minPt = null;
      let maxPt = null;

      while (idx < seg.length && seg[idx].t <= bEnd) {
        const p = seg[idx];
        if (!minPt || p.v < minPt.v) minPt = p;
        if (!maxPt || p.v > maxPt.v) maxPt = p;
        idx++;
      }

      if (minPt && maxPt) {
        if (minPt === maxPt) out.push(minPt);
        else if (minPt.t <= maxPt.t) out.push(minPt, maxPt);
        else out.push(maxPt, minPt);
      }
    }

    const last = seg[seg.length - 1];
    if (out.length === 0 || out[out.length - 1].t !== last.t) out.push(last);
  }

  return out;
}

class WpVerlaufCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._config = {};
    this._entities = {};
    this._hass = null;
    this._hours = 6;
    this._visible = {
      vl_ist: true,
      vl_soll: true,
      rl_ist: true,
      waermeleistung: true,
      leistung: true,
      lpc_limit: true,
      modulation: true,
      cop: true,
      at_aktuell: true,
      at_geglattet: true,
      lufteintritt: true,
    };
    this._history = {};
    this._stateSegments = [];
    this._periodStats = { heatKwh: null, elKwh: null, avgCop: null, defrostCount: null };
    this._timeRange = { start: Date.now() - 6 * 3600 * 1000, end: Date.now() };
    this._fetchSeq = 0;
    this._error = null;
    this._lastFetch = 0;
    this._refreshTimer = null;
    this._resizeObserver = null;
    this._chartWidth = 760;
    this._initialized = false;
  }

  static getConfigElement() {
    return document.createElement('wp-verlauf-card-editor');
  }

  static getStubConfig() {
    return {
      title: 'WP Verlauf',
      hours_to_show: 6,
      refresh_interval: 60,
      entities: {},
    };
  }

  _has(key) {
    if (key === 'cop') {
      return Boolean(this._entities.waermeleistung && this._entities.leistung);
    }
    return Boolean(this._entities[key]);
  }

  _configuredEntityIds() {
    return [...new Set(Object.values(this._entities).filter(Boolean))];
  }

  setConfig(config) {
    this._config = config || {};
    this._title = config.title || 'WP Verlauf';
    this._hours = Math.max(0.5, Number(config.hours_to_show) || 6);
    this._refreshMs = Math.max(15, Number(config.refresh_interval) || 60) * 1000;

    const mapped = {};
    const cfgEnt = config.entities;

    if (cfgEnt && !Array.isArray(cfgEnt) && typeof cfgEnt === 'object') {
      ENTITY_KEYS.forEach((k) => {
        const val = cfgEnt[k];
        if (typeof val === 'string' && val.trim() !== '') {
          mapped[k] = val.trim();
        }
      });
    }

    // Fallback: direkte Top-Level-Keys ebenfalls akzeptieren
    ENTITY_KEYS.forEach((k) => {
      if (!mapped[k] && typeof config[k] === 'string' && config[k].trim() !== '') {
        mapped[k] = config[k].trim();
      }
    });

    this._entities = mapped;

    if (!this._initialized) {
      this._renderShell();
      this._initialized = true;
    } else {
      this._updateHeaderControls();
      this._renderLegends();
      this._updatePanelVisibility();
      this._startAutoRefresh();
    }

    if (this._hass) {
      this._updateKPIs();
      this._fetchHistory(true);
    }
  }

  getCardSize() {
    let size = 3;
    if (this._configuredEntityIds().length === 0) return 3;
    if (['vl_ist', 'vl_soll', 'rl_ist'].some((k) => this._has(k))) size += 3;
    if (['waermeleistung', 'leistung', 'lpc_limit', 'modulation'].some((k) => this._has(k))) size += 3;
    if (['at_aktuell', 'at_geglattet', 'lufteintritt', 'zustand'].some((k) => this._has(k))) size += 2;
    return size;
  }

  getGridOptions() {
    return {
      columns: 12,
      min_columns: 6,
      rows: 'auto',
    };
  }

  connectedCallback() {
    this._setupResizeObserver();
    this._startAutoRefresh();
    if (this._hass && Date.now() - this._lastFetch > this._refreshMs) {
      this._fetchHistory(false);
    }
  }

  disconnectedCallback() {
    if (this._refreshTimer) {
      clearInterval(this._refreshTimer);
      this._refreshTimer = null;
    }
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
  }

  set hass(hass) {
    const firstRun = !this._hass;
    this._hass = hass;
    if (!this._initialized) return;
    this._updateKPIs();
    if (firstRun) {
      this._fetchHistory(true);
    }
  }

  _startAutoRefresh() {
    if (this._refreshTimer) clearInterval(this._refreshTimer);
    this._refreshTimer = setInterval(() => {
      if (this._hass && !document.hidden && this._configuredEntityIds().length > 0) {
        this._fetchHistory(false);
      }
    }, this._refreshMs || 60000);
  }

  _setupResizeObserver() {
    const container = this.shadowRoot?.querySelector('.charts-wrap');
    if (!container || typeof ResizeObserver === 'undefined') return;
    if (this._resizeObserver) this._resizeObserver.disconnect();
    this._resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.floor(entry.contentRect.width);
        if (w > 180 && Math.abs(w - this._chartWidth) > 8) {
          this._chartWidth = w;
          this._renderCharts();
        }
      }
    });
    this._resizeObserver.observe(container);
  }

  _fireMoreInfo(entityId) {
    if (!entityId) return;
    this.dispatchEvent(
      new CustomEvent('hass-more-info', {
        bubbles: true,
        composed: true,
        detail: { entityId },
      })
    );
  }

  _getPowerFactor(entityId) {
    if (!entityId) return 1;
    const unit = this._hass?.states?.[entityId]?.attributes?.unit_of_measurement || '';
    return String(unit).toLowerCase() === 'kw' ? 1000 : 1;
  }

  _getNumericState(entityId, factor = 1) {
    if (!entityId) return null;
    const st = this._hass?.states?.[entityId];
    if (!st || st.state === 'unavailable' || st.state === 'unknown') return null;
    const n = parseFloat(st.state);
    return Number.isNaN(n) ? null : n * factor;
  }

  _renderShell() {
    this.shadowRoot.innerHTML = `
      <style>
        :host {
          display: block;
          font-family: var(--paper-font-body1_-_font-family, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif);
          --wp-bg: var(--ha-card-background, var(--card-background-color, #ffffff));
          --wp-surface: var(--secondary-background-color, #f8fafc);
          --wp-border: var(--divider-color, #e2e8f0);
          --wp-muted: var(--secondary-text-color, #64748b);
          --wp-text: var(--primary-text-color, #0f172a);
          --wp-radius: var(--ha-card-border-radius, 16px);
          color: var(--wp-text);
        }
        ha-card {
          background: var(--wp-bg);
          border-radius: var(--wp-radius);
          border: 1px solid var(--wp-border);
          box-shadow: var(--ha-card-box-shadow, 0 2px 10px rgba(15, 23, 42, 0.04));
          padding: 16px;
          overflow: hidden;
          color: var(--wp-text);
        }

        /* Header */
        .header {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding-bottom: 12px;
          border-bottom: 1px solid var(--wp-border);
          margin-bottom: 14px;
        }
        .title-group {
          display: flex;
          align-items: center;
          gap: 10px;
          min-width: 0;
        }
        .title-icon {
          width: 38px;
          height: 38px;
          border-radius: 11px;
          background: rgba(37, 99, 235, 0.12);
          border: 1px solid rgba(37, 99, 235, 0.28);
          display: flex;
          align-items: center;
          justify-content: center;
          color: #2563eb;
          flex-shrink: 0;
        }
        .title-text h2 {
          margin: 0;
          font-size: 16px;
          font-weight: 700;
          color: var(--wp-text);
          line-height: 1.2;
          display: flex;
          align-items: center;
          gap: 8px;
          flex-wrap: wrap;
        }
        .subtitle {
          font-size: 12px;
          color: var(--wp-muted);
          margin-top: 2px;
          display: flex;
          align-items: center;
          gap: 8px;
        }
        .status-pill {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          padding: 2px 8px;
          border-radius: 999px;
          font-size: 11px;
          font-weight: 600;
          background: var(--wp-surface);
          color: var(--wp-text);
          cursor: pointer;
        }
        .status-dot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: #94a3b8;
        }

        /* Time Controls */
        .controls {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 6px;
        }
        .preset-group {
          display: inline-flex;
          background: var(--wp-surface);
          border: 1px solid var(--wp-border);
          border-radius: 10px;
          padding: 2px;
          gap: 2px;
        }
        .preset-btn {
          border: none;
          background: transparent;
          color: var(--wp-muted);
          font-size: 12px;
          font-weight: 600;
          padding: 5px 8px;
          border-radius: 7px;
          cursor: pointer;
          transition: all 0.15s ease;
        }
        .preset-btn:hover {
          background: var(--wp-border);
          color: var(--wp-text);
        }
        .preset-btn.active {
          background: #2563eb;
          color: #ffffff;
          box-shadow: 0 1px 3px rgba(37, 99, 235, 0.3);
        }
        .custom-range {
          display: inline-flex;
          align-items: center;
          background: var(--wp-surface);
          border: 1px solid var(--wp-border);
          border-radius: 10px;
          padding: 2px 4px 2px 8px;
          gap: 4px;
        }
        .custom-range input {
          width: 46px;
          border: none;
          background: transparent;
          font-size: 12px;
          font-weight: 600;
          color: var(--wp-text);
          text-align: right;
          outline: none;
          -moz-appearance: textfield;
        }
        .custom-range input::-webkit-outer-spin-button,
        .custom-range input::-webkit-inner-spin-button {
          -webkit-appearance: none;
          margin: 0;
        }
        .custom-range span {
          font-size: 11px;
          color: var(--wp-muted);
          font-weight: 600;
        }
        .icon-btn {
          border: 1px solid var(--wp-border);
          background: var(--wp-bg);
          color: var(--wp-text);
          border-radius: 8px;
          padding: 5px 8px;
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 4px;
          transition: all 0.15s ease;
        }
        .icon-btn:hover {
          background: var(--wp-surface);
        }
        .icon-btn.apply-btn {
          border: none;
          background: var(--wp-border);
          padding: 4px 7px;
          border-radius: 7px;
        }
        .icon-btn.apply-btn:hover {
          background: #2563eb;
          color: #ffffff;
        }
        .spin svg {
          animation: wp-spin 0.9s linear infinite;
        }
        @keyframes wp-spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }

        /* Empty State */
        .empty-state {
          display: none;
          text-align: center;
          padding: 28px 16px;
          background: var(--wp-surface);
          border: 1px dashed var(--wp-border);
          border-radius: 12px;
          color: var(--wp-muted);
          font-size: 13px;
          line-height: 1.5;
        }
        .empty-state.show {
          display: block;
        }
        .empty-state strong {
          display: block;
          color: var(--wp-text);
          font-size: 14px;
          margin-bottom: 4px;
        }

        /* KPI Bento Strip */
        .kpi-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(125px, 1fr));
          gap: 8px;
          margin-bottom: 14px;
        }
        .kpi-tile {
          background: var(--wp-surface);
          border: 1px solid var(--wp-border);
          border-radius: 12px;
          padding: 9px 11px;
          cursor: pointer;
          transition: all 0.15s ease;
          position: relative;
          overflow: hidden;
        }
        .kpi-tile:hover {
          border-color: #93c5fd;
          background: var(--wp-bg);
          box-shadow: 0 2px 6px rgba(37, 99, 235, 0.08);
        }
        .kpi-accent {
          position: absolute;
          top: 0;
          left: 0;
          width: 3px;
          height: 100%;
          background: #cbd5e1;
        }
        .kpi-label {
          font-size: 11px;
          font-weight: 600;
          color: var(--wp-muted);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          margin-bottom: 3px;
        }
        .kpi-val {
          font-size: 16px;
          font-weight: 700;
          color: var(--wp-text);
          line-height: 1.15;
          font-variant-numeric: tabular-nums;
          white-space: nowrap;
        }
        .kpi-sub {
          font-size: 11px;
          color: var(--wp-muted);
          margin-top: 2px;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          font-variant-numeric: tabular-nums;
        }

        /* Chart Panels */
        .charts-wrap {
          display: flex;
          flex-direction: column;
          gap: 10px;
          position: relative;
        }
        .panel {
          background: var(--wp-surface);
          border: 1px solid var(--wp-border);
          border-radius: 12px;
          padding: 10px 12px 8px 12px;
          position: relative;
        }
        .panel-head {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          margin-bottom: 6px;
        }
        .panel-title {
          font-size: 12px;
          font-weight: 700;
          color: var(--wp-text);
          letter-spacing: 0.01em;
          display: flex;
          align-items: center;
          gap: 6px;
        }
        .legend {
          display: flex;
          flex-wrap: wrap;
          gap: 5px;
        }
        .legend-chip {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          padding: 3px 8px;
          border-radius: 999px;
          background: var(--wp-bg);
          border: 1px solid var(--wp-border);
          font-size: 11px;
          font-weight: 600;
          color: var(--wp-text);
          cursor: pointer;
          user-select: none;
          transition: all 0.15s ease;
        }
        .legend-chip:hover {
          border-color: #94a3b8;
        }
        .legend-chip.off {
          opacity: 0.42;
          text-decoration: line-through;
        }
        .chip-line {
          width: 12px;
          height: 3px;
          border-radius: 2px;
          display: inline-block;
        }
        .chip-line.dashed {
          background: none !important;
          border-top: 2.5px dashed currentColor;
          height: 0;
        }

        .svg-box {
          width: 100%;
          position: relative;
          touch-action: pan-y;
          user-select: none;
        }
        .svg-box svg {
          display: block;
          width: 100%;
          height: auto;
          overflow: visible;
        }

        /* Status Bar Legend & Period KPIs */
        .state-summary,
        .period-summary {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 6px;
          margin-top: 6px;
          padding-top: 6px;
          border-top: 1px dashed var(--wp-border);
        }
        .state-badge {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          font-size: 11px;
          font-weight: 600;
          color: var(--wp-text);
          background: var(--wp-bg);
          border: 1px solid var(--wp-border);
          border-radius: 999px;
          padding: 2px 8px;
          font-variant-numeric: tabular-nums;
        }
        .period-badge {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          font-size: 11px;
          font-weight: 600;
          color: var(--wp-text);
          background: rgba(37, 99, 235, 0.1);
          border: 1px solid rgba(37, 99, 235, 0.25);
          border-radius: 999px;
          padding: 2px 9px;
          font-variant-numeric: tabular-nums;
        }
        .period-badge.cop {
          background: rgba(13, 148, 136, 0.12);
          border-color: rgba(13, 148, 136, 0.3);
        }
        .period-badge.defrost {
          background: rgba(6, 182, 212, 0.12);
          border-color: rgba(6, 182, 212, 0.3);
        }
        .state-swatch {
          width: 8px;
          height: 8px;
          border-radius: 3px;
          flex-shrink: 0;
        }

        /* Floating Tooltip */
        .tooltip {
          position: absolute;
          z-index: 20;
          pointer-events: none;
          background: rgba(15, 23, 42, 0.94);
          color: #f8fafc;
          border-radius: 10px;
          padding: 9px 11px;
          font-size: 11.5px;
          box-shadow: 0 8px 24px rgba(15, 23, 42, 0.25);
          min-width: 195px;
          max-width: 270px;
          backdrop-filter: blur(4px);
          display: none;
        }
        .tooltip.show {
          display: block;
        }
        .tt-time {
          font-weight: 700;
          font-size: 11.5px;
          color: #e2e8f0;
          padding-bottom: 5px;
          margin-bottom: 5px;
          border-bottom: 1px solid rgba(255, 255, 255, 0.14);
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 8px;
        }
        .tt-state {
          font-size: 10.5px;
          font-weight: 700;
          padding: 1px 6px;
          border-radius: 999px;
          color: #ffffff;
        }
        .tt-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          line-height: 1.5;
          font-variant-numeric: tabular-nums;
        }
        .tt-name {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          color: #cbd5e1;
        }
        .tt-dot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          flex-shrink: 0;
        }
        .tt-val {
          font-weight: 700;
          color: #ffffff;
        }
        .tt-divider {
          height: 1px;
          background: rgba(255, 255, 255, 0.1);
          margin: 4px 0;
        }

        .banner {
          padding: 10px 12px;
          border-radius: 10px;
          font-size: 12px;
          margin-bottom: 10px;
          display: none;
        }
        .banner.show {
          display: block;
        }
        .banner.error {
          background: #fef2f2;
          border: 1px solid #fecaca;
          color: #991b1b;
        }

        @media (max-width: 560px) {
          ha-card {
            padding: 12px;
          }
          .kpi-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 6px;
          }
          .kpi-tile {
            padding: 8px 9px;
          }
          .kpi-val {
            font-size: 14.5px;
          }
          .preset-btn {
            padding: 5px 6px;
            font-size: 11px;
          }
          .panel {
            padding: 8px 8px 6px 8px;
          }
          .controls {
            width: 100%;
            justify-content: space-between;
          }
        }
      </style>

      <ha-card>
        <div class="header">
          <div class="title-group">
            <div class="title-icon" aria-hidden="true">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline>
              </svg>
            </div>
            <div class="title-text">
              <h2>
                <span id="card-title"></span>
                <span class="status-pill" id="live-status-pill">
                  <span class="status-dot" id="live-status-dot"></span>
                  <span id="live-status-text">Lädt…</span>
                </span>
              </h2>
              <div class="subtitle">
                <span id="range-info">Zeitraum: 6 h</span>
                <span>•</span>
                <span id="updated-info">Stand: –</span>
              </div>
            </div>
          </div>

          <div class="controls" id="controls-bar">
            <div class="preset-group" id="preset-group"></div>
            <div class="custom-range" title="Zeitraum frei in Stunden wählen">
              <input type="number" id="custom-hours" min="0.5" max="1440" step="0.5" aria-label="Stunden" />
              <span>h</span>
              <button class="icon-btn apply-btn" id="apply-hours" title="Zeitraum anwenden">OK</button>
            </div>
            <button class="icon-btn" id="refresh-btn" title="Verlauf neu laden">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M21 12a9 9 0 1 1-2.64-6.36"></path>
                <polyline points="21 3 21 9 15 9"></polyline>
              </svg>
            </button>
          </div>
        </div>

        <div class="banner error" id="error-banner"></div>

        <div class="empty-state" id="empty-state">
          <strong>Keine Sensoren konfiguriert</strong>
          Wähle im visuellen Karten-Editor oder per YAML unter <code>entities:</code> mindestens einen Sensor aus. Leere Felder werden automatisch ausgeblendet.
        </div>

        <div class="kpi-grid" id="kpi-grid"></div>

        <div class="charts-wrap" id="charts-wrap">
          <div class="tooltip" id="tooltip"></div>

          <div class="panel" id="panel-temp">
            <div class="panel-head">
              <div class="panel-title" id="title-temp"></div>
              <div class="legend" data-panel="temp"></div>
            </div>
            <div class="svg-box" id="svg-temp"></div>
          </div>

          <div class="panel" id="panel-power">
            <div class="panel-head">
              <div class="panel-title" id="title-power"></div>
              <div class="legend" data-panel="power"></div>
            </div>
            <div class="svg-box" id="svg-power"></div>
            <div class="period-summary" id="period-summary"></div>
          </div>

          <div class="panel" id="panel-at">
            <div class="panel-head">
              <div class="panel-title" id="title-at"></div>
              <div class="legend" data-panel="at"></div>
            </div>
            <div class="svg-box" id="svg-at"></div>
            <div class="state-summary" id="state-summary"></div>
          </div>
        </div>
      </ha-card>
    `;

    this._bindEvents();
    this._updateHeaderControls();
    this._renderLegends();
    this._updatePanelVisibility();
    this._setupResizeObserver();
  }

  _bindEvents() {
    const root = this.shadowRoot;

    const presetGroup = root.getElementById('preset-group');
    presetGroup.innerHTML = PRESET_HOURS.map(
      (p) => `<button class="preset-btn" data-hours="${p.hours}">${p.label}</button>`
    ).join('');
    presetGroup.addEventListener('click', (ev) => {
      const btn = ev.target.closest('.preset-btn');
      if (!btn) return;
      const h = Number(btn.dataset.hours);
      if (h > 0) this._setHours(h);
    });

    const input = root.getElementById('custom-hours');
    const applyBtn = root.getElementById('apply-hours');
    const applyCustom = () => {
      const val = parseFloat(String(input.value).replace(',', '.'));
      if (!Number.isNaN(val) && val >= 0.5 && val <= 1440) {
        this._setHours(val);
      } else {
        input.value = this._hours;
      }
    };
    applyBtn.addEventListener('click', applyCustom);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') applyCustom();
    });

    root.getElementById('refresh-btn').addEventListener('click', () => {
      this._fetchHistory(true);
    });

    root.getElementById('kpi-grid').addEventListener('click', (ev) => {
      const tile = ev.target.closest('.kpi-tile');
      if (!tile) return;
      const ent = tile.dataset.entity;
      if (ent) this._fireMoreInfo(ent);
    });

    root.getElementById('live-status-pill').addEventListener('click', () => {
      if (this._entities.zustand) this._fireMoreInfo(this._entities.zustand);
    });
  }

  _updatePanelVisibility() {
    const root = this.shadowRoot;
    const anyConfigured = this._configuredEntityIds().length > 0;

    root.getElementById('empty-state').classList.toggle('show', !anyConfigured);
    root.getElementById('controls-bar').style.display = anyConfigured ? 'flex' : 'none';
    root.getElementById('charts-wrap').style.display = anyConfigured ? 'flex' : 'none';
    root.getElementById('live-status-pill').style.display = this._has('zustand') ? 'inline-flex' : 'none';

    // Panel 1: Hydraulik
    const hasTemp = ['vl_ist', 'vl_soll', 'rl_ist'].some((k) => this._has(k));
    root.getElementById('panel-temp').style.display = hasTemp ? 'block' : 'none';
    if (hasTemp) {
      const parts = [];
      if (this._has('vl_ist') || this._has('vl_soll')) parts.push('Vorlauf');
      if (this._has('rl_ist')) parts.push('Rücklauf');
      root.getElementById('title-temp').textContent = `Hydraulik – ${parts.join(' & ')} (°C)`;
    }

    // Panel 2: Leistung & Effizienz
    const hasPower = ['waermeleistung', 'leistung', 'lpc_limit', 'modulation'].some((k) => this._has(k));
    root.getElementById('panel-power').style.display = hasPower ? 'block' : 'none';
    if (hasPower) {
      const parts = [];
      if (this._has('leistung')) parts.push('Leistung (W)');
      if (this._has('waermeleistung')) parts.push('Wärme (W)');
      if (this._has('lpc_limit')) parts.push('LPC (W)');
      if (this._has('modulation')) parts.push('Modulation (%)');
      if (this._has('cop')) parts.push('COP');
      root.getElementById('title-power').textContent = parts.join(', ');
    }

    // Panel 3: Außentemperatur, Lufteintritt & Zustand
    const hasAtTemp = ['at_aktuell', 'at_geglattet', 'lufteintritt'].some((k) => this._has(k));
    const hasState = this._has('zustand');
    root.getElementById('panel-at').style.display = hasAtTemp || hasState ? 'block' : 'none';
    if (hasAtTemp || hasState) {
      const parts = [];
      if (this._has('at_aktuell') || this._has('at_geglattet')) parts.push('Außentemperatur');
      if (this._has('lufteintritt')) parts.push('Lufteintritt');
      const tempLabel = parts.length > 0 ? `${parts.join(' & ')} (°C)` : '';
      const fullTitle = [tempLabel, hasState ? 'Betriebszustand' : ''].filter(Boolean).join(' & ');
      root.getElementById('title-at').textContent = fullTitle;
    }
  }

  _renderLegends() {
    const root = this.shadowRoot;
    ['temp', 'power', 'at'].forEach((panel) => {
      const el = root.querySelector(`.legend[data-panel="${panel}"]`);
      if (!el) return;
      const keys = Object.keys(SERIES_META).filter(
        (k) => SERIES_META[k].panel === panel && this._has(k)
      );
      el.style.display = keys.length > 0 ? 'flex' : 'none';
      el.innerHTML = keys
        .map((k) => {
          const m = SERIES_META[k];
          const off = !this._visible[k] ? 'off' : '';
          const dashClass = m.dashed ? 'dashed' : '';
          return `
            <button class="legend-chip ${off}" data-series="${k}" type="button">
              <span class="chip-line ${dashClass}" style="background:${m.color};color:${m.color}"></span>
              <span>${m.label}</span>
            </button>
          `;
        })
        .join('');

      el.onclick = (ev) => {
        const chip = ev.target.closest('.legend-chip');
        if (!chip) return;
        const k = chip.dataset.series;
        this._visible[k] = !this._visible[k];
        chip.classList.toggle('off', !this._visible[k]);
        this._renderCharts();
      };
    });
  }

  _updateHeaderControls() {
    const root = this.shadowRoot;
    root.getElementById('card-title').textContent = this._title;
    root.getElementById('custom-hours').value = this._hours;

    const labelHours =
      this._hours >= 24 && this._hours % 24 === 0
        ? `${this._hours / 24} Tage`
        : `${fmtNum(this._hours, this._hours % 1 === 0 ? 0 : 1)} h`;
    root.getElementById('range-info').textContent = `Zeitraum: ${labelHours}`;

    root.querySelectorAll('.preset-btn').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.hours) === this._hours);
    });
  }

  _setHours(hours) {
    this._hours = hours;
    this._updateHeaderControls();
    this._fetchHistory(true);
  }

  _updateKPIs() {
    if (!this._hass) return;
    const root = this.shadowRoot;
    const e = this._entities;

    // Live-Status im Header nur aktualisieren, wenn konfiguriert
    if (this._has('zustand')) {
      const rawState = this._hass.states?.[e.zustand]?.state;
      const stInfo = classifyState(rawState);
      root.getElementById('live-status-text').textContent = stInfo.label;
      root.getElementById('live-status-dot').style.background = stInfo.color;
      const pill = root.getElementById('live-status-pill');
      pill.style.background = `${stInfo.color}22`;
      pill.style.color = stInfo.textColor;
    }

    const tiles = [];

    const vlIst = this._getNumericState(e.vl_ist);
    const vlSoll = this._getNumericState(e.vl_soll);
    const rlIst = this._getNumericState(e.rl_ist);
    const power = this._getNumericState(e.leistung, this._getPowerFactor(e.leistung));
    const heat = this._getNumericState(e.waermeleistung, this._getPowerFactor(e.waermeleistung));
    const lpc = this._getNumericState(e.lpc_limit, this._getPowerFactor(e.lpc_limit));
    const mod = this._getNumericState(e.modulation);
    const at = this._getNumericState(e.at_aktuell);
    const at65 = this._getNumericState(e.at_geglattet);
    const airIn = this._getNumericState(e.lufteintritt);

    // 1. Vorlauf
    if (this._has('vl_ist') || this._has('vl_soll')) {
      const both = this._has('vl_ist') && this._has('vl_soll');
      tiles.push({
        entity: e.vl_ist || e.vl_soll,
        accent: '#ef4444',
        label: both ? 'Vorlauf Ist / Soll' : this._has('vl_ist') ? 'Vorlauf Ist' : 'Vorlauf Soll',
        val: this._has('vl_ist')
          ? (vlIst !== null ? `${fmtNum(vlIst, 1)} °C` : '–')
          : (vlSoll !== null ? `${fmtNum(vlSoll, 1)} °C` : '–'),
        sub: both ? `Soll: ${vlSoll !== null ? `${fmtNum(vlSoll, 1)} °C` : '–'}` : '',
      });
    }

    // 2. Rücklauf & Spreizung
    if (this._has('rl_ist')) {
      const showDt = this._has('vl_ist');
      const dt = vlIst !== null && rlIst !== null ? vlIst - rlIst : null;
      tiles.push({
        entity: e.rl_ist,
        accent: '#2563eb',
        label: showDt ? 'Rücklauf / ΔT' : 'Rücklauf Ist',
        val: rlIst !== null ? `${fmtNum(rlIst, 1)} °C` : '–',
        sub: showDt ? `ΔT: ${dt !== null ? `${fmtNum(dt, 1)} K` : '–'}` : '',
      });
    }

    // 3. El. Leistung / LPC
    if (this._has('leistung') || this._has('lpc_limit')) {
      const both = this._has('leistung') && this._has('lpc_limit');
      let lpcSub = '';
      if (both) {
        if (lpc !== null) {
          const diff = power !== null ? lpc - power : null;
          lpcSub = diff !== null && diff <= 50 ? `LPC ${fmtWatts(lpc)} (Limit)` : `LPC: ${fmtWatts(lpc)}`;
        } else {
          lpcSub = 'LPC: –';
        }
      }
      tiles.push({
        entity: e.leistung || e.lpc_limit,
        accent: '#10b981',
        label: both ? 'El. Leistung / LPC' : this._has('leistung') ? 'El. Leistung' : 'LPC-Limit',
        val: this._has('leistung')
          ? (power !== null ? fmtWatts(power) : '–')
          : (lpc !== null ? fmtWatts(lpc) : '–'),
        sub: lpcSub,
      });
    }

    // 4. Wärmeleistung / COP
    if (this._has('waermeleistung')) {
      const showCop = this._has('cop');
      const cop = heat !== null && power !== null && power > COP_MIN_POWER_W ? heat / power : null;
      tiles.push({
        entity: e.waermeleistung,
        accent: '#f59e0b',
        label: showCop ? 'Wärme / COP' : 'Wärmeleistung',
        val: heat !== null ? fmtWatts(heat) : '–',
        sub: showCop ? `COP: ${cop !== null ? fmtNum(cop, 2) : '–'}` : '',
      });
    }

    // 5. Modulation
    if (this._has('modulation')) {
      tiles.push({
        entity: e.modulation,
        accent: '#7c3aed',
        label: 'Modulation',
        val: mod !== null ? `${fmtNum(mod, 0)} %` : '–',
        sub: mod !== null && mod > 0 ? 'Aktiv' : 'Aus / Standby',
      });
    }

    // 6. Außen / Geglättet / Lufteintritt
    if (this._has('at_aktuell') || this._has('at_geglattet') || this._has('lufteintritt')) {
      let primaryEntity = e.at_aktuell || e.at_geglattet || e.lufteintritt;
      let primaryVal = this._has('at_aktuell') ? at : this._has('at_geglattet') ? at65 : airIn;
      const subParts = [];

      if (this._has('at_aktuell')) {
        if (this._has('at_geglattet')) subParts.push(`Gegl.: ${at65 !== null ? `${fmtNum(at65, 1)}°` : '–'}`);
        if (this._has('lufteintritt')) subParts.push(`Luft: ${airIn !== null ? `${fmtNum(airIn, 1)}°` : '–'}`);
      } else if (this._has('at_geglattet')) {
        if (this._has('lufteintritt')) subParts.push(`Luft: ${airIn !== null ? `${fmtNum(airIn, 1)}°` : '–'}`);
      }

      const label = this._has('at_aktuell') && this._has('lufteintritt')
        ? 'Außen / Luftein.'
        : this._has('at_aktuell')
          ? 'Außentemperatur'
          : this._has('at_geglattet')
            ? 'AT geglättet'
            : 'Lufteintritt';

      tiles.push({
        entity: primaryEntity,
        accent: '#0ea5e9',
        label,
        val: primaryVal !== null ? `${fmtNum(primaryVal, 1)} °C` : '–',
        sub: subParts.join(' · '),
      });
    }

    const grid = root.getElementById('kpi-grid');
    if (tiles.length === 0) {
      grid.style.display = 'none';
      grid.innerHTML = '';
      return;
    }

    grid.style.display = 'grid';
    grid.innerHTML = tiles
      .map(
        (t) => `
          <div class="kpi-tile" data-entity="${t.entity}">
            <div class="kpi-accent" style="background:${t.accent}"></div>
            <div class="kpi-label">${t.label}</div>
            <div class="kpi-val">${t.val}</div>
            ${t.sub ? `<div class="kpi-sub">${t.sub}</div>` : ''}
          </div>
        `
      )
      .join('');
  }

  async _fetchHistory(showSpinner = false) {
    if (!this._hass) return;
    const entityIds = this._configuredEntityIds();
    const errBanner = this.shadowRoot.getElementById('error-banner');
    const refreshBtn = this.shadowRoot.getElementById('refresh-btn');

    if (entityIds.length === 0) {
      this._history = {};
      this._stateSegments = [];
      this._periodStats = { heatKwh: null, elKwh: null, avgCop: null, defrostCount: null };
      errBanner.classList.remove('show');
      this.shadowRoot.getElementById('updated-info').textContent = 'Stand: –';
      return;
    }

    const seq = ++this._fetchSeq;
    if (showSpinner && refreshBtn) refreshBtn.classList.add('spin');

    const endMs = Date.now();
    const startMs = endMs - this._hours * 3600 * 1000;
    this._timeRange = { start: startMs, end: endMs };

    const startIso = new Date(startMs).toISOString();
    const endIso = new Date(endMs).toISOString();

    try {
      let rawByEntity = {};
      let wsSuccess = false;

      if (typeof this._hass.callWS === 'function') {
        try {
          const wsRes = await this._hass.callWS({
            type: 'history/history_during_period',
            start_time: startIso,
            end_time: endIso,
            entity_ids: entityIds,
            minimal_response: true,
            no_attributes: true,
            significant_changes_only: this._hours > 24,
          });
          if (wsRes && typeof wsRes === 'object') {
            rawByEntity = wsRes;
            wsSuccess = true;
          }
        } catch (_wsErr) {
          wsSuccess = false;
        }
      }

      if (!wsSuccess) {
        const url =
          `history/period/${encodeURIComponent(startIso)}` +
          `?end_time=${encodeURIComponent(endIso)}` +
          `&filter_entity_id=${encodeURIComponent(entityIds.join(','))}` +
          `&minimal_response=1&no_attributes=1`;
        const restRes = await this._hass.callApi('GET', url);
        if (Array.isArray(restRes)) {
          restRes.forEach((arr) => {
            if (Array.isArray(arr) && arr.length > 0 && arr[0].entity_id) {
              rawByEntity[arr[0].entity_id] = arr;
            }
          });
        }
      }

      if (seq !== this._fetchSeq) return;

      this._processHistory(rawByEntity, startMs, endMs);
      this._lastFetch = Date.now();
      this._error = null;
      errBanner.classList.remove('show');
      const nowStr = new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
      this.shadowRoot.getElementById('updated-info').textContent = `Stand: ${nowStr}`;
      this._renderCharts();
    } catch (err) {
      if (seq !== this._fetchSeq) return;
      this._error = err?.message || String(err);
      errBanner.textContent = `Verlauf konnte nicht geladen werden: ${this._error}`;
      errBanner.classList.add('show');
    } finally {
      if (seq === this._fetchSeq && refreshBtn) {
        refreshBtn.classList.remove('spin');
      }
    }
  }

  _normalizeRecords(records) {
    if (!Array.isArray(records)) return [];
    const out = [];
    for (const r of records) {
      const state = r.s !== undefined ? r.s : r.state;
      let t = null;
      if (typeof r.lu === 'number') t = r.lu * 1000;
      else if (typeof r.lc === 'number') t = r.lc * 1000;
      else if (r.last_updated) t = Date.parse(r.last_updated);
      else if (r.last_changed) t = Date.parse(r.last_changed);
      if (t !== null && !Number.isNaN(t)) {
        out.push({ t, state });
      }
    }
    out.sort((a, b) => a.t - b.t);
    return out;
  }

  _integrateKwhFromWatts(pts, endMs) {
    if (!pts || pts.length < 2) return 0;
    let wh = 0;
    for (let i = 0; i < pts.length; i++) {
      if (pts[i].v === null || pts[i].v <= 0) continue;
      const t0 = pts[i].t;
      const t1 = i + 1 < pts.length ? pts[i + 1].t : endMs;
      const dtH = Math.max(0, (t1 - t0) / 3600000);
      if (dtH > 0 && dtH < 6) wh += pts[i].v * dtH;
    }
    return wh / 1000;
  }

  _processHistory(rawByEntity, startMs, endMs) {
    const pFactor = this._getPowerFactor(this._entities.leistung);
    const hFactor = this._getPowerFactor(this._entities.waermeleistung);
    const lpcFactor = this._getPowerFactor(this._entities.lpc_limit);

    const rawPowerPts = {};
    this._history = {};

    Object.keys(SERIES_META).forEach((key) => {
      if (SERIES_META[key].computed) return;
      const entId = this._entities[key];
      if (!entId) return;

      const factor =
        key === 'leistung' ? pFactor :
        key === 'waermeleistung' ? hFactor :
        key === 'lpc_limit' ? lpcFactor : 1;
      const recs = this._normalizeRecords(rawByEntity[entId]);
      const pts = [];

      for (const r of recs) {
        const t = Math.max(startMs, Math.min(endMs, r.t));
        if (r.state === 'unavailable' || r.state === 'unknown' || r.state === null || r.state === '') {
          pts.push({ t, v: null });
        } else {
          const n = parseFloat(r.state);
          pts.push({ t, v: Number.isNaN(n) ? null : n * factor });
        }
      }

      const liveVal = this._getNumericState(entId, factor);
      if (pts.length === 0 && liveVal !== null) {
        pts.push({ t: startMs, v: liveVal }, { t: endMs, v: liveVal });
      } else if (pts.length > 0) {
        const last = pts[pts.length - 1];
        if (last.t < endMs) {
          pts.push({ t: endMs, v: liveVal !== null ? liveVal : last.v });
        }
      }

      if (key === 'leistung' || key === 'waermeleistung') {
        rawPowerPts[key] = pts;
      }
      this._history[key] = SERIES_META[key].step ? pts : downsampleMinMax(pts, 440);
    });

    // COP nur berechnen, wenn Wärme- und El.-Leistung konfiguriert sind
    if (this._has('cop')) {
      const heatPts = rawPowerPts.waermeleistung || [];
      const elPts = rawPowerPts.leistung || [];
      const copPts = [];
      if (heatPts.length > 0 && elPts.length > 0) {
        let j = 0;
        for (const hp of heatPts) {
          if (hp.v === null) {
            copPts.push({ t: hp.t, v: null });
            continue;
          }
          while (j + 1 < elPts.length && elPts[j + 1].t <= hp.t) j++;
          const ep = elPts[j];
          if (ep && ep.v !== null && ep.v > COP_MIN_POWER_W && hp.v >= 0) {
            copPts.push({ t: hp.t, v: Math.min(8, hp.v / ep.v) });
          } else {
            copPts.push({ t: hp.t, v: null });
          }
        }
      }
      this._history.cop = downsampleMinMax(copPts, 440);
    }

    // Betriebszustand-Segmente nur wenn konfiguriert
    const segs = [];
    if (this._has('zustand')) {
      const stateEnt = this._entities.zustand;
      const stateRecs = this._normalizeRecords(rawByEntity[stateEnt]);

      if (stateRecs.length === 0) {
        const liveRaw = this._hass?.states?.[stateEnt]?.state;
        const info = classifyState(liveRaw);
        segs.push({ start: startMs, end: endMs, raw: liveRaw, ...info });
      } else {
        for (let i = 0; i < stateRecs.length; i++) {
          const cur = stateRecs[i];
          const nextT = i + 1 < stateRecs.length ? stateRecs[i + 1].t : endMs;
          const s = Math.max(startMs, cur.t);
          const e = Math.min(endMs, nextT);
          if (e <= s) continue;
          const info = classifyState(cur.state);
          if (segs.length > 0 && segs[segs.length - 1].key === info.key && Math.abs(segs[segs.length - 1].end - s) < 2000) {
            segs[segs.length - 1].end = e;
          } else {
            segs.push({ start: s, end: e, raw: cur.state, ...info });
          }
        }

        // Eventuelle Lücke am Anfang des Zeitraums sauber als Unbekannt auffüllen
        if (segs.length > 0 && segs[0].start > startMs + 1000) {
          segs.unshift({
            start: startMs,
            end: segs[0].start,
            raw: null,
            ...classifyState(null),
          });
        }
      }
    }
    this._stateSegments = segs;

    // Zeitraum-Kennzahlen
    const heatKwh = this._has('waermeleistung') ? this._integrateKwhFromWatts(rawPowerPts.waermeleistung, endMs) : null;
    const elKwh = this._has('leistung') ? this._integrateKwhFromWatts(rawPowerPts.leistung, endMs) : null;
    const avgCop = heatKwh !== null && elKwh !== null && elKwh > 0.05 ? heatKwh / elKwh : null;
    const defrostCount = this._has('zustand') ? segs.filter((s) => s.key === 'defrost').length : null;
    this._periodStats = { heatKwh, elKwh, avgCop, defrostCount };
  }

  _getPlotMetrics() {
    const W = Math.max(280, this._chartWidth - 24);
    const compact = W < 440;
    const hasWattSeries = ['waermeleistung', 'leistung', 'lpc_limit'].some((k) => this._has(k));
    const hasRightAxis = hasWattSeries && this._has('modulation');
    return {
      W,
      padL: compact ? 38 : 46,
      padR: hasRightAxis ? (compact ? 34 : 44) : 14,
      padT: 10,
      padB: 22,
      compact,
      hasWattSeries,
      hasRightAxis,
    };
  }

  _computeBounds(keys, minSpan = 2, clampZeroMin = false, fixedRange = null) {
    if (fixedRange) return fixedRange;
    let min = Infinity;
    let max = -Infinity;
    keys.forEach((k) => {
      if (!this._has(k) || !this._visible[k]) return;
      const pts = this._history[k] || [];
      for (const p of pts) {
        if (p.v !== null && !Number.isNaN(p.v)) {
          if (p.v < min) min = p.v;
          if (p.v > max) max = p.v;
        }
      }
    });
    if (!Number.isFinite(min) || !Number.isFinite(max)) {
      return clampZeroMin ? { min: 0, max: 100 } : { min: 0, max: 40 };
    }
    if (max - min < minSpan) {
      const mid = (max + min) / 2;
      min = mid - minSpan / 2;
      max = mid + minSpan / 2;
    }
    const pad = (max - min) * 0.1;
    min -= pad;
    max += pad;
    if (clampZeroMin && min < 0) min = 0;
    return { min, max };
  }

  _buildLinePath(pts, xScale, yScale, step = false) {
    if (!pts || pts.length === 0) return '';
    let d = '';
    let prevValid = null;

    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (p.v === null) {
        prevValid = null;
        continue;
      }
      const x = xScale(p.t);
      const y = yScale(p.v);
      if (!prevValid) {
        d += `M${x.toFixed(1)},${y.toFixed(1)}`;
      } else if (step) {
        d += `H${x.toFixed(1)}V${y.toFixed(1)}`;
      } else {
        d += `L${x.toFixed(1)},${y.toFixed(1)}`;
      }
      prevValid = { x, y };
    }
    return d;
  }

  _buildAreaPath(pts, xScale, yScale, baseY) {
    if (!pts || pts.length < 2) return '';
    let d = '';
    let seg = [];

    const flush = () => {
      if (seg.length < 2) {
        seg = [];
        return;
      }
      const firstX = xScale(seg[0].t).toFixed(1);
      const lastX = xScale(seg[seg.length - 1].t).toFixed(1);
      d += `M${firstX},${baseY.toFixed(1)}`;
      for (const p of seg) {
        d += `L${xScale(p.t).toFixed(1)},${yScale(p.v).toFixed(1)}`;
      }
      d += `L${lastX},${baseY.toFixed(1)}Z`;
      seg = [];
    };

    for (const p of pts) {
      if (p.v === null) flush();
      else seg.push(p);
    }
    flush();
    return d;
  }

  _renderStateBands(xScale, padT, plotH) {
    let html = '';
    for (const seg of this._stateSegments) {
      if (!seg.band) continue;
      const x1 = xScale(seg.start);
      const x2 = xScale(seg.end);
      if (x2 - x1 < 0.8) continue;
      html += `<rect x="${x1.toFixed(1)}" y="${padT}" width="${(x2 - x1).toFixed(1)}" height="${plotH}" fill="${seg.band}" />`;
    }
    return html;
  }

  _renderTimeTicks(xScale, startMs, endMs, padT, plotH, compact) {
    const count = compact ? 4 : 6;
    let html = '';
    for (let i = 0; i <= count; i++) {
      const t = startMs + ((endMs - startMs) * i) / count;
      const x = xScale(t);
      const anchor = i === 0 ? 'start' : i === count ? 'end' : 'middle';
      html += `
        <line x1="${x.toFixed(1)}" y1="${padT}" x2="${x.toFixed(1)}" y2="${padT + plotH}" stroke="var(--wp-border)" stroke-width="1" stroke-dasharray="2,3" />
        <text x="${x.toFixed(1)}" y="${padT + plotH + 15}" text-anchor="${anchor}" font-size="10" fill="var(--wp-muted)">${fmtTickTime(t, this._hours)}</text>
      `;
    }
    return html;
  }

  _renderYTicks(bounds, yScale, padL, plotW, unit, decimals = 0, alignRight = false, xRight = 0, color = 'var(--wp-muted)') {
    const steps = 4;
    let html = '';
    for (let i = 0; i <= steps; i++) {
      const val = bounds.min + ((bounds.max - bounds.min) * i) / steps;
      const y = yScale(val);
      if (!alignRight) {
        html += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${padL + plotW}" y2="${y.toFixed(1)}" stroke="var(--wp-border)" stroke-width="1" />`;
        html += `<text x="${padL - 6}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" font-size="10" fill="${color}">${fmtNum(val, decimals)}${unit}</text>`;
      } else {
        html += `<text x="${xRight + 6}" y="${(y + 3.5).toFixed(1)}" text-anchor="start" font-size="10" fill="${color}">${fmtNum(val, decimals)}${unit}</text>`;
      }
    }
    return html;
  }

  _renderCharts() {
    if (this._configuredEntityIds().length === 0) return;

    const { W, padL, padR, padT, padB, compact, hasWattSeries, hasRightAxis } = this._getPlotMetrics();
    const plotW = Math.max(100, W - padL - padR);
    const { start: startMs, end: endMs } = this._timeRange;
    const span = Math.max(1, endMs - startMs);
    const xScale = (t) => padL + ((t - startMs) / span) * plotW;

    // --- Panel 1: Hydraulik ---
    const tempKeys = ['rl_ist', 'vl_soll', 'vl_ist'].filter((k) => this._has(k));
    const tempBox = this.shadowRoot.getElementById('svg-temp');
    if (tempKeys.length > 0) {
      const hTemp = compact ? 155 : 175;
      const pTempH = hTemp - padT - padB;
      const tempBounds = this._computeBounds(tempKeys, 4, false);
      const yTemp = (v) => padT + pTempH - ((v - tempBounds.min) / Math.max(0.1, tempBounds.max - tempBounds.min)) * pTempH;

      let svgTemp = `<svg viewBox="0 0 ${W} ${hTemp}" data-panel="temp">`;
      svgTemp += this._renderStateBands(xScale, padT, pTempH);
      svgTemp += this._renderYTicks(tempBounds, yTemp, padL, plotW, '°', 0);
      svgTemp += this._renderTimeTicks(xScale, startMs, endMs, padT, pTempH, compact);

      tempKeys.forEach((k) => {
        if (!this._visible[k]) return;
        const m = SERIES_META[k];
        const d = this._buildLinePath(this._history[k], xScale, yTemp, m.step);
        if (!d) return;
        const dash = m.dashed ? 'stroke-dasharray="5,4"' : '';
        const sw = k === 'vl_ist' ? 1.6 : 1.4;
        svgTemp += `<path d="${d}" fill="none" stroke="${m.color}" stroke-width="${sw}" ${dash} stroke-linejoin="round" stroke-linecap="round" />`;
      });

      svgTemp += `<line class="crosshair" x1="0" y1="${padT}" x2="0" y2="${padT + pTempH}" stroke="var(--wp-text)" stroke-width="1" stroke-dasharray="3,2" opacity="0" />`;
      svgTemp += `<rect class="hit-area" x="${padL}" y="${padT}" width="${plotW}" height="${pTempH}" fill="transparent" />`;
      svgTemp += `</svg>`;
      tempBox.innerHTML = svgTemp;
    } else {
      tempBox.innerHTML = '';
    }

    // --- Panel 2: Leistung, Wärme, LPC, Modulation & COP ---
    const powerKeys = ['waermeleistung', 'leistung', 'lpc_limit', 'modulation', 'cop'].filter((k) => this._has(k));
    const powBox = this.shadowRoot.getElementById('svg-power');
    if (powerKeys.length > 0) {
      const hPow = compact ? 155 : 172;
      const pPowH = hPow - padT - padB;
      const powBounds = this._computeBounds(['waermeleistung', 'leistung', 'lpc_limit'], 500, true);
      powBounds.min = 0;
      const yPow = (v) => padT + pPowH - ((v - powBounds.min) / Math.max(1, powBounds.max - powBounds.min)) * pPowH;
      const modBounds = { min: 0, max: 100 };
      const yMod = (v) => padT + pPowH - (Math.max(0, Math.min(100, v)) / 100) * pPowH;
      const yCop = (v) => padT + pPowH - (Math.max(0, Math.min(8, v)) / 8) * pPowH;

      let svgPow = `<svg viewBox="0 0 ${W} ${hPow}" data-panel="power">`;
      svgPow += `<defs><linearGradient id="wpPowGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#10b981" stop-opacity="0.22"/><stop offset="100%" stop-color="#10b981" stop-opacity="0.02"/></linearGradient></defs>`;
      svgPow += this._renderStateBands(xScale, padT, pPowH);

      if (hasWattSeries) {
        svgPow += this._renderYTicks(powBounds, yPow, padL, plotW, '', 0, false, 0, 'var(--wp-muted)');
        if (hasRightAxis) {
          svgPow += this._renderYTicks(modBounds, yMod, padL, plotW, '%', 0, true, padL + plotW, '#7c3aed');
        }
      } else if (this._has('modulation')) {
        svgPow += this._renderYTicks(modBounds, yMod, padL, plotW, '%', 0, false, 0, '#7c3aed');
      }

      svgPow += this._renderTimeTicks(xScale, startMs, endMs, padT, pPowH, compact);

      if (this._has('leistung') && this._visible.leistung) {
        const areaD = this._buildAreaPath(this._history.leistung, xScale, yPow, padT + pPowH);
        if (areaD) svgPow += `<path d="${areaD}" fill="url(#wpPowGrad)" />`;
        const lineD = this._buildLinePath(this._history.leistung, xScale, yPow, false);
        if (lineD) svgPow += `<path d="${lineD}" fill="none" stroke="#10b981" stroke-width="1.5" stroke-linejoin="round" />`;
      }
      if (this._has('waermeleistung') && this._visible.waermeleistung) {
        const heatD = this._buildLinePath(this._history.waermeleistung, xScale, yPow, false);
        if (heatD) svgPow += `<path d="${heatD}" fill="none" stroke="#f59e0b" stroke-width="1.5" stroke-linejoin="round" />`;
      }
      if (this._has('lpc_limit') && this._visible.lpc_limit) {
        const lpcD = this._buildLinePath(this._history.lpc_limit, xScale, yPow, true);
        if (lpcD) svgPow += `<path d="${lpcD}" fill="none" stroke="#dc2626" stroke-width="1.4" stroke-dasharray="5,4" />`;
      }
      if (this._has('modulation') && this._visible.modulation) {
        const modD = this._buildLinePath(this._history.modulation, xScale, yMod, false);
        if (modD) svgPow += `<path d="${modD}" fill="none" stroke="#7c3aed" stroke-width="1.4" stroke-linejoin="round" />`;
      }
      if (this._has('cop') && this._visible.cop) {
        const copD = this._buildLinePath(this._history.cop, xScale, yCop, false);
        if (copD) svgPow += `<path d="${copD}" fill="none" stroke="#0d9488" stroke-width="1.4" stroke-linejoin="round" />`;
      }

      svgPow += `<line class="crosshair" x1="0" y1="${padT}" x2="0" y2="${padT + pPowH}" stroke="var(--wp-text)" stroke-width="1" stroke-dasharray="3,2" opacity="0" />`;
      svgPow += `<rect class="hit-area" x="${padL}" y="${padT}" width="${plotW}" height="${pPowH}" fill="transparent" />`;
      svgPow += `</svg>`;
      powBox.innerHTML = svgPow;
    } else {
      powBox.innerHTML = '';
    }

    // --- Panel 3: Außentemperatur, Lufteintritt & Betriebszustand ---
    const atKeys = ['lufteintritt', 'at_aktuell', 'at_geglattet'].filter((k) => this._has(k));
    const hasState = this._has('zustand');
    const atBox = this.shadowRoot.getElementById('svg-at');

    if (atKeys.length > 0 || hasState) {
      const stateBarH = hasState ? (atKeys.length > 0 ? 18 : 22) : 0;
      const stateGap = hasState && atKeys.length > 0 ? 8 : 0;
      const hAt = atKeys.length > 0
        ? (compact ? (hasState ? 148 : 130) : (hasState ? 162 : 144))
        : (padT + stateBarH + padB + 4);
      const pAtH = atKeys.length > 0 ? (hAt - padT - padB - stateBarH - stateGap) : 0;

      let svgAt = `<svg viewBox="0 0 ${W} ${hAt}" data-panel="at">`;

      if (atKeys.length > 0) {
        const atBounds = this._computeBounds(atKeys, 3, false);
        const yAt = (v) => padT + pAtH - ((v - atBounds.min) / Math.max(0.1, atBounds.max - atBounds.min)) * pAtH;

        svgAt += this._renderStateBands(xScale, padT, pAtH);
        svgAt += this._renderYTicks(atBounds, yAt, padL, plotW, '°', 1);

        if (atBounds.min < 0 && atBounds.max > 0) {
          const yZero = yAt(0);
          svgAt += `<line x1="${padL}" y1="${yZero.toFixed(1)}" x2="${padL + plotW}" y2="${yZero.toFixed(1)}" stroke="#0284c7" stroke-width="1" stroke-dasharray="4,3" opacity="0.65" />`;
        }

        atKeys.forEach((k) => {
          if (!this._visible[k]) return;
          const m = SERIES_META[k];
          const d = this._buildLinePath(this._history[k], xScale, yAt, false);
          if (!d) return;
          const dash = m.dashed ? 'stroke-dasharray="4,3"' : '';
          const sw = k === 'at_geglattet' ? 1.6 : 1.4;
          svgAt += `<path d="${d}" fill="none" stroke="${m.color}" stroke-width="${sw}" ${dash} stroke-linejoin="round" />`;
        });
      }

      if (hasState) {
        const barY = padT + pAtH + stateGap;
        svgAt += `<text x="${padL - 6}" y="${barY + (stateBarH / 2) + 3.5}" text-anchor="end" font-size="9.5" font-weight="600" fill="var(--wp-muted)">Status</text>`;
        svgAt += `<rect x="${padL}" y="${barY}" width="${plotW}" height="${stateBarH}" rx="4" fill="var(--wp-border)" />`;
        svgAt += `<clipPath id="wpStateClip"><rect x="${padL}" y="${barY}" width="${plotW}" height="${stateBarH}" rx="4" /></clipPath>`;
        svgAt += `<g clip-path="url(#wpStateClip)">`;
        for (const seg of this._stateSegments) {
          const x1 = xScale(seg.start);
          const x2 = xScale(seg.end);
          const sw = Math.max(0.8, x2 - x1);
          svgAt += `<rect x="${x1.toFixed(1)}" y="${barY}" width="${sw.toFixed(1)}" height="${stateBarH}" fill="${seg.color}" />`;
        }
        svgAt += `</g>`;
      }

      const totalPlotH = pAtH + stateGap + stateBarH;
      svgAt += this._renderTimeTicks(xScale, startMs, endMs, padT, totalPlotH, compact);
      svgAt += `<line class="crosshair" x1="0" y1="${padT}" x2="0" y2="${padT + totalPlotH}" stroke="var(--wp-text)" stroke-width="1" stroke-dasharray="3,2" opacity="0" />`;
      svgAt += `<rect class="hit-area" x="${padL}" y="${padT}" width="${plotW}" height="${totalPlotH}" fill="transparent" />`;
      svgAt += `</svg>`;
      atBox.innerHTML = svgAt;
    } else {
      atBox.innerHTML = '';
    }

    this._renderPeriodSummary();
    this._renderStateSummary(span);
    this._bindChartHover(padL, plotW, W);
  }

  _renderPeriodSummary() {
    const el = this.shadowRoot.getElementById('period-summary');
    if (!el) return;
    const { heatKwh, elKwh, avgCop, defrostCount } = this._periodStats;
    const badges = [];

    if (heatKwh !== null) badges.push(`<span class="period-badge">Wärme: ${fmtNum(heatKwh, 1)} kWh</span>`);
    if (elKwh !== null) badges.push(`<span class="period-badge">Strom: ${fmtNum(elKwh, 1)} kWh</span>`);
    if (this._has('cop')) badges.push(`<span class="period-badge cop">Ø COP: ${avgCop !== null ? fmtNum(avgCop, 2) : '–'}</span>`);
    if (defrostCount !== null) badges.push(`<span class="period-badge defrost">❄ Abtauungen: ${defrostCount}×</span>`);

    el.style.display = badges.length > 0 ? 'flex' : 'none';
    el.innerHTML = badges.join('');
  }

  _renderStateSummary(totalSpanMs) {
    const el = this.shadowRoot.getElementById('state-summary');
    if (!el) return;
    if (!this._has('zustand') || this._stateSegments.length === 0) {
      el.style.display = 'none';
      el.innerHTML = '';
      return;
    }

    const totals = new Map();
    for (const seg of this._stateSegments) {
      const dur = Math.max(0, seg.end - seg.start);
      const cur = totals.get(seg.key) || { label: seg.label, color: seg.color, ms: 0 };
      cur.ms += dur;
      totals.set(seg.key, cur);
    }
    const items = Array.from(totals.values()).sort((a, b) => b.ms - a.ms);
    el.style.display = 'flex';
    el.innerHTML = items
      .map((it) => {
        const pct = Math.round((it.ms / Math.max(1, totalSpanMs)) * 100);
        return `
          <span class="state-badge">
            <span class="state-swatch" style="background:${it.color}"></span>
            <span>${it.label}: ${fmtDuration(it.ms)} (${pct}%)</span>
          </span>
        `;
      })
      .join('');
  }

  _sampleSeriesAt(key, targetT) {
    const pts = this._history[key];
    if (!pts || pts.length === 0) return null;
    const isStep = SERIES_META[key]?.step;

    let lo = 0;
    let hi = pts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (pts[mid].t <= targetT) lo = mid;
      else hi = mid - 1;
    }

    const p0 = pts[lo];
    if (p0.v === null) return null;
    if (isStep || lo === pts.length - 1 || p0.t >= targetT) return p0.v;

    const p1 = pts[lo + 1];
    if (p1.v === null || p1.t === p0.t) return p0.v;
    const ratio = (targetT - p0.t) / (p1.t - p0.t);
    return p0.v + (p1.v - p0.v) * ratio;
  }

  _sampleStateAt(targetT) {
    for (const seg of this._stateSegments) {
      if (targetT >= seg.start && targetT <= seg.end) return seg;
    }
    return this._stateSegments[this._stateSegments.length - 1] || classifyState(null);
  }

  _bindChartHover(padL, plotW, viewW) {
    const root = this.shadowRoot;
    const svgs = Array.from(root.querySelectorAll('.svg-box svg'));
    const crosshairs = svgs.map((s) => s.querySelector('.crosshair')).filter(Boolean);
    const tooltip = root.getElementById('tooltip');
    const wrap = root.getElementById('charts-wrap');

    const hide = () => {
      crosshairs.forEach((c) => c.setAttribute('opacity', '0'));
      tooltip.classList.remove('show');
    };

    const showAtClientX = (clientX, clientY, svgEl) => {
      const rect = svgEl.getBoundingClientRect();
      if (!rect.width) return;
      const localX = ((clientX - rect.left) / rect.width) * viewW;
      const clampedX = Math.max(padL, Math.min(padL + plotW, localX));
      const ratio = (clampedX - padL) / Math.max(1, plotW);
      const t = this._timeRange.start + ratio * (this._timeRange.end - this._timeRange.start);

      crosshairs.forEach((c) => {
        c.setAttribute('x1', clampedX.toFixed(1));
        c.setAttribute('x2', clampedX.toFixed(1));
        c.setAttribute('opacity', '0.75');
      });

      const row = (key, decimals = 1) => {
        if (!this._has(key) || !this._visible[key]) return '';
        const m = SERIES_META[key];
        const v = this._sampleSeriesAt(key, t);
        const valStr =
          v === null ? '–' :
          m.unit === 'W' ? fmtWatts(v) :
          m.unit ? `${fmtNum(v, decimals)} ${m.unit}` : fmtNum(v, decimals);
        return `
          <div class="tt-row">
            <span class="tt-name"><span class="tt-dot" style="background:${m.color}"></span>${m.label}</span>
            <span class="tt-val">${valStr}</span>
          </div>
        `;
      };

      const vlIst = this._has('vl_ist') ? this._sampleSeriesAt('vl_ist', t) : null;
      const rlIst = this._has('rl_ist') ? this._sampleSeriesAt('rl_ist', t) : null;
      const dt = vlIst !== null && rlIst !== null && this._visible.vl_ist && this._visible.rl_ist
        ? vlIst - rlIst
        : null;

      const secTemp = [
        row('vl_ist', 1),
        row('vl_soll', 1),
        row('rl_ist', 1),
        dt !== null
          ? `<div class="tt-row"><span class="tt-name"><span class="tt-dot" style="background:#94a3b8"></span>Spreizung ΔT</span><span class="tt-val">${fmtNum(dt, 1)} K</span></div>`
          : '',
      ].filter(Boolean).join('');

      const secPower = [
        row('waermeleistung', 0),
        row('leistung', 0),
        row('lpc_limit', 0),
        row('modulation', 0),
        row('cop', 2),
      ].filter(Boolean).join('');

      const secAt = [
        row('at_aktuell', 1),
        row('at_geglattet', 1),
        row('lufteintritt', 1),
      ].filter(Boolean).join('');

      const bodyHtml = [secTemp, secPower, secAt].filter(Boolean).join('<div class="tt-divider"></div>');
      const st = this._has('zustand') ? this._sampleStateAt(t) : null;

      tooltip.innerHTML = `
        <div class="tt-time">
          <span>${fmtTooltipTime(t)}</span>
          ${st ? `<span class="tt-state" style="background:${st.color}">${st.label}</span>` : ''}
        </div>
        ${bodyHtml}
      `;

      tooltip.classList.add('show');
      const wrapRect = wrap.getBoundingClientRect();
      const ttW = tooltip.offsetWidth || 210;
      const ttH = tooltip.offsetHeight || 160;
      const relX = clientX - wrapRect.left;
      const relY = clientY - wrapRect.top;

      let left = relX + 16;
      if (left + ttW > wrapRect.width - 8) {
        left = relX - ttW - 16;
      }
      left = Math.max(6, Math.min(wrapRect.width - ttW - 6, left));

      let top = relY - ttH / 2;
      top = Math.max(6, Math.min(wrapRect.height - ttH - 6, top));

      tooltip.style.left = `${left}px`;
      tooltip.style.top = `${top}px`;
    };

    svgs.forEach((svgEl) => {
      const hit = svgEl.querySelector('.hit-area');
      if (!hit) return;

      hit.addEventListener('mousemove', (e) => showAtClientX(e.clientX, e.clientY, svgEl));
      hit.addEventListener('mouseleave', hide);
      hit.addEventListener(
        'touchstart',
        (e) => {
          if (e.touches.length === 1) {
            showAtClientX(e.touches[0].clientX, e.touches[0].clientY, svgEl);
          }
        },
        { passive: true }
      );
      hit.addEventListener(
        'touchmove',
        (e) => {
          if (e.touches.length === 1) {
            showAtClientX(e.touches[0].clientX, e.touches[0].clientY, svgEl);
          }
        },
        { passive: true }
      );
      hit.addEventListener('touchend', () => setTimeout(hide, 1800), { passive: true });
    });
  }
}

/* ============================================================================
 * Visueller Karten-Editor (Home Assistant ha-form)
 * ============================================================================ */

const EDITOR_LABELS = {
  title: 'Kartentitel',
  hours_to_show: 'Standard-Zeitraum (Stunden)',
  refresh_interval: 'Aktualisierungsintervall (Sekunden)',
  vl_ist: 'Vorlauf Ist (°C)',
  vl_soll: 'Vorlauf Soll (°C)',
  rl_ist: 'Rücklauf Ist (°C)',
  leistung: 'Elektrische Leistung (W oder kW)',
  waermeleistung: 'Wärmeleistung (W oder kW)',
  lpc_limit: 'LPC-Leistungslimit (W oder kW)',
  modulation: 'Kompressor-Modulation (%)',
  at_aktuell: 'Außentemperatur aktuell (°C)',
  at_geglattet: 'Außentemperatur geglättet (°C)',
  lufteintritt: 'Lufteintrittstemperatur (°C)',
  zustand: 'Betriebszustand (Heizen, WW, Abtauen …)',
};

const EDITOR_SCHEMA = [
  { name: 'title', selector: { text: {} } },
  {
    type: 'grid',
    name: '',
    schema: [
      { name: 'hours_to_show', selector: { number: { min: 0.5, max: 1440, step: 0.5, mode: 'box' } } },
      { name: 'refresh_interval', selector: { number: { min: 15, max: 3600, step: 5, mode: 'box' } } },
    ],
  },
  {
    type: 'expandable',
    title: 'Hydraulik (Vorlauf & Rücklauf)',
    expanded: true,
    schema: [
      { name: 'vl_ist', selector: { entity: { domain: ['sensor', 'number', 'input_number'] } } },
      { name: 'vl_soll', selector: { entity: { domain: ['sensor', 'number', 'input_number'] } } },
      { name: 'rl_ist', selector: { entity: { domain: ['sensor', 'number', 'input_number'] } } },
    ],
  },
  {
    type: 'expandable',
    title: 'Leistung, Wärme & Effizienz',
    expanded: true,
    schema: [
      { name: 'leistung', selector: { entity: { domain: ['sensor', 'number', 'input_number'] } } },
      { name: 'waermeleistung', selector: { entity: { domain: ['sensor', 'number', 'input_number'] } } },
      { name: 'lpc_limit', selector: { entity: { domain: ['sensor', 'number', 'input_number'] } } },
      { name: 'modulation', selector: { entity: { domain: ['sensor', 'number', 'input_number'] } } },
    ],
  },
  {
    type: 'expandable',
    title: 'Außentemperatur & Betriebszustand',
    expanded: true,
    schema: [
      { name: 'at_aktuell', selector: { entity: { domain: ['sensor', 'number', 'input_number'] } } },
      { name: 'at_geglattet', selector: { entity: { domain: ['sensor', 'number', 'input_number'] } } },
      { name: 'lufteintritt', selector: { entity: { domain: ['sensor', 'number', 'input_number'] } } },
      { name: 'zustand', selector: { entity: {} } },
    ],
  },
];

class WpVerlaufCardEditor extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._config = {};
    this._hass = null;
    this._form = null;
  }

  setConfig(config) {
    this._config = config || {};
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    if (this._form) {
      this._form.hass = hass;
    }
  }

  _buildFormData() {
    const ent = this._config.entities && !Array.isArray(this._config.entities)
      ? this._config.entities
      : {};
    const data = {
      title: this._config.title || 'WP Verlauf',
      hours_to_show: Number(this._config.hours_to_show) || 6,
      refresh_interval: Number(this._config.refresh_interval) || 60,
    };
    ENTITY_KEYS.forEach((k) => {
      const val = ent[k] || this._config[k];
      if (typeof val === 'string' && val.trim() !== '') {
        data[k] = val.trim();
      }
    });
    return data;
  }

  _render() {
    if (!this._form) {
      this.shadowRoot.innerHTML = `
        <style>
          .hint {
            font-size: 12px;
            color: var(--secondary-text-color, #64748b);
            margin-bottom: 12px;
            line-height: 1.4;
          }
        </style>
        <div class="hint">
          Alle Sensoren sind optional. Leer gelassene Felder, zugehörige KPI-Kacheln und komplette Diagramm-Panels werden automatisch ausgeblendet. Der COP wird automatisch berechnet, sobald sowohl elektrische Leistung als auch Wärmeleistung gesetzt sind.
        </div>
        <ha-form id="editor-form"></ha-form>
      `;

      this._form = this.shadowRoot.getElementById('editor-form');
      this._form.schema = EDITOR_SCHEMA;
      this._form.computeLabel = (schema) => EDITOR_LABELS[schema.name] || schema.name;
      this._form.addEventListener('value-changed', (ev) => this._valueChanged(ev));
    }

    if (this._hass) {
      this._form.hass = this._hass;
    }
    this._form.data = this._buildFormData();
  }

  _valueChanged(ev) {
    const val = ev.detail?.value || {};
    const nextEntities = {};

    ENTITY_KEYS.forEach((k) => {
      const v = val[k];
      if (typeof v === 'string' && v.trim() !== '') {
        nextEntities[k] = v.trim();
      }
    });

    const newConfig = {
      ...this._config,
      title: val.title || 'WP Verlauf',
      hours_to_show: Math.max(0.5, Number(val.hours_to_show) || 6),
      refresh_interval: Math.max(15, Number(val.refresh_interval) || 60),
      entities: nextEntities,
    };

    // Eventuelle flache Alt-Keys entfernen, damit das YAML sauber bleibt
    ENTITY_KEYS.forEach((k) => delete newConfig[k]);

    this._config = newConfig;
    this.dispatchEvent(
      new CustomEvent('config-changed', {
        detail: { config: newConfig },
        bubbles: true,
        composed: true,
      })
    );
  }
}

if (!customElements.get('wp-verlauf-card-editor')) {
  customElements.define('wp-verlauf-card-editor', WpVerlaufCardEditor);
}

if (!customElements.get('wp-verlauf-card')) {
  customElements.define('wp-verlauf-card', WpVerlaufCard);
}

window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === 'wp-verlauf-card')) {
  window.customCards.push({
    type: 'wp-verlauf-card',
    name: 'WP Verlauf Card',
    description: `Synchronisierte Verlaufs- & Diagnosekarte für Wärmepumpen (v${WP_VERLAUF_VERSION})`,
    preview: true,
  });
}
