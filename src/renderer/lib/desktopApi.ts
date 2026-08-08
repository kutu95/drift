import type { ModerationAIResponse } from '../../shared/ai/outputs';
import type { Axis, DataBundle, Presentation } from '../../shared/schemas';
import { createStarterData } from '../../shared/schemas';

type AiScoreAxesResult =
  | { ok: true; axisScores: Record<string, number>; confidence: Record<string, number>; notes: Record<string, string>; model: string }
  | { ok: false; error: string };
type AiModerateResult =
  | { ok: true; moderation: ModerationAIResponse; model: string }
  | { ok: false; error: string };
type AiDryRunResult = { ok: true } | { ok: false; error: string };

type LoadedData = DataBundle & { paths: { dataDir: string; imagesDir: string; presentationsDir?: string } };
type ImportResult = { cancelled: boolean; fileName?: string; absolutePath?: string; reason?: 'user_cancelled' | 'unsupported' | 'error'; error?: string };
type ImportFolderResult = { cancelled: boolean; imported: string[]; skipped: number; failed: number; reason?: 'user_cancelled' | 'unsupported' | 'error'; error?: string };
type PhotoPrismSearchItem = { id: string; title: string; thumbToken?: string };
type PhotoPrismAlbumItem = { id: string; title: string; thumbToken?: string; photoCount?: number };
type PhotoPrismImportResult = { ok: boolean; fileName?: string; error?: string };
type PhotoPrismImportAlbumResult = {
  ok: boolean;
  imported: number;
  failed: number;
  fileNames: string[];
  errors: string[];
  debug?: Array<{ triedUrl: string; status?: number; listCount?: number; idCount?: number; sampleKeys?: string[] }>;
};
type DeleteUnreferencedAssetsResult =
  | { ok: true; files: string[]; deleted: string[]; failed: string[] }
  | { ok: false; error: string };

type DriftApi = {
  loadData: () => Promise<LoadedData>;
  saveData: (data: DataBundle) => Promise<DataBundle>;
  switchPresentation: (bundle: DataBundle, presentationId: string) => Promise<LoadedData>;
  createPresentation: (bundle: DataBundle, presentation: Presentation) => Promise<LoadedData>;
  deletePresentation: (bundle: DataBundle, presentationId: string) => Promise<LoadedData>;
  pickFolder: () => Promise<{ cancelled: boolean; path?: string }>;
  getImageDataUrl: (file: string, assetsDir: string) => Promise<{ ok: boolean; dataUrl?: string; error?: string }>;
  importImageToAssets: (targetDir: string) => Promise<ImportResult>;
  importImageFolderToAssets: (targetDir: string) => Promise<ImportFolderResult>;
  photoPrismSearch: (args: { baseUrl: string; apiKey?: string; query: string }) => Promise<{ ok: boolean; items: PhotoPrismSearchItem[]; error?: string }>;
  photoPrismImportById: (args: { baseUrl: string; apiKey?: string; photoId: string; targetDir: string }) => Promise<PhotoPrismImportResult>;
  photoPrismAlbums: (args: { baseUrl: string; apiKey?: string; query?: string }) => Promise<{ ok: boolean; items: PhotoPrismAlbumItem[]; error?: string }>;
  photoPrismImportAlbum: (args: { baseUrl: string; apiKey?: string; albumId: string; targetDir: string }) => Promise<PhotoPrismImportAlbumResult>;
  photoPrismThumbDataUrl: (args: { baseUrl: string; thumbToken?: string; thumbUrl?: string; apiKey?: string }) => Promise<{ ok: boolean; dataUrl?: string; error?: string }>;
  aiScoreAxes: (args: { imageId: string; axisIds: string[]; rubricExtra?: string; axes?: Axis[] }) => Promise<AiScoreAxesResult>;
  aiModerate: (args: { imageId: string }) => Promise<AiModerateResult>;
  aiDryRun: () => Promise<AiDryRunResult>;
  setPresentationAwake: (enabled: boolean) => Promise<{ ok: true }>;
  deleteUnreferencedAssetFiles: (args: { assetsDir: string; referencedFiles: string[]; dryRun?: boolean }) => Promise<DeleteUnreferencedAssetsResult>;
  onAdminShow?: (cb: () => void) => () => void;
  onPrepareQuit?: (cb: () => void | Promise<void>) => () => void;
};

const starter = createStarterData('./presentations', 'default', './library/assets');
const memory: LoadedData = {
  ...starter,
  paths: { dataDir: 'browser-memory', imagesDir: starter.presentation.imageAssetsPath, presentationsDir: './presentations' }
};

const browserApi: DriftApi = {
  async loadData() { return memory; },
  async saveData(data) {
    memory.axes = data.axes;
    memory.transitions = data.transitions;
    memory.presentations = data.presentations;
    memory.presentation = data.presentation;
    memory.images = data.images;
    memory.config = data.config;
    return data;
  },
  async switchPresentation(bundle, presentationId) {
    await browserApi.saveData(bundle);
    const target = bundle.presentations.find((p) => p.id === presentationId);
    if (!target) throw new Error(`Presentation "${presentationId}" not found`);
    memory.config.activePresentationId = presentationId;
    memory.presentation = {
      ...memory.presentation,
      id: presentationId,
      name: target.name,
      theme: { name: target.themeName },
      imageAssetsPath: target.imageAssetsPath,
      placements: memory.presentation.id === presentationId ? memory.presentation.placements : {}
    };
    // Shared library — keep images when switching grids.
    return memory;
  },
  async createPresentation(bundle, presentation) {
    await browserApi.saveData(bundle);
    memory.presentations.push({
      id: presentation.id,
      name: presentation.name,
      imageAssetsPath: presentation.imageAssetsPath,
      themeName: presentation.theme.name
    });
    memory.presentation = presentation;
    memory.config.activePresentationId = presentation.id;
    return memory;
  },
  async deletePresentation(bundle, presentationId) {
    if (bundle.presentations.length <= 1) throw new Error('Cannot delete the only presentation');
    await browserApi.saveData(bundle);
    memory.presentations = memory.presentations.filter((p) => p.id !== presentationId);
    const next = memory.presentations[0]!;
    memory.config.activePresentationId = next.id;
    memory.presentation = {
      ...memory.presentation,
      id: next.id,
      name: next.name,
      theme: { name: next.themeName },
      imageAssetsPath: next.imageAssetsPath,
      placements: {}
    };
    return memory;
  },
  async pickFolder() { return { cancelled: true }; },
  async getImageDataUrl() { return { ok: false, error: 'unsupported' }; },
  async importImageToAssets() { return { cancelled: true, reason: 'unsupported' }; },
  async importImageFolderToAssets() { return { cancelled: true, imported: [], skipped: 0, failed: 0, reason: 'unsupported' }; },
  async photoPrismSearch() { return { ok: false, items: [], error: 'unsupported' }; },
  async photoPrismImportById() { return { ok: false, error: 'unsupported' }; },
  async photoPrismAlbums() { return { ok: false, items: [], error: 'unsupported' }; },
  async photoPrismImportAlbum() { return { ok: false, imported: 0, failed: 0, fileNames: [], errors: ['unsupported'] }; },
  async photoPrismThumbDataUrl() { return { ok: false, error: 'unsupported' }; },
  async aiScoreAxes() { return { ok: false as const, error: 'AI is only available in the desktop app' }; },
  async aiModerate() { return { ok: false as const, error: 'AI is only available in the desktop app' }; },
  async aiDryRun() { return { ok: false as const, error: 'AI is only available in the desktop app' }; },
  async setPresentationAwake() { return { ok: true as const }; },
  async deleteUnreferencedAssetFiles() { return { ok: false as const, error: 'Only available in the desktop app' }; },
  onAdminShow() { return () => {}; },
  onPrepareQuit() { return () => {}; }
};

function getRuntimeApi(): DriftApi { if (typeof window === 'undefined') return browserApi; return (window as Window & { driftApi?: DriftApi }).driftApi ?? browserApi; }

export const desktopApi: DriftApi = {
  loadData: () => getRuntimeApi().loadData(),
  saveData: (data) => getRuntimeApi().saveData(data),
  switchPresentation: (bundle, presentationId) => getRuntimeApi().switchPresentation(bundle, presentationId),
  createPresentation: (bundle, presentation) => getRuntimeApi().createPresentation(bundle, presentation),
  deletePresentation: (bundle, presentationId) => getRuntimeApi().deletePresentation(bundle, presentationId),
  pickFolder: () => getRuntimeApi().pickFolder(),
  getImageDataUrl: (file, assetsDir) => getRuntimeApi().getImageDataUrl(file, assetsDir),
  importImageToAssets: (targetDir) => getRuntimeApi().importImageToAssets(targetDir),
  importImageFolderToAssets: (targetDir) => {
    const api = getRuntimeApi() as Partial<DriftApi>;
    return typeof api.importImageFolderToAssets === 'function'
      ? api.importImageFolderToAssets(targetDir)
      : browserApi.importImageFolderToAssets(targetDir);
  },
  photoPrismSearch: (args) => getRuntimeApi().photoPrismSearch(args),
  photoPrismImportById: (args) => getRuntimeApi().photoPrismImportById(args),
  photoPrismAlbums: (args) => {
    const api = getRuntimeApi() as Partial<DriftApi>;
    return typeof api.photoPrismAlbums === 'function'
      ? api.photoPrismAlbums(args)
      : browserApi.photoPrismAlbums(args);
  },
  photoPrismImportAlbum: (args) => {
    const api = getRuntimeApi() as Partial<DriftApi>;
    return typeof api.photoPrismImportAlbum === 'function'
      ? api.photoPrismImportAlbum(args)
      : browserApi.photoPrismImportAlbum(args);
  },
  photoPrismThumbDataUrl: (args) => {
    const api = getRuntimeApi() as Partial<DriftApi>;
    return typeof api.photoPrismThumbDataUrl === 'function'
      ? api.photoPrismThumbDataUrl(args)
      : browserApi.photoPrismThumbDataUrl(args);
  },
  aiScoreAxes: (args) => {
    const api = getRuntimeApi() as Partial<DriftApi>;
    return typeof api.aiScoreAxes === 'function' ? api.aiScoreAxes(args) : browserApi.aiScoreAxes(args);
  },
  aiModerate: (args) => {
    const api = getRuntimeApi() as Partial<DriftApi>;
    return typeof api.aiModerate === 'function' ? api.aiModerate(args) : browserApi.aiModerate(args);
  },
  aiDryRun: () => {
    const api = getRuntimeApi() as Partial<DriftApi>;
    return typeof api.aiDryRun === 'function' ? api.aiDryRun() : browserApi.aiDryRun();
  },
  setPresentationAwake: (enabled) => {
    const api = getRuntimeApi() as Partial<DriftApi>;
    return typeof api.setPresentationAwake === 'function'
      ? api.setPresentationAwake(enabled)
      : browserApi.setPresentationAwake(enabled);
  },
  deleteUnreferencedAssetFiles: (args) => {
    const api = getRuntimeApi() as Partial<DriftApi>;
    return typeof api.deleteUnreferencedAssetFiles === 'function'
      ? api.deleteUnreferencedAssetFiles(args)
      : browserApi.deleteUnreferencedAssetFiles(args);
  },
  onAdminShow: (cb) => getRuntimeApi().onAdminShow?.(cb) ?? (() => {}),
  onPrepareQuit: (cb) => getRuntimeApi().onPrepareQuit?.(cb) ?? (() => {})
};
