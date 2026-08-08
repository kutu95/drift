import { z } from 'zod';

const isoDate = z.string().min(1);
const score = z.number().min(0).max(1);

export const AxisSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    minLabel: z.string().min(1),
    maxLabel: z.string().min(1),
    description: z.string().optional(),
    aiPrompt: z.string().optional(),
    enabled: z.boolean().default(true),
    createdAt: isoDate,
    updatedAt: isoDate
  })
  .transform((axis) => {
    const text = String(axis.aiPrompt ?? axis.description ?? '').trim();
    if (!text) return axis;
    return { ...axis, aiPrompt: text, description: text };
  });
export const ThemeSchema = z.object({ id: z.string().min(1), name: z.string().min(1), axisXId: z.string().min(1), axisYId: z.string().min(1), description: z.string().optional(), defaultTransitionPresetId: z.string().optional(), enabled: z.boolean().default(true), createdAt: isoDate, updatedAt: isoDate }).refine((v) => v.axisXId !== v.axisYId, { message: 'Theme axisXId and axisYId must be different', path: ['axisYId'] });
export const TransitionPresetSchema = z.object({ id: z.string().min(1), name: z.string().min(1), description: z.string().optional(), crossfadeMs: z.number().int().min(0), inputSmoothing: z.number().min(0).max(1), imageSelectionHysteresis: z.number().min(0), snapStrength: z.number().min(0), enabled: z.boolean().default(true), createdAt: isoDate, updatedAt: isoDate });

export const AiRunStateSchema = z.object({
  status: z.enum(['not_run', 'pending', 'completed', 'failed']),
  lastRunAt: z.string().optional(),
  model: z.string().optional(),
  notes: z.string().optional()
});

export const AiAnalysisSchema = z.object({
  axisScoring: AiRunStateSchema.optional(),
  moderation: AiRunStateSchema.optional()
});

export const AxisScoreSourceEntrySchema = z.object({
  source: z.enum(['manual', 'ai_initial', 'ai_plus_manual']),
  confidence: z.number().min(0).max(1).optional(),
  reviewedByHuman: z.boolean().optional(),
  reviewedAt: z.string().optional(),
  notes: z.string().optional()
});

export const ModerationSchema = z.object({
  ageRating: z.enum(['unreviewed', 'kids_safe', 'teen', 'adult_only']),
  safeForKids: z.boolean(),
  containsNudity: z.boolean(),
  containsPartialNudity: z.boolean(),
  containsSexualContent: z.boolean(),
  containsGraphicViolence: z.boolean(),
  containsDisturbingContent: z.boolean(),
  reviewRequired: z.boolean(),
  confidence: z.number().min(0).max(1).optional(),
  source: z.enum(['manual', 'ai_initial', 'ai_plus_manual']),
  reviewedByHuman: z.boolean(),
  reviewedAt: z.string().optional(),
  reviewNotes: z.string().optional()
});

export type Moderation = z.infer<typeof ModerationSchema>;
export type AxisScoreSourceEntry = z.infer<typeof AxisScoreSourceEntrySchema>;

export function defaultModeration(): Moderation {
  return {
    ageRating: 'unreviewed',
    safeForKids: false,
    containsNudity: false,
    containsPartialNudity: false,
    containsSexualContent: false,
    containsGraphicViolence: false,
    containsDisturbingContent: false,
    reviewRequired: false,
    source: 'manual',
    reviewedByHuman: false
  };
}

export const ImageItemSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  file: z.string().min(1),
  description: z.string().optional(),
  axisScores: z.record(z.string(), score).default({}),
  tags: z.array(z.string()).optional(),
  enabled: z.boolean().default(true),
  createdAt: isoDate,
  updatedAt: isoDate,
  aiAnalysis: AiAnalysisSchema.optional(),
  axisScoreSources: z.record(z.string(), AxisScoreSourceEntrySchema).optional(),
  moderation: ModerationSchema.default(() => defaultModeration())
});

export const AiSettingsSchema = z.object({
  enabled: z.boolean().default(false),
  provider: z.string().default('openai_compatible'),
  baseUrl: z.string().default('https://api.openai.com/v1'),
  apiKey: z.string().optional(),
  axisModel: z.string().default('gpt-4o-mini'),
  moderationModel: z.string().default('gpt-4o-mini'),
  imageMaxDimension: z.number().int().positive().max(4096).default(1024),
  imageJpegQuality: z.number().int().min(30).max(100).default(70),
  maxImagesPerBatch: z.number().int().positive().max(500).default(12),
  requestTimeoutMs: z.number().int().positive().max(600_000).default(120_000)
});

export type AiSettings = z.infer<typeof AiSettingsSchema>;

export const defaultAiSettings = (): AiSettings => ({
  enabled: false,
  provider: 'openai_compatible',
  baseUrl: 'https://api.openai.com/v1',
  axisModel: 'gpt-4o-mini',
  moderationModel: 'gpt-4o-mini',
  imageMaxDimension: 1024,
  imageJpegQuality: 70,
  maxImagesPerBatch: 12,
  requestTimeoutMs: 120_000
});

export const CaptureAreaSchema = z.object({
  enabled: z.boolean().default(false),
  widthMeters: z.number().positive().max(10).default(2),
  frontEdgeMeters: z.number().nonnegative().max(10).default(1.5)
});

/** Theme label for a presentation grid (axes no longer drive layout). */
export const PresentationThemeSchema = z.preprocess(
  (raw) => {
    if (!raw || typeof raw !== 'object') return raw;
    const v = raw as Record<string, unknown>;
    return { name: typeof v.name === 'string' && v.name.trim() ? v.name : 'Untitled' };
  },
  z.object({
    name: z.string().min(1)
  })
);

export const PlacementSlotSchema = z.object({
  col: z.number().int().nonnegative(),
  row: z.number().int().nonnegative()
});

/** @deprecated Use PlacementSlotSchema / Placements */
export const LayoutOverrideSchema = PlacementSlotSchema;

const PlacementsRecordSchema = z.record(z.string(), PlacementSlotSchema).default({});

export const PresentationSchema = z.preprocess(
  (raw) => {
    if (!raw || typeof raw !== 'object') return raw;
    const v = { ...(raw as Record<string, unknown>) };
    if (v.placements == null && v.layoutOverrides != null) {
      v.placements = v.layoutOverrides;
    }
    delete v.layoutOverrides;
    return v;
  },
  z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    theme: PresentationThemeSchema,
    transitionPresetId: z.string().optional(),
    imageAssetsPath: z.string().min(1),
    captureArea: CaptureAreaSchema.default({ enabled: false, widthMeters: 2, frontEdgeMeters: 1.5 }),
    placements: PlacementsRecordSchema,
    createdAt: isoDate,
    updatedAt: isoDate
  })
);

export const PresentationSummarySchema = z.preprocess(
  (raw) => {
    if (!raw || typeof raw !== 'object') return raw;
    const v = raw as Record<string, unknown>;
    return {
      id: v.id,
      name: v.name,
      imageAssetsPath: v.imageAssetsPath,
      themeName: typeof v.themeName === 'string' ? v.themeName : typeof v.name === 'string' ? v.name : 'Untitled'
    };
  },
  z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    imageAssetsPath: z.string().min(1),
    themeName: z.string().min(1)
  })
);

export const AppConfigSchema = z.object({
  activePresentationId: z.string().min(1),
  inputMode: z.preprocess(
    (value) => (value === 'arduino_serial' ? 'kinect_websocket' : value),
    z.enum(['debug_mouse', 'kinect_websocket']).default('kinect_websocket')
  ),
  exhibitionMode: z.boolean().default(false),
  adminSidebarCollapsed: z.boolean().default(false),
  photoPrism: z
    .object({
      baseUrl: z.string().default(''),
      apiKey: z.string().optional()
    })
    .default({ baseUrl: '' }),
  kinect: z
    .object({
      websocketUrl: z.string().default('ws://127.0.0.1:8765/')
    })
    .default({ websocketUrl: 'ws://127.0.0.1:8765/' }),
  window: z.object({
    width: z.number().int().positive().default(1280),
    height: z.number().int().positive().default(800),
    fullscreen: z.boolean().default(false)
  }),
  createdAt: isoDate,
  updatedAt: isoDate
});

export const AxesFileSchema = z.array(AxisSchema);
export const ThemesFileSchema = z.array(ThemeSchema);
export const ImagesFileSchema = z.array(ImageItemSchema);
export const TransitionFileSchema = z.array(TransitionPresetSchema);
export type Axis = z.infer<typeof AxisSchema>;

/** Text sent to the vision model when scoring this axis (aiPrompt preferred, description legacy fallback). */
export function axisAiGuidance(axis: Axis): string | undefined {
  const text = String(axis.aiPrompt ?? axis.description ?? '').trim();
  return text || undefined;
}
export type PresentationTheme = z.infer<typeof PresentationThemeSchema>;
export type PlacementSlot = z.infer<typeof PlacementSlotSchema>;
export type LayoutOverride = PlacementSlot;
export type Presentation = z.infer<typeof PresentationSchema>;
export type PresentationSummary = z.infer<typeof PresentationSummarySchema>;
export type Placements = Record<string, PlacementSlot>;
/** @deprecated Use Placements */
export type LayoutOverrides = Placements;
export type Theme = z.infer<typeof ThemeSchema>;
export type ImageItem = z.infer<typeof ImageItemSchema>;
export type TransitionPreset = z.infer<typeof TransitionPresetSchema>;
export type AppConfig = z.infer<typeof AppConfigSchema>;
export type DataBundle = {
  axes: Axis[];
  transitions: TransitionPreset[];
  presentations: PresentationSummary[];
  presentation: Presentation;
  images: ImageItem[];
  config: AppConfig;
};
const now = () => new Date().toISOString();

export function createStarterPresentation(id: string, name: string, assetsPath: string, t = now()): Presentation {
  return {
    id,
    name,
    theme: { name },
    transitionPresetId: 'slow_drift',
    imageAssetsPath: assetsPath,
    captureArea: { enabled: false, widthMeters: 2, frontEdgeMeters: 1.5 },
    placements: {},
    createdAt: t,
    updatedAt: t
  };
}

/** @param libraryAssetsPath Shared library assets folder (preferred). Falls back to per-presentation path when omitted. */
export function createStarterData(presentationsRoot: string, presentationId = 'default', libraryAssetsPath?: string): DataBundle {
  const t = now();
  const assetsPath = (libraryAssetsPath ?? `${presentationsRoot}/${presentationId}/assets`).replace(/\\/g, '/');
  const presentation = {
    ...createStarterPresentation(presentationId, 'Default', assetsPath, t),
    placements: {
      'sample-01': { col: 0, row: 0 },
      'sample-02': { col: 1, row: 0 },
      'sample-03': { col: 0, row: 1 }
    }
  };
  return {
    axes: [
      {
        id: 'still_action',
        name: 'Still <-> Action',
        minLabel: 'Still',
        maxLabel: 'Action',
        aiPrompt: 'Rate how much motion, energy, or dynamism the scene conveys. Calm, static, or frozen moments score toward Still. Visible movement, gesture, blur, sport, or kinetic energy score toward Action.',
        enabled: true,
        createdAt: t,
        updatedAt: t
      },
      {
        id: 'beautiful_confronting',
        name: 'Beautiful <-> Confronting',
        minLabel: 'Beautiful',
        maxLabel: 'Confronting',
        aiPrompt: 'Rate whether the image feels pleasing and harmonious versus unsettling or challenging. Beautiful covers elegance, warmth, and conventional aesthetic appeal. Confronting covers harshness, unease, social tension, or material that provokes discomfort.',
        enabled: true,
        createdAt: t,
        updatedAt: t
      },
      {
        id: 'surface_submerged',
        name: 'Below water <-> Above water',
        minLabel: 'Below water',
        maxLabel: 'Above water',
        aiPrompt:
          'This axis measures apparent altitude relative to sea level, read literally from what the image shows — not metaphorical or emotional depth.\n\n' +
          'Score toward 0.0 (below water): Anything clearly underwater or beneath the sea surface — diving scenes, marine life, coral, wrecks, or subjects under the sea. A view on the sea floor should score at or very near 0.0.\n\n' +
          'Score toward 1.0 (above water): Anything well above sea level — mountain summits, high peaks, hilltops, alpine ridges, or land clearly elevated far above the ocean. A view from the top of a mountain should score at or very near 1.0.\n\n' +
          'Mid-range scores: Shorelines, boats sitting on the water, coastal lowland, wading at the surface, or scenes at roughly sea level. Use the dominant spatial cue in the frame.',
        enabled: true,
        createdAt: t,
        updatedAt: t
      },
      {
        id: 'human_material',
        name: 'Human <-> Material',
        minLabel: 'Human',
        maxLabel: 'Material',
        aiPrompt: 'Rate whether the dominant subject is human presence (body, face, relationship, lived experience) versus objects, landscapes, architecture, or raw material without a human focal point.',
        enabled: true,
        createdAt: t,
        updatedAt: t
      },
      {
        id: 'animate_inanimate',
        name: 'Inanimate <-> Animate',
        minLabel: 'Inanimate',
        maxLabel: 'Animate',
        aiPrompt:
          'Score how animate or alive the dominant subject feels. Use a relational view of aliveness — not a strict Western living-versus-dead binary.\n\n' +
          'Score toward 0.0 (inanimate): The dominant impression is of matter that reads as fully inanimate in this framework — bare static mineral, sand, or rock with no clear sign of life, movement, human transformation, or participation in a living system. Only score at or very near 0.0 when nothing in the frame suggests relationship, craft, motion, or ecological connection.\n\n' +
          'Score toward 1.0 (animate): Living beings and clearly alive processes — people, animals, plants, ecosystems in growth or motion, relational presence, breath, or organic life as the dominant reading.\n\n' +
          'Mid-range scores (essential): In many indigenous philosophies, what Western thought calls "inanimate" is not separate from the living whole. Earth is the provider; stone, clay, wood, and metal come from her. Something taken from dirt and shaped into use by humans is not fully inanimate. Metal vehicles and machines — cars, trucks, trains, aeroplanes — are forged from rock and earth and participate in human life; when they are central to the image, especially when moving, score them above zero, not at the inanimate pole. Pottery, tools, buildings of earth and stone, cultivated land, and other earth-derived human making also sit between the poles.\n\n' +
          'Judge from the dominant subject and overall impression. Do not reduce all human-made or mineral objects to 0.0.',
        enabled: true,
        createdAt: t,
        updatedAt: t
      }
    ],
    transitions: [{ id: 'slow_drift', name: 'Slow Drift', description: 'Gentle transition behavior for exhibition playback', crossfadeMs: 1200, inputSmoothing: 0.2, imageSelectionHysteresis: 0.03, snapStrength: 0.1, enabled: true, createdAt: t, updatedAt: t }],
    presentations: [
      {
        id: presentation.id,
        name: presentation.name,
        imageAssetsPath: presentation.imageAssetsPath,
        themeName: presentation.theme.name
      }
    ],
    presentation,
    images: [
      { id: 'sample-01', title: 'Sample Image 01', file: 'sample-01.jpg', axisScores: {}, moderation: defaultModeration(), enabled: true, tags: ['starter'], createdAt: t, updatedAt: t },
      { id: 'sample-02', title: 'Sample Image 02', file: 'sample-02.jpg', axisScores: {}, moderation: defaultModeration(), enabled: true, tags: ['starter'], createdAt: t, updatedAt: t },
      { id: 'sample-03', title: 'Sample Image 03', file: 'sample-03.jpg', axisScores: {}, moderation: defaultModeration(), enabled: true, tags: ['starter'], createdAt: t, updatedAt: t }
    ],
    config: {
      activePresentationId: presentationId,
      inputMode: 'kinect_websocket',
      exhibitionMode: false,
      adminSidebarCollapsed: false,
      photoPrism: { baseUrl: '' },
      kinect: { websocketUrl: 'ws://127.0.0.1:8765/' },
      window: { width: 1280, height: 800, fullscreen: false },
      createdAt: t,
      updatedAt: t
    }
  };
}

/** @deprecated AI settings removed from admin UI; kept for legacy file reads only. */
export function aiConfigured(_config: unknown): boolean {
  return false;
}
