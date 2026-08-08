import type { CSSProperties } from 'react';
import type { ImageItem } from '../../../../shared/schemas';
import { axisScoringStatus, moderationRunStatus } from './imageMeta';

const pill: CSSProperties = {
  display: 'inline-block',
  fontSize: 10,
  padding: '2px 6px',
  borderRadius: 4,
  marginRight: 4,
  background: '#e5e7eb',
  color: '#111827'
};

export function ImageAiBadges({ img }: { img: ImageItem }) {
  const ax = axisScoringStatus(img);
  const mod = moderationRunStatus(img);
  const m = img.moderation;
  return (
    <span style={{ whiteSpace: 'normal' }}>
      <span style={pill} title='Axis AI status'>Ax:{ax}</span>
      <span style={pill} title='Moderation AI status'>Mod:{mod}</span>
      <span style={pill}>{m.ageRating}</span>
      {m.containsNudity && <span style={{ ...pill, background: '#fecaca', fontWeight: 600 }}>nudity</span>}
      {m.reviewRequired && <span style={{ ...pill, background: '#fde68a' }}>review</span>}
    </span>
  );
}
