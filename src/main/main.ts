import { app, BrowserWindow, dialog, globalShortcut, ipcMain, powerSaveBlocker } from 'electron';
import { access, copyFile, mkdir, readFile, unlink, writeFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LocalDataStore } from './dataStore.js';
import { DRIFT_APP_URL, registerDistProtocolHandler, registerDistProtocolSchemes } from './distProtocol.js';
import { resolveImagePath, mimeFromPath } from './imageUtils.js';
import { type DataBundle, type Presentation } from '../shared/schemas.js';

const isDev = Boolean(process.env.VITE_DEV_SERVER_URL);
const store = new LocalDataStore();
let mainWindow: BrowserWindow | null = null;
let displaySleepBlockerId: number | null = null;
let isQuitting = false;
const mainDir = path.dirname(fileURLToPath(import.meta.url));

function wantsExhibitionStart() {
  return process.env.DRIFT_EXHIBITION === '1' || process.argv.includes('--exhibition');
}

function withRuntimeSessionFlags(data: DataBundle): DataBundle {
  if (!wantsExhibitionStart()) return data;
  return { ...data, config: { ...data.config, exhibitionMode: true } };
}

function setDisplayAwake(enabled: boolean) {
  if (enabled) {
    if (displaySleepBlockerId !== null && powerSaveBlocker.isStarted(displaySleepBlockerId)) return;
    displaySleepBlockerId = powerSaveBlocker.start('prevent-display-sleep');
    return;
  }
  if (displaySleepBlockerId !== null && powerSaveBlocker.isStarted(displaySleepBlockerId)) {
    powerSaveBlocker.stop(displaySleepBlockerId);
  }
  displaySleepBlockerId = null;
}

if (!isDev) {
  registerDistProtocolSchemes();
}

async function loadRenderer(window: BrowserWindow) {
  const indexHtml = path.join(app.getAppPath(), 'dist', 'index.html');

  window.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    console.error(`[drift] did-fail-load ${errorCode} ${errorDescription} ${validatedURL}`);
  });

  if (process.env.DRIFT_DEVTOOLS === '1') {
    window.webContents.openDevTools({ mode: 'detach' });
  }

  let usedProtocolFallback = false;
  window.webContents.once('did-fail-load', async (_event, _code, _desc, validatedURL) => {
    if (usedProtocolFallback || !validatedURL.startsWith('file://')) return;
    usedProtocolFallback = true;
    console.warn('[drift] file:// load failed, retrying via drift:// protocol');
    await window.loadURL(DRIFT_APP_URL);
  });

  await window.loadFile(indexHtml);
}

async function createWindow() {
  await store.init();
  const loaded = await store.loadAll();

  mainWindow = new BrowserWindow({
    width: loaded.config.window.width,
    height: loaded.config.window.height,
    fullscreen: loaded.config.window.fullscreen,
    webPreferences: {
      preload: path.join(mainDir, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  if (isDev) {
    await mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL!);
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  } else {
    await loadRenderer(mainWindow);
  }

  globalShortcut.register('CommandOrControl+Shift+A', () => {
    mainWindow?.webContents.send('admin:show');
  });

  mainWindow.on('close', (event) => {
    if (isQuitting) return;
    event.preventDefault();
    mainWindow?.webContents.send('app:prepare-quit');
  });
}

ipcMain.on('app:prepare-quit-done', () => {
  isQuitting = true;
  mainWindow?.close();
});

app.whenReady().then(async () => {
  if (!isDev) registerDistProtocolHandler();
  await createWindow();
});
app.on('will-quit', () => {
  setDisplayAwake(false);
});
app.on('window-all-closed', () => { globalShortcut.unregisterAll(); if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) void createWindow(); });

ipcMain.handle('data:load', async () => {
  const data = withRuntimeSessionFlags(await store.loadAll());
  return { ...data, paths: store.getPaths() };
});
ipcMain.handle('data:save', async (_evt, data: DataBundle) => {
  try {
    return await store.saveAll(data);
  } catch (error) {
    throw error instanceof Error ? error : new Error('Failed to save data');
  }
});
ipcMain.handle('data:switchPresentation', async (_evt, args: { bundle: DataBundle; presentationId: string }) => {
  try {
    const data = await store.switchPresentation(args.bundle, args.presentationId);
    return { ...data, paths: store.getPaths() };
  } catch (error) {
    throw error instanceof Error ? error : new Error('Failed to switch presentation');
  }
});
ipcMain.handle('data:createPresentation', async (_evt, args: { bundle: DataBundle; presentation: Presentation }) => {
  try {
    const data = await store.createPresentation(args.bundle, args.presentation);
    return { ...data, paths: store.getPaths() };
  } catch (error) {
    throw error instanceof Error ? error : new Error('Failed to create presentation');
  }
});
ipcMain.handle('data:deletePresentation', async (_evt, args: { bundle: DataBundle; presentationId: string }) => {
  try {
    const data = await store.deletePresentation(args.bundle, args.presentationId);
    return { ...data, paths: store.getPaths() };
  } catch (error) {
    throw error instanceof Error ? error : new Error('Failed to delete presentation');
  }
});
ipcMain.handle('presentation:setAwake', (_evt, enabled: boolean) => {
  setDisplayAwake(Boolean(enabled));
  return { ok: true as const };
});
ipcMain.handle('folder:pick', async () => {
  if (!mainWindow) return { cancelled: true };
  const picked = await dialog.showOpenDialog(mainWindow, {
    title: 'Select image assets folder',
    properties: ['openDirectory', 'createDirectory']
  });
  if (picked.canceled || picked.filePaths.length === 0) return { cancelled: true };
  return { cancelled: false, path: picked.filePaths[0] };
});
ipcMain.handle('image:dataUrl', async (_evt, args: { file: string; assetsDir: string }) => {
  try {
    const filePath = resolveImagePath(args.file, args.assetsDir);
    if (!filePath) return { ok: false, error: 'Invalid image path' };
    const data = await readFile(filePath);
    const mime = mimeFromPath(filePath);
    return { ok: true, dataUrl: `data:${mime};base64,${data.toString('base64')}` };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Unable to load image' };
  }
});

const ASSET_IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.tif', '.tiff']);

function protectedAssetPaths(assetsDir: string, referencedFiles: string[]) {
  const dir = path.resolve(assetsDir);
  const protectedPaths = new Set<string>();
  for (const file of referencedFiles) {
    const resolved = resolveImagePath(file, dir);
    if (!resolved) continue;
    const normalized = path.resolve(resolved);
    if (!normalized.toLowerCase().startsWith(dir.toLowerCase())) continue;
    protectedPaths.add(normalized.toLowerCase());
  }
  return { dir, protectedPaths };
}

async function findUnreferencedAssetFiles(assetsDir: string, referencedFiles: string[]) {
  const { dir, protectedPaths } = protectedAssetPaths(assetsDir, referencedFiles);
  try {
    await access(dir);
  } catch {
    return [] as string[];
  }
  const entries = await readdir(dir, { withFileTypes: true });
  const orphans: string[] = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (!ASSET_IMAGE_EXTENSIONS.has(ext)) continue;
    const fullPath = path.resolve(path.join(dir, entry.name));
    if (!protectedPaths.has(fullPath.toLowerCase())) orphans.push(fullPath);
  }
  return orphans.sort((a, b) => a.localeCompare(b));
}

ipcMain.handle('assets:deleteUnreferenced', async (_evt, args: { assetsDir: string; referencedFiles: string[]; dryRun?: boolean }) => {
  try {
    const orphans = await findUnreferencedAssetFiles(args.assetsDir, args.referencedFiles ?? []);
    if (args.dryRun) {
      return {
        ok: true as const,
        files: orphans.map((fullPath) => path.basename(fullPath)),
        deleted: [] as string[],
        failed: [] as string[]
      };
    }
    const deleted: string[] = [];
    const failed: string[] = [];
    for (const fullPath of orphans) {
      try {
        await unlink(fullPath);
        deleted.push(path.basename(fullPath));
      } catch {
        failed.push(path.basename(fullPath));
      }
    }
    return { ok: true as const, files: orphans.map((fullPath) => path.basename(fullPath)), deleted, failed };
  } catch (error) {
    return { ok: false as const, error: error instanceof Error ? error.message : 'Unable to delete unused asset files' };
  }
});

ipcMain.handle('image:import', async (_evt, args: { targetDir: string }) => {
  try {
    if (!mainWindow) return { cancelled: true, reason: 'error', error: 'Main window unavailable' };
    const picked = await dialog.showOpenDialog(mainWindow, { title: 'Select image to import', properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'tif', 'tiff'] }] });
    if (picked.canceled || picked.filePaths.length === 0) return { cancelled: true, reason: 'user_cancelled' };

    const sourcePath = picked.filePaths[0];
    const targetDir = args.targetDir;
    await mkdir(targetDir, { recursive: true });

    const ext = path.extname(sourcePath);
    const base = path.basename(sourcePath, ext);
    const { fileName, fullPath } = await nextAvailableFile(targetDir, base, ext);

    await copyFile(sourcePath, fullPath);
    return { cancelled: false, fileName, absolutePath: fullPath };
  } catch (error) {
    return {
      cancelled: true,
      reason: 'error',
      error: error instanceof Error ? error.message : 'Image import failed'
    };
  }
});

ipcMain.handle('image:importFolder', async (_evt, args: { targetDir: string }) => {
  try {
    if (!mainWindow) return { cancelled: true, reason: 'error', error: 'Main window unavailable', imported: [] as string[], skipped: 0, failed: 0 };
    const picked = await dialog.showOpenDialog(mainWindow, {
      title: 'Select folder to import images from',
      properties: ['openDirectory']
    });
    if (picked.canceled || picked.filePaths.length === 0) {
      return { cancelled: true, reason: 'user_cancelled', imported: [] as string[], skipped: 0, failed: 0 };
    }

    const sourceDir = picked.filePaths[0];
    const targetDir = args.targetDir;
    await mkdir(targetDir, { recursive: true });

    const allowed = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.tif', '.tiff']);
    const imported: string[] = [];
    let skipped = 0;
    let failed = 0;

    const entries = await readdir(sourceDir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile()) {
        skipped += 1;
        continue;
      }
      const sourcePath = path.join(sourceDir, entry.name);
      const ext = path.extname(entry.name).toLowerCase();
      if (!allowed.has(ext)) {
        skipped += 1;
        continue;
      }
      try {
        const base = path.basename(entry.name, path.extname(entry.name));
        const { fileName, fullPath } = await nextAvailableFile(targetDir, base, ext);
        await copyFile(sourcePath, fullPath);
        imported.push(fileName);
      } catch {
        failed += 1;
      }
    }
    return { cancelled: false, imported, skipped, failed };
  } catch (error) {
    return {
      cancelled: true,
      reason: 'error',
      error: error instanceof Error ? error.message : 'Folder import failed',
      imported: [] as string[],
      skipped: 0,
      failed: 0
    };
  }
});

ipcMain.handle('photoprism:search', async (_evt, args: { baseUrl: string; apiKey?: string; query: string }) => {
  try {
    const baseUrl = normalizeBaseUrl(args.baseUrl);
    const url = `${baseUrl}/api/v1/photos?count=24&q=${encodeURIComponent(args.query ?? '')}`;
    const response = await fetch(url, { headers: authHeaders(args.apiKey) });
    if (!response.ok) return { ok: false, items: [], error: `Search failed (${response.status})` };
    const raw: unknown = await response.json();
    const json = Array.isArray(raw) ? raw : [];
    const items = json.map((entry) => {
      const item = entry as Record<string, unknown>;
      const id = String(item.UID ?? item.ID ?? item.Id ?? '');
      const title = String(item.Title ?? item.Name ?? id);
      const thumbToken = String(item.Thumb ?? item.Thumbnail ?? item.Hash ?? '');
      return { id, title, thumbToken };
    }).filter((x) => x.id);
    return { ok: true, items };
  } catch (error) {
    return { ok: false, items: [], error: error instanceof Error ? error.message : 'Unknown PhotoPrism search error' };
  }
});

ipcMain.handle('photoprism:importById', async (_evt, args: { baseUrl: string; apiKey?: string; photoId: string; targetDir: string }) => {
  try {
    const imported = await importPhotoById(args.baseUrl, args.apiKey, args.photoId, args.targetDir);
    if (!imported.ok) return imported;
    return { ok: true, fileName: imported.fileName };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Unknown PhotoPrism import error' };
  }
});

ipcMain.handle('photoprism:albums', async (_evt, args: { baseUrl: string; apiKey?: string; query?: string }) => {
  try {
    const baseUrl = normalizeBaseUrl(args.baseUrl);
    const q = encodeURIComponent(args.query ?? '');
    const pageSize = 100;
    const maxPages = 50;
    const urls = [
      `${baseUrl}/api/v1/albums?q=${q}`,
      `${baseUrl}/api/v1/albums`
    ];
    let rawAlbums: unknown[] = [];
    for (const base of urls) {
      const acc: unknown[] = [];
      for (let page = 0; page < maxPages; page += 1) {
        const offset = page * pageSize;
        const pageUrl = `${base}${base.includes('?') ? '&' : '?'}count=${pageSize}&offset=${offset}`;
        const response = await fetch(pageUrl, { headers: authHeaders(args.apiKey) });
        if (!response.ok) {
          if (page === 0) continue;
          break;
        }
        const data: unknown = await response.json();
        const list = extractPhotoPrismList(data, ['albums', 'album', 'results']);
        if (list.length === 0) break;
        acc.push(...list);
        if (list.length < pageSize) break;
      }
      if (acc.length > 0) {
        rawAlbums = acc;
        break;
      }
    }
    const dedup = new Map<string, { id: string; title: string; thumbToken: string; photoCount: number; type: string; kind: string }>();
    for (const entry of rawAlbums) {
      const item = entry as Record<string, unknown>;
      const id = String(item.UID ?? item.ID ?? item.Id ?? '').trim();
      if (!id) continue;
      const title = String(item.Title ?? item.AlbumTitle ?? item.Name ?? id);
      const cover = item.Cover as Record<string, unknown> | undefined;
      const thumbToken = String(item.Thumb ?? item.Thumbnail ?? item.CoverThumb ?? cover?.Thumb ?? '');
      const photoCount = Number(item.PhotoCount ?? item.Photos ?? item.Count ?? 0) || 0;
      const type = String(item.Type ?? item.AlbumType ?? item.EntityType ?? item.Entity ?? '').toLowerCase();
      const kind = String(item.Kind ?? item.Class ?? item.EntityType ?? '').toLowerCase();
      dedup.set(id, { id, title, thumbToken, photoCount, type, kind });
    }
    const items = Array.from(dedup.values())
      .map((entry) => {
        return entry;
      })
      .filter((x) => x.id)
      .filter((x) => {
        if (x.type || x.kind) {
          const marker = `${x.type} ${x.kind}`;
          return marker.includes('album');
        }
        return true;
      });
    return { ok: true, items };
  } catch (error) {
    return { ok: false, items: [], error: error instanceof Error ? error.message : 'Unknown PhotoPrism albums error' };
  }
});

function extractPhotoPrismList(raw: unknown, keys: string[] = []) {
  if (Array.isArray(raw)) return raw;
  if (!raw || typeof raw !== 'object') return [] as unknown[];
  const obj = raw as Record<string, unknown>;
  for (const key of keys) {
    const direct = obj[key];
    if (Array.isArray(direct)) return direct;
    const upper = obj[key.toUpperCase()];
    if (Array.isArray(upper)) return upper;
    const cap = obj[key.charAt(0).toUpperCase() + key.slice(1)];
    if (Array.isArray(cap)) return cap;
  }
  for (const value of Object.values(obj)) {
    if (Array.isArray(value) && value.length > 0) return value;
  }
  return [] as unknown[];
}

ipcMain.handle('photoprism:importAlbum', async (_evt, args: { baseUrl: string; apiKey?: string; albumId: string; targetDir: string }) => {
  try {
    const baseUrl = normalizeBaseUrl(args.baseUrl);
    const albumId = String(args.albumId ?? '').trim();
    if (!albumId) return { ok: false, imported: 0, failed: 0, fileNames: [], errors: ['Album ID is required'] };

    const lookup = await getAlbumPhotoRefs(baseUrl, args.apiKey, albumId);
    const photoRefs = lookup.refs;
    if (photoRefs.length === 0) {
      return {
        ok: false,
        imported: 0,
        failed: 0,
        fileNames: [],
        errors: ['No photos found in album'],
        debug: lookup.debug
      };
    }

    let imported = 0;
    let failed = 0;
    const fileNames: string[] = [];
    const errors: string[] = [];
    for (const photo of photoRefs) {
      const result = await importPhotoById(baseUrl, args.apiKey, photo.lookupId, args.targetDir, lookup.downloadToken);
      if (result.ok) {
        imported += 1;
        fileNames.push(result.fileName);
      }
      else {
        failed += 1;
        if (errors.length < 10) errors.push(`${photo.lookupId}: ${result.error ?? 'failed'}`);
      }
    }
    return { ok: imported > 0, imported, failed, fileNames, errors, debug: lookup.debug };
  } catch (error) {
    return { ok: false, imported: 0, failed: 0, fileNames: [], errors: [error instanceof Error ? error.message : 'Unknown PhotoPrism album import error'] };
  }
});

ipcMain.handle('photoprism:thumbDataUrl', async (_evt, args: { baseUrl: string; thumbToken?: string; thumbUrl?: string; apiKey?: string }) => {
  try {
    const baseUrl = normalizeBaseUrl(args.baseUrl);
    const token = String(args.thumbToken ?? '').trim();
    const directUrl = String(args.thumbUrl ?? '').trim();
    const candidates = [
      directUrl,
      token ? `${baseUrl}/api/v1/t/${encodeURIComponent(token)}/tile_224` : '',
      token ? `${baseUrl}/api/v1/t/${encodeURIComponent(token)}/tile_500` : '',
      token ? `${baseUrl}/api/v1/t/${encodeURIComponent(token)}/fit_720` : '',
      token ? `${baseUrl}/api/v1/t/${encodeURIComponent(token)}` : ''
    ].filter(Boolean);
    for (const url of candidates) {
      const response = await fetch(url, { headers: authHeaders(args.apiKey) });
      if (!response.ok) continue;
      const contentType = response.headers.get('content-type') ?? '';
      const body = await response.arrayBuffer();
      if (body.byteLength === 0) continue;
      const mime = contentType.includes('image/') ? contentType : 'image/jpeg';
      return { ok: true, dataUrl: `data:${mime};base64,${Buffer.from(body).toString('base64')}` };
    }
    return { ok: false, error: 'Thumbnail fetch failed' };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'Unknown PhotoPrism thumbnail error' };
  }
});

ipcMain.handle('ai:scoreAxes', async () => ({ ok: false as const, error: 'AI scoring is not available in this version' }));

ipcMain.handle('ai:moderate', async () => ({ ok: false as const, error: 'AI moderation is not available in this version' }));

ipcMain.handle('ai:dryRun', async () => ({ ok: false as const, error: 'AI is not available in this version' }));

function normalizeBaseUrl(baseUrl: string) {
  return baseUrl.trim().replace(/\/+$/, '');
}

function authHeaders(apiKey?: string) {
  if (!apiKey) return {} as Record<string, string>;
  return {
    'X-API-Key': apiKey,
    'X-Auth-Token': apiKey,
    Authorization: `Bearer ${apiKey}`
  } as Record<string, string>;
}

function readDownloadToken(headers: Headers) {
  return headers.get('x-download-token')?.trim() || undefined;
}

function withDownloadToken(url: string, downloadToken?: string) {
  if (!downloadToken || /[?&]t=/.test(url)) return url;
  const joiner = url.includes('?') ? '&' : '?';
  return `${url}${joiner}t=${encodeURIComponent(downloadToken)}`;
}

function addCandidate(set: Set<string>, rawUrl: unknown, baseUrl: string, downloadToken?: string) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return;
  const url = rawUrl.startsWith('http') ? rawUrl : `${baseUrl}${rawUrl.startsWith('/') ? '' : '/'}${rawUrl}`;
  set.add(withDownloadToken(url, downloadToken));
}

async function importPhotoById(
  baseUrlRaw: string,
  apiKey: string | undefined,
  photoIdRaw: string,
  targetDir: string,
  downloadTokenHint?: string
) {
  const baseUrl = normalizeBaseUrl(baseUrlRaw);
  const photoId = String(photoIdRaw ?? '').trim();
  if (!photoId) return { ok: false as const, error: 'PhotoPrism image ID is required' };

  const detailUrl = `${baseUrl}/api/v1/photos/${encodeURIComponent(photoId)}`;
  const detailResp = await fetch(detailUrl, { headers: authHeaders(apiKey) });
  if (!detailResp.ok) {
    return { ok: false as const, error: `Photo detail lookup failed (${detailResp.status}) for ${photoId}` };
  }
  const downloadToken = downloadTokenHint ?? readDownloadToken(detailResp.headers) ?? await fetchDownloadToken(baseUrl, apiKey);
  const detail = (await detailResp.json()) as Record<string, unknown>;
  const detailUid = String(detail.UID ?? detail.Uid ?? '').trim();
  const detailId = String(detail.ID ?? detail.Id ?? '').trim();

  const candidates = new Set<string>();
  const addDl = (id: string) => {
    if (!id) return;
    candidates.add(withDownloadToken(`${baseUrl}/api/v1/photos/${encodeURIComponent(id)}/dl`, downloadToken));
  };
  addDl(photoId);
  addDl(detailUid);
  addDl(detailId);
  addCandidate(candidates, detail.DownloadUrl, baseUrl, downloadToken);
  const fileObj = detail.File as Record<string, unknown> | undefined;
  addCandidate(candidates, fileObj?.DownloadUrl, baseUrl, downloadToken);
  const files = detail.Files;
  if (Array.isArray(files) && files.length > 0) {
    const primary = (files.find((entry) => {
      const file = entry as Record<string, unknown>;
      return file.Primary === true || file.PrimaryFile === true;
    }) ?? files[0]) as Record<string, unknown>;
    addCandidate(candidates, primary.DownloadUrl, baseUrl, downloadToken);
    if (primary.Hash) candidates.add(withDownloadToken(`${baseUrl}/api/v1/dl/${encodeURIComponent(String(primary.Hash))}`, downloadToken));
    if (primary.UID) candidates.add(withDownloadToken(`${baseUrl}/api/v1/dl/${encodeURIComponent(String(primary.UID))}`, downloadToken));
  }
  if (candidates.size === 0) return { ok: false as const, error: `No download candidates in photo detail for ${photoId}` };

  let imageData: ArrayBuffer | null = null;
  let contentType = '';
  const attemptStatuses: string[] = [];
  for (const url of candidates) {
    const result = await tryDownloadImage(url, apiKey);
    if (result.ok) {
      imageData = result.body;
      contentType = result.contentType;
      break;
    }
    attemptStatuses.push(`${url} -> ${result.status ?? 'error'}`);
  }

  if (!imageData) {
    const authHint = attemptStatuses.some((s) => s.includes('-> 403'))
      ? ' (403 indicates PhotoPrism denied file download; ensure API key has download scope and that X-Download-Token was used with ?t= on /dl URLs)'
      : '';
    return {
      ok: false as const,
      error: `Could not download image from PhotoPrism using this ID (attempts: ${attemptStatuses.slice(0, 4).join(' | ')})${authHint}`
    };
  }
  await mkdir(targetDir, { recursive: true });
  const ext = extFromContentType(contentType) ?? '.jpg';
  const base = `photoprism-${photoId}`;
  const { fileName, fullPath } = await nextAvailableFile(targetDir, base, ext);
  await writeFile(fullPath, Buffer.from(imageData));
  return { ok: true as const, fileName };
}

async function fetchDownloadToken(baseUrl: string, apiKey?: string) {
  const response = await fetch(`${baseUrl}/api/v1/photos?count=1`, { headers: authHeaders(apiKey) });
  if (!response.ok) return undefined;
  return readDownloadToken(response.headers);
}

async function getAlbumPhotoRefs(baseUrl: string, apiKey: string | undefined, albumId: string) {
  const urls = [
    `${baseUrl}/api/v1/photos?count=10000&album=${encodeURIComponent(albumId)}`,
    `${baseUrl}/api/v1/photos?count=10000&q=${encodeURIComponent(`album:${albumId}`)}`,
    `${baseUrl}/api/v1/albums/${encodeURIComponent(albumId)}/photos?count=10000`
  ];
  const debug: { triedUrl: string; status?: number; listCount?: number; idCount?: number; sampleKeys?: string[]; downloadToken?: boolean }[] = [];
  for (const url of urls) {
    try {
      const response = await fetch(url, { headers: authHeaders(apiKey) });
      const downloadToken = readDownloadToken(response.headers);
      if (!response.ok) {
        debug.push({ triedUrl: url, status: response.status, downloadToken: Boolean(downloadToken) });
        continue;
      }
      const json: unknown = await response.json();
      const list = extractPhotoPrismList(json, ['photos', 'results', 'items', 'data']);
      const refs = list
        .map((entry) => {
          const item = entry as Record<string, unknown>;
          const uid = String(item.UID ?? item.Uid ?? '').trim();
          const id = String(item.ID ?? item.Id ?? '').trim();
          const lookupId = uid;
          return { lookupId, uid, id };
        })
        .filter((x) => Boolean(x.lookupId));
      const sample = list[0] as Record<string, unknown> | undefined;
      debug.push({
        triedUrl: url,
        status: response.status,
        listCount: list.length,
        idCount: refs.length,
        sampleKeys: sample ? Object.keys(sample).slice(0, 12) : [],
        downloadToken: Boolean(downloadToken)
      });
      if (refs.length > 0) return { refs, debug, downloadToken };
    } catch {
      // try next fallback URL
      debug.push({ triedUrl: url });
    }
  }
  return { refs: [] as Array<{ lookupId: string; uid: string; id: string }>, debug, downloadToken: undefined as string | undefined };
}

async function tryDownloadImage(url: string, apiKey?: string) {
  try {
    const response = await fetch(url, { headers: authHeaders(apiKey) });
    if (!response.ok) return { ok: false as const, status: response.status };
    const contentType = response.headers.get('content-type') ?? '';
    const body = await response.arrayBuffer();
    // Some PhotoPrism endpoints return binary as octet-stream or attachment headers.
    if (contentType.includes('image/') || contentType.includes('application/octet-stream') || body.byteLength > 0) {
      return { ok: true as const, body, contentType };
    }
    return { ok: false as const, status: response.status };
  } catch {
    return { ok: false as const };
  }
}

function extFromContentType(contentType: string) {
  if (contentType.includes('png')) return '.png';
  if (contentType.includes('webp')) return '.webp';
  if (contentType.includes('gif')) return '.gif';
  if (contentType.includes('bmp')) return '.bmp';
  return '.jpg';
}

async function nextAvailableFile(targetDir: string, base: string, ext: string) {
  let fileName = `${base}${ext}`;
  let fullPath = path.join(targetDir, fileName);
  let i = 1;
  while (await fileExists(fullPath)) {
    fileName = `${base}-${i}${ext}`;
    fullPath = path.join(targetDir, fileName);
    i += 1;
  }
  return { fileName, fullPath };
}

async function fileExists(filePath: string) {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}
