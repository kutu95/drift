# Drift Kinect Integration Context

## Purpose

This app (`DriftKinectBridge`) runs on Windows with Kinect v2 and streams body tracking data to Drift over localhost WebSocket.

## Runtime Endpoint

- WebSocket URL: `ws://127.0.0.1:8765/`
- Transport: plain WS (no TLS)
- Message direction: bridge -> Drift (broadcast)
- Target rate: about 25 fps (throttled by UI host)

If the WS port is changed in the bridge UI, Drift must connect to that new port.

## JSON Message Contract

Tracked frame example:

```json
{
  "source": "kinect_v2",
  "tracked": true,
  "x": 0.42,
  "y": 0.73,
  "raw": {
    "joint": "SpineMid",
    "cameraX": -0.18,
    "cameraY": 0.92,
    "cameraZ": 2.35
  },
  "timestamp": "2026-04-29T02:34:56.789Z"
}
```

Not tracked example:

```json
{
  "source": "kinect_v2",
  "tracked": false,
  "timestamp": "2026-04-29T02:34:56.789Z"
}
```

## Field Semantics

- `tracked`:
  - `true`: body lock is active; `x` and `y` are usable.
  - `false`: no reliable body lock; Drift should hold last pose or switch to idle.
- `x`:
  - normalized horizontal value in `[0..1]`
  - mapped from Kinect camera-space X using calibration min/max and optional invert.
- `y`:
  - normalized depth value in `[0..1]`
  - mapped from Kinect camera-space Z using calibration min/max and optional invert.
- `raw`:
  - debugging metadata from selected joint (`SpineMid` preferred, fallback `SpineBase`).
- `timestamp`:
  - UTC ISO-8601 (`o` format) generated per message.

## Startup Sequence

1. Start `DriftKinectBridge` on the Surface.
2. Click **Start** in bridge UI.
3. Confirm status shows:
   - `Kinect: Kinect sensor opened.`
   - `WebSocket: Running on ws://127.0.0.1:8765`
4. Start Drift app and connect WebSocket client to `ws://127.0.0.1:8765/`.

## Drift-side Consumption Rules

- Parse incoming JSON.
- If `tracked === true`, use `x` and `y` as live body control inputs.
- If `tracked === false`, do not jump to zero; keep last stable pose or run idle behavior.
- Ignore unknown fields for forward compatibility.

## Quick Connectivity Test (Windows)

Use browser devtools console (or any WS client):

```js
const ws = new WebSocket("ws://127.0.0.1:8765/");
ws.onopen = () => console.log("connected");
ws.onmessage = (e) => console.log("kinect", e.data);
ws.onclose = () => console.log("closed");
ws.onerror = (e) => console.error("ws error", e);
```

## Notes for Cross-Platform Drift Migration

- Copying source folder from Mac to Windows is fine.
- Reinstall dependencies on Windows (`npm install` / `pnpm install` / `yarn install`).
- Recreate `.env` on Windows.
- If Drift has native modules, rebuild them on Windows.

## Future ideas (deferred)

**Live Monitor skeleton overlay** — Kinect v2 already tracks ~25 body joints per person; `DriftKinectBridge` reads full body frames but only streams normalized `x`/`y` from one joint (`SpineMid`) for exhibition control. Live Monitor today shows a single green dot on the map.

A later enhancement could:

1. Extend the WebSocket payload with an optional `skeleton` block (joint positions + tracking state) while keeping `x`/`y` unchanged for image selection.
2. Draw a stick figure in Live Monitor (SVG), e.g. top-down X/Z on the existing map and/or a separate front-view panel.
3. Keep skeleton data monitor-only — do not feed it into the selection engine unless explicitly desired.

Rough effort: ~1 day for a basic version, ~2–3 days polished. Not started; revisit when exhibition input is stable.
