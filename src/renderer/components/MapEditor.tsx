import type { ImageItem, Theme } from '../../shared/schemas';
import { themeMapPosition } from '../../shared/engine';
import { clamp01 } from '../lib/utils';

type Props = {
  theme: Theme;
  images: ImageItem[];
  selectedId?: string;
  onSelect: (id: string) => void;
  onMove: (id: string, x: number, y: number) => void;
  marker?: { x: number; y: number };
};

export function MapEditor({ theme, images, selectedId, onSelect, onMove, marker }: Props) {
  return (
    <div className='map'>
      <div className='axis-label top'>{theme.axisYId} (0.0)</div>
      <div className='axis-label right'>{theme.axisXId} (1.0)</div>
      <div className='axis-label left'>{theme.axisXId} (0.0)</div>
      <div className='axis-label bottom'>{theme.axisYId} (1.0)</div>
      {images
        .filter((img) => img.enabled)
        .map((img) => {
          const xScore = clamp01(img.axisScores[theme.axisXId] ?? 0.5);
          const yScore = clamp01(img.axisScores[theme.axisYId] ?? 0.5);
          const pos = themeMapPosition(xScore, yScore);
          return (
            <div
              key={img.id}
              className={`point ${selectedId === img.id ? 'selected' : ''}`}
              style={{ left: `${pos.x * 100}%`, top: `${pos.y * 100}%` }}
              title={img.title}
              onMouseDown={(event) => {
                event.preventDefault();
                onSelect(img.id);
                const target = event.currentTarget.parentElement;
                if (!target) return;
                const move = (e: MouseEvent) => {
                  const r = target.getBoundingClientRect();
                  const nx = clamp01((e.clientX - r.left) / r.width);
                  const ny = clamp01((e.clientY - r.top) / r.height);
                  onMove(img.id, nx, ny);
                };
                const up = () => {
                  window.removeEventListener('mousemove', move);
                  window.removeEventListener('mouseup', up);
                };
                window.addEventListener('mousemove', move);
                window.addEventListener('mouseup', up);
              }}
            />
          );
        })}
      {marker && <span className='crosshair' style={{ left: `${marker.x * 100}%`, top: `${marker.y * 100}%` }} />}
    </div>
  );
}
