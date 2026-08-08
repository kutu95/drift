import { nativeImage } from 'electron';
import { AxisScoringAIResponseSchema, ModerationAIResponseSchema } from '../../../shared/ai/outputs.js';
import type { Axis, AiSettings, ImageItem } from '../../../shared/schemas.js';
import { resolveImagePath } from '../../imageUtils.js';
import { buildAxisScoringPrompt, buildModerationPrompt } from './prompts.js';

export type ScoreAxesArgs = {
  image: ImageItem;
  axes: Axis[];
  assetsDir: string;
  settings: AiSettings;
  rubricExtra?: string;
};

export type ModerateArgs = {
  image: ImageItem;
  assetsDir: string;
  settings: AiSettings;
};

function normalizeBaseUrl(baseUrl: string) {
  return baseUrl.trim().replace(/\/+$/, '');
}

function extractJsonObject(text: string) {
  const trimmed = text.trim();
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start < 0 || end <= start) return '';
  return trimmed.slice(start, end + 1);
}

async function chatJson(opts: {
  settings: AiSettings;
  model: string;
  userText: string;
  imageDataUrl?: string;
}) {
  const base = normalizeBaseUrl(opts.settings.baseUrl);
  const url = `${base}/chat/completions`;
  const key = String(opts.settings.apiKey ?? '').trim();
  if (!key) throw new Error('API key is not configured');

  const content: Array<{ type: string; text?: string; image_url?: { url: string } }> = [{ type: 'text', text: opts.userText }];
  if (opts.imageDataUrl) {
    content.push({ type: 'image_url', image_url: { url: opts.imageDataUrl } });
  }

  const body = {
    model: opts.model,
    temperature: 0.2,
    response_format: { type: 'json_object' },
    messages: [{ role: 'user', content }]
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.settings.requestTimeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(body),
      signal: controller.signal
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`AI request failed (${res.status}): ${errText.slice(0, 400)}`);
    }
    const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const raw = json.choices?.[0]?.message?.content ?? '';
    const slice = extractJsonObject(raw);
    if (!slice) throw new Error('Model returned empty or non-JSON content');
    return JSON.parse(slice) as unknown;
  } finally {
    clearTimeout(timer);
  }
}

function normalizeScore3(v: number) {
  return Math.max(0, Math.min(1, Math.round(v * 1000) / 1000));
}

function hashSeed(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0);
}

function addDeterministicMicroJitter(score: number, imageId: string, axisId: string) {
  const seed = hashSeed(`${imageId}::${axisId}`);
  const jitter = ((seed % 1001) / 1000 - 0.5) * 0.0008;
  return normalizeScore3(score + jitter);
}

async function loadCompressedImageDataUrl(image: ImageItem, assetsDir: string, settings: AiSettings) {
  const filePath = resolveImagePath(image.file, assetsDir);
  if (!filePath) throw new Error('Invalid image file reference');
  const img = nativeImage.createFromPath(filePath);
  if (img.isEmpty()) throw new Error('Unable to decode image for AI analysis');
  const size = img.getSize();
  const maxDim = Math.max(256, Math.min(4096, settings.imageMaxDimension ?? 1024));
  const quality = Math.max(30, Math.min(100, settings.imageJpegQuality ?? 70));
  let out = img;
  if (size.width > maxDim || size.height > maxDim) {
    const scale = Math.min(maxDim / Math.max(1, size.width), maxDim / Math.max(1, size.height));
    out = img.resize({
      width: Math.max(1, Math.round(size.width * scale)),
      height: Math.max(1, Math.round(size.height * scale)),
      quality: 'good'
    });
  }
  const jpeg = out.toJPEG(quality);
  return `data:image/jpeg;base64,${jpeg.toString('base64')}`;
}

export async function scoreImageAxes(args: ScoreAxesArgs) {
  const dataUrl = await loadCompressedImageDataUrl(args.image, args.assetsDir, args.settings);
  const prompt = buildAxisScoringPrompt(args.axes, args.rubricExtra);
  const raw = await chatJson({
    settings: args.settings,
    model: args.settings.axisModel,
    userText: prompt,
    imageDataUrl: dataUrl
  });
  const parsed = AxisScoringAIResponseSchema.parse(raw);
  const axisScores: Record<string, number> = {};
  for (const [axisId, score] of Object.entries(parsed.axisScores)) {
    axisScores[axisId] = addDeterministicMicroJitter(score, args.image.id, axisId);
  }
  return { ...parsed, axisScores };
}

export async function moderateImage(args: ModerateArgs) {
  const dataUrl = await loadCompressedImageDataUrl(args.image, args.assetsDir, args.settings);
  const prompt = buildModerationPrompt();
  const raw = await chatJson({
    settings: args.settings,
    model: args.settings.moderationModel,
    userText: prompt,
    imageDataUrl: dataUrl
  });
  return ModerationAIResponseSchema.parse(raw);
}

export async function aiDryRunPing(settings: AiSettings) {
  const base = normalizeBaseUrl(settings.baseUrl);
  const url = `${base}/models`;
  const key = String(settings.apiKey ?? '').trim();
  if (!key) throw new Error('API key is not configured');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(settings.requestTimeoutMs, 30_000));
  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${key}` },
      signal: controller.signal
    });
    if (!res.ok) {
      const t = await res.text().catch(() => '');
      throw new Error(`Reachability check failed (${res.status}): ${t.slice(0, 200)}`);
    }
    return { ok: true as const };
  } finally {
    clearTimeout(timer);
  }
}
