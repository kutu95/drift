Drift Exhibition System — portable deployment
==============================================

Layout (layered install)
------------------------
Drift-portable/
  runtime/electron/     Electron (~340 MB) — install once, rarely changes
  app/                  Your app (~15–25 MB) — replace on updates
    dist/
    dist-electron/
    node_modules/       zod only (main-process validation)
  kinect-bridge/        DriftKinectBridge.exe + DLLs (no OneDrive path)
  start-drift.bat           Admin / setup (default)
  start-drift-exhibition.bat   Fullscreen exhibition only
  start-kinect-bridge.bat
  README-DEPLOY.txt

Python and Node.js are NOT required on the exhibition PC to run Drift.
Node.js is only needed on the build PC to run assemble-portable.ps1.

First-time install on exhibition PC
-----------------------------------
1. Copy the entire Drift-portable folder (USB / network), including kinect-bridge\.
2. Copy exhibition data (see below) if you prepared it on the build PC.
3. Install Kinect for Windows SDK 2.0 once (see Kinect section).
4. Double-click start-kinect-bridge.bat, click Start in the bridge window.
5. Double-click start-drift.bat (admin menu) — NOT start-drift-exhibition.bat until ready.

IMPORTANT — do not open index.html in a browser
------------------------------------------------
Do NOT open app\dist\index.html in Chrome or Edge.
That file is only a shell; the UI loads via Electron.
Opening it in a browser will look blank with console errors.

Admin vs exhibition mode
------------------------
- start-drift.bat — always opens the admin menu (Images, Presentations, Settings, etc.).
- start-drift-exhibition.bat — opens fullscreen exhibition only (for show time).
- Exhibition mode is NOT saved across restarts. Closing the app returns to admin next time.
- If stuck in exhibition: press Esc, or Ctrl+Shift+A for admin.

App updates (minimal copy)
--------------------------
On the build PC after changing Drift:

  cd C:\Data\Drift
  powershell -ExecutionPolicy Bypass -File scripts\update-portable-app.ps1

That updates:
  C:\Data\Drift-portable
and, when drive X: is available:
  X:\Drift-portable

Copy only the app\ folder to the exhibition PC (overwrite), or take the whole
X:\Drift-portable folder on USB. Do NOT replace runtime\ unless Electron was upgraded.

Full reinstall (Electron version changed)
-----------------------------------------
  powershell -ExecutionPolicy Bypass -File scripts\assemble-portable.ps1

Copy the whole Drift-portable folder again.

Exhibition data (required for your images)
-----------------------------------------
Copy the entire data folder from the build PC:

  %APPDATA%\drift-exhibition-system\data\

To the exhibition PC:

  C:\Users\<username>\AppData\Roaming\drift-exhibition-system\data\

This includes:
  data\app.json
  data\axes.json
  data\transitions.json
  data\presentations\<id>\presentation.json
  data\presentations\<id>\images.json
  data\presentations\<id>\assets\   (image files)

If image paths from the build PC do not exist on the exhibition PC, Drift falls back
to each presentation's local assets\ folder automatically.

Build PC vs presentation PC
-----------------------------
Build PC (this machine):
  - Visual Studio — build Drift and DriftKinectBridge here
  - Node.js — for npm run build / assemble-portable.ps1

Presentation PC:
  - No Visual Studio or Node.js required
  - Copy Drift-portable folder and install Kinect SDK 2.0 once
  - Run start-kinect-bridge.bat and start-drift.bat

Kinect v2 (exhibition input)
----------------------------
On the build PC, after changing or rebuilding DriftKinectBridge:

  cd C:\Data\Drift
  powershell -ExecutionPolicy Bypass -File scripts\copy-kinect-bridge.ps1

That stages kinect-bridge\ into Drift-portable. Copy the whole Drift-portable
folder to the presentation PC (overwrite kinect-bridge\ and start-kinect-bridge.bat).

Exhibition PC:
1. Double-click start-kinect-bridge.bat — bridge auto-starts Kinect + WebSocket.
2. Double-click start-drift.bat for setup, or start-drift-exhibition.bat for the show.
3. In Drift Live Monitor: Kinect v2 WebSocket → Connect to ws://127.0.0.1:8765/

See DRIFT_INTEGRATION_CONTEXT.md for the WebSocket message format.
