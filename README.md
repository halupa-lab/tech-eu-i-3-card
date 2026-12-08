# TECH EU-i-3 Card

Two Home Assistant cards in one file:

- **TECH EU-i-3 Card** (`custom:tech-eu-i-3-card`): what the controller does now.
- **TECH EU-i-3 Graph Card** (`custom:tech-eu-i-3-graph-card`): the graph of the last hours, and how long each valve stood fully open.

A Home Assistant card for the TECH EU-i-3 Plus underfloor heating controller, read through the [tech-controllers](https://github.com/mariusz-ostoja-swierczynski/tech-controllers) integration (eModul cloud). Every entity comes from the card YAML.

One JavaScript file, no build step, no dependencies. **Read-only:** the card never calls services and never shows controls. Clicking an item opens the standard Home Assistant dialog of its entity (history), nothing else.

## What the card shows

- Supply temperature from the boiler (CH sensor), the controller's operating mode, and the outside temperature.
- Two circuits side by side (stacked when the card is narrow): temperature after the valve, setpoint, valve opening % as a bar. At 100 % the bar turns amber. Next to the circuit name: its pump, green «працює» or grey «стоїть», from the `valvePump` attribute the integration puts on the valve sensor (or from `circuitN_pump` if set). When the supply itself is lower than a circuit's setpoint, the block says by how much: the valve cannot make up for it.
- Other pumps (as many as you list, with your names) and the heating demand contact: «увімк.» / «вимк.» as eModul reports them (`on` / `off`).
- «Немає даних від TECH (eModul)» when the supply sensor is unavailable (the integration could not reach the cloud); the values below are faded.
- `unavailable` / `unknown` / missing values are shown as «—», never as 0. Return temperature sensors are not used (the EU-i-3 Plus reports −203 °C without a return sensor).
- Light and dark theme follow the Home Assistant theme.

The integration polls eModul every 60 seconds, so values can be up to about a minute old.

## What the graph card shows

- Supply, the temperature of both circuits (°C, left axis) and the opening of both valves (%, right axis) for the last 1 / 3 / 6 / 12 / 24 hours. Optional `boiler_flow` adds the boiler's own flow temperature as a dashed line. Optional `boiler_dhw` (a binary sensor, `on` while the boiler heats the DHW tank) breaks that line while the boiler heats the tank, because its flow sensor then reads the water going to the tank, and marks those times with a blue strip along the top and a «Котел гріє бак ГВП» total.
- An amber background where a valve is fully open (≥ 99.5 %): the supply is too cold for that circuit. Under the graph: «Клапан N на 100 %» with the total time in the period shown.
- ‹ › step back and forward in time (with 24 h by calendar days); tap the date to return to the live view. How far back depends on the recorder (`purge_keep_days`, 10 days by default).
- Move the mouse or a finger over the graph to see the values at that moment; tap a name to hide or show its line. Gaps mean no data (eModul did not answer).
- The integration polls eModul every 60 seconds and HA stores a value only when it changes, so the graph is about one minute fine at best.

Same keys as the main card, so the YAML can be copied; only the keys of the lines are used. Example: [examples/tech-eu-i-3-plus-graph.yaml](examples/tech-eu-i-3-plus-graph.yaml).

## Install (HACS)

1. HACS → ⋮ → Custom repositories → paste this repository URL, category **Dashboard** → Add.
2. Open **TECH EU-i-3 Card** in HACS → Download.
3. Reload the browser page.

## Card YAML

```yaml
type: custom:tech-eu-i-3-card
supply_temp: sensor.xxx        # CH sensor Temperature (required)
outside_temp: sensor.xxx       # External temperature Temperature
mode: sensor.xxx               # Operating mode
circuit1_name: Контур 1
circuit1_temp: sensor.xxx      # Built-in valve 1 Temperature
circuit1_setpoint: sensor.xxx  # Built-in valve 1 Set temp.
circuit1_valve: sensor.xxx     # Built-in valve 1 (%)
circuit2_name: Контур 2
circuit2_temp: sensor.xxx
circuit2_setpoint: sensor.xxx
circuit2_valve: sensor.xxx
# circuit1_pump / circuit2_pump: optional binary sensors; without them the pump comes from the valve sensor
pumps:                         # optional: other pumps, one chip each
  - entity: binary_sensor.xxx
    name: Насос ГВП
heating_demand: binary_sensor.xxx  # Need for heating
```

Full example with real entity IDs: [examples/tech-eu-i-3-plus.yaml](examples/tech-eu-i-3-plus.yaml). Only `supply_temp` is required. A circuit with none of its keys is left out. `title` defaults to «Опалення».

### Finding the entity IDs

Developer Tools → Template; this prints the YAML above with your entity IDs, matched by the names the integration gives:

```jinja
{%- set keys = [
  ('supply_temp', 'CH sensor Temperature'),
  ('outside_temp', 'External temperature Temperature'),
  ('mode', 'Operating mode'),
  ('circuit1_temp', 'Built-in valve 1 Temperature'),
  ('circuit1_setpoint', 'Built-in valve 1 Set temp.'),
  ('circuit1_valve', 'Built-in valve 1'),
  ('circuit2_temp', 'Built-in valve 2 Temperature'),
  ('circuit2_setpoint', 'Built-in valve 2 Set temp.'),
  ('circuit2_valve', 'Built-in valve 2'),
  ('heating_demand', 'Need for heating'),
] %}
{%- set ents = expand(integration_entities('tech'))
     | selectattr('domain', 'in', ['sensor', 'binary_sensor']) | list %}
type: custom:tech-eu-i-3-card
{%- for key, name in keys %}
{%- set ns = namespace(id='NOT FOUND') %}
{%- for s in ents if s.name.endswith(name) %}{% set ns.id = s.entity_id %}{% endfor %}
{{ key }}: {{ ns.id }}
{%- endfor %}
# binary sensors (pumps and contacts), pick the pumps for `pumps:`
{%- for s in ents if s.domain == 'binary_sensor' %}
# {{ s.entity_id }} = {{ s.state }} ({{ s.name }})
{%- endfor %}
```
