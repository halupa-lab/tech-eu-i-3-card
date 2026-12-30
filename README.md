# TECH EU-i-3 Card

Three Home Assistant cards in one file:

- **TECH EU-i-3 Card** (`custom:tech-eu-i-3-card`): what the controller does now.
- **TECH EU-i-3 Graph Card** (`custom:tech-eu-i-3-graph-card`): the graph of the last hours.
- **TECH EU-i-3 Rooms Card** (`custom:tech-eu-i-3-rooms-card`): room temperatures against the comfort/eco schedule of each room's thermostat.

A Home Assistant card for the TECH EU-i-3 Plus underfloor heating controller, read through the [tech-controllers](https://github.com/mariusz-ostoja-swierczynski/tech-controllers) integration (eModul cloud). Every entity comes from the card YAML.

One JavaScript file, no build step, no dependencies. **Read-only:** the card never calls services and never shows controls. Clicking an item opens the standard Home Assistant dialog of its entity (history), nothing else.

## What the card shows

- Supply temperature from the boiler (CH sensor), the controller's operating mode, and the outside temperature.
- Two circuits side by side (stacked when the card is narrow): temperature after the valve, setpoint, valve opening % as a bar. At 100 % the bar turns amber. Next to the circuit name: its pump, green «працює» or grey «стоїть», from the `valvePump` attribute the integration puts on the valve sensor (or from `circuitN_pump` if set). When the supply itself is lower than a circuit's setpoint, the block says by how much: the valve cannot make up for it.
- The DHW tank in its own block under the circuits, when any of its keys is set: current temperature (`dhw_temp`), set temperature (`dhw_setpoint`), and one line per pump, «працює» or «стоїть»: the pump that heats the tank (`dhw_pump`) and the hot water recirculation pump (`dhw_circulation`). Both are binary sensors, `on` = running; a pump that is not set or unavailable is not shown. `dhw_name` defaults to «Бак ГВП».
- Other pumps (as many as you list, with your names) and the heating demand contact: «увімк.» / «вимк.» as eModul reports them (`on` / `off`).
- «Немає даних від TECH (eModul)» when the supply sensor is unavailable (the integration could not reach the cloud); the values below are faded.
- `unavailable` / `unknown` / missing values are shown as «—», never as 0. Return temperature sensors are not used (the EU-i-3 Plus reports −203 °C without a return sensor).
- Light and dark theme follow the Home Assistant theme.

The integration polls eModul every 60 seconds, so values can be up to about a minute old.

## What the graph card shows

- Supply, the temperature of both circuits (°C, left axis) and the opening of both valves (%, right axis) for the last 1 / 3 / 6 / 12 / 24 hours. Optional `boiler_flow` adds the boiler's own flow temperature as a dashed line. Optional `boiler_dhw` (a binary sensor, `on` while the boiler heats the DHW tank) breaks that line while the boiler heats the tank, because its flow sensor then reads the water going to the tank, and marks those times with a blue strip along the top (its key above the graph hides or shows it, like a line) and a «Котел гріє бак ГВП» total. Optional `circuit1_pump` / `circuit2_pump` (binary sensors, `on` = pump running, e.g. from tech-eu-i-3-packages) add a grey strip per circuit where its pump stands, under the blue one; each has its own key that hides or shows it.
- Supply and circuit lines are drawn lightly smoothed (about 6–10 minutes); the values under the cursor and the totals use the raw data.
- ‹ › step back and forward in time (with 24 h by calendar days); tap the date to return to the live view. How far back depends on the recorder (`purge_keep_days`, 10 days by default).
- Move the mouse or a finger over the graph to see the values at that moment; tap a name to hide or show its line. Gaps mean no data (eModul did not answer).
- The ⛶ button next to the time opens the graph large, over the dashboard (the rooms card has it too). It keeps the period and hidden lines, uses larger text, and closes with ✕, Esc or a click outside.
- The integration polls eModul every 60 seconds and HA stores a value only when it changes, so the graph is about one minute fine at best.

Same keys as the main card, so the YAML can be copied; only the keys of the lines are used. Example: [examples/tech-eu-i-3-plus-graph.yaml](examples/tech-eu-i-3-plus-graph.yaml).

## What the rooms card shows

For rooms whose thermostats are not in Home Assistant (for example DEVIreg Touch): you type each room's comfort and eco temperatures and its weekly comfort periods into the card YAML, and the card draws one chart for the room picked with the buttons above it (each button shows that room's temperature at the cursor; the last picked room is remembered in the browser):

- the room temperature from any sensor (green), optionally a second sensor in the same room (`temp2`) and other rooms for comparison (`also`, thin lines);
- the planned setpoint as a dashed line and the comfort periods as a light orange background; the rest of the time is eco;
- the water temperature of the room's circuit after the valve (`circuit: 1` or `2`, right axis);
- strips along the top: the boiler heats the DHW tank (`boiler_dhw`, blue), the circuit pump stands (`circuit1_pump` / `circuit2_pump`, grey), an extra heater is on (`heater`, orange: a switch, a climate, or a power sensor above 5 W);
- under each chart: min and max in the period, and how long the room was more than 0.5 °C below the planned setpoint.

The schedule is what you typed, not what the thermostat really did: if you change it on the thermostat, change it in the YAML too. A room without its own thermostat can take another room's schedule with `schedule_from: <room name>`. A room without `comfort` / `eco` / `schedule` is drawn without a setpoint. `battery` (optional: one entity, or a list in the order of the sensors, `temp` then `temp2`) shows a warning above the chart below 20 %.

Schedule keys: `mon` … `sun`, or a range like `mon-fri` or `sat-sun`; each value is a list of `"HH:MM-HH:MM"` comfort periods (a period may cross midnight, like `"22:00-06:00"`). Time navigation, ranges and the cursor work as in the graph card; the cursor's time is shown on the time axis and stays when you switch rooms. Example: [examples/tech-eu-i-3-plus-rooms.yaml](examples/tech-eu-i-3-plus-rooms.yaml).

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
    name: Насос
dhw_temp: sensor.xxx           # optional: DHW tank temperature
dhw_setpoint: sensor.xxx       # optional: DHW set temperature
dhw_pump: binary_sensor.xxx    # optional: DHW pump, on = running
dhw_circulation: binary_sensor.xxx  # optional: hot water recirculation pump, on = running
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
