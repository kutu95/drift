import { create } from 'zustand';
import { selectNearestImage, smoothInput, type InputPoint } from '../../shared/engine';
import type { DataBundle, Presentation, TransitionPreset } from '../../shared/schemas';
import { clamp01, nowIso } from '../lib/utils';
import { desktopApi } from '../lib/desktopApi';

type Tab = 'dashboard' | 'images' | 'axes' | 'presentations' | 'transitions' | 'monitor' | 'settings' | 'exhibition';
type KinectStatus = { connected: boolean; url?: string; lastError?: string; lastTrackedAt?: string };
export type SaveStatus = 'saved' | 'dirty' | 'saving' | 'error';

type AppState = {
  loaded: boolean;
  data: DataBundle | null;
  dataPaths: { dataDir: string; imagesDir: string; presentationsDir?: string } | null;
  activeTab: Tab;
  selectedImageId?: string;
  input: InputPoint;
  previousInput?: InputPoint;
  selectedLiveImageId?: string;
  kinectStatus: KinectStatus;
  kinectSocket?: WebSocket;
  dirtyRevision: number;
  savedRevision: number;
  saveStatus: SaveStatus;
  connectKinect: (url: string) => void;
  disconnectKinect: () => void;
  load: () => Promise<void>;
  save: () => Promise<void>;
  flushAutosave: () => Promise<void>;
  switchPresentation: (id: string) => Promise<void>;
  createPresentation: (presentation: Presentation) => Promise<void>;
  deletePresentation: (id: string) => Promise<void>;
  setTab: (tab: Tab) => void;
  selectImage: (imageId: string | undefined) => void;
  setInput: (x: number, y: number, source: InputPoint['source'], raw?: InputPoint['raw']) => void;
  updateData: (updater: (d: DataBundle) => void) => void;
};

const AUTOSAVE_MS = 1500;
let autosaveTimer: ReturnType<typeof setTimeout> | null = null;

const resolvePreset = (data: DataBundle): TransitionPreset | undefined => {
  const id = data.presentation.transitionPresetId;
  return data.transitions.find((t) => t.id === id && t.enabled) ?? data.transitions.find((t) => t.enabled);
};

function syncPresentationSummary(data: DataBundle) {
  const summary = data.presentations.find((p) => p.id === data.presentation.id);
  if (!summary) return;
  summary.name = data.presentation.name;
  summary.imageAssetsPath = data.presentation.imageAssetsPath;
  summary.themeName = data.presentation.theme.name;
}

function recomputeSelectedImage(
  data: DataBundle | null,
  input: InputPoint,
  currentImageId?: string
) {
  if (!data) return undefined;
  const preset = resolvePreset(data);
  if (!preset) return undefined;
  return selectNearestImage({
    input,
    images: data.images,
    preset,
    currentImageId,
    exhibitionFilterMode: 'unrestricted',
    placements: data.presentation.placements
  }).selectedImageId;
}

function remapCapture(value: number, min: number, max: number) {
  const low = Math.min(min, max);
  const high = Math.max(min, max);
  const span = Math.max(0.000001, high - low);
  return clamp01((value - low) / span);
}

function cancelAutosaveTimer() {
  if (autosaveTimer) {
    clearTimeout(autosaveTimer);
    autosaveTimer = null;
  }
}

function scheduleAutosave(get: () => AppState) {
  cancelAutosaveTimer();
  autosaveTimer = setTimeout(() => {
    autosaveTimer = null;
    void get().save();
  }, AUTOSAVE_MS);
}

function syncSaveStatus(dirtyRevision: number, savedRevision: number, fallback: SaveStatus = 'saved'): SaveStatus {
  if (dirtyRevision > savedRevision) return 'dirty';
  return fallback;
}

function preserveSessionConfig<T extends DataBundle>(saved: T, session: DataBundle): T {
  return {
    ...saved,
    config: { ...saved.config, exhibitionMode: session.config.exhibitionMode }
  };
}

function applyLoadedBundle(
  loaded: DataBundle & { paths: { dataDir: string; imagesDir: string; presentationsDir?: string } },
  input: InputPoint,
  currentImageId?: string
) {
  const selectedLiveImageId = recomputeSelectedImage(loaded, input, currentImageId);
  return {
    loaded: true,
    data: loaded,
    dataPaths: loaded.paths,
    selectedLiveImageId,
    dirtyRevision: 0,
    savedRevision: 0,
    saveStatus: 'saved' as const
  };
}

export const useAppStore = create<AppState>((set, get) => ({
  loaded: false,
  data: null,
  dataPaths: null,
  activeTab: 'dashboard',
  input: { x: 0.5, y: 0.5, source: 'debug_mouse' },
  kinectStatus: { connected: false },
  dirtyRevision: 0,
  savedRevision: 0,
  saveStatus: 'saved',
  load: async () => {
    const loaded = await desktopApi.loadData();
    const bootInput: InputPoint = { x: 0.5, y: 0.5, source: loaded.config.inputMode === 'kinect_websocket' ? 'kinect_websocket' : 'debug_mouse' };
    set({
      ...applyLoadedBundle(loaded, bootInput),
      input: bootInput,
      previousInput: bootInput
    });
    if (loaded.config.inputMode === 'kinect_websocket') {
      const url = loaded.config.kinect?.websocketUrl || 'ws://127.0.0.1:8765/';
      get().connectKinect(url);
    }
  },
  save: async () => {
    cancelAutosaveTimer();
    const state = get();
    if (!state.data || state.dirtyRevision <= state.savedRevision) {
      set({ saveStatus: 'saved' });
      return;
    }
    const revisionAtStart = state.dirtyRevision;
    const payload = state.data;
    set({ saveStatus: 'saving' });
    try {
      const saved = await desktopApi.saveData(payload);
      const latest = get();
      const stillDirty = latest.dirtyRevision > revisionAtStart;
      set({
        data: preserveSessionConfig(saved, payload),
        savedRevision: revisionAtStart,
        saveStatus: stillDirty ? 'dirty' : 'saved'
      });
      if (stillDirty) scheduleAutosave(get);
    } catch (error) {
      set({ saveStatus: 'error' });
      throw error instanceof Error ? error : new Error('Save failed');
    }
  },
  flushAutosave: async () => {
    cancelAutosaveTimer();
    const { data, dirtyRevision, savedRevision } = get();
    if (!data || dirtyRevision <= savedRevision) return;
    await get().save();
  },
  switchPresentation: async (id) => {
    await get().flushAutosave();
    const bundle = get().data;
    if (!bundle || bundle.presentation.id === id) return;
    const loaded = await desktopApi.switchPresentation(bundle, id);
    const state = get();
    set({
      ...applyLoadedBundle(preserveSessionConfig(loaded, bundle), state.input),
      selectedImageId: undefined
    });
  },
  createPresentation: async (presentation) => {
    await get().flushAutosave();
    const bundle = get().data;
    if (!bundle) return;
    const loaded = await desktopApi.createPresentation(bundle, presentation);
    const state = get();
    set({
      ...applyLoadedBundle(preserveSessionConfig(loaded, bundle), state.input),
      selectedImageId: undefined
    });
  },
  deletePresentation: async (id) => {
    await get().flushAutosave();
    const bundle = get().data;
    if (!bundle) return;
    const loaded = await desktopApi.deletePresentation(bundle, id);
    const state = get();
    set({
      ...applyLoadedBundle(preserveSessionConfig(loaded, bundle), state.input),
      selectedImageId: undefined
    });
  },
  setTab: (activeTab) => set({ activeTab }),
  selectImage: (selectedImageId) => set({ selectedImageId }),
  setInput: (x, y, source, raw) => {
    const state = get();
    if (!state.data) return;
    const preset = resolvePreset(state.data);
    let nx = clamp01(x);
    let ny = clamp01(y);
    const cap = state.data.presentation.captureArea;
    if (source === 'kinect_websocket') {
      let depth: number;
      let lateral: number;
      if (cap?.enabled && typeof raw?.cameraX === 'number' && typeof raw?.cameraZ === 'number') {
        const width = Math.max(0.1, cap.widthMeters);
        const half = width / 2;
        lateral = remapCapture(raw.cameraX, -half, half);
        depth = remapCapture(raw.cameraZ, cap.frontEdgeMeters, cap.frontEdgeMeters + width);
      } else {
        lateral = nx;
        depth = ny;
      }
      nx = lateral;
      // Closer viewers map toward the top of the grid (lower y).
      ny = depth;
    }
    const next: InputPoint = { x: nx, y: ny, source, raw };
    const smoothed = preset ? smoothInput(state.previousInput, next, preset.inputSmoothing) : next;
    const selected = preset
      ? selectNearestImage({
          input: smoothed,
          images: state.data.images,
          preset,
          currentImageId: state.selectedLiveImageId,
          exhibitionFilterMode: 'unrestricted',
          placements: state.data.presentation.placements
        }).selectedImageId
      : undefined;
    set({ input: smoothed, previousInput: smoothed, selectedLiveImageId: selected });
  },
  updateData: (updater) => {
    set((state) => {
      if (!state.data) return state;
      const copy: DataBundle = JSON.parse(JSON.stringify(state.data));
      updater(copy);
      copy.presentation.updatedAt = nowIso();
      copy.config.updatedAt = nowIso();
      syncPresentationSummary(copy);
      const selectedLiveImageId = recomputeSelectedImage(copy, state.input, state.selectedLiveImageId);
      const dirtyRevision = state.dirtyRevision + 1;
      return {
        data: copy,
        selectedLiveImageId,
        dirtyRevision,
        saveStatus: syncSaveStatus(dirtyRevision, state.savedRevision, 'dirty')
      };
    });
    scheduleAutosave(get);
  },
  connectKinect: (url) => {
    const state = get();
    state.kinectSocket?.close();
    const ws = new WebSocket(url);
    ws.onopen = () => {
      set({ kinectStatus: { connected: true, url } });
    };
    ws.onmessage = (event) => {
      const current = get();
      const data = current.data;
      if (!data || data.config.inputMode !== 'kinect_websocket') return;
      try {
        const parsed = JSON.parse(String(event.data)) as { tracked?: boolean; x?: number; y?: number; raw?: { cameraX?: number; cameraZ?: number } };
        if (!parsed || parsed.tracked !== true) return;
        if (typeof parsed.x !== 'number' || typeof parsed.y !== 'number') return;
        current.setInput(parsed.x, parsed.y, 'kinect_websocket', { cameraX: parsed.raw?.cameraX, cameraZ: parsed.raw?.cameraZ });
        set((s) => ({
          kinectStatus: { ...s.kinectStatus, connected: true, url, lastError: undefined, lastTrackedAt: nowIso() }
        }));
      } catch {
        set((s) => ({ kinectStatus: { ...s.kinectStatus, connected: false, url, lastError: 'Malformed Kinect websocket message' } }));
      }
    };
    ws.onerror = () => {
      set((s) => ({ kinectStatus: { ...s.kinectStatus, connected: false, url, lastError: 'Kinect websocket error' } }));
    };
    ws.onclose = () => {
      set((s) => ({ kinectStatus: { ...s.kinectStatus, connected: false, url } }));
    };
    set({ kinectSocket: ws });
  },
  disconnectKinect: () => {
    const state = get();
    state.kinectSocket?.close();
    set({ kinectSocket: undefined, kinectStatus: { connected: false, url: state.kinectStatus.url } });
  }
}));

/** Axes no longer drive presentation grids; kept for Axes page compatibility. */
export function getAxisDependencies(_axisId: string, _data: DataBundle) {
  return [] as DataBundle['presentations'];
}
