import { app } from 'electron';
import { mkdir, readFile, readdir, rename, writeFile, access, copyFile } from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import {
  AppConfigSchema,
  AxesFileSchema,
  ImagesFileSchema,
  PresentationSchema,
  PresentationSummarySchema,
  TransitionFileSchema,
  createStarterData,
  createStarterPresentation,
  type DataBundle,
  type ImageItem,
  type Presentation,
  type PresentationSummary
} from '../shared/schemas.js';

const GLOBAL_FILES = {
  app: 'app.json',
  axes: 'axes.json',
  transitions: 'transitions.json',
  images: 'images.json'
} as const;

type LegacyConfig = {
  activeThemeId?: string;
  activeTransitionPresetId?: string;
  imageAssetsPath?: string;
  captureArea?: Presentation['captureArea'];
  inputMode?: DataBundle['config']['inputMode'];
  exhibitionMode?: boolean;
  adminSidebarCollapsed?: boolean;
  photoPrism?: DataBundle['config']['photoPrism'];
  kinect?: DataBundle['config']['kinect'];
  window?: DataBundle['config']['window'];
  createdAt?: string;
  updatedAt?: string;
};

type LegacyTheme = {
  id: string;
  name: string;
  axisXId: string;
  axisYId: string;
  defaultTransitionPresetId?: string;
};

export class LocalDataStore {
  private dataDir = '';
  private presentationsDir = '';
  private libraryDir = '';
  private libraryAssetsDir = '';

  async init() {
    this.dataDir = path.join(app.getPath('userData'), 'data');
    this.presentationsDir = path.join(this.dataDir, 'presentations');
    this.libraryDir = path.join(this.dataDir, 'library');
    this.libraryAssetsDir = path.join(this.libraryDir, 'assets');
    await mkdir(this.dataDir, { recursive: true });
    await mkdir(this.presentationsDir, { recursive: true });
    await mkdir(this.libraryAssetsDir, { recursive: true });
    await this.migrateLegacyIfNeeded();
    await this.ensureStarterFiles();
    await this.migrateToSharedLibraryIfNeeded();
  }

  getPaths() {
    return {
      dataDir: this.dataDir,
      presentationsDir: this.presentationsDir,
      imagesDir: this.libraryAssetsDir
    };
  }

  libraryAssetsPath() {
    return this.libraryAssetsDir.replace(/\\/g, '/');
  }

  private globalPath(key: keyof typeof GLOBAL_FILES) {
    return path.join(this.dataDir, GLOBAL_FILES[key]);
  }

  private libraryImagesPath() {
    return path.join(this.libraryDir, GLOBAL_FILES.images);
  }

  private presentationDir(id: string) {
    return path.join(this.presentationsDir, id);
  }

  private async writeAtomic(filePath: string, data: unknown) {
    const tempPath = `${filePath}.tmp`;
    await writeFile(tempPath, JSON.stringify(data, null, 2), 'utf-8');
    await rename(tempPath, filePath);
  }

  private async exists(p: string) {
    try {
      await access(p, constants.F_OK);
      return true;
    } catch {
      return false;
    }
  }

  private async readJson<T>(filePath: string, fallback: T): Promise<T> {
    try {
      return JSON.parse(await readFile(filePath, 'utf-8')) as T;
    } catch {
      await this.writeAtomic(filePath, fallback);
      return fallback;
    }
  }

  private async listPresentationIds(): Promise<string[]> {
    if (!(await this.exists(this.presentationsDir))) return [];
    const entries = await readdir(this.presentationsDir, { withFileTypes: true });
    const ids: string[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const metaPath = path.join(this.presentationsDir, entry.name, 'presentation.json');
      if (await this.exists(metaPath)) ids.push(entry.name);
    }
    return ids.sort();
  }

  private async resolveAssetsPath(storedPath: string): Promise<string> {
    const fallback = this.libraryAssetsDir;
    const trimmed = storedPath?.trim();
    if (!trimmed) return fallback;
    if (await this.exists(trimmed)) return trimmed;
    return fallback;
  }

  /** Session-only flags must not survive restarts (e.g. exhibition kiosk mode). */
  private stripPersistedSessionFlags(config: DataBundle['config']): DataBundle['config'] {
    return { ...config, exhibitionMode: false };
  }

  private async loadPresentationMeta(id: string): Promise<Presentation> {
    const metaPath = path.join(this.presentationDir(id), 'presentation.json');
    const raw = await this.readJson(
      metaPath,
      createStarterPresentation(id, id, this.libraryAssetsPath())
    );
    const parsed = PresentationSchema.parse(raw);
    const imageAssetsPath = await this.resolveAssetsPath(parsed.imageAssetsPath);
    return { ...parsed, id, imageAssetsPath };
  }

  private async loadLibraryImages(): Promise<DataBundle['images']> {
    return ImagesFileSchema.parse(await this.readJson(this.libraryImagesPath(), []));
  }

  private async saveLibraryImages(images: DataBundle['images']) {
    await mkdir(this.libraryDir, { recursive: true });
    await this.writeAtomic(this.libraryImagesPath(), ImagesFileSchema.parse(images));
  }

  private summaryFromPresentation(p: Presentation): PresentationSummary {
    return PresentationSummarySchema.parse({
      id: p.id,
      name: p.name,
      imageAssetsPath: p.imageAssetsPath,
      themeName: p.theme.name
    });
  }

  private async loadSummaries(): Promise<PresentationSummary[]> {
    const ids = await this.listPresentationIds();
    const summaries: PresentationSummary[] = [];
    for (const id of ids) {
      summaries.push(this.summaryFromPresentation(await this.loadPresentationMeta(id)));
    }
    return summaries;
  }

  private async copyAssetIntoLibrary(sourceDir: string, fileName: string): Promise<string> {
    const base = path.basename(fileName);
    if (!base || base === '.' || base === '..') return base;
    const src = path.join(sourceDir, base);
    const dest = path.join(this.libraryAssetsDir, base);
    if (!(await this.exists(src))) return base;
    if (path.resolve(src).toLowerCase() === path.resolve(dest).toLowerCase()) return base;
    if (await this.exists(dest)) return base;
    try {
      await copyFile(src, dest);
    } catch {
      // Best-effort; keep original filename reference.
    }
    return base;
  }

  /**
   * One-time migration: merge per-presentation images.json into the shared library,
   * copy assets, and rewrite presentation.imageAssetsPath to the library.
   */
  private async migrateToSharedLibraryIfNeeded() {
    await mkdir(this.libraryAssetsDir, { recursive: true });
    const libraryExists = await this.exists(this.libraryImagesPath());
    const ids = await this.listPresentationIds();
    if (ids.length === 0) return;

    const byId = new Map<string, ImageItem>();
    if (libraryExists) {
      for (const img of await this.loadLibraryImages()) {
        byId.set(img.id, img);
      }
    }

    let mergedAny = false;
    for (const id of ids) {
      const presDir = this.presentationDir(id);
      const imagesPath = path.join(presDir, 'images.json');
      const assetsDir = path.join(presDir, 'assets');
      if (!(await this.exists(imagesPath))) continue;

      const localImages = ImagesFileSchema.parse(await this.readJson(imagesPath, []));
      if (localImages.length === 0) continue;
      mergedAny = true;

      for (const img of localImages) {
        const fileName = await this.copyAssetIntoLibrary(assetsDir, img.file);
        const next = { ...img, file: fileName || img.file };
        if (!byId.has(next.id)) {
          byId.set(next.id, next);
        }
      }

      // Leave a marker empty file so we do not re-merge aggressively after save;
      // content has been absorbed into the library.
      await this.writeAtomic(imagesPath, []);
    }

    // Also absorb root-level legacy images.json if present and not yet in library.
    const rootImagesPath = path.join(this.dataDir, 'images.json');
    if (await this.exists(rootImagesPath) && !libraryExists) {
      const rootImages = ImagesFileSchema.parse(await this.readJson(rootImagesPath, []));
      for (const img of rootImages) {
        if (!byId.has(img.id)) byId.set(img.id, img);
      }
      mergedAny = mergedAny || rootImages.length > 0;
    }

    if (mergedAny || !libraryExists) {
      await this.saveLibraryImages(Array.from(byId.values()).sort((a, b) => a.id.localeCompare(b.id)));
    }

    const libraryPath = this.libraryAssetsPath();
    for (const id of ids) {
      const meta = await this.loadPresentationMeta(id);
      if (path.resolve(meta.imageAssetsPath).toLowerCase() === path.resolve(libraryPath).toLowerCase()) {
        continue;
      }
      const updated = PresentationSchema.parse({
        ...meta,
        imageAssetsPath: libraryPath
      });
      await this.writeAtomic(path.join(this.presentationDir(id), 'presentation.json'), updated);
    }
  }

  private async migrateLegacyIfNeeded() {
    const legacyConfigPath = path.join(this.dataDir, 'config.json');
    const legacyImagesPath = path.join(this.dataDir, 'images.json');
    const legacyThemesPath = path.join(this.dataDir, 'themes.json');
    const hasPresentations = (await this.listPresentationIds()).length > 0;
    if (hasPresentations || !(await this.exists(legacyConfigPath))) return;

    const legacyConfig = (await this.readJson(legacyConfigPath, {})) as LegacyConfig;
    const legacyThemes = (await this.readJson(legacyThemesPath, [])) as LegacyTheme[];
    const legacyImages = await this.readJson(legacyImagesPath, []);
    const theme =
      legacyThemes.find((t) => t.id === legacyConfig.activeThemeId) ?? legacyThemes[0];
    const id = 'default';
    const presDir = this.presentationDir(id);
    const libraryPath = this.libraryAssetsPath();
    const t = new Date().toISOString();

    const presentation = PresentationSchema.parse({
      id,
      name: theme?.name ?? 'Default',
      theme: { name: theme?.name ?? 'Default' },
      transitionPresetId: legacyConfig.activeTransitionPresetId ?? theme?.defaultTransitionPresetId ?? 'slow_drift',
      imageAssetsPath: libraryPath,
      captureArea: legacyConfig.captureArea ?? { enabled: false, widthMeters: 2, frontEdgeMeters: 1.5 },
      placements: {},
      createdAt: legacyConfig.createdAt ?? t,
      updatedAt: t
    });

    await mkdir(this.libraryAssetsDir, { recursive: true });
    await mkdir(presDir, { recursive: true });
    await this.writeAtomic(path.join(presDir, 'presentation.json'), presentation);
    await this.saveLibraryImages(ImagesFileSchema.parse(legacyImages));

    const appConfig = AppConfigSchema.parse({
      activePresentationId: id,
      inputMode: legacyConfig.inputMode ?? 'kinect_websocket',
      exhibitionMode: false,
      adminSidebarCollapsed: legacyConfig.adminSidebarCollapsed ?? false,
      photoPrism: legacyConfig.photoPrism ?? { baseUrl: '' },
      kinect: legacyConfig.kinect ?? { websocketUrl: 'ws://127.0.0.1:8765/' },
      window: legacyConfig.window ?? { width: 1280, height: 800, fullscreen: false },
      createdAt: legacyConfig.createdAt ?? t,
      updatedAt: t
    });
    await this.writeAtomic(this.globalPath('app'), appConfig);
  }

  private async ensureStarterFiles() {
    const ids = await this.listPresentationIds();
    const libraryPath = this.libraryAssetsPath();
    if (ids.length > 0) {
      const appPath = this.globalPath('app');
      if (!(await this.exists(appPath))) {
        const starter = createStarterData(this.presentationsDir, 'default', libraryPath);
        await this.writeAtomic(appPath, starter.config);
      }
      if (!(await this.exists(this.globalPath('axes')))) {
        const starter = createStarterData(this.presentationsDir, 'default', libraryPath);
        await this.writeAtomic(this.globalPath('axes'), starter.axes);
      }
      if (!(await this.exists(this.globalPath('transitions')))) {
        const starter = createStarterData(this.presentationsDir, 'default', libraryPath);
        await this.writeAtomic(this.globalPath('transitions'), starter.transitions);
      }
      if (!(await this.exists(this.libraryImagesPath()))) {
        await this.saveLibraryImages([]);
      }
      return;
    }

    const starter = createStarterData(this.presentationsDir, 'default', libraryPath);
    const presDir = this.presentationDir(starter.presentation.id);
    await mkdir(presDir, { recursive: true });
    await mkdir(this.libraryAssetsDir, { recursive: true });
    await this.writeAtomic(path.join(presDir, 'presentation.json'), starter.presentation);
    await this.saveLibraryImages(starter.images);
    await this.writeAtomic(this.globalPath('app'), starter.config);
    await this.writeAtomic(this.globalPath('axes'), starter.axes);
    await this.writeAtomic(this.globalPath('transitions'), starter.transitions);
  }

  async loadAll(activePresentationId?: string): Promise<DataBundle> {
    const libraryPath = this.libraryAssetsPath();
    const starter = createStarterData(this.presentationsDir, 'default', libraryPath);
    const config = this.stripPersistedSessionFlags(
      AppConfigSchema.parse(await this.readJson(this.globalPath('app'), starter.config))
    );
    const axes = AxesFileSchema.parse(await this.readJson(this.globalPath('axes'), starter.axes));
    const transitions = TransitionFileSchema.parse(
      await this.readJson(this.globalPath('transitions'), starter.transitions)
    );
    const presentations = await this.loadSummaries();
    const activeId = activePresentationId ?? config.activePresentationId;
    const presentation = await this.loadPresentationMeta(activeId);
    const images = await this.loadLibraryImages();
    return {
      axes,
      transitions,
      presentations,
      presentation: {
        ...presentation,
        id: activeId,
        imageAssetsPath: libraryPath
      },
      images,
      config: { ...config, activePresentationId: activeId }
    };
  }

  async saveAll(data: DataBundle): Promise<DataBundle> {
    const libraryPath = this.libraryAssetsPath();
    const validated: DataBundle = {
      axes: AxesFileSchema.parse(data.axes),
      transitions: TransitionFileSchema.parse(data.transitions),
      presentations: data.presentations.map((p) => PresentationSummarySchema.parse(p)),
      presentation: PresentationSchema.parse({
        ...data.presentation,
        imageAssetsPath: libraryPath
      }),
      images: ImagesFileSchema.parse(data.images),
      config: AppConfigSchema.parse(data.config)
    };

    validated.config.activePresentationId = validated.presentation.id;
    validated.config = this.stripPersistedSessionFlags(validated.config);

    const summaries = new Map(validated.presentations.map((p) => [p.id, p] as const));
    summaries.set(
      validated.presentation.id,
      this.summaryFromPresentation(validated.presentation)
    );
    validated.presentations = Array.from(summaries.values())
      .map((s) => PresentationSummarySchema.parse({ ...s, imageAssetsPath: libraryPath }))
      .sort((a, b) => a.name.localeCompare(b.name));

    const presDir = this.presentationDir(validated.presentation.id);
    await mkdir(presDir, { recursive: true });
    await mkdir(this.libraryAssetsDir, { recursive: true });

    await this.writeAtomic(this.globalPath('app'), validated.config);
    await this.writeAtomic(this.globalPath('axes'), validated.axes);
    await this.writeAtomic(this.globalPath('transitions'), validated.transitions);
    await this.writeAtomic(path.join(presDir, 'presentation.json'), validated.presentation);
    await this.saveLibraryImages(validated.images);

    return validated;
  }

  async createPresentationFolder(presentation: Presentation) {
    const libraryPath = this.libraryAssetsPath();
    const presDir = this.presentationDir(presentation.id);
    await mkdir(presDir, { recursive: true });
    await mkdir(this.libraryAssetsDir, { recursive: true });
    const meta = PresentationSchema.parse({
      ...presentation,
      imageAssetsPath: libraryPath,
      placements: presentation.placements ?? {}
    });
    await this.writeAtomic(path.join(presDir, 'presentation.json'), meta);
  }

  async deletePresentationFolder(id: string) {
    const presDir = this.presentationDir(id);
    if (!(await this.exists(presDir))) return;
    const { rm } = await import('node:fs/promises');
    await rm(presDir, { recursive: true, force: true });
  }

  async switchPresentation(bundle: DataBundle, nextId: string): Promise<DataBundle> {
    await this.saveAll(bundle);
    if (!(await this.exists(path.join(this.presentationDir(nextId), 'presentation.json')))) {
      throw new Error(`Presentation "${nextId}" not found`);
    }
    const config = AppConfigSchema.parse(await this.readJson(this.globalPath('app'), bundle.config));
    config.activePresentationId = nextId;
    config.updatedAt = new Date().toISOString();
    await this.writeAtomic(this.globalPath('app'), config);
    return this.loadAll(nextId);
  }

  async createPresentation(bundle: DataBundle, presentation: Presentation): Promise<DataBundle> {
    await this.saveAll(bundle);
    const summaries = [...bundle.presentations];
    const withLibrary = PresentationSchema.parse({
      ...presentation,
      imageAssetsPath: this.libraryAssetsPath(),
      placements: presentation.placements ?? {}
    });
    const summary = this.summaryFromPresentation(withLibrary);
    if (!summaries.some((p) => p.id === summary.id)) summaries.push(summary);
    await this.createPresentationFolder(withLibrary);
    const config = AppConfigSchema.parse(await this.readJson(this.globalPath('app'), bundle.config));
    config.activePresentationId = withLibrary.id;
    config.updatedAt = new Date().toISOString();
    await this.writeAtomic(this.globalPath('app'), config);
    return this.loadAll(withLibrary.id);
  }

  async deletePresentation(bundle: DataBundle, presentationId: string): Promise<DataBundle> {
    if (bundle.presentations.length <= 1) {
      throw new Error('Cannot delete the only presentation');
    }
    await this.saveAll(bundle);
    await this.deletePresentationFolder(presentationId);
    const remaining = bundle.presentations.filter((p) => p.id !== presentationId);
    const nextId =
      bundle.config.activePresentationId === presentationId
        ? remaining[0]!.id
        : bundle.config.activePresentationId;
    const config = AppConfigSchema.parse(await this.readJson(this.globalPath('app'), bundle.config));
    config.activePresentationId = nextId;
    config.updatedAt = new Date().toISOString();
    await this.writeAtomic(this.globalPath('app'), config);
    return this.loadAll(nextId);
  }
}
