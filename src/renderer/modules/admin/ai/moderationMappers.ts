import type { ModerationAIResponse } from '../../../../shared/ai/outputs';
import type { Moderation } from '../../../../shared/schemas';

export function moderationFromAiResponse(r: ModerationAIResponse): Moderation {
  return {
    ageRating: r.ageRating,
    safeForKids: r.safeForKids,
    containsNudity: r.containsNudity,
    containsPartialNudity: r.containsPartialNudity,
    containsSexualContent: r.containsSexualContent,
    containsGraphicViolence: r.containsGraphicViolence,
    containsDisturbingContent: r.containsDisturbingContent,
    reviewRequired: r.reviewRequired,
    confidence: r.confidence,
    source: 'ai_initial',
    reviewedByHuman: false,
    reviewedAt: undefined,
    reviewNotes: r.notes
  };
}
