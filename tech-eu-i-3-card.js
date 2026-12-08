/**
 * tech-eu-i-3-card — what the TECH EU-i-3 Plus underfloor heating controller is doing now.
 *
 * Vanilla Web Component: no build step, no dependencies, read-only (no controls, no service calls).
 * Made for the tech-controllers integration (eModul cloud), but every entity comes from the card YAML.
 */
const CARD_VERSION = '0.3.1';
const CARD_TAG = 'tech-eu-i-3-card';
const GRAPH_TAG = 'tech-eu-i-3-graph-card'; // 24 h graph: supply, circuits, valves

const NA = '—';
const CIRCUITS = [1, 2];

const fmtNum = (v, digits = 1) => (v == null ? NA : v.toFixed(digits));
const fmtUnit = (v, unit, digits) => (v == null ? NA : `${fmtNum(v, digits)} ${unit}`);

const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);

const parseNum = (s) => {
  const v = parseFloat(s);
  return Number.isFinite(v) ? v : null;
};

const pad2 = (n) => String(n).padStart(2, '0');
const hhmm = (d) => `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;

// Index of the last point at or before t (-1 if none). Points are sorted by time.
const idxAt = (pts, t) => {
  let lo = 0;
  let hi = pts.length - 1;
  if (hi < 0 || pts[0][0] > t) return -1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (pts[mid][0] <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
};
const valueAt = (pts, t) => {
  const i = idxAt(pts || [], t);
  return i < 0 ? null : pts[i][1];
};

// Line path in viewBox units. Points that land on one pixel are averaged (no 37/38 % flicker).
// Two points closer than gapMs are joined by a straight line (a temperature changes smoothly);
// after a longer silence the value holds, then steps (a sensor reports only on change).
// gapMs 0 = steps only, last value per pixel (setpoints). null breaks the line.
const linePath = (pts, x, y, x0, x1, gapMs) => {
  const buckets = [];
  let cur = null;
  for (const [t, v] of pts) {
    const px = Math.round(Math.max(x0, Math.min(x1, x(t))));
    if (cur && cur.px === px && (v == null) === cur.gapBreak) {
      if (v != null) { cur.sum += v; cur.n++; cur.last = v; }
      cur.t2 = t;
      continue;
    }
    cur = { px, t1: t, t2: t, gapBreak: v == null, sum: v ?? 0, n: v == null ? 0 : 1, last: v };
    buckets.push(cur);
  }
  let d = '';
  let prev = null;
  for (const b of buckets) {
    if (b.gapBreak) {
      if (prev) d += `H${b.px}`;
      prev = null;
      continue;
    }
    const ny = y(gapMs ? b.sum / b.n : b.last).toFixed(1);
    if (!prev) d += `M${b.px} ${ny}`;
    else if (b.t1 - prev.t2 <= gapMs) d += `L${b.px} ${ny}`;
    else d += `H${b.px}V${ny}`;
    prev = b;
  }
  if (prev && prev.px < x1) d += `H${x1}`;
  return d;
};

const STYLES = `
  /* container-type: the circuit blocks stack by the CARD width (phone, narrow section), not the screen. */
  :host { display: block; height: 100%; }
  ha-card { display: block; height: 100%; box-sizing: border-box; padding: 16px; container-type: inline-size; color: var(--primary-text-color); }
  .title { font-size: 1.15rem; font-weight: 600; margin-bottom: 12px; }
  .title:empty { display: none; }
  [data-entity] { cursor: pointer; border-radius: 8px; }
  [data-entity]:focus { outline: none; }
  [data-entity]:focus-visible { box-shadow: 0 0 0 2px var(--primary-color); }
  .muted { color: var(--secondary-text-color); }
  .num { font-variant-numeric: tabular-nums; }
  [hidden] { display: none !important; }

  .nolink {
    display: none; align-items: center; gap: 8px; margin-bottom: 12px; padding: 8px 12px; border-radius: 8px;
    background: rgba(219, 68, 55, 0.15); color: var(--error-color, #db4437); font-weight: 600;
  }
  ha-card.offline .nolink { display: flex; }
  /* Values stay visible but faded: they are the last ones received, not live. */
  ha-card.offline .body { opacity: 0.45; }

  /* Top: supply from the boiler (big) and outside temperature. */
  .top { display: flex; align-items: center; gap: 12px; margin-bottom: 14px; }
  .top-icon {
    flex: none; width: 48px; height: 48px; border-radius: 50%; display: flex; align-items: center; justify-content: center;
    background: color-mix(in srgb, #ff7043 18%, transparent); color: #ff7043; --mdc-icon-size: 30px;
  }
  .top-main { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; }
  .top-label { font-size: 0.85rem; }
  .supply { font-size: 1.8rem; font-weight: 700; line-height: 1.2; padding: 0 2px; }
  .mode { font-size: 0.85rem; padding: 0 2px; overflow-wrap: anywhere; }
  .outside { flex: none; display: flex; flex-direction: column; align-items: flex-end; padding: 4px 6px; --mdc-icon-size: 18px; }
  .outside .k { display: flex; align-items: center; gap: 4px; font-size: 0.85rem; }
  .outside b { font-size: 1.2rem; font-weight: 700; }

  /* Two circuits side by side, stacked on a narrow card. */
  .blocks { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 12px; }
  @container (max-width: 360px) { .blocks { grid-template-columns: 1fr; } }
  .block { --c: #ff7043; border: 1px solid var(--divider-color, #ddd); border-radius: 12px; padding: 10px 12px; min-width: 0; }
  .block-head { display: flex; align-items: center; gap: 6px; font-size: 0.85rem; font-weight: 600; color: var(--c); --mdc-icon-size: 18px; }
  .block-head .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .big { font-size: 1.8rem; font-weight: 700; line-height: 1.2; margin: 4px 0 2px; padding: 0 2px; display: inline-block; }
  .line { font-size: 0.85rem; padding: 1px 2px; display: inline-block; }
  .lines { display: flex; flex-direction: column; align-items: flex-start; }
  /* Pump of the circuit, right of the name: green «насос» when it runs, grey when it stands. */
  .pump { flex: none; display: flex; align-items: center; gap: 4px; padding: 1px 6px; border-radius: 10px; font-weight: 600;
    color: var(--disabled-text-color, #888); --mdc-icon-size: 16px; }
  .pump.on { color: #43a047; background: color-mix(in srgb, #43a047 15%, transparent); }
  .short { color: #f5a400; }
  .short:empty { display: none; }

  /* Valve opening: a bar 0..100 %, amber at 100 % (the valve has nothing left to give). */
  .valve { margin-top: 8px; padding: 2px; }
  .valve-k { display: flex; justify-content: space-between; font-size: 0.85rem; }
  .valve-k b { font-weight: 600; }
  .bar { height: 6px; border-radius: 3px; margin-top: 4px; overflow: hidden; background: var(--divider-color, #ddd); }
  .bar i { display: block; height: 100%; width: 0; border-radius: 3px; background: var(--c); transition: width 0.4s; }
  .valve.full .bar i { background: #f5a400; }
  .valve.full .valve-k b { color: #f5a400; }

  /* Pumps and heating demand: label left, state right; green when working. */
  .chips { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 6px; }
  .chip { display: flex; align-items: center; gap: 6px; padding: 5px 10px; border-radius: 8px; min-width: 0;
    background: var(--secondary-background-color, rgba(127, 127, 127, 0.12)); font-size: 0.85rem; --mdc-icon-size: 16px; }
  .chip ha-icon { color: var(--disabled-text-color, #888); }
  .chip.on ha-icon { color: #43a047; }
  .chip .lbl { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .chip b { font-weight: 600; white-space: nowrap; }
`;

class TechEuI3Card extends HTMLElement {
  setConfig(config) {
    if (typeof config.supply_temp !== 'string' || !config.supply_temp) {
      throw new Error(`${CARD_TAG}: "supply_temp" is required (an entity ID, the CH sensor temperature)`);
    }
    this._config = {
      title: 'Опалення',
      circuit1_name: 'Контур 1',
      circuit2_name: 'Контур 2',
      ...config,
    };
    // The visual editor calls setConfig on every keystroke, so the DOM is rebuilt from the new config.
    this._built = false;
    if (this._hass) this._render();
  }

  set hass(hass) {
    // HA calls this on EVERY state change in the house, so updates only touch what changed.
    this._hass = hass;
    if (this._config) this._render();
  }

  // Masonry view: units of 50 px, used only to balance columns.
  getCardSize() {
    return 6;
  }

  // Sections view: the whole section by default.
  getGridOptions() {
    return { columns: 12, rows: 'auto', min_columns: 6 };
  }

  static getStubConfig() {
    return { supply_temp: '' };
  }

  // ---------- state helpers ----------

  _st(key) {
    const id = this._config[key];
    return id ? this._hass.states[id] : undefined;
  }

  // unavailable / unknown / missing parse to NaN and become null, shown as "—", never as 0.
  _num(key) {
    const st = this._st(key);
    if (!st) return null;
    const v = parseFloat(st.state);
    return Number.isFinite(v) ? v : null;
  }

  // true / false for on / off, null for anything else (unavailable, unknown, not configured).
  _bool(key) {
    const st = this._st(key);
    if (!st) return null;
    return st.state === 'on' ? true : st.state === 'off' ? false : null;
  }

  _text(key) {
    const st = this._st(key);
    if (!st || ['unavailable', 'unknown', ''].includes(st.state)) return null;
    return st.state;
  }

  // `pumps`: list of { entity, name }; `heating_demand`: one entity. Bad items are skipped.
  _chips() {
    const list = [];
    const pumps = Array.isArray(this._config.pumps) ? this._config.pumps : [];
    for (const p of pumps) {
      const entity = typeof p === 'string' ? p : p && p.entity;
      if (typeof entity !== 'string' || !entity) continue;
      list.push({ entity, name: (p && p.name) || 'Насос', icon: 'mdi:pump' });
    }
    if (this._config.heating_demand) {
      list.push({ entity: this._config.heating_demand, name: 'Потреба обігріву', icon: 'mdi:fire' });
    }
    return list;
  }

  // Pump of circuit n: `circuitN_pump` (a binary sensor) if set, else the `valvePump` attribute
  // ("on" / "off") that tech-controllers puts on the valve opening sensor. null = unknown, badge hidden.
  _pump(n) {
    if (this._config[`circuit${n}_pump`]) return this._bool(`circuit${n}_pump`);
    const st = this._st(`circuit${n}_valve`);
    const a = st && st.attributes.valvePump;
    return a === 'on' ? true : a === 'off' ? false : null;
  }

  // ---------- DOM ----------

  _el(id) {
    return this.shadowRoot.getElementById(id);
  }

  _setText(id, text) {
    const el = this._el(id);
    if (el && el.textContent !== text) el.textContent = text;
  }

  _setClass(id, cls, on) {
    const el = this._el(id);
    if (el && el.classList.contains(cls) !== on) el.classList.toggle(cls, on);
  }

  _render() {
    if (!this._built) this._build();
    this._update();
  }

  _circuitHtml(n) {
    return `
      <div class="block" id="c${n}">
        <div class="block-head"><ha-icon icon="mdi:heating-coil"></ha-icon><span class="name" id="c${n}-name"></span>
          <span class="pump" id="c${n}-pump" hidden><ha-icon icon="mdi:pump"></ha-icon><span id="c${n}-pump-v"></span></span></div>
        <div class="big num" id="c${n}-temp" data-key="circuit${n}_temp">${NA}</div>
        <div class="lines">
          <span class="line muted num" id="c${n}-set" data-key="circuit${n}_setpoint">задано ${NA}</span>
          <span class="line short num" id="c${n}-short"></span>
        </div>
        <div class="valve" id="c${n}-valve" data-key="circuit${n}_valve">
          <div class="valve-k"><span class="muted">Клапан</span><b class="num" id="c${n}-valve-v">${NA}</b></div>
          <div class="bar"><i id="c${n}-bar"></i></div>
        </div>
      </div>`;
  }

  _build() {
    if (!this.shadowRoot) {
      this.attachShadow({ mode: 'open' });
      // Listeners on the shadow root, not on items: they survive every rebuild of the inner HTML.
      this.shadowRoot.addEventListener('click', (e) => this._moreInfo(e.target.closest('[data-entity]')));
      this.shadowRoot.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const el = e.target.closest('[data-entity]');
        if (!el) return;
        e.preventDefault(); // Space would scroll the dashboard
        this._moreInfo(el);
      });
    }
    // `data-key` marks what opens which entity's dialog; filled in below from the config.
    this.shadowRoot.innerHTML = `
      <style>${STYLES}</style>
      <ha-card id="card">
        <div class="title" id="title"></div>
        <div class="nolink"><ha-icon icon="mdi:cloud-off-outline"></ha-icon>Немає даних від TECH (eModul)</div>
        <div class="body">
          <div class="top">
            <div class="top-icon"><ha-icon icon="mdi:water-boiler"></ha-icon></div>
            <div class="top-main">
              <span class="top-label muted">Подача від котла</span>
              <span class="supply num" id="supply" data-key="supply_temp">${NA}</span>
              <span class="mode muted" id="mode" data-key="mode" data-optional></span>
            </div>
            <div class="outside" data-key="outside_temp" data-optional>
              <span class="k muted"><ha-icon icon="mdi:home-thermometer-outline"></ha-icon>Надворі</span>
              <b class="num" id="outside">${NA}</b>
            </div>
          </div>

          <div class="blocks">${CIRCUITS.map((n) => this._circuitHtml(n)).join('')}</div>

          <div class="chips" id="chips"></div>
        </div>
      </ha-card>`;
    // textContent / dataset, not innerHTML: the title, names and entity IDs come from user YAML.
    this._el('title').textContent = this._config.title || '';
    for (const n of CIRCUITS) this._el(`c${n}-name`).textContent = this._config[`circuit${n}_name`] || '';
    for (const el of this.shadowRoot.querySelectorAll('[data-key]')) {
      const id = this._config[el.dataset.key];
      if (el.hasAttribute('data-optional')) el.hidden = !id;
      if (!id) continue;
      el.dataset.entity = id;
      el.tabIndex = 0;
      el.setAttribute('role', 'button');
    }
    // A circuit with none of its entities set is left out (e.g. a controller with one circuit used).
    for (const n of CIRCUITS) {
      this._el(`c${n}`).hidden = !['temp', 'setpoint', 'valve'].some((k) => this._config[`circuit${n}_${k}`]);
    }
    // Pump badge opens the pump sensor if one is set, else the valve sensor that carries `valvePump`.
    for (const n of CIRCUITS) {
      const id = this._config[`circuit${n}_pump`] || this._config[`circuit${n}_valve`];
      const el = this._el(`c${n}-pump`);
      if (!id) continue;
      el.dataset.entity = id;
      el.tabIndex = 0;
      el.setAttribute('role', 'button');
    }
    // Pumps (any number, named in YAML) and the heating demand contact, one chip each.
    const chips = this._el('chips');
    for (const [i, c] of this._chips().entries()) {
      const el = document.createElement('div');
      el.className = 'chip';
      el.id = `chip${i}`;
      el.innerHTML = `<ha-icon icon="${c.icon}"></ha-icon><span class="lbl"></span><b id="chip${i}-v">${NA}</b>`;
      el.querySelector('.lbl').textContent = c.name;
      el.dataset.entity = c.entity;
      el.tabIndex = 0;
      el.setAttribute('role', 'button');
      chips.append(el);
    }
    chips.hidden = !chips.children.length;
    this._built = true;
  }

  // HA's own dialog for an entity (history, attributes). The card only asks for it: the event must
  // be composed to leave the card's shadow root and bubble up to HA's root element, which opens it.
  // This is the ONLY interaction: the card never changes the controller or any entity.
  _moreInfo(el) {
    if (!el || !el.dataset.entity) return;
    this.dispatchEvent(
      new CustomEvent('hass-more-info', { detail: { entityId: el.dataset.entity }, bubbles: true, composed: true })
    );
  }

  _update() {
    // The integration marks its entities unavailable when eModul does not answer, so the supply
    // sensor (always present on this controller) tells whether the data is live.
    const supplySt = this._st('supply_temp');
    this._setClass('card', 'offline', !supplySt || supplySt.state === 'unavailable');

    const supply = this._num('supply_temp');
    this._setText('supply', fmtUnit(supply, '°C'));
    const mode = this._text('mode');
    this._setText('mode', mode ? `Режим: ${mode}` : '');
    this._setText('outside', fmtUnit(this._num('outside_temp'), '°C'));

    for (const n of CIRCUITS) {
      const set = this._num(`circuit${n}_setpoint`);
      this._setText(`c${n}-temp`, fmtUnit(this._num(`circuit${n}_temp`), '°C'));
      this._setText(`c${n}-set`, `задано ${fmtUnit(set, '°C')}`);
      // The valve can only mix down: when the supply itself is below the setpoint, the circuit
      // cannot reach it however far the valve opens. Show by how much.
      const gap = supply != null && set != null ? set - supply : null;
      this._setText(`c${n}-short`, gap != null && gap >= 0.5 ? `подача нижча на ${fmtNum(gap)} °C` : '');
      const v = this._num(`circuit${n}_valve`);
      this._setText(`c${n}-valve-v`, v == null ? NA : `${Math.round(v)} %`);
      const bar = this._el(`c${n}-bar`);
      const w = `${v == null ? 0 : Math.max(0, Math.min(100, v))}%`;
      if (bar.style.width !== w) bar.style.width = w;
      this._setClass(`c${n}-valve`, 'full', v != null && v >= 99.5);
      const pump = this._pump(n);
      const pumpEl = this._el(`c${n}-pump`);
      if (pumpEl.hidden !== (pump == null)) pumpEl.hidden = pump == null;
      this._setClass(`c${n}-pump`, 'on', pump === true);
      this._setText(`c${n}-pump-v`, pump ? 'працює' : 'стоїть');
    }

    // Contacts are binary sensors of device class "opening": `on` is what eModul shows as ON.
    for (const [i, c] of this._chips().entries()) {
      const st = this._hass.states[c.entity];
      const b = !st ? null : st.state === 'on' ? true : st.state === 'off' ? false : null;
      this._setClass(`chip${i}`, 'on', b === true);
      this._setText(`chip${i}-v`, b == null ? NA : b ? 'увімк.' : 'вимк.');
    }
  }
}

// ---------- graph card ----------

// Graph lines. Keys are the main card's config keys, so the same YAML works for both cards.
// axis 't' = °C on the left, 'p' = % on the right (0..100).
// gap: minutes between two reports still joined by a straight line (the cloud polls every 60 s;
// a value is stored only when it changes, so a long flat stretch is a step, not a slope).
const G_SERIES = [
  { key: 'supply_temp', label: 'Подача', color: '#ff7043', axis: 't', unit: '°C', gap: 15 },
  { key: 'boiler_flow', label: 'Вихід котла', color: '#e53935', axis: 't', unit: '°C', gap: 15, dash: true },
  { key: 'circuit1_temp', label: 'Контур 1', color: '#ffb300', axis: 't', unit: '°C', gap: 15 },
  { key: 'circuit2_temp', label: 'Контур 2', color: '#ab47bc', axis: 't', unit: '°C', gap: 15 },
  { key: 'circuit1_valve', label: 'Клапан 1', color: '#26a69a', axis: 'p', unit: '%', gap: 15 },
  { key: 'circuit2_valve', label: 'Клапан 2', color: '#4aa8ff', axis: 'p', unit: '%', gap: 15 },
];
const G_RANGES = [1, 3, 6, 12, 24];
const G_HISTORY_HOURS = 24;
const G_REFETCH_MS = 30 * 60 * 1000; // full reload: trims the window and fixes missed updates
const G_REDRAW_MS = 30 * 1000;
const G_FULL = 99.5; // a valve at or above this is "fully open"
// Optional binary sensor "the boiler heats the DHW tank". The boiler's own flow sensor then reads the
// water going to the tank, not to the heating: the boiler line breaks there and a strip marks it.
const G_DHW = 'boiler_dhw';
const G_DHW_COLOR = '#29b6f6';
const G_DHW_H = 6;
const gConv = (k, s) => (k === G_DHW ? (s === 'on' ? 1 : s === 'off' ? 0 : null) : parseNum(s));
const GCH = { h: 220, l: 30, r: 34, t: 8, b: 22 };

const fmtMin = (ms) => {
  const total = Math.round(ms / 60000);
  const hh = Math.floor(total / 60);
  const mm = total % 60;
  return hh ? `${hh} год ${mm} хв` : `${mm} хв`;
};

const G_STYLES = `
  :host { display: block; height: 100%; }
  ha-card { display: block; height: 100%; box-sizing: border-box; padding: 16px; container-type: inline-size; color: var(--primary-text-color); }
  .title { font-size: 1.15rem; font-weight: 600; margin-bottom: 12px; }
  .title:empty { display: none; }
  .muted { color: var(--secondary-text-color); }
  .pinfo { display: grid; grid-template-columns: 1fr 1fr; gap: 3px 16px; font-size: 0.85rem; color: var(--secondary-text-color); margin-bottom: 6px; }
  @container (max-width: 300px) { .pinfo { grid-template-columns: 1fr; } }
  .pinfo .ptime { grid-column: 1 / -1; color: var(--primary-color); font-weight: 600; }
  .pinfo div { display: flex; justify-content: space-between; gap: 8px; }
  .pinfo [data-line] { cursor: pointer; border-radius: 6px; padding: 1px 4px; margin: 0 -4px; }
  .pinfo [data-line]:hover { background: var(--secondary-background-color, rgba(127, 127, 127, 0.15)); }
  .pinfo .off { opacity: 0.35; }
  .pinfo .off span { text-decoration: line-through; }
  .pinfo i { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 6px; }
  .pinfo b { color: var(--primary-text-color); font-variant-numeric: tabular-nums; }
  .phint { font-size: 0.75rem; margin-bottom: 4px; }
  svg.chart { width: 100%; height: auto; display: block; touch-action: pan-y; user-select: none; -webkit-user-select: none; }
  svg.chart text { fill: var(--secondary-text-color); font-size: 11px; font-family: inherit; }
  svg.chart .grid { stroke: var(--divider-color, #ddd); stroke-width: 1; }
  svg.chart .tick { stroke-dasharray: 2 4; }
  svg.chart .full { fill: #f5a400; opacity: 0.12; }
  svg.chart .dhw { fill: ${G_DHW_COLOR}; opacity: 0.8; }
  svg.chart .cursor { stroke: var(--primary-color); stroke-width: 1.5; stroke-dasharray: 5 4; }
  #chartbox { position: relative; min-height: ${GCH.h}px; }
  .graph-msg { position: absolute; top: 45%; left: 50%; transform: translate(-50%, -50%); white-space: nowrap;
    padding: 4px 12px; border-radius: 8px; font-size: 0.85rem; pointer-events: none;
    background: var(--card-background-color, #fff); border: 1px solid var(--divider-color, #ddd); }
  .graph-msg:empty { display: none; }
  .graph.loading svg.chart, .graph.loading .pinfo { opacity: 0.35; transition: opacity 0.2s; }
  .graph.nodata .pinfo, .graph.nodata .phint { visibility: hidden; }
  /* Time each valve stood fully open in the period shown. */
  .full-stats { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
  .full-stats:empty { display: none; }
  .fs { flex: 1 1 210px; display: flex; justify-content: space-between; gap: 8px; padding: 5px 10px; border-radius: 8px; font-size: 0.85rem;
    background: var(--secondary-background-color, rgba(127, 127, 127, 0.12)); }
  .fs span, .fs b { white-space: nowrap; }
  .fs b { font-variant-numeric: tabular-nums; color: #f5a400; }
  .fs.dhw b { color: ${G_DHW_COLOR}; }
  .graph-bottom { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
  .ranges { display: flex; gap: 6px; width: 100%; }
  .ranges button { flex: 1 1 0; min-width: 0; white-space: nowrap; font: inherit; font-size: 0.8rem; padding: 4px 2px; border-radius: 8px; cursor: pointer;
    border: 1px solid var(--divider-color, #ddd); background: none; color: var(--primary-text-color); }
  .ranges button.on { background: var(--primary-color); border-color: var(--primary-color); color: var(--text-primary-color, #fff); }
  .nav { display: flex; align-items: center; gap: 6px; width: 100%; }
  .nav button { font: inherit; background: none; border: none; color: var(--primary-text-color); cursor: pointer;
    padding: 4px; border-radius: 8px; display: flex; align-items: center; justify-content: center; --mdc-icon-size: 24px; }
  .nav button:disabled { color: var(--disabled-text-color, #888); cursor: default; }
  .nav .nav-label { flex: 1; font-weight: 600; font-size: 0.95rem; }
`;

// Read-only graph of the last hours, from the recorder (history/history_during_period), the same
// way as gas-boiler-graph-card. Amber background where a valve stands fully open: the supply is
// too cold for that circuit.
class TechEuI3GraphCard extends HTMLElement {
  setConfig(config) {
    if (!G_SERIES.some((s) => typeof config[s.key] === 'string' && config[s.key])) {
      throw new Error(`${GRAPH_TAG}: set at least one line, e.g. "supply_temp" (an entity ID)`);
    }
    this._config = { title: 'Тепла підлога — графік', graph_hours: 24, ...config };
    this._hist = null;
    this._histAt = 0;
    this._drawnAt = 0;
    this._graphError = false;
    this._loading = false;
    this._gen = (this._gen || 0) + 1; // a request for an old config must not write its result
    const h = Number(this._config.graph_hours);
    this._hours = G_RANGES.includes(h) ? h : G_RANGES.find((r) => r >= h) || G_HISTORY_HOURS;
    this._off = new Set();
    this._selT = null;
    this._geo = null;
    this._end = null;
    this._past = null;
    this._pinfoHtml = '';
    this._statsHtml = ''; // the DOM is rebuilt, so cached HTML must be written again
    this._built = false;
    if (this._hass) this._render();
  }

  set hass(hass) {
    this._hass = hass;
    if (this._config) this._render();
  }

  getCardSize() {
    return 8;
  }

  getGridOptions() {
    return { columns: 12, rows: 'auto', min_columns: 6 };
  }

  static getStubConfig() {
    return { supply_temp: '' };
  }

  _series() {
    return G_SERIES.filter((s) => this._config[s.key]);
  }

  _el(id) {
    return this.shadowRoot.getElementById(id);
  }

  _setText(id, text) {
    const el = this._el(id);
    if (el && el.textContent !== text) el.textContent = text;
  }

  _setClass(id, cls, on) {
    const el = this._el(id);
    if (el && el.classList.contains(cls) !== on) el.classList.toggle(cls, on);
  }

  _render() {
    if (!this._built) this._build();
    this._update();
  }

  _build() {
    if (!this.shadowRoot) this.attachShadow({ mode: 'open' });
    this.shadowRoot.innerHTML = `
      <style>${G_STYLES}</style>
      <ha-card>
        <div class="title" id="title"></div>
        <div class="graph nodata" id="graph">
          <div class="pinfo" id="pinfo"></div>
          <div class="phint muted" id="phint"></div>
          <div id="chartbox"><svg class="chart" id="chart"></svg><div class="graph-msg muted" id="graph-msg">Завантаження історії…</div></div>
          <div class="full-stats" id="full-stats"></div>
          <div class="graph-bottom">
            <div class="nav">
              <button id="nav-prev" aria-label="Назад"><ha-icon icon="mdi:chevron-left"></ha-icon></button>
              <button id="nav-label" class="nav-label"></button>
              <button id="nav-next" aria-label="Вперед"><ha-icon icon="mdi:chevron-right"></ha-icon></button>
            </div>
            <div class="ranges" id="ranges"></div>
          </div>
        </div>
      </ha-card>`;
    this._el('title').textContent = this._config.title || '';
    this._el('ranges').innerHTML = G_RANGES.map((h) => `<button data-h="${h}">${h} год</button>`).join('');
    const box = this._el('chartbox');
    if (this._ro) this._ro.disconnect();
    if (window.ResizeObserver) {
      this._ro = new ResizeObserver(() => {
        const w = Math.round(box.clientWidth);
        if (w > 0 && w !== this._cw) {
          this._cw = w;
          this._drawGraph();
        }
      });
      this._ro.observe(box);
    }
    box.addEventListener('pointerdown', (e) => this._pick(e));
    box.addEventListener('pointermove', (e) => this._pick(e));
    box.addEventListener('pointerleave', (e) => {
      if (e.pointerType !== 'mouse') return;
      this._selT = null;
      this._showPoint();
    });
    this._el('pinfo').addEventListener('click', (e) => {
      // A tap on a name hides that line, another tap shows it again.
      const item = e.target.closest('[data-line]');
      if (!item) return;
      const k = item.dataset.line;
      if (this._off.has(k)) this._off.delete(k);
      else this._off.add(k);
      this._drawGraph();
    });
    this._el('ranges').addEventListener('click', (e) => {
      const b = e.target.closest('[data-h]');
      if (!b) return;
      this._hours = Number(b.dataset.h);
      this._selT = null;
      this._drawGraph();
      if (this._end != null) this._loadPast();
    });
    this._el('nav-prev').addEventListener('click', () => this._nav(-1));
    this._el('nav-next').addEventListener('click', () => this._nav(1));
    this._el('nav-label').addEventListener('click', () => {
      if (this._end == null) return;
      this._end = null;
      this._selT = null;
      this._drawGraph();
    });
    this._built = true;
  }

  _keys() {
    const keys = this._series().map((s) => s.key);
    if (this._config[G_DHW]) keys.push(G_DHW);
    return keys;
  }

  async _fetchHistory(start, end) {
    const keys = this._keys();
    const ids = [...new Set(keys.map((k) => this._config[k]))];
    const res = await this._hass.callWS({
      type: 'history/history_during_period',
      start_time: new Date(start).toISOString(),
      end_time: new Date(end).toISOString(),
      entity_ids: ids,
      minimal_response: true,
      no_attributes: true,
    });
    const hist = {};
    // Compressed states: s = state, lu = last_updated in SECONDS, lc = last_changed if different.
    for (const k of keys) hist[k] = (res[this._config[k]] || []).map((x) => [(x.lc || x.lu) * 1000, gConv(k, x.s)]);
    return hist;
  }

  async _loadHistory() {
    if (this._loading || !this._hass.callWS) return;
    this._loading = true;
    const gen = this._gen;
    const end = Date.now();
    try {
      const hist = await this._fetchHistory(end - G_HISTORY_HOURS * 3600 * 1000, end);
      if (gen !== this._gen) return;
      this._hist = hist;
      this._histAt = Date.now();
      this._graphError = false;
    } catch (e) {
      if (gen !== this._gen) return;
      console.warn(`${GRAPH_TAG}: history`, e);
      this._graphError = true;
      this._histAt = Date.now(); // do not retry on every state change
    } finally {
      if (gen === this._gen) this._loading = false;
    }
    this._drawGraph();
  }

  async _loadPast() {
    if (!this._hass.callWS || this._end == null) return;
    const end = this._end;
    const h = this._hours;
    const token = (this._pastToken = (this._pastToken || 0) + 1);
    const gen = this._gen;
    let hist = null;
    let error = false;
    try {
      hist = await this._fetchHistory(end - h * 3600 * 1000, end);
    } catch (e) {
      console.warn(`${GRAPH_TAG}: history`, e);
      error = true;
    }
    if (gen !== this._gen || token !== this._pastToken) return;
    this._past = { end, h, hist, error };
    this._drawGraph();
  }

  _src() {
    if (this._end == null) return this._hist ? { hist: this._hist, t1: Date.now(), live: true } : null;
    const p = this._past;
    if (p && p.end === this._end && p.h === this._hours) return p.hist ? { hist: p.hist, t1: p.end, live: false } : null;
    return null;
  }

  // Step one period back / forward; from live, the first step goes to the last round period
  // (for 24 h: yesterday 00:00–24:00).
  _nav(dir) {
    const H = this._hours * 3600 * 1000;
    const now = Date.now();
    if (dir < 0) {
      if (this._end == null) {
        const midnight = new Date(now);
        midnight.setHours(0, 0, 0, 0);
        this._end = midnight.getTime() + Math.floor((now - midnight.getTime()) / H) * H;
      } else {
        this._end -= H;
      }
    } else {
      if (this._end == null) return;
      this._end += H;
      if (this._end >= now) this._end = null;
    }
    this._selT = null;
    this._past = null;
    this._drawGraph();
    if (this._end != null) this._loadPast();
  }

  _endTxt() {
    const end = new Date(this._end);
    return end.getHours() === 0 && end.getMinutes() === 0 ? '24:00' : hhmm(end);
  }

  _navLabel() {
    if (this._end == null) return `Останні ${this._hours} год`;
    const start = new Date(this._end - this._hours * 3600 * 1000);
    const day = (d) => `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}`;
    if (this._hours === 24 && start.getHours() === 0 && start.getMinutes() === 0) return day(start);
    return `${day(start)}, ${hhmm(start)}–${this._endTxt()}`;
  }

  _update() {
    if (Date.now() - this._histAt > G_REFETCH_MS) {
      this._loadHistory();
      return;
    }
    if (!this._hist) return;
    // Append live changes, so the right edge follows without reloading history.
    for (const k of Object.keys(this._hist)) {
      const st = this._hass.states[this._config[k]];
      if (!st) continue;
      const t = Date.parse(st.last_changed);
      const pts = this._hist[k];
      const last = pts[pts.length - 1];
      if (Number.isFinite(t) && (!last || t > last[0])) pts.push([t, gConv(k, st.state)]);
    }
    if (this._end != null) return;
    if (Date.now() - this._drawnAt > G_REDRAW_MS) this._drawGraph();
    else if (this._selT == null) this._showPoint();
  }

  // Runs [start, end] in the window where the value is at least thr (a valve fully open, DHW on).
  _fullRuns(pts, t0, t1, thr = G_FULL) {
    const runs = [];
    let from = null;
    const i0 = Math.max(0, idxAt(pts, t0));
    for (let i = i0; i < pts.length; i++) {
      const [t, v] = pts[i];
      const full = v != null && v >= thr;
      const tt = Math.max(t, t0);
      if (full && from == null) from = tt;
      if (!full && from != null) {
        runs.push([from, tt]);
        from = null;
      }
    }
    if (from != null) runs.push([from, t1]);
    return runs.filter(([a, b]) => b > a);
  }

  // The boiler line without the stretches where the boiler heats the DHW tank (null = break).
  _boilerMasked(pts, dhw) {
    if (!dhw || !dhw.length) return pts;
    const out = [];
    for (const [t, v] of pts) out.push([t, valueAt(dhw, t) === 1 ? null : v]);
    for (const [t, v] of dhw) {
      if (v === 1) out.push([t, null]);
      else if (v === 0) out.push([t, valueAt(pts, t)]);
    }
    return out.sort((a, b) => a[0] - b[0]);
  }

  _drawGraph() {
    if (!this._built) return;
    this._drawnAt = Date.now();
    const src = this._src();
    const pastErr = this._end != null && this._past && this._past.error && this._past.end === this._end;
    const err = this._end == null ? this._graphError : pastErr;
    this._setText('graph-msg', err ? 'Історія недоступна' : src ? '' : 'Завантаження історії…');
    this._setClass('graph', 'nodata', !src && !this._geo);
    this._setClass('graph', 'loading', !src && !!this._geo);
    for (const b of this._el('ranges').children) {
      const on = Number(b.dataset.h) === this._hours;
      if (b.classList.contains('on') !== on) b.classList.toggle('on', on);
    }
    this._setText('nav-label', this._navLabel());
    this._el('nav-next').disabled = this._end == null;
    if (!src) return;
    const hist = src.hist;

    const W = this._cw || this._el('chartbox').clientWidth || 400;
    const t1 = src.t1;
    const t0 = t1 - this._hours * 3600 * 1000;
    const pw = W - GCH.l - GCH.r;
    const ph = GCH.h - GCH.t - GCH.b;
    const X = (t) => GCH.l + ((t - t0) / (t1 - t0)) * pw;
    this._geo = { t0, t1, pw, w: W };
    if (this._selT != null && this._selT < t0) this._selT = null;

    const series = this._series();
    const visible = series.filter((s) => !this._off.has(s.key));
    const temps = visible.filter((s) => s.axis === 't');
    const pcts = visible.filter((s) => s.axis === 'p');
    const inWin = (pts) => pts.slice(Math.max(0, idxAt(pts, t0)));

    // °C range from the visible lines in the window, in steps of 10 °C, at least 20 °C high.
    let lo = Infinity;
    let hi = -Infinity;
    const data = {};
    for (const s of visible) {
      data[s.key] = inWin(s.key === 'boiler_flow' ? this._boilerMasked(hist[s.key] || [], hist[G_DHW]) : hist[s.key] || []);
      if (s.axis !== 't') continue;
      for (const [, v] of data[s.key]) {
        if (v == null) continue;
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
    }
    if (!Number.isFinite(lo)) { lo = 20; hi = 60; }
    lo = Math.floor(lo / 10) * 10;
    hi = Math.ceil(hi / 10) * 10;
    if (hi - lo < 20) hi = lo + 20;
    const YT = (v) => GCH.t + ((hi - Math.min(Math.max(v, lo), hi)) / (hi - lo)) * ph;
    const YP = (v) => GCH.t + ((100 - Math.min(Math.max(v, 0), 100)) / 100) * ph;

    let svg = '';
    // Fully open valves: amber background over the whole height (both valves add up darker).
    const stats = [];
    for (const n of CIRCUITS) {
      const k = `circuit${n}_valve`;
      if (!this._config[k]) continue;
      const runs = this._fullRuns(hist[k] || [], t0, t1);
      stats.push({ n, ms: runs.reduce((a, [x, y]) => a + (y - x), 0) });
      if (this._off.has(k)) continue;
      for (const [a, b] of runs) {
        svg += `<rect class="full" x="${X(a).toFixed(1)}" y="${GCH.t}" width="${Math.max(X(b) - X(a), 0.6).toFixed(1)}" height="${ph}"/>`;
      }
    }
    let statsHtml = stats.map((st) => `<div class="fs"><span class="muted">Клапан ${st.n} на 100 %</span><b>${fmtMin(st.ms)}</b></div>`).join('');
    if (this._config[G_DHW]) {
      // DHW: a strip along the top edge, so it does not hide the amber background.
      const runs = this._fullRuns(hist[G_DHW] || [], t0, t1, 1);
      for (const [a, b] of runs) {
        svg += `<rect class="dhw" x="${X(a).toFixed(1)}" y="${GCH.t}" width="${Math.max(X(b) - X(a), 0.6).toFixed(1)}" height="${G_DHW_H}"/>`;
      }
      const ms = runs.reduce((a, [x, y]) => a + (y - x), 0);
      statsHtml += `<div class="fs dhw"><span class="muted">Котел гріє бак ГВП</span><b>${fmtMin(ms)}</b></div>`;
    }
    if (statsHtml !== this._statsHtml) {
      this._statsHtml = statsHtml;
      this._el('full-stats').innerHTML = statsHtml;
    }

    const step = hi - lo > 60 ? 20 : 10;
    if (temps.length) {
      for (let v = lo; v <= hi; v += step) {
        const y = YT(v).toFixed(1);
        svg += `<line class="grid" x1="${GCH.l}" x2="${W - GCH.r}" y1="${y}" y2="${y}"/><text x="${GCH.l - 6}" y="${+y + 5}" text-anchor="end">${v}°</text>`;
      }
    }
    if (pcts.length) {
      for (let v = 0; v <= 100; v += 25) {
        const y = YP(v).toFixed(1);
        if (!temps.length) svg += `<line class="grid" x1="${GCH.l}" x2="${W - GCH.r}" y1="${y}" y2="${y}"/>`;
        svg += `<text x="${W - GCH.r + 6}" y="${+y + 5}">${v}%</text>`;
      }
    }

    // Time labels on round times: the smallest step that leaves ~48 px per "HH:MM".
    const pxPerMin = pw / (this._hours * 60);
    const stepMin = [15, 30, 60, 120, 180, 240, 360].find((m) => m * pxPerMin >= 48) || 360;
    const d = new Date(t0);
    d.setHours(0, 0, 0, 0);
    while (d.getTime() < t0) d.setMinutes(d.getMinutes() + stepMin);
    for (; d.getTime() <= t1; d.setMinutes(d.getMinutes() + stepMin)) {
      const x = X(d.getTime());
      if (x < GCH.l + 15 || x > W - GCH.r - 15) continue;
      svg += `<line class="grid tick" x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${GCH.t}" y2="${GCH.t + ph}"/>`;
      svg += `<text x="${x.toFixed(1)}" y="${GCH.h - 6}" text-anchor="middle">${hhmm(d)}</text>`;
    }

    for (const s of visible) {
      const yf = s.axis === 't' ? YT : YP;
      const width = s.axis === 'p' ? 1.2 : 1.8;
      const dash = s.dash ? ' stroke-dasharray="5 3"' : '';
      svg += `<path d="${linePath(data[s.key], X, yf, GCH.l, W - GCH.r, (s.gap || 0) * 60000)}" fill="none" stroke="${s.color}" stroke-width="${width}" stroke-linejoin="round"${dash}/>`;
    }
    svg += `<line class="cursor" id="cursor" x1="0" x2="0" y1="${GCH.t}" y2="${GCH.t + ph}" visibility="hidden"/>`;
    const chart = this._el('chart');
    chart.setAttribute('viewBox', `0 0 ${W} ${GCH.h}`);
    chart.innerHTML = svg;
    this._showPoint();
  }

  _pick(e) {
    if (!this._geo) return;
    const r = this._el('chart').getBoundingClientRect();
    const vx = ((e.clientX - r.left) / r.width) * this._geo.w;
    const f = Math.min(Math.max((vx - GCH.l) / this._geo.pw, 0), 1);
    this._selT = this._geo.t0 + f * (this._geo.t1 - this._geo.t0);
    this._showPoint();
  }

  // Values at the picked moment (or now) above the chart.
  _showPoint() {
    const src = this._src();
    if (!src || !this._geo) return;
    const hist = src.hist;
    const sel = this._selT;
    const t = sel != null ? sel : src.live ? Date.now() : src.t1 - 1;
    const cursor = this._el('cursor');
    if (cursor) {
      if (sel == null) cursor.setAttribute('visibility', 'hidden');
      else {
        const x = (GCH.l + ((sel - this._geo.t0) / (this._geo.t1 - this._geo.t0)) * this._geo.pw).toFixed(1);
        cursor.setAttribute('x1', x);
        cursor.setAttribute('x2', x);
        cursor.setAttribute('visibility', 'visible');
      }
    }
    const fmt = (s, v) => (v == null ? NA : s.unit === '%' ? `${Math.round(v)}%` : `${fmtNum(v)} ${s.unit}`);
    const off = (k) => (this._off.has(k) ? ' off' : '');
    const html =
      `<span class="ptime">${sel != null ? hhmm(new Date(sel)) : src.live ? 'Зараз' : this._endTxt()}</span>` +
      this._series().map((s) => {
        const dhw = s.key === 'boiler_flow' && valueAt(hist[G_DHW], t) === 1;
        const v = dhw ? 'гріє бак' : fmt(s, valueAt(hist[s.key], t));
        return `<div data-line="${s.key}" class="${off(s.key)}"><span><i style="background:${s.color}"></i>${s.label}</span><b>${esc(v)}</b></div>`;
      }).join('');
    if (html !== this._pinfoHtml) {
      this._pinfoHtml = html;
      this._el('pinfo').innerHTML = html;
    }
    this._setText('phint', 'Натисни на назву, щоб сховати або показати лінію. Жовтий фон — клапан відкритий на 100 %.' +
      (this._config[G_DHW] ? ' Синя смужка — котел гріє бак ГВП: опалення тоді тепла не отримує.' : ''));
  }
}

if (!customElements.get(CARD_TAG)) {
  customElements.define(CARD_TAG, TechEuI3Card);
}

if (!customElements.get(GRAPH_TAG)) {
  customElements.define(GRAPH_TAG, TechEuI3GraphCard);
}

window.customCards = window.customCards || [];
window.customCards.push({
  type: CARD_TAG,
  name: 'TECH EU-i-3 Card',
  description: 'Read-only: TECH EU-i-3 Plus underfloor heating — supply, outside, two circuits with valves, pumps.',
});

window.customCards.push({
  type: GRAPH_TAG,
  name: 'TECH EU-i-3 Graph Card',
  description: 'Read-only: graph of the last hours — supply, circuits, valves; how long each valve stood fully open.',
});

console.info(`%c ${CARD_TAG} ${CARD_VERSION} `, 'background:#ff7043;color:#fff;border-radius:3px');
