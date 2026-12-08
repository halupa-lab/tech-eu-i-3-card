/**
 * tech-eu-i-3-card — what the TECH EU-i-3 Plus underfloor heating controller is doing now.
 *
 * Vanilla Web Component: no build step, no dependencies, read-only (no controls, no service calls).
 * Made for the tech-controllers integration (eModul cloud), but every entity comes from the card YAML.
 */
const CARD_VERSION = '0.2.0';
const CARD_TAG = 'tech-eu-i-3-card';

const NA = '—';
const CIRCUITS = [1, 2];

const fmtNum = (v, digits = 1) => (v == null ? NA : v.toFixed(digits));
const fmtUnit = (v, unit, digits) => (v == null ? NA : `${fmtNum(v, digits)} ${unit}`);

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

if (!customElements.get(CARD_TAG)) {
  customElements.define(CARD_TAG, TechEuI3Card);
}

window.customCards = window.customCards || [];
window.customCards.push({
  type: CARD_TAG,
  name: 'TECH EU-i-3 Card',
  description: 'Read-only: TECH EU-i-3 Plus underfloor heating — supply, outside, two circuits with valves, pumps.',
});

console.info(`%c ${CARD_TAG} ${CARD_VERSION} `, 'background:#ff7043;color:#fff;border-radius:3px');
