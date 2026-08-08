import type { ImageItem } from '../../../../shared/schemas';

export type AiRunStatus = 'not_run' | 'pending' | 'completed' | 'failed';

export function axisScoringStatus(img: ImageItem): AiRunStatus {
  return img.aiAnalysis?.axisScoring?.status ?? 'not_run';
}

export function moderationRunStatus(img: ImageItem): AiRunStatus {
  return img.aiAnalysis?.moderation?.status ?? 'not_run';
}

export function needsModerationReview(img: ImageItem) {
  return img.moderation.reviewRequired || (!img.moderation.reviewedByHuman && img.moderation.source !== 'manual');
}

export function missingAxisScores(img: ImageItem, axisIds: string[]) {
  return axisIds.filter((id) => typeof img.axisScores[id] !== 'number');
}
