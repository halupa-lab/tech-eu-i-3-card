/**
 * tech-eu-i-3-card — what the TECH EU-i-3 Plus underfloor heating controller is doing now.
 *
 * Vanilla Web Component: no build step, no dependencies, read-only (no controls, no service calls).
 * Made for the tech-controllers integration (eModul cloud), but every entity comes from the card YAML.
 */
const CARD_VERSION = '0.7.0';
const CARD_TAG = 'tech-eu-i-3-card';
const GRAPH_TAG = 'tech-eu-i-3-graph-card'; // 24 h graph: supply, circuits, valves
const ROOMS_TAG = 'tech-eu-i-3-rooms-card'; // room temperatures against the thermostat schedules

const NA = '—';
const CIRCUITS = [1, 2];
// Pumps of the DHW block: [config key and element id, label].
const DHW_PUMPS = [['dhw_pump', 'Нагрів бака'], ['dhw_circulation', 'Рециркуляція']];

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

  /* DHW tank: one full-width block under the circuits, values on one line. */
  .dhw { --c: #29b6f6; margin-bottom: 12px; }
  .dhw-row { display: flex; align-items: baseline; flex-wrap: wrap; column-gap: 10px; }
  /* One line per pump: label left, badge right. */
  .dhw-pump { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-top: 4px; font-size: 0.85rem; }
  .dhw-pump .muted { padding: 0 2px; }
  /* Invisible longest text: both badges get the same width, so the icons and texts line up. */
  .dhw-pump .pump span::after { content: 'працює'; display: block; height: 0; overflow: hidden; visibility: hidden; }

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
      dhw_name: 'Бак ГВП',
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

          <div class="block dhw" id="dhw">
            <div class="block-head"><ha-icon icon="mdi:water-thermometer"></ha-icon><span class="name" id="dhw-name"></span></div>
            <div class="dhw-row">
              <span class="big num" id="dhw-temp" data-key="dhw_temp" data-optional>${NA}</span>
              <span class="line muted num" id="dhw-set" data-key="dhw_setpoint" data-optional>задано ${NA}</span>
            </div>
            ${DHW_PUMPS.map(([key, name]) => `
            <div class="dhw-pump" id="${key}" data-key="${key}" hidden><span class="muted">${name}</span>
              <span class="pump" id="${key}-badge"><ha-icon icon="mdi:pump"></ha-icon><span id="${key}-v"></span></span></div>`).join('')}
          </div>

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
    this._el('dhw-name').textContent = this._config.dhw_name || '';
    this._el('dhw').hidden = !['temp', 'setpoint', 'pump', 'circulation'].some((k) => this._config[`dhw_${k}`]);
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

    this._setText('dhw-temp', fmtUnit(this._num('dhw_temp'), '°C'));
    this._setText('dhw-set', `задано ${fmtUnit(this._num('dhw_setpoint'), '°C')}`);
    for (const [key] of DHW_PUMPS) {
      const on = this._bool(key);
      const row = this._el(key);
      if (row.hidden !== (on == null)) row.hidden = on == null;
      this._setClass(`${key}-badge`, 'on', on === true);
      this._setText(`${key}-v`, on ? 'працює' : 'стоїть');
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
  { key: 'supply_temp', label: 'Подача', color: '#ff7043', axis: 't', unit: '°C', gap: 15, smooth: true },
  { key: 'boiler_flow', label: 'Вихід котла', color: '#e53935', axis: 't', unit: '°C', gap: 15, dash: true },
  { key: 'circuit1_temp', label: 'Контур 1', color: '#ffb300', axis: 't', unit: '°C', gap: 15, smooth: true },
  { key: 'circuit2_temp', label: 'Контур 2', color: '#ab47bc', axis: 't', unit: '°C', gap: 15, smooth: true },
  { key: 'circuit1_valve', label: 'Клапан 1', color: '#26a69a', axis: 'p', unit: '%', gap: 15 },
  { key: 'circuit2_valve', label: 'Клапан 2', color: '#4aa8ff', axis: 'p', unit: '%', gap: 15 },
];
// Order of the values above the chart (two columns): circuit 1 | circuit 2, valve 1 | valve 2, then the supply.
const G_INFO_ORDER = ['circuit1_temp', 'circuit2_temp', 'circuit1_valve', 'circuit2_valve', 'supply_temp', 'boiler_flow'];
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
// Optional circuit pump sensors (`circuitN_pump`, on = running): a grey strip where the pump stands.
const G_PUMPS = ['circuit1_pump', 'circuit2_pump'];
const G_PUMP_COLOR = '#9e9e9e';
const gBinary = (k) => k === G_DHW || G_PUMPS.includes(k);
const gConv = (k, s) => (gBinary(k) ? (s === 'on' ? 1 : s === 'off' ? 0 : null) : parseNum(s));
const GCH = { h: 220, l: 30, r: 34, t: 8, b: 22 };

// Under the cursor: a dot on each visible line where it is drawn (smoothed), and the raw value beside it.
// marks: [{ sm, raw, y: value -> px, col, fmt? }]. Labels keep apart; on the right half they go left of the cursor.
function marksSvg(marks, sel, x, w, bottom, big) {
  const pts = [];
  for (const m of marks) {
    const s = valueAt(m.sm, sel);
    const raw = valueAt(m.raw, sel);
    if (s == null || raw == null) continue;
    pts.push({ y: m.y(s), col: m.col, txt: m.fmt ? m.fmt(raw) : `${fmtNum(raw)}°` });
  }
  const left = x > w / 2;
  const gap = big ? 17 : 14;
  const order = pts.sort((a, b) => a.y - b.y);
  let prev = -Infinity;
  for (const p of order) {
    p.ty = Math.max(p.y + 4, prev + gap);
    prev = p.ty;
  }
  const over = prev - bottom;
  if (over > 0) for (const p of order) p.ty -= over;
  return order
    .map((p) => `<circle cx="${x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="3.5" fill="${p.col}"/>` +
      `<text x="${(left ? x - 8 : x + 8).toFixed(1)}" y="${p.ty.toFixed(1)}" text-anchor="${left ? 'end' : 'start'}" fill="${p.col}">${p.txt}</text>`)
    .join('');
}

// Chart height: the base one on the dashboard; in the large view the height openBig measured (_bigH).
// The rest of the card is measured after each draw, so the large view fills the window exactly.
const chartH = (card, base) => {
  if (!card._big) return base;
  card._bigBase = base;
  return card._bigH || base;
};

// Large view: the same card type, opened over the dashboard. It keeps the period, position, hidden lines and room.
function openBig(card) {
  if (card._bigCard) return;
  const ov = document.createElement('div');
  // The padding keeps clear of the notch / Dynamic Island and the home bar (safe-area insets).
  ov.style.cssText = 'position:fixed;inset:0;z-index:1000;background:rgba(0,0,0,0.6);display:flex;align-items:center;justify-content:center;box-sizing:border-box;' +
    'padding:max(2vh, env(safe-area-inset-top)) max(2vw, env(safe-area-inset-right)) max(2vh, env(safe-area-inset-bottom)) max(2vw, env(safe-area-inset-left));';
  const big = document.createElement(card.localName);
  big._big = true;
  big.style.cssText = 'display:block;width:min(1600px,100%);height:auto;max-height:100%;overflow:auto;border-radius:var(--ha-card-border-radius,12px);';
  big.setConfig(card._config);
  const draw = big._drawGraph;
  big._drawGraph = function () {
    if (this._fitTabs) this._fitTabs();
    draw.call(this);
    const chart = [...this.shadowRoot.querySelectorAll('svg.chart')].find((el) => el.getBoundingClientRect().height > 0);
    if (!chart) return;
    const hc = this.shadowRoot.querySelector('ha-card');
    hc.style.height = 'auto'; // on the dashboard the card fills its grid cell; here it is as tall as its content
    // The chart gets the height the window has left. On a short screen (a phone on its side) the chart and the
    // values above it fill the window and the controls below are reached by scrolling.
    const cr = chart.getBoundingClientRect();
    const hr = hc.getBoundingClientRect();
    const cs = getComputedStyle(ov);
    const avail = ov.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    const base = this._bigBase || 200;
    let h = avail - (hr.height - cr.height);
    if (h < base) h = Math.max(140, avail - (cr.top - hr.top) - 40);
    // Not taller than 0.8 of its width: on a phone held upright a full-height chart is stretched and hard to read.
    else h = Math.max(base, Math.min(h, cr.width * 0.8));
    h = Math.round(h);
    if (Math.abs(h - (this._bigH || 0)) > 3) {
      this._bigH = h;
      requestAnimationFrame(() => this._drawGraph());
    }
  };
  // Redraw when the overlay changes size (window resize, phone rotation). A ResizeObserver fires after
  // the layout has settled; on iOS the resize event can come before the new height is known.
  const onResize = () => big._drawGraph();
  const ro = window.ResizeObserver ? new ResizeObserver(() => requestAnimationFrame(onResize)) : null;
  big._hours = card._hours;
  big._end = card._end;
  big._off = new Set(card._off);
  // Already loaded history, so the large view opens without loading it again.
  big._hist = card._hist;
  big._histAt = card._histAt;
  big._past = card._past;
  if (card._room != null) big._bigRoom = card._room;
  const onKey = (e) => {
    if (e.key === 'Escape') close();
  };
  const close = () => {
    ov.remove();
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', onResize);
    if (ro) ro.disconnect();
    card._bigCard = null;
    card._off = new Set(big._off);
    if (card._room != null && big._room != null) card._selRoom(big._room, false);
    card._drawGraph();
  };
  big._bigClose = close;
  ov.addEventListener('click', (e) => {
    if (e.target === ov) close();
  });
  document.addEventListener('keydown', onKey);
  window.addEventListener('resize', onResize);
  ov.appendChild(big);
  document.body.appendChild(ov);
  if (ro) ro.observe(ov);
  card._bigCard = big;
  if (card._hass) big.hass = card._hass;
}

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
  .top { display: flex; align-items: baseline; gap: 10px; margin-bottom: 12px; }
  .top .title { margin-bottom: 0; }
  .ptime { color: var(--primary-color); font-weight: 600; font-size: 0.9rem; font-variant-numeric: tabular-nums; }
  .expand { align-self: center; display: flex; padding: 4px; margin: -4px -6px -4px auto; border: none; border-radius: 50%; background: none; color: var(--secondary-text-color); cursor: pointer; --mdc-icon-size: 20px; }
  .expand:hover { color: var(--primary-text-color); background: var(--secondary-background-color, rgba(127,127,127,0.15)); }
  /* Large view: only the chart takes the full width; values, hint and controls keep a card's width. */
  /* Large view: the title row sits over the values, the close button in the window's corner. */
  ha-card.big { position: relative; }
  .big .top, .big .pinfo, .big .phint, .big .full-stats, .big .graph-bottom { max-width: 600px; margin-left: auto; margin-right: auto; zoom: 1.2; }
  .big svg.chart text { font-size: 13px; }
  @media (max-height: 600px), (max-width: 600px) { .big .top, .big .pinfo, .big .phint, .big .full-stats, .big .graph-bottom { zoom: 1; } }
  .big svg.chart .mk text { font-size: 15px; font-weight: 600; paint-order: stroke; stroke: var(--card-background-color, #1c1c1c); stroke-width: 3px; stroke-linejoin: round; }
  .big svg.chart .mk circle { stroke: var(--card-background-color, #1c1c1c); stroke-width: 1.5; }
  .big .expand { position: absolute; top: 12px; right: 12px; margin: 0; }
  svg.chart .curtime rect { fill: var(--primary-color); }
  svg.chart .curtime text { fill: var(--text-primary-color, #fff); font-weight: 600; }
  .pinfo div { display: flex; justify-content: space-between; gap: 8px; }
  .pinfo [data-line] { cursor: pointer; border-radius: 6px; padding: 1px 4px; margin: 0 -4px; }
  .pinfo [data-line]:hover { background: var(--secondary-background-color, rgba(127, 127, 127, 0.15)); }
  .pinfo .off { opacity: 0.35; }
  .pinfo .off span { text-decoration: line-through; }
  .pinfo i { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin: 0 10px 0 3px; }
  .pinfo i.strip { width: 14px; height: ${G_DHW_H}px; border-radius: 1px; background: ${G_DHW_COLOR}; opacity: 0.8; margin: 0 7px 1px 0; vertical-align: middle; }
  .pinfo i.strip.pump { background: ${G_PUMP_COLOR}; }
  .pinfo b { color: var(--primary-text-color); font-variant-numeric: tabular-nums; }
  .phint { font-size: 0.85rem; color: var(--secondary-text-color); margin-bottom: 6px; }
  .phint [data-line] { display: inline-flex; align-items: center; cursor: pointer; border-radius: 6px; padding: 1px 4px; margin: 0 -4px; }
  .phint [data-line]:hover { background: var(--secondary-background-color, rgba(127, 127, 127, 0.15)); }
  .phint .off { opacity: 0.35; }
  .phint .off span { text-decoration: line-through; }
  .phint i.strip { display: inline-block; width: 16px; height: ${G_DHW_H}px; border-radius: 1px; background: ${G_DHW_COLOR}; opacity: 0.8; margin-right: 6px; }
  .phint i.strip.pump { background: ${G_PUMP_COLOR}; }
  .phint { display: flex; flex-wrap: wrap; gap: 2px 16px; }
  .phint:empty { display: none; }
  svg.chart { width: 100%; height: auto; display: block; touch-action: pan-y; user-select: none; -webkit-user-select: none; }
  svg.chart text { fill: var(--secondary-text-color); font-size: 11px; font-family: inherit; }
  svg.chart .grid { stroke: var(--divider-color, #ddd); stroke-width: 1; }
  svg.chart .tick { stroke-dasharray: 2 4; }
  svg.chart .dhw { fill: ${G_DHW_COLOR}; opacity: 0.8; }
  svg.chart .pumpoff { fill: ${G_PUMP_COLOR}; opacity: 0.85; }
  svg.chart .cursor { stroke: var(--primary-color); stroke-width: 1.5; stroke-dasharray: 5 4; }
  #chartbox { position: relative; min-height: ${GCH.h}px; }
  .graph-msg { position: absolute; top: 45%; left: 50%; transform: translate(-50%, -50%); white-space: nowrap;
    padding: 4px 12px; border-radius: 8px; font-size: 0.85rem; pointer-events: none;
    background: var(--card-background-color, #fff); border: 1px solid var(--divider-color, #ddd); }
  .graph-msg:empty { display: none; }
  .graph.loading svg.chart, .graph.loading .pinfo { opacity: 0.35; transition: opacity 0.2s; }
  .graph.nodata .pinfo, .graph.nodata .phint { visibility: hidden; }
  .graph.stub svg.chart { opacity: 0.35; }
  .graph.stub .full-stats { visibility: hidden; }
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
    this._keyHtml = '';
    this._statsHtml = ''; // the DOM is rebuilt, so cached HTML must be written again
    this._built = false;
    if (this._hass) this._render();
  }

  set hass(hass) {
    this._hass = hass;
    if (this._config) this._render();
    if (this._bigCard) this._bigCard.hass = hass;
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
      <ha-card class="${this._big ? 'big' : ''}">
        <div class="top"><div class="title" id="title"></div><span class="ptime" id="ptime"></span><button class="expand" id="expand" aria-label="${this._big ? 'Закрити' : 'Розгорнути'}"><ha-icon icon="${this._big ? 'mdi:close' : 'mdi:arrow-expand'}"></ha-icon></button></div>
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
    this._el('expand').addEventListener('click', () => (this._big ? this._bigClose() : openBig(this)));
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
    const toggle = (e) => {
      // A tap on a name hides that line, another tap shows it again.
      const item = e.target.closest('[data-line]');
      if (!item) return;
      const k = item.dataset.line;
      if (this._off.has(k)) this._off.delete(k);
      else this._off.add(k);
      this._drawGraph();
    };
    this._el('pinfo').addEventListener('click', toggle);
    this._el('phint').addEventListener('click', toggle);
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
    for (const k of G_PUMPS) if (this._config[k]) keys.push(k);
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

  _stubHist() {
    const now = Date.now() - 1;
    const hist = {};
    for (const k of this._keys()) {
      const st = this._hass.states[this._config[k]];
      hist[k] = st ? [[now, gConv(k, st.state)]] : [];
    }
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
    if (this._end == null) {
      if (this._hist) return { hist: this._hist, t1: Date.now(), live: true };
      // Until the history arrives (or if it fails): the current values only, so the card already has its
      // final height and the values above the chart; no lines or totals are drawn from them.
      return this._hass && this._hass.states ? { hist: this._stubHist(), t1: Date.now(), live: true, stub: true } : null;
    }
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
      // First load: draw the current values at once, so the card does not change height later.
      if (!this._hist && !this._geo) this._drawGraph();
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
    const stub = !!(src && src.stub);
    this._setText('graph-msg', err ? 'Історія недоступна' : src && !stub ? '' : 'Завантаження історії…');
    this._setClass('graph', 'nodata', !src && !this._geo);
    this._setClass('graph', 'loading', !src && !!this._geo);
    this._setClass('graph', 'stub', stub);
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
    const GH = chartH(this, GCH.h);
    // Status strips (DHW, then the pumps) get a band of their own above the plot.
    const strips = [];
    if (this._config[G_DHW]) strips.push('dhw');
    for (const k of G_PUMPS) if (this._config[k]) strips.push(k);
    const top = GCH.t + strips.length * (G_DHW_H + 1) + (strips.length ? 2 : 0);
    const ph = GH - top - GCH.b;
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
    const YT = (v) => top + ((hi - Math.min(Math.max(v, lo), hi)) / (hi - lo)) * ph;
    const YP = (v) => top + ((100 - Math.min(Math.max(v, 0), 100)) / 100) * ph;

    let svg = '';
    let statsHtml = '';
    const stripY = (k) => GCH.t + strips.indexOf(k) * (G_DHW_H + 1);
    if (this._config[G_DHW]) {
      // DHW: a strip in the band above the plot.
      const runs = this._fullRuns(hist[G_DHW] || [], t0, t1, 1);
      if (!this._off.has('dhw')) for (const [a, b] of runs) {
        svg += `<rect class="dhw" x="${X(a).toFixed(1)}" y="${stripY('dhw')}" width="${Math.max(X(b) - X(a), 0.6).toFixed(1)}" height="${G_DHW_H}"/>`;
      }
      const ms = runs.reduce((a, [x, y]) => a + (y - x), 0);
      statsHtml += `<div class="fs dhw"><span class="muted">Котел гріє бак ГВП</span><b>${fmtMin(ms)}</b></div>`;
    }
    // Pumps: grey where the pump reports «off»; unknown periods are not drawn. Rows in the key's order.
    for (const k of G_PUMPS) {
      if (!this._config[k] || this._off.has(k)) continue;
      const inv = (hist[k] || []).map(([t, v]) => [t, v == null ? null : 1 - v]);
      const y = stripY(k);
      for (const [a, b] of this._fullRuns(inv, t0, t1, 1)) {
        svg += `<rect class="pumpoff" x="${X(a).toFixed(1)}" y="${y}" width="${Math.max(X(b) - X(a), 0.6).toFixed(1)}" height="${G_DHW_H}"/>`;
      }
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
      svg += `<line class="grid tick" x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${top}" y2="${top + ph}"/>`;
      svg += `<text x="${x.toFixed(1)}" y="${GH - 6}" text-anchor="middle">${hhmm(d)}</text>`;
    }

    const marks = [];
    for (const s of visible) {
      const yf = s.axis === 't' ? YT : YP;
      const width = s.axis === 'p' ? 1.2 : 1.8;
      const dash = s.dash ? ' stroke-dasharray="5 3"' : '';
      // Supply and circuits are drawn lightly smoothed (~6–10 min, as on the rooms card); the values
      // under the cursor, the scales and the totals use the raw data.
      const stepMs = Math.max(60000, (t1 - t0) / 300);
      const pts = s.smooth ? rSmooth(data[s.key], t0, Math.min(t1, Date.now()), stepMs, Math.max(6 * 60000, 2 * stepMs)) : data[s.key];
      const gap = s.smooth ? stepMs * 1.5 : (s.gap || 0) * 60000;
      svg += `<path d="${linePath(pts, X, yf, GCH.l, W - GCH.r, gap)}" fill="none" stroke="${s.color}" stroke-width="${width}" stroke-linejoin="round"${dash}/>`;
      marks.push({ sm: pts, raw: data[s.key], y: yf, col: s.color, fmt: s.unit === '%' ? (v) => `${Math.round(v)}%` : (v) => `${fmtNum(v)}°` });
    }
    // Values at the cursor only in the large view: on the small card six labels would not be readable.
    this._marksData = this._big ? { marks, bottom: top + ph + 4 } : null;
    svg += `<line class="cursor" id="cursor" x1="0" x2="0" y1="${GCH.t}" y2="${top + ph}" visibility="hidden"/>`;
    // The cursor's time on the time axis, over the tick labels (as on the rooms card).
    svg += `<g class="curtime" id="curtime" visibility="hidden"><rect y="${GH - 18}" width="${this._big ? 44 : 38}" height="16" rx="4"/><text y="${GH - 6}" text-anchor="middle"></text></g>`;
    svg += `<g class="mk" id="mk"></g>`;
    const chart = this._el('chart');
    chart.setAttribute('viewBox', `0 0 ${W} ${GH}`);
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
    const sel = src.stub ? null : this._selT;
    const t = sel != null ? sel : src.live ? Date.now() : src.t1 - 1;
    const cursor = this._el('cursor');
    const ct = this._el('curtime');
    if (cursor && ct) {
      if (sel == null) {
        cursor.setAttribute('visibility', 'hidden');
        ct.setAttribute('visibility', 'hidden');
      } else {
        const x = (GCH.l + ((sel - this._geo.t0) / (this._geo.t1 - this._geo.t0)) * this._geo.pw).toFixed(1);
        cursor.setAttribute('x1', x);
        cursor.setAttribute('x2', x);
        cursor.setAttribute('visibility', 'visible');
        const hw = this._big ? 22 : 19;
        const cx = Math.min(Math.max(+x, GCH.l + hw), this._geo.w - GCH.r - hw);
        ct.querySelector('rect').setAttribute('x', (cx - hw).toFixed(1));
        const txt = ct.querySelector('text');
        txt.setAttribute('x', cx.toFixed(1));
        txt.textContent = hhmm(new Date(sel));
        ct.setAttribute('visibility', 'visible');
      }
    }
    const mk = this._el('mk');
    if (mk) {
      const md = this._marksData;
      const html = sel == null || !md ? '' : marksSvg(md.marks, sel, GCH.l + ((sel - this._geo.t0) / (this._geo.t1 - this._geo.t0)) * this._geo.pw, this._geo.w, md.bottom, true);
      if (mk.innerHTML !== html) mk.innerHTML = html;
    }
    this._setText('ptime', sel != null ? hhmm(new Date(sel)) : src.live ? 'Зараз' : this._endTxt());
    const fmt = (s, v) => (v == null ? NA : s.unit === '%' ? `${Math.round(v)}%` : `${fmtNum(v)} ${s.unit}`);
    const off = (k) => (this._off.has(k) ? ' off' : '');
    const html =
      this._series().sort((a, b) => G_INFO_ORDER.indexOf(a.key) - G_INFO_ORDER.indexOf(b.key)).map((s) => {
        const dhw = s.key === 'boiler_flow' && valueAt(hist[G_DHW], t) === 1;
        const v = dhw ? 'гріє бак' : fmt(s, valueAt(hist[s.key], t));
        return `<div data-line="${s.key}" class="${off(s.key)}"><span><i style="background:${s.color}"></i>${s.label}</span><b>${esc(v)}</b></div>`;
      }).join('');
    // The strips' keys go into the same grid, after the values: a piece of the strip and a name;
    // a tap hides or shows the strip.
    const key = (k, cls, name) => `<div data-line="${k}" class="${off(k)}"><span><i class="strip${cls}"></i>${name}</span></div>`;
    let keys = this._config[G_DHW] ? key('dhw', '', 'Котел гріє бак ГВП') : '';
    for (const k of G_PUMPS) if (this._config[k]) keys += key(k, ' pump', `Насос ${k.charAt(7)} стоїть`);
    if (html + keys !== this._pinfoHtml) {
      this._pinfoHtml = html + keys;
      this._el('pinfo').innerHTML = html + keys;
    }
  }
}

// ---------- rooms card ----------

// Room temperatures (any sensor, e.g. SONOFF SNZB-02D) against the comfort/eco schedule typed into
// the card YAML (the thermostats are not in HA), with the circuit's water temperature after the
// valve, the times the circuit pump stood, the boiler heating the DHW tank and an extra heater.
// The schedule is the PLANNED one: the card cannot see what the thermostat really does.
const R_DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const R_COLORS = { temp: '#66bb6a', temp2: '#f48fb1', c1: '#ffb300', c2: '#ab47bc', dhw: '#29b6f6', pump: '#9e9e9e', heater: '#ff7043' };
const R_ALSO = ['#8d6e63', '#5c6bc0', '#ec407a', '#78909c'];
const R_STRIP = 4; // px per status strip
const RCH = { h: 200, l: 32, r: 34, t: 2, b: 18 };
const R_BELOW = 0.5; // °C under the setpoint that counts as "not warm enough"
const R_LOW_BATTERY = 20;

const rMin = (hm) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hm).trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

// { mon: ["06:00-09:00", ...], "mon-fri": [...] } -> 7 lists (Sunday first) of [startMin, endMin].
const rCompile = (schedule) => {
  const days = R_DAYS.map(() => []);
  for (const [key, periods] of Object.entries(schedule || {})) {
    const [a, b] = key.toLowerCase().split('-');
    const i0 = R_DAYS.indexOf(a);
    const i1 = b ? R_DAYS.indexOf(b) : i0;
    if (i0 < 0 || i1 < 0) continue;
    const idx = [];
    for (let i = i0; ; i = (i + 1) % 7) {
      idx.push(i);
      if (i === i1) break;
    }
    for (const p of Array.isArray(periods) ? periods : [periods]) {
      const [s, e] = String(p).split('-').map(rMin);
      if (s == null || e == null) continue;
      for (const i of idx) days[i].push([s, e > s ? e : e + 1440]);
    }
  }
  return days;
};

const rConv = (s) => {
  if (s === 'on' || s === 'heat' || s === 'heating') return 1;
  if (s === 'off' || s === 'idle') return 0;
  const v = parseFloat(s);
  return Number.isFinite(v) ? (v > 5 ? 1 : 0) : null; // a power sensor: above 5 W = heating
};

// A smoothed copy of a sensor series for drawing: sampled every stepMs (straight lines between the
// reported values, the last value held to `end`), then a centred moving average over winMs.
// null (unavailable) stays a break. The values under the cursor and the stats use the raw series.
const rSmooth = (pts, t0, end, stepMs, winMs) => {
  if (!pts.length) return [];
  const start = Math.max(t0, pts[0][0]);
  const raw = [];
  let i = 0;
  for (let t = start; t <= end; t += stepMs) {
    while (i + 1 < pts.length && pts[i + 1][0] <= t) i++;
    const [ta, va] = pts[i];
    const next = pts[i + 1];
    if (va == null || ta > t) raw.push([t, null]);
    else if (next && next[1] != null) raw.push([t, va + ((next[1] - va) * (t - ta)) / (next[0] - ta)]);
    else raw.push([t, va]);
  }
  const half = Math.max(0, Math.round(winMs / stepMs / 2));
  return raw.map(([t, v], k) => {
    if (v == null) return [t, null];
    let sum = 0;
    let n = 0;
    for (let j = Math.max(0, k - half); j <= Math.min(raw.length - 1, k + half); j++) {
      if (raw[j][1] != null) { sum += raw[j][1]; n++; }
    }
    return [t, sum / n];
  });
};

const R_STYLES = `
  :host { display: block; height: 100%; }
  ha-card { display: block; height: 100%; box-sizing: border-box; padding: 16px; container-type: inline-size; color: var(--primary-text-color); }
  .title { font-size: 1.15rem; font-weight: 600; margin-bottom: 8px; }
  .title:empty { display: none; }
  .muted { color: var(--secondary-text-color); }
  .top { display: flex; align-items: baseline; gap: 10px; margin-bottom: 8px; }
  .top .title { margin-bottom: 0; }
  .ptime { color: var(--primary-color); font-weight: 600; font-size: 0.9rem; font-variant-numeric: tabular-nums; }
  .expand { align-self: center; display: flex; padding: 4px; margin: -4px -6px -4px auto; border: none; border-radius: 50%; background: none; color: var(--secondary-text-color); cursor: pointer; --mdc-icon-size: 20px; }
  .expand:hover { color: var(--primary-text-color); background: var(--secondary-background-color, rgba(127,127,127,0.15)); }
  /* Large view: only the chart takes the full width; rooms, values, legend and controls keep a card's width. */
  /* --bw: all room tiles in one row, each as wide as the longest name (set after the build). */
  ha-card.big { position: relative; }
  .big .top, .big .tabs, .big .rhead, .big .rsub, .big .rstats, .big .legend, .big .graph-bottom { max-width: var(--bw, 760px); margin-left: auto; margin-right: auto; zoom: 1.2; }
  .big svg.chart text { font-size: 13px; }
  .big svg.chart .mk text { font-size: 15px; }
  @media (max-height: 600px), (max-width: 600px) { .big .top, .big .tabs, .big .rhead, .big .rsub, .big .rstats, .big .legend, .big .graph-bottom { zoom: 1; } }
  .big .expand { position: absolute; top: 12px; right: 12px; margin: 0; }
  .big .tabs.onerow { grid-template-columns: repeat(var(--rn, 6), minmax(0, 1fr)); }
  svg.chart .mk text { font-size: 12px; font-weight: 600; paint-order: stroke; stroke: var(--card-background-color, #1c1c1c); stroke-width: 3px; stroke-linejoin: round; }
  svg.chart .mk circle { stroke: var(--card-background-color, #1c1c1c); stroke-width: 1.5; }
  .legend { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px 12px; font-size: 0.75rem;
    color: var(--secondary-text-color); margin-top: 10px; padding-top: 8px; border-top: 1px solid var(--divider-color, #ddd); }
  .legend span { display: flex; align-items: center; gap: 6px; white-space: nowrap; }
  .legend svg { width: 22px; height: 10px; flex: none; }
  /* Room tiles: an even grid, name on top, temperature below. */
  .tabs { display: grid; grid-template-columns: repeat(auto-fill, minmax(110px, 1fr)); gap: 6px; margin-bottom: 10px; }
  .tabs button { font: inherit; display: flex; flex-direction: column; align-items: flex-start; gap: 1px; min-width: 0; padding: 6px 10px;
    border-radius: 10px; cursor: pointer; text-align: left; border: 1px solid var(--divider-color, #ddd); background: none; color: var(--primary-text-color); }
  .tabs .tn { font-size: 0.75rem; color: var(--secondary-text-color); max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tabs button b { font-size: 1.05rem; font-weight: 600; font-variant-numeric: tabular-nums; }
  .tabs button.on { background: var(--primary-color); border-color: var(--primary-color); color: var(--text-primary-color, #fff); }
  .tabs button.on .tn { color: inherit; opacity: 0.85; }
  svg.chart .curtime rect { fill: var(--primary-color); }
  svg.chart .curtime text { fill: var(--text-primary-color, #fff); font-weight: 600; }
  /* The values above the chart: up to four cells (room, setpoint, circuit water, second sensor or
     other room), one row on a wide card; neither the cursor nor a room switch changes the height.
     The notes line has a fixed height. */
  /* Four equal slots across the width, filled from the left: a value never moves, whatever the room. */
  .rhead { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px 12px; }
  /* Very narrow: 2 × 2, and always room for two rows, so a room with fewer values keeps the height. */
  @container (max-width: 330px) { .rhead { grid-template-columns: repeat(2, minmax(0, 1fr)); min-height: calc(5rem + 4px); } }
  .cell { display: flex; flex-direction: column; flex: 0 1 auto; min-width: 0; min-height: 2.5rem; }
  .cell .cl { font-size: 0.72rem; color: var(--secondary-text-color); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .cell .cl i { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 4px; }
  /* Every cell keeps one width wherever the cursor is (the values are spread across the row, so a
     wider cell would move its neighbours): values have a minimum width, the setpoint label reserves
     room for «комфорт». */
  .cell b { font-size: 0.95rem; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; min-width: 4.4em; }
  .cell { cursor: pointer; }
  .cell.off { opacity: 0.35; }
  .cell.off .cl { text-decoration: line-through; }
  .cl.swap { display: grid; }
  .cl.swap > span { grid-area: 1 / 1; }
  .cl.swap > .ghost { visibility: hidden; }
  .rsub { font-size: 0.8rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; height: 1.5em; line-height: 1.5em; margin-top: 2px; color: var(--secondary-text-color); }
  .warn { color: #f5a400; }
  /* Same columns as the legend below (and slots 1 and 3 above): min/max on the left, «colder» from the middle. */
  .rstats { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 2px 12px; font-size: 0.75rem; line-height: 1.25; min-height: 1.25em; color: var(--secondary-text-color); }
  /* Narrow: the stats take two lines in some rooms, so every room keeps room for two. */
  @container (max-width: 380px) { .rstats { min-height: calc(2.5em + 2px); } }
  .rstats b { color: var(--primary-text-color); font-variant-numeric: tabular-nums; }
  .rstats > span { white-space: nowrap; }
  @container (max-width: 330px) { .legend, .rstats { grid-template-columns: 1fr; } }
  svg.chart { width: 100%; height: auto; display: block; touch-action: pan-y; user-select: none; -webkit-user-select: none; }
  svg.chart text { fill: var(--secondary-text-color); font-size: 10px; font-family: inherit; }
  svg.chart .grid { stroke: var(--divider-color, #ddd); stroke-width: 1; }
  svg.chart .tick { stroke-dasharray: 2 4; }
  svg.chart .comfort { fill: #ff7043; opacity: 0.1; }
  svg.chart .set { stroke: var(--secondary-text-color); stroke-width: 1.2; stroke-dasharray: 4 3; fill: none; }
  svg.chart .cursor { stroke: var(--primary-color); stroke-width: 1.5; stroke-dasharray: 5 4; }
  .rooms { position: relative; }
  .graph-msg { position: absolute; top: 55%; left: 50%; transform: translate(-50%, -50%); white-space: nowrap; z-index: 1;
    padding: 4px 12px; border-radius: 8px; font-size: 0.85rem; pointer-events: none;
    background: var(--card-background-color, #fff); border: 1px solid var(--divider-color, #ddd); }
  .stub svg.chart { opacity: 0.35; }
  .stub .rstats { visibility: hidden; }
  .graph-msg:empty { display: none; }
  .loading .rooms { opacity: 0.35; transition: opacity 0.2s; }
  .graph-bottom { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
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

class TechEuI3RoomsCard extends HTMLElement {
  setConfig(config) {
    const rooms = Array.isArray(config.rooms) ? config.rooms : [];
    if (!rooms.length || rooms.some((r) => !r || typeof r.temp !== 'string' || !r.temp)) {
      throw new Error(`${ROOMS_TAG}: set "rooms", each with "name" and "temp" (an entity ID)`);
    }
    this._config = { title: 'Кімнати', graph_hours: 24, ...config };
    const byName = Object.fromEntries(rooms.map((r) => [r.name, r]));
    // A room heated from another room's thermostat takes that room's comfort/eco and schedule.
    this._rooms = rooms.map((r, i) => {
      const src = r.schedule_from ? byName[r.schedule_from] || {} : r;
      const hasSchedule = src.schedule && src.comfort != null && src.eco != null;
      return {
        ...r,
        i,
        name: r.name || `Кімната ${i + 1}`,
        circuit: CIRCUITS.includes(Number(r.circuit)) ? Number(r.circuit) : null,
        comfort: hasSchedule ? Number(src.comfort) : null,
        eco: hasSchedule ? Number(src.eco) : null,
        days: hasSchedule ? rCompile(src.schedule) : null,
        also: Array.isArray(r.also) ? r.also.filter((a) => a && a.entity) : [],
      };
    });
    this._hist = null;
    this._histAt = 0;
    this._drawnAt = 0;
    this._graphError = false;
    this._loading = false;
    this._gen = (this._gen || 0) + 1;
    const h = Number(this._config.graph_hours);
    this._hours = G_RANGES.includes(h) ? h : G_RANGES.find((x) => x >= h) || G_HISTORY_HOURS;
    this._selT = null;
    this._geo = null;
    this._end = null;
    this._past = null;
    this._built = false;
    this._off = this._off || new Set(); // hidden lines (temp, set, circ, second), the same for every room
    if (this._hass) this._render();
  }

  set hass(hass) {
    this._hass = hass;
    if (this._config) this._render();
    if (this._bigCard) this._bigCard.hass = hass;
  }

  getCardSize() {
    return 8;
  }

  getGridOptions() {
    return { columns: 12, rows: 'auto', min_columns: 6 };
  }

  static getStubConfig() {
    return { rooms: [{ name: 'Кімната', temp: '' }] };
  }

  _el(id) {
    return this.shadowRoot.getElementById(id);
  }

  _setText(id, text) {
    const el = this._el(id);
    if (el && el.textContent !== text) el.textContent = text;
  }

  _setHtml(el, html) {
    if (el && el._html !== html) {
      el._html = html;
      el.innerHTML = html;
    }
  }

  // History keys: room temperatures, extra lines, heaters, circuit temperatures and pumps, DHW.
  _ids() {
    const c = this._config;
    const ids = new Set();
    for (const r of this._rooms) {
      ids.add(r.temp);
      if (r.temp2) ids.add(r.temp2);
      if (r.heater) ids.add(r.heater);
      for (const a of r.also) ids.add(a.entity);
    }
    for (const n of CIRCUITS) {
      if (c[`circuit${n}_temp`]) ids.add(c[`circuit${n}_temp`]);
      if (c[`circuit${n}_pump`]) ids.add(c[`circuit${n}_pump`]);
    }
    if (c.boiler_dhw) ids.add(c.boiler_dhw);
    return [...ids];
  }

  // Binary entities (pumps, DHW, heaters) become 1/0; everything else a number.
  _isBinary(id) {
    const c = this._config;
    return id === c.boiler_dhw || id === c.circuit1_pump || id === c.circuit2_pump || this._rooms.some((r) => r.heater === id);
  }

  _conv(id, s) {
    return this._isBinary(id) ? rConv(s) : parseNum(s);
  }

  _stubHist() {
    const now = Date.now() - 1;
    const hist = {};
    for (const id of this._ids()) {
      const st = this._hass.states[id];
      hist[id] = st ? [[now, this._conv(id, st.state)]] : [];
    }
    return hist;
  }

  _render() {
    if (!this._built) this._build();
    this._update();
  }

  _build() {
    if (!this.shadowRoot) this.attachShadow({ mode: 'open' });
    const c = this._config;
    // Legend swatches drawn the way the marks look on the chart: line, dashed line, band, strip.
    const sw = (inner) => `<svg viewBox="0 0 22 10" aria-hidden="true">${inner}</svg>`;
    const line = (col, w, dash) => sw(`<line x1="1" y1="5" x2="21" y2="5" stroke="${col}" stroke-width="${w}"${dash ? ' stroke-dasharray="4 3"' : ''}/>`);
    const strip = (col) => sw(`<rect x="1" y="3" width="20" height="4" rx="1" fill="${col}"/>`);
    const legend = [
      [line(R_COLORS.temp, 2.5), 'У кімнаті'],
      [line('var(--secondary-text-color)', 1.5, true), 'Задано за розкладом'],
      [sw('<rect x="1" y="0" width="20" height="10" fill="#ff7043" opacity="0.25"/>'), 'Період комфорту'],
      [line(R_COLORS.c1, 1.5), 'Вода контуру (права шкала)'],
      ...(c.boiler_dhw ? [[strip(R_COLORS.dhw), 'Котел гріє бак']] : []),
      ...(c.circuit1_pump || c.circuit2_pump ? [[strip(R_COLORS.pump), 'Насос контуру стоїть']] : []),
    ];
    this.shadowRoot.innerHTML = `
      <style>${R_STYLES}</style>
      <ha-card class="${this._big ? 'big' : ''}">
        <div class="top"><div class="title" id="title"></div><span class="ptime" id="ptime"></span><button class="expand" id="expand" aria-label="${this._big ? 'Закрити' : 'Розгорнути'}"><ha-icon icon="${this._big ? 'mdi:close' : 'mdi:arrow-expand'}"></ha-icon></button></div>
        <div id="graph">
          <div class="tabs" id="tabs">${this._rooms.map((r) => `<button data-room="${r.i}"><span class="tn">${esc(r.name)}</span><b id="tt${r.i}"></b></button>`).join('')}</div>
          <div class="rooms" id="rooms"><div class="graph-msg muted" id="graph-msg">Завантаження історії…</div>${this._rooms.map((r) => `
            <div class="room" id="room${r.i}">
              <div class="rhead" id="rh${r.i}"></div>
              <div class="rsub" id="rsub${r.i}"></div>
              <svg class="chart" id="ch${r.i}" data-i="${r.i}"></svg>
              <div class="rstats" id="rs${r.i}"></div>
            </div>`).join('')}</div>
          <div class="legend">${legend.map(([icon, t]) => `<span>${icon}${esc(t)}</span>`).join('')}</div>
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
    this._el('title').textContent = c.title || '';
    this._el('ranges').innerHTML = G_RANGES.map((h) => `<button data-h="${h}">${h} год</button>`).join('');
    // One room at a time; the choice is kept in the browser (per card title).
    let saved = null;
    try {
      saved = localStorage.getItem(this._selKey());
    } catch (e) {
      /* private mode */
    }
    const found = this._rooms.find((r) => r.name === saved);
    this._selRoom(this._bigRoom != null ? this._bigRoom : found ? found.i : 0, false);
    if (this._big) {
      const hc = this.shadowRoot.querySelector('ha-card');
      const n = this._rooms.length;
      // One row only where it fits (not on a phone held upright); otherwise the tiles wrap as on the card.
      this._fitTabs = () => {
        const tabs = this._el('tabs');
        const names = [...tabs.querySelectorAll('.tn')].map((e) => e.scrollWidth);
        const tile = Math.max(100, Math.ceil(Math.max(0, ...names)) + 22); // + padding and border
        const bw = n * tile + (n - 1) * 6;
        const zoom = parseFloat(getComputedStyle(tabs).zoom) || 1;
        hc.style.setProperty('--rn', n);
        hc.style.setProperty('--bw', `${bw}px`);
        tabs.classList.toggle('onerow', bw * zoom <= hc.clientWidth - 32);
      };
      requestAnimationFrame(this._fitTabs);
    }
    this._el('expand').addEventListener('click', () => (this._big ? this._bigClose() : openBig(this)));
    this._el('tabs').addEventListener('click', (e) => {
      const b = e.target.closest('[data-room]');
      if (b) this._selRoom(Number(b.dataset.room), true);
    });
    const box = this._el('rooms');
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
    box.addEventListener('click', (e) => {
      const n = e.target.closest('[data-line]');
      if (!n) return;
      const k = n.dataset.line;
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

  _selKey() {
    return `${ROOMS_TAG}:room:${this._config.title || ''}`;
  }

  _selRoom(i, save) {
    this._room = i;
    for (const r of this._rooms) {
      this._el(`room${r.i}`).hidden = r.i !== i;
      this.shadowRoot.querySelector(`[data-room="${r.i}"]`).classList.toggle('on', r.i === i);
    }
    if (!save) return;
    try {
      localStorage.setItem(this._selKey(), this._rooms[i].name);
    } catch (e) {
      /* private mode */
    }
  }

  async _fetchHistory(start, end) {
    const ids = this._ids();
    const res = await this._hass.callWS({
      type: 'history/history_during_period',
      start_time: new Date(start).toISOString(),
      end_time: new Date(end).toISOString(),
      entity_ids: ids,
      minimal_response: true,
      no_attributes: true,
    });
    const hist = {};
    for (const id of ids) hist[id] = (res[id] || []).map((x) => [(x.lc || x.lu) * 1000, this._conv(id, x.s)]);
    return hist;
  }

  // The same loading, past-period and navigation logic as the graph card.
  _loadHistory() {
    return TechEuI3GraphCard.prototype._loadHistory.call(this);
  }

  _loadPast() {
    return TechEuI3GraphCard.prototype._loadPast.call(this);
  }

  _src() {
    return TechEuI3GraphCard.prototype._src.call(this);
  }

  _nav(dir) {
    return TechEuI3GraphCard.prototype._nav.call(this, dir);
  }

  _endTxt() {
    return TechEuI3GraphCard.prototype._endTxt.call(this);
  }

  _navLabel() {
    return TechEuI3GraphCard.prototype._navLabel.call(this);
  }

  _update() {
    if (Date.now() - this._histAt > G_REFETCH_MS) {
      this._loadHistory();
      // First load: draw the current values at once, so the card does not change height later.
      if (!this._hist && !this._geo) this._drawGraph();
      return;
    }
    if (!this._hist) return;
    for (const id of Object.keys(this._hist)) {
      const st = this._hass.states[id];
      if (!st) continue;
      const t = Date.parse(st.last_changed);
      const pts = this._hist[id];
      const last = pts[pts.length - 1];
      if (Number.isFinite(t) && (!last || t > last[0])) pts.push([t, this._conv(id, st.state)]);
    }
    if (this._end != null) return;
    if (Date.now() - this._drawnAt > G_REDRAW_MS) this._drawGraph();
    else if (this._selT == null) this._showPoint();
  }

  // Comfort periods [start, end] (ms) of a room inside [t0, t1], from its weekly schedule.
  _comfortRuns(r, t0, t1) {
    if (!r.days) return [];
    const runs = [];
    const d = new Date(t0);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - 1); // a period from the day before can reach past midnight
    for (; d.getTime() <= t1; d.setDate(d.getDate() + 1)) {
      const day0 = d.getTime();
      for (const [s, e] of r.days[d.getDay()]) {
        const a = Math.max(day0 + s * 60000, t0);
        const b = Math.min(day0 + e * 60000, t1);
        if (b > a) runs.push([a, b]);
      }
    }
    runs.sort((x, y) => x[0] - y[0]);
    const merged = [];
    for (const run of runs) {
      const last = merged[merged.length - 1];
      if (last && run[0] <= last[1]) last[1] = Math.max(last[1], run[1]);
      else merged.push([...run]);
    }
    return merged;
  }

  _inRuns(runs, t) {
    return runs.some(([a, b]) => t >= a && t < b);
  }

  // Setpoint as step points over the window (comfort inside the runs, eco outside).
  _setPts(r, runs, t0, t1) {
    if (r.comfort == null) return [];
    const pts = [[t0, this._inRuns(runs, t0) ? r.comfort : r.eco]];
    for (const [a, b] of runs) {
      if (a > t0) pts.push([a, r.comfort]);
      if (b < t1) pts.push([b, r.eco]);
    }
    return pts;
  }

  _drawGraph() {
    if (!this._built) return;
    this._drawnAt = Date.now();
    const src = this._src();
    const pastErr = this._end != null && this._past && this._past.error && this._past.end === this._end;
    const err = this._end == null ? this._graphError : pastErr;
    const stub = !!(src && src.stub);
    this._setText('graph-msg', err ? 'Історія недоступна' : stub || (!src && !this._geo) ? 'Завантаження історії…' : '');
    this._el('graph').classList.toggle('loading', !src && !!this._geo);
    this._el('graph').classList.toggle('stub', stub);
    for (const b of this._el('ranges').children) {
      const on = Number(b.dataset.h) === this._hours;
      if (b.classList.contains('on') !== on) b.classList.toggle('on', on);
    }
    this._setText('nav-label', this._navLabel());
    this._el('nav-next').disabled = this._end == null;
    if (!src) return;
    const hist = src.hist;
    const c = this._config;

    const W = this._cw || this._el('rooms').clientWidth || 400;
    const t1 = src.t1;
    const t0 = t1 - this._hours * 3600 * 1000;
    const pw = W - RCH.l - RCH.r;
    const X = (t) => RCH.l + ((t - t0) / (t1 - t0)) * pw;
    this._geo = { t0, t1, pw, w: W };
    if (this._selT != null && this._selT < t0) this._selT = null;
    const inWin = (pts) => (pts || []).slice(Math.max(0, idxAt(pts || [], t0)));
    const runsOf = (pts, thr = 1) => TechEuI3GraphCard.prototype._fullRuns.call(this, pts || [], t0, t1, thr);
    // A pump "stands" where it reports 0; unknown periods are not drawn.
    const offRuns = (pts) => {
      const inv = (pts || []).map(([t, v]) => [t, v == null ? null : 1 - v]);
      return runsOf(inv);
    };
    const dhwRuns = c.boiler_dhw ? runsOf(hist[c.boiler_dhw]) : [];
    const pumpOff = {};
    for (const n of CIRCUITS) if (c[`circuit${n}_pump`]) pumpOff[n] = offRuns(hist[c[`circuit${n}_pump`]]);

    // Time labels on round times, ~48 px apart.
    const pxPerMin = pw / (this._hours * 60);
    const stepMin = [15, 30, 60, 120, 180, 240, 360].find((m) => m * pxPerMin >= 48) || 360;
    const ticks = [];
    const d = new Date(t0);
    d.setHours(0, 0, 0, 0);
    while (d.getTime() < t0) d.setMinutes(d.getMinutes() + stepMin);
    for (; d.getTime() <= t1; d.setMinutes(d.getMinutes() + stepMin)) ticks.push(d.getTime());

    this._view = { t0, t1, dhwRuns, pumpOff, rooms: {} };
    const RH = chartH(this, RCH.h);
    for (const r of this._rooms) {
      const strips = [];
      if (c.boiler_dhw) strips.push(['dhw', dhwRuns]);
      if (r.circuit && pumpOff[r.circuit]) strips.push(['pump', pumpOff[r.circuit]]);
      if (r.heater) strips.push(['heater', runsOf(hist[r.heater])]);
      const top = RCH.t + strips.length * (R_STRIP + 1) + (strips.length ? 2 : 0);
      const ph = RH - top - RCH.b;
      const comfortRuns = this._comfortRuns(r, t0, t1);
      const setPts = this._setPts(r, comfortRuns, t0, t1);
      const room = inWin(hist[r.temp]);
      const room2 = r.temp2 ? inWin(hist[r.temp2]) : [];
      const also = r.also.map((a) => inWin(hist[a.entity]));
      const cKey = r.circuit ? c[`circuit${r.circuit}_temp`] : null;
      const circ = cKey ? inWin(hist[cKey]) : [];

      // Left scale: the room lines and setpoints, whole degrees, at least 4 °C high.
      let lo = Infinity;
      let hi = -Infinity;
      for (const pts of [room, room2, setPts, ...also]) for (const [, v] of pts) if (v != null) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
      if (!Number.isFinite(lo)) { lo = 18; hi = 22; }
      lo = Math.floor(lo - 0.3);
      hi = Math.ceil(hi + 0.3);
      if (hi - lo < 4) { const mid = (hi + lo) / 2; lo = Math.floor(mid - 2); hi = lo + 4; }
      const YT = (v) => top + ((hi - Math.min(Math.max(v, lo), hi)) / (hi - lo)) * ph;
      // Right scale: the circuit water, steps of 5 °C, at least 15 °C high.
      let clo = Infinity;
      let chi = -Infinity;
      for (const [, v] of circ) if (v != null) { clo = Math.min(clo, v); chi = Math.max(chi, v); }
      if (!Number.isFinite(clo)) { clo = 20; chi = 45; }
      clo = Math.floor(clo / 5) * 5;
      chi = Math.ceil(chi / 5) * 5;
      if (chi - clo < 15) chi = clo + 15;
      const YC = (v) => top + ((chi - Math.min(Math.max(v, clo), chi)) / (chi - clo)) * ph;

      let svg = '';
      for (const [a, b] of comfortRuns) {
        svg += `<rect class="comfort" x="${X(a).toFixed(1)}" y="${top}" width="${Math.max(X(b) - X(a), 0.6).toFixed(1)}" height="${ph}"/>`;
      }
      strips.forEach(([kind, runs], k) => {
        const y = RCH.t + k * (R_STRIP + 1);
        for (const [a, b] of runs) {
          svg += `<rect x="${X(a).toFixed(1)}" y="${y}" width="${Math.max(X(b) - X(a), 0.6).toFixed(1)}" height="${R_STRIP}" fill="${R_COLORS[kind]}" opacity="0.85"/>`;
        }
      });
      const step = hi - lo > 6 ? 2 : 1;
      for (let v = lo; v <= hi; v += step) {
        const y = YT(v).toFixed(1);
        svg += `<line class="grid" x1="${RCH.l}" x2="${W - RCH.r}" y1="${y}" y2="${y}"/><text x="${RCH.l - 4}" y="${+y + 4}" text-anchor="end">${v}°</text>`;
      }
      if (circ.length) {
        const cstep = chi - clo > 20 ? 10 : 5;
        for (let v = clo; v <= chi; v += cstep) svg += `<text x="${W - RCH.r + 4}" y="${(YC(v) + 4).toFixed(1)}">${v}°</text>`;
      }
      for (const t of ticks) {
        const x = X(t);
        if (x < RCH.l + 15 || x > W - RCH.r - 15) continue;
        // No vertical time lines here: they looked like the dashed setpoint line.
        svg += `<text x="${x.toFixed(1)}" y="${RH - 5}" text-anchor="middle">${hhmm(new Date(t))}</text>`;
      }
      const path = (pts, yf, gap) => linePath(pts, X, yf, RCH.l, W - RCH.r, gap);
      // Smoothed lines: ~300 samples over the window; rooms over at least 30 min, the circuit water lightly.
      const stepMs = Math.max(60000, (t1 - t0) / 300);
      const end = Math.min(t1, Date.now());
      const sm = (pts, win) => rSmooth(pts, t0, end, stepMs, Math.max(win, 2 * stepMs));
      const smGap = stepMs * 1.5;
      const off = (line) => this._off.has(line);
      // Smoothed lines once; the cursor puts a dot on each visible one (marks), with the raw value next to it.
      const smRoom = sm(room, 30 * 60000);
      const smRoom2 = room2.length ? sm(room2, 30 * 60000) : [];
      const smCirc = circ.length ? sm(circ, 6 * 60000) : [];
      const marks = [];
      if (circ.length && !off('circ')) svg += `<path d="${path(smCirc, YC, smGap)}" fill="none" stroke="${R_COLORS[`c${r.circuit}`]}" stroke-width="1" opacity="0.7"/>`;
      if (setPts.length && !off('set')) svg += `<path class="set" d="${path(setPts, YT, 0)}"/>`;
      also.forEach((pts, k) => {
        if (k === 0 && !r.temp2 && off('second')) return;
        const smA = sm(pts, 30 * 60000);
        if (k === 0 && !r.temp2) marks.push({ sm: smA, raw: pts, y: YT, col: R_ALSO[0] });
        svg += `<path d="${path(smA, YT, smGap)}" fill="none" stroke="${R_ALSO[k % R_ALSO.length]}" stroke-width="1.1" opacity="0.8"/>`;
      });
      if (room2.length && !off('second')) marks.push({ sm: smRoom2, raw: room2, y: YT, col: R_COLORS.temp2 });
      if (circ.length && !off('circ')) marks.push({ sm: smCirc, raw: circ, y: YC, col: R_COLORS[`c${r.circuit}`] });
      if (!off('temp')) marks.push({ sm: smRoom, raw: room, y: YT, col: R_COLORS.temp });
      if (room2.length && !off('second')) svg += `<path d="${path(smRoom2, YT, smGap)}" fill="none" stroke="${R_COLORS.temp2}" stroke-width="1.4"/>`;
      if (!off('temp')) svg += `<path d="${path(smRoom, YT, smGap)}" fill="none" stroke="${R_COLORS.temp}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
      svg += `<line class="cursor" id="cur${r.i}" x1="0" x2="0" y1="${top}" y2="${top + ph}" visibility="hidden"/>`;
      // The cursor's time on the time axis, over the tick labels.
      svg += `<g class="curtime" id="ct${r.i}" visibility="hidden"><rect y="${RH - 16}" width="${this._big ? 44 : 38}" height="15" rx="4"/><text y="${RH - 5}" text-anchor="middle"></text></g>`;
      svg += `<g class="mk" id="mk${r.i}"></g>`;
      const chart = this._el(`ch${r.i}`);
      chart.setAttribute('viewBox', `0 0 ${W} ${RH}`);
      chart.innerHTML = svg;

      this._view.rooms[r.i] = { comfortRuns, setPts, marks, top, ph };
      this._setHtml(this._el(`rs${r.i}`), this._statsHtml(r, room, setPts, t0, t1));
    }
    this._showPoint();
  }

  // Min / max in the window, and how long the room stayed more than R_BELOW under its setpoint.
  _statsHtml(r, room, setPts, t0, t1) {
    let lo = Infinity;
    let hi = -Infinity;
    for (const [t, v] of room) if (v != null && t >= t0) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    const first = valueAt(room, t0);
    if (first != null) { lo = Math.min(lo, first); hi = Math.max(hi, first); }
    if (!Number.isFinite(lo)) return '<span>Немає даних за цей період</span>';
    let html = `<span>Мін <b>${fmtNum(lo)}</b> · Макс <b>${fmtNum(hi)}</b> °C</span>`;
    if (setPts.length) {
      let below = 0;
      const end = Math.min(t1, Date.now());
      for (let t = t0; t < end; t += 60000) {
        const v = valueAt(room, t);
        const s = valueAt(setPts, t);
        if (v != null && s != null && v < s - R_BELOW) below += 60000;
      }
      html += `<span>Нижче заданої: <b>${below ? fmtMin(below) : 'ні'}</b></span>`;
    }
    return html;
  }

  _pick(e) {
    if (!this._geo) return;
    const svg = e.target.closest('svg.chart');
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const vx = ((e.clientX - rect.left) / rect.width) * this._geo.w;
    const f = Math.min(Math.max((vx - RCH.l) / this._geo.pw, 0), 1);
    this._selT = this._geo.t0 + f * (this._geo.t1 - this._geo.t0);
    this._showPoint();
  }

  // Values at the picked moment (or now) in each room's header; one cursor across all rooms.
  // Under the cursor: a dot on each visible line where it is drawn, and the raw value beside it.
  _marks(r, sel, x) {
    const g = this._el(`mk${r.i}`);
    const v = this._view && this._view.rooms[r.i];
    if (!g || !v) return;
    const html = sel == null || !v.marks ? '' : marksSvg(v.marks, sel, x, this._geo.w, v.top + v.ph + 4, this._big);
    if (g.innerHTML !== html) g.innerHTML = html;
  }

  _showPoint() {
    const src = this._src();
    if (!src || !this._geo || !this._view) return;
    const hist = src.hist;
    const c = this._config;
    const sel = src.stub ? null : this._selT;
    const t = sel != null ? sel : src.live ? Date.now() : src.t1 - 1;
    this._setText('ptime', sel != null ? hhmm(new Date(sel)) : src.live ? 'Зараз' : this._endTxt());
    const x = (RCH.l + ((t - this._geo.t0) / (this._geo.t1 - this._geo.t0)) * this._geo.pw).toFixed(1);
    const dhw = c.boiler_dhw && valueAt(hist[c.boiler_dhw], t) === 1;
    for (const r of this._rooms) {
      const cur = this._el(`cur${r.i}`);
      const ct = this._el(`ct${r.i}`);
      if (cur && ct) {
        if (sel == null) {
          cur.setAttribute('visibility', 'hidden');
          ct.setAttribute('visibility', 'hidden');
        } else {
          cur.setAttribute('x1', x);
          cur.setAttribute('x2', x);
          cur.setAttribute('visibility', 'visible');
          const hw = this._big ? 22 : 19;
          const cx = Math.min(Math.max(+x, RCH.l + hw), this._geo.w - RCH.r - hw);
          ct.querySelector('rect').setAttribute('x', (cx - hw).toFixed(1));
          const txt = ct.querySelector('text');
          txt.setAttribute('x', cx.toFixed(1));
          txt.textContent = hhmm(new Date(sel));
          ct.setAttribute('visibility', 'visible');
        }
      }
      this._marks(r, sel, +x);
      this._setText(`tt${r.i}`, fmtNum(valueAt(hist[r.temp], t)) + '°');
      const v = this._view.rooms[r.i] || { comfortRuns: [], setPts: [] };
      const cap = (x) => String(x).charAt(0).toUpperCase() + String(x).slice(1);
      // A tap on a cell hides or shows its line (as on the graph card).
      const offc = (line) => (this._off.has(line) ? ' off' : '');
      const cell = (col, label, val, line) =>
        `<div class="cell${offc(line)}" data-line="${line}"><span class="cl">${col ? `<i style="background:${col}"></i>` : ''}${esc(cap(label))}</span><b>${esc(val)}</b></div>`;
      // Cells left to right: room, setpoint, circuit, second sensor (or another room); missing ones are skipped.
      const cells = [cell(R_COLORS.temp, r.label || 'у кімнаті', fmtUnit(valueAt(hist[r.temp], t), '°C'), 'temp')];
      if (r.comfort != null) {
        const comfort = this._inRuns(v.comfortRuns, t);
        // Both labels sit in the same grid spot and the longer one is invisible, so the cell keeps one width.
        cells.push(`<div class="cell${offc('set')}" data-line="set"><span class="cl swap"><span${comfort ? ' class="ghost"' : ''}>Задано: еко</span><span${comfort ? '' : ' class="ghost"'}>Задано: комф.</span></span><b>${fmtNum(comfort ? r.comfort : r.eco)} °C</b></div>`);
      }
      const cKey = r.circuit ? c[`circuit${r.circuit}_temp`] : null;
      if (cKey) cells.push(cell(R_COLORS[`c${r.circuit}`], `контур ${r.circuit}`, fmtUnit(valueAt(hist[cKey], t), '°C'), 'circ'));
      if (r.temp2) cells.push(cell(R_COLORS.temp2, r.label2 || 'датчик 2', fmtUnit(valueAt(hist[r.temp2], t), '°C'), 'second'));
      else if (r.also.length) cells.push(cell(R_ALSO[0], r.also[0].name || r.also[0].entity, fmtUnit(valueAt(hist[r.also[0].entity], t), '°C'), 'second'));
      const html = cells.join('');
      this._setHtml(this._el(`rh${r.i}`), html);
      // Second line: what else is going on. Fixed height, never wraps.
      let sub = '';
      const notes = [];
      if (dhw) notes.push('Котел гріє бак');
      const pKey = r.circuit ? c[`circuit${r.circuit}_pump`] : null;
      if (pKey && valueAt(hist[pKey], t) === 0) notes.push('Насос стоїть');
      if (r.heater && valueAt(hist[r.heater], t) === 1) notes.push(`${cap(r.heater_name || 'дод. обігрів')} працює`);
      // `battery`: one entity or a list in the order of the sensors (temp, then temp2).
      const bats = [].concat(r.battery || []);
      bats.forEach((id, k) => {
        const bat = typeof id === 'string' && this._hass.states[id] ? parseNum(this._hass.states[id].state) : null;
        if (bat == null || bat >= R_LOW_BATTERY) return;
        const who = bats.length > 1 ? ` (${esc(k === 0 ? r.label || 'у кімнаті' : r.label2 || 'датчик 2')})` : '';
        notes.push(`<span class="warn">Батарея ${Math.round(bat)} %${who}</span>`);
      });
      if (notes.length) sub += `<span>${notes.map((n) => (n.startsWith('<span') ? n : esc(n))).join(' · ')}</span>`;
      this._setHtml(this._el(`rsub${r.i}`), sub);
    }
  }
}

if (!customElements.get(CARD_TAG)) {
  customElements.define(CARD_TAG, TechEuI3Card);
}

if (!customElements.get(GRAPH_TAG)) {
  customElements.define(GRAPH_TAG, TechEuI3GraphCard);
}

if (!customElements.get(ROOMS_TAG)) {
  customElements.define(ROOMS_TAG, TechEuI3RoomsCard);
}

window.customCards = window.customCards || [];
window.customCards.push({
  type: CARD_TAG,
  name: 'TECH EU-i-3 Card',
  description: 'Read-only: TECH EU-i-3 Plus underfloor heating — supply, outside, two circuits with valves, DHW tank, pumps.',
});

window.customCards.push({
  type: GRAPH_TAG,
  name: 'TECH EU-i-3 Graph Card',
  description: 'Read-only: graph of the last hours — supply, circuits, valves.',
});

window.customCards.push({
  type: ROOMS_TAG,
  name: 'TECH EU-i-3 Rooms Card',
  description: 'Read-only: room temperatures against the comfort/eco schedule from the YAML, with circuit water, pump stops and DHW.',
});

console.info(`%c ${CARD_TAG} ${CARD_VERSION} `, 'background:#ff7043;color:#fff;border-radius:3px');
