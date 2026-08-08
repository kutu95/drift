import type { ImageItem } from './schemas.js';

export type ExhibitionFilterMode = 'unrestricted' | 'public_safe' | 'kids_safe';

export type AdminPreviewModerationFilter =
  | 'all'
  | 'hide_adult_only'
  | 'hide_teen_and_adult'
  | 'hide_review_required'
  | 'hide_nudity';

/** When moderation is absent on disk, treat as unreviewed for display only — do not auto-flag reviewRequired in stored data. */
export function imageModerationSnapshot(img: ImageItem) {
  return img.moderation;
}

export function passesExhibitionFilter(img: ImageItem, mode: ExhibitionFilterMode): boolean {
  if (mode === 'unrestricted') return true;
  const m = img.moderation;
  if (m.ageRating === 'unreviewed') return false;
  if (m.reviewRequired) return false;
  if (mode === 'public_safe') {
    if (m.ageRating === 'adult_only') return false;
    return true;
  }
  // kids_safe
  if (m.ageRating === 'teen' || m.ageRating === 'adult_only') return false;
  if (m.containsNudity || m.containsPartialNudity) return false;
  return true;
}

export function passesAdminPreviewModerationFilter(img: ImageItem, filter: AdminPreviewModerationFilter): boolean {
  if (filter === 'all') return true;
  const m = img.moderation;
  if (filter === 'hide_adult_only' && m.ageRating === 'adult_only') return false;
  if (filter === 'hide_teen_and_adult' && (m.ageRating === 'teen' || m.ageRating === 'adult_only')) return false;
  if (filter === 'hide_review_required' && m.reviewRequired) return false;
  if (filter === 'hide_nudity' && (m.containsNudity || m.containsPartialNudity)) return false;
  return true;
}
