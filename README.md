# Drift Exhibition System (v1)

Local-first desktop app for interactive exhibition image navigation.

## Stack

- Electron + React + TypeScript + Vite
- Zustand for runtime/app state
- Zod for JSON schema validation
- Kinect v2 body tracking via DriftKinectBridge WebSocket (`ws://127.0.0.1:8765/`)
- Local JSON files + local image assets folder

## Features

- Admin mode: manage axes, themes, images, transition presets
- **AI Review queue**: filter and triage images by moderation flags, failed AI runs, or missing axis scores
- **Optional AI**: OpenAI-compatible vision models for axis scoring and moderation (runs in the Electron main process; no cloud backend in this repo)
- **Moderation metadata**: separate from artistic axes; human review fields and sources (`manual`, `ai_initial`, `ai_plus_manual`)
- Live Monitor: normalized input, Kinect connection status, active selection, live map (with optional moderation preview filters)
- Presentation mode: fullscreen-capable image view with transition timing
- Input modes: `debug_mouse` (admin/dev), `kinect_websocket` (exhibition)
- Selection engine: nearest enabled image + hysteresis + snap bias, with optional **exhibition safety** filtering
- Starter data auto-generated on first launch
- Atomic write strategy for JSON persistence

## Run

```bash
npm install
npm run dev
```

## Build

```bash
npm run build
npm run dist
```

## Data Storage

Created on first run under Electron `userData`:

- `data/axes.json`
- `data/themes.json`
- `data/images.json`
- `data/transitions.json`
- `data/config.json`
- `images/`

## Schema + Type Definitions

Core Zod schemas and TypeScript types live in `src/shared/schemas.ts`. AI JSON response validation lives in `src/shared/ai/outputs.ts`. Moderation filtering helpers are in `src/shared/moderationFilter.ts`.

## AI scoring (artistic axes)

1. Configure **Settings → AI analysis**: enable AI, base URL (e.g. `https://api.openai.com/v1`), API key (stored locally in `config.json`), axis model, moderation model, batch size, and timeout.
2. On **Images**, pick axes and run **Re-run AI scoring**. The model returns strict JSON (`axisScores`, optional `confidence` and `notes` per axis). Values are clamped to `0..1` and validated with Zod.
3. **Accept AI scores** writes numbers into `axisScores` and records `axisScoreSources` with `source: ai_initial`, plus `aiAnalysis.axisScoring` metadata.
4. Manual sliders always work. When you move a slider, the axis source moves to `manual` or `ai_plus_manual` depending on prior AI involvement.
5. If AI is disabled or the key is missing, controls show a clear message and the app otherwise behaves as before.

## Moderation (safety / parental control)

Moderation is stored on each image under `moderation`, separate from `axisScores`:

- `ageRating`: `unreviewed` | `kids_safe` | `teen` | `adult_only`
- Booleans: `safeForKids`, `containsNudity`, `containsPartialNudity`, `containsSexualContent`, `containsGraphicViolence`, `containsDisturbingContent`, `reviewRequired`
- `confidence` (optional), `source`, `reviewedByHuman`, `reviewedAt`, `reviewNotes`

**Workflow:** run **Run moderation** (AI) or edit fields manually → **Accept AI moderation** or adjust → **Mark human reviewed** when you are satisfied.

**Defaults on load:** older `images.json` files without moderation get a full default object (`reviewRequired: false`, `ageRating: unreviewed`, etc.). Stricter behaviour (for example treating “unknown” as risky) is applied only in **filtering logic**, not by auto-flagging every legacy row on import.

## Human review

AI never silently becomes “final truth”. Accept buttons make the curator explicitly commit results. Nudity and `adult_only` are highlighted in the Images editor and review queue.

## Exhibition safety filtering

`config.exhibitionFilterMode` controls which images the **selection engine** may choose:

- `unrestricted`: all enabled images that have valid axis scores for the active theme remain eligible.
- `public_safe`: drops `adult_only`, `reviewRequired`, and `ageRating: unreviewed`.
- `kids_safe`: drops `teen`, `adult_only`, `reviewRequired`, `unreviewed`, and any nudity flags (`containsNudity` or `containsPartialNudity`).

## Admin preview filters (Live Monitor)

`config.adminPreviewModerationFilter` further hides dots on the Live Monitor map (debug/preview only). The engine still uses the exhibition filter above; this is an extra visualization filter for curators.

## Image selection rule for missing axis scores

If an image does not contain one or both active theme axis scores, it is skipped for that theme (unchanged).

## Kinect v2 WebSocket input

Exhibition input comes from **DriftKinectBridge** (Kinect v2 on Windows), which streams body position to Drift over WebSocket.

1. Start `DriftKinectBridge` and click **Start** in its UI.
2. In Drift, set input mode to **Kinect v2 WebSocket** (Live Monitor).
3. Connect to `ws://127.0.0.1:8765/` (or the URL shown in the bridge).

Message contract and startup sequence: see `DRIFT_INTEGRATION_CONTEXT.md`.

Tracked frames include normalized `x` and `y` in `[0..1]`. When `tracked` is `false`, Drift holds the last stable pose.

## AI implementation notes

- IPC: `ai:scoreAxes`, `ai:moderate`, `ai:dryRun` (dry run calls `GET {baseUrl}/models` with your bearer token; some compatible servers may not expose this route).
- Images are read from the configured assets directory, base64-encoded, and sent as `image_url` data URLs. Very large files are rejected with a clear error (20MB cap in main).
- HEIC/HEIF is not supported for AI analysis until converted to JPEG/PNG/WebP.

## v1 Scope Boundaries

- No hosted cloud backend in this repository (the app may call third-party APIs you configure).
- No authentication layer
- No built-in Kinect driver (uses external DriftKinectBridge)
- No sound engine
