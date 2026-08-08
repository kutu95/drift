import { z } from 'zod';

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export const AxisScoringAIResponseSchema = z
  .object({
    axisScores: z.record(z.string(), z.number()),
    confidence: z.record(z.string(), z.number()).optional(),
    notes: z.record(z.string(), z.string()).optional()
  })
  .transform((v) => {
    const axisScores: Record<string, number> = {};
    for (const [k, val] of Object.entries(v.axisScores)) {
      axisScores[k] = clamp01(Number.isFinite(val) ? val : 0);
    }
    const confidence: Record<string, number> = {};
    if (v.confidence) {
      for (const [k, val] of Object.entries(v.confidence)) {
        confidence[k] = clamp01(Number.isFinite(val) ? val : 0);
      }
    }
    return { axisScores, confidence, notes: v.notes ?? {} };
  });

export const ModerationAIResponseSchema = z
  .object({
    ageRating: z.enum(['unreviewed', 'kids_safe', 'teen', 'adult_only']),
    safeForKids: z.boolean(),
    containsNudity: z.boolean(),
    containsPartialNudity: z.boolean(),
    containsSexualContent: z.boolean(),
    containsGraphicViolence: z.boolean(),
    containsDisturbingContent: z.boolean(),
    reviewRequired: z.boolean(),
    confidence: z.number().min(0).max(1).optional(),
    notes: z.string().optional()
  })
  .transform((v) => {
    const confidence = v.confidence !== undefined ? clamp01(v.confidence) : undefined;
    const lowConfidence = confidence !== undefined && confidence < 0.55;
    const ambiguous = v.ageRating === 'unreviewed';
    return {
      ...v,
      confidence,
      reviewRequired: v.reviewRequired || lowConfidence || ambiguous
    };
  });

export type AxisScoringAIResponse = z.infer<typeof AxisScoringAIResponseSchema>;
export type ModerationAIResponse = z.infer<typeof ModerationAIResponseSchema>;
