import type { AxisScoringAIResponse } from './ai/outputs.js';
import type { AxisScoreSourceEntry, ImageItem, Moderation } from './schemas.js';
import { nowIso } from './time.js';

export type AxisScoreSource = AxisScoreSourceEntry;

export function markAxisManualEdit(img: ImageItem, axisId: string) {
  if (!img.axisScoreSources) img.axisScoreSources = {};
  const prev = img.axisScoreSources[axisId]?.source;
  const nextSource: AxisScoreSource['source'] =
    prev === 'ai_initial' || prev === 'ai_plus_manual' ? 'ai_plus_manual' : 'manual';
  img.axisScoreSources[axisId] = {
    ...img.axisScoreSources[axisId],
    source: nextSource
  };
  img.updatedAt = nowIso();
}

export function applyAcceptedAxisScores(img: ImageItem, ai: AxisScoringAIResponse, axisIds: string[], model?: string) {
  if (!img.axisScoreSources) img.axisScoreSources = {};
  const t = nowIso();
  for (const axisId of axisIds) {
    const v = ai.axisScores[axisId];
    if (typeof v !== 'number') continue;
    img.axisScores[axisId] = v;
    img.axisScoreSources[axisId] = {
      source: 'ai_initial',
      confidence: ai.confidence[axisId],
      notes: ai.notes[axisId],
      reviewedByHuman: false,
      reviewedAt: undefined
    };
  }
  img.aiAnalysis = {
    ...img.aiAnalysis,
    axisScoring: {
      status: 'completed',
      lastRunAt: t,
      model,
      notes: img.aiAnalysis?.axisScoring?.notes
    }
  };
  img.updatedAt = t;
}

export function applyAcceptedModerationRecord(img: ImageItem, moderation: Moderation, model?: string) {
  const t = nowIso();
  img.moderation = {
    ...moderation,
    source: 'ai_initial',
    reviewedByHuman: false,
    reviewedAt: undefined
  };
  img.aiAnalysis = {
    ...img.aiAnalysis,
    moderation: {
      status: 'completed',
      lastRunAt: t,
      model,
      notes: img.aiAnalysis?.moderation?.notes
    }
  };
  img.updatedAt = t;
}

export function markModerationHumanReviewed(img: ImageItem, reviewNotes?: string) {
  const t = nowIso();
  const src = img.moderation.source;
  img.moderation = {
    ...img.moderation,
    reviewedByHuman: true,
    reviewedAt: t,
    reviewNotes: reviewNotes ?? img.moderation.reviewNotes,
    source: src === 'ai_initial' ? 'ai_plus_manual' : src === 'ai_plus_manual' ? 'ai_plus_manual' : 'manual'
  };
  img.updatedAt = t;
}

export function markAxesHumanReviewed(img: ImageItem, axisIds?: string[]) {
  const t = nowIso();
  if (!img.axisScoreSources) img.axisScoreSources = {};
  const ids = axisIds ?? Object.keys(img.axisScores);
  for (const id of ids) {
    const cur = img.axisScoreSources[id] ?? { source: 'manual' as const };
    img.axisScoreSources[id] = {
      ...cur,
      reviewedByHuman: true,
      reviewedAt: t
    };
  }
  img.updatedAt = t;
}
