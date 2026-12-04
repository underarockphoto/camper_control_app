# Camper Control

iPad dashboard for the Vevor diesel heater (AirHeater CC) and the EcoFlow
Delta 2 Max. Vite + React + TypeScript, installable PWA, works offline once
loaded.

## Run it

```bash
npm install
npm run dev          # http://localhost:5173  (add ?demo for simulated devices)
npm run build        # outputs dist/
```

Deploy: upload the **contents of `dist/`** to your site (S3 + CloudFront works).
It must be served over **https** — Bluetooth and the service worker require it.
If it lives in a sub-folder, build with `BASE=/camper/ npm run build`.

On the iPad open the URL **in Bluefy** (Safari has no Web Bluetooth). Keep the
iPad plugged in with Auto-Lock set to Never so logging and the alarm keep running.

`?demo` or Settings → Devices → Demo mode runs simulated devices (nothing is logged).

## How data flows

```
 Bluetooth / Hub / Demo        standard types              UI
┌──────────────────────┐   ┌───────────────────┐   ┌───────────────┐
│ adapters/*           │──▶│ core/devices.ts   │──▶│ core/store.ts │──▶ cards, plots
│  HeaterBleAdapter    │   │  merges state,    │   └───────────────┘
│  EcoFlowBleAdapter   │◀──│  samples, logs,   │◀── devices.heater(cmd) / devices.eco(cmd)
│  Mock*, Bridge       │   │  records commands │──▶ core/logger.ts (IndexedDB → CSV / upload)
└──────────────────────┘   └───────────────────┘
```

The UI never sees raw bytes. Everything goes through the types in
**`src/core/types.ts`**:

- `HeaterState` / `HeaterCommand`
- `EcoState` / `EcoCommand`
- `DeviceAdapter<State, Command>` — the contract every transport implements:
  `connect()`, `disconnect()`, `send(cmd)`, `onState(cb)`, `onStatus(cb)`, optional `seed()`.

Adapters emit **partial** state; the app merges it. So an adapter can report
only what it knows (e.g. the heater can't measure inside temperature).

### Adding / finishing a device protocol

1. Implement `DeviceAdapter` (extend `adapters/base.ts`).
2. Translate notifications → `emitState({...})`, commands → bytes in `send()`.
3. Register it in `makeAdapters()` in `core/devices.ts`.

Status of each:

| Adapter | State |
|---|---|
| `heater/HeaterBleAdapter` + `abba.ts` | Built from the community-decoded HeaterCC protocol. **Untested on your heater** — check Settings → Connection log on first connect. |
| `ecoflow/EcoFlowBleAdapter` | **Probe only.** Connects, logs every service/characteristic and notification to the connection log. Fill in parsing once we know which protocol the Delta 2 Max speaks. |
| `mock/*` | Simulated heater (thermal model) and EcoFlow (solar by time of day). |
| `bridge/BridgeAdapter` | WebSocket client for a future hub. |

### Hub / bridge wire format

Set Settings → Devices → Hub address (`ws://…`) and both devices come from the
hub instead of Bluetooth. JSON messages, one per WebSocket frame:

```jsonc
// hub → app
{ "type": "state",  "device": "heater",  "ts": 1733150000000, "data": { "status": "heating", "shellTemp": 342 } }
{ "type": "status", "device": "ecoflow", "status": "connected" }
// app → hub
{ "type": "command", "device": "heater", "command": { "type": "setTarget", "temp": 68 } }
```

## Logging

- Every `sampleSec` (10/30/60 s) one row per connected device goes to IndexedDB.
- Every command is logged with a `reason` (`"user"` today; automations later),
  so analysis can tie heater behaviour to what was sent.
- **Export CSV** (cards' plot view or Settings) shares a CSV via the iPad share sheet.
- **Upload**: set an https endpoint in Settings. The app POSTs
  `{ "source": "camper-control", "rows": [...] }` once a minute when online,
  remembering what it already sent. Rows have `kind` = `heater` | `eco` | `command`.
  Your endpoint must allow CORS from the app's origin (same site = no issue).

## Calculations (first pass — `core/derive.ts`)

- **EcoFlow time remaining / cutoff time**: usable Wh above the cutoff ÷ net watts.
  Charging uses Wh to 100 %. Capacity is in Settings (2048 Wh default).
- **Pass-through**: ≥ 99 % with AC input and not draining.
- **Heater time to temperature**: linear fit of the last 10 min of room temperature
  (inside sensor if present, else the heater's ambient sensor) → minutes to target.
  Refine with logged data.

## Auto start-up / shut-down (`src/core/sequence.ts`)

- **Shut down:** heater off → wait until it reports off/standby for 20 s (cool-down
  finished) → AC off → 12 V off → USB off. The heater runs from the EcoFlow's AC
  output, so AC is never cut while it is still cooling down (gives up after 25 min
  and leaves AC on). If the heater can't be reached, it waits for AC draw to stay
  under 12 W for 60 s instead.
- **Start up:** USB on → 12 V on → AC on → connect heater (retries while it powers
  up) → heater on.
- Triggers: the Start up / Shut down buttons, scheduled times, and low battery
  (Settings → Auto start-up & shut-down). Low-battery shut-down is kept at least
  3 % above the EcoFlow auto-cutoff.
- Bluetooth is connected automatically if needed and never disconnected.
- Both cards show their own steps; manual controls are locked while it runs.
- Every command is logged with a reason like `shutdown (schedule)`.

## Known limits

- A web page can't run in the background: logging, alarm and control only happen
  while the page is open and the iPad is awake.
- iOS blocks sound until the first tap after loading; the app unlocks audio on that tap.
- The heater's own temperature sensor is inside the camper, so thermostat mode
  and "time to temp" use the actual camper temperature.
- Time inputs follow the iPad's 12/24-hour setting.
