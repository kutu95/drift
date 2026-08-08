import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import type { ImageItem } from '../../shared/schemas';
import { aiConfigured } from '../../shared/schemas';
import { axisScoringStatus, moderationRunStatus } from '../modules/admin/ai/imageMeta';
import { moderationFromAiResponse } from '../modules/admin/ai/moderationMappers';
import { applyAcceptedModerationRecord } from '../../shared/imageAiMutations';
import { desktopApi } from '../lib/desktopApi';
import { nowIso } from '../lib/utils';
import { useAppStore } from '../store/appStore';

type FilterId =
  | 'all'
  | 'review_required'
  | 'unreviewed_mod'
  | 'nudity'
  | 'adult_only'
  | 'teen'
  | 'ai_failed';

function Thumb({ file, assetsDir }: { file: string; assetsDir: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let a = true;
    queueMicrotask(() => {
      if (!a) return;
      if (!file || file.startsWith('http') || file.startsWith('data:')) {
        setSrc(file.startsWith('http') || file.startsWith('data:') ? file : '');
        return;
      }
      void desktopApi.getImageDataUrl(file, assetsDir).then((res) => {
        if (!a) return;
        setSrc(res.ok && res.dataUrl ? res.dataUrl : '');
      });
    });
    return () => { a = false; };
  }, [file, assetsDir]);
  const style: CSSProperties = { width: 48, height: 48, objectFit: 'cover', borderRadius: 4, background: '#e5e7eb' };
  if (!src) return <div style={style} />;
  return <img alt='' src={src} style={style} />;
}

function matches(img: ImageItem, f: FilterId) {
  if (f === 'all') return true;
  if (f === 'review_required') return img.moderation.reviewRequired;
  if (f === 'unreviewed_mod') return img.moderation.ageRating === 'unreviewed';
  if (f === 'nudity') return img.moderation.containsNudity || img.moderation.containsPartialNudity;
  if (f === 'adult_only') return img.moderation.ageRating === 'adult_only';
  if (f === 'teen') return img.moderation.ageRating === 'teen';
  if (f === 'ai_failed') return axisScoringStatus(img) === 'failed' || moderationRunStatus(img) === 'failed';
  return true;
}

export function AiReviewPage() {
  const { data, updateData, save, setTab } = useAppStore();
  const [filter, setFilter] = useState<FilterId>('review_required');
  const [sort, setSort] = useState<'title' | 'updatedAt'>('updatedAt');
  const [selectedId, setSelectedId] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  const rows = useMemo(() => {
    if (!data) return [];
    const list = data.images.filter((i) => matches(i, filter));
    return list.sort((a, b) => {
      if (sort === 'title') return a.title.localeCompare(b.title);
      return b.updatedAt.localeCompare(a.updatedAt);
    });
  }, [data, filter, sort]);

  const effectiveSelectedId = useMemo(() => {
    if (rows.length === 0) return undefined;
    if (selectedId && rows.some((r) => r.id === selectedId)) return selectedId;
    return rows[0].id;
  }, [rows, selectedId]);

  const selected = rows.find((r) => r.id === effectiveSelectedId);

  const runModeration = async () => {
    if (!data || !selected || !aiConfigured(data.config)) return;
    setBusy(true);
    try {
      const res = await desktopApi.aiModerate({ imageId: selected.id });
      if (!res.ok) return;
      updateData((d) => {
        const i = d.images.find((x) => x.id === selected.id);
        if (!i) return;
        applyAcceptedModerationRecord(i, moderationFromAiResponse(res.moderation), res.model);
      });
      await save();
    } finally {
      setBusy(false);
    }
  };

  if (!data) return null;

  return (
    <section>
      <h2>AI review queue</h2>
      <p className='muted small'>Human review stays central: AI suggests, you decide. Use the side panel for quick clears or jump to the full editor.</p>
      <div className='row gap' style={{ flexWrap: 'wrap', marginBottom: 12 }}>
        <label>
          Filter
          <select value={filter} onChange={(e) => setFilter(e.target.value as FilterId)}>
            <option value='all'>All images</option>
            <option value='review_required'>reviewRequired</option>
            <option value='unreviewed_mod'>Unreviewed moderation</option>
            <option value='nudity'>Contains nudity / partial</option>
            <option value='adult_only'>adult_only</option>
            <option value='teen'>teen</option>
            <option value='ai_failed'>Failed AI processing</option>
          </select>
        </label>
        <label>
          Sort
          <select value={sort} onChange={(e) => setSort(e.target.value as 'title' | 'updatedAt')}>
            <option value='updatedAt'>Updated (newest)</option>
            <option value='title'>Title</option>
          </select>
        </label>
        <button type='button' onClick={() => setTab('images')}>
          Open Images screen
        </button>
      </div>

      <div className='split'>
        <div style={{ overflow: 'auto', maxHeight: '70vh' }}>
          <table>
            <thead>
              <tr>
                <th>Thumb</th>
                <th>Title</th>
                <th>Flags</th>
                <th>AI</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((img) => (
                <tr key={img.id} className={selected?.id === img.id ? 'selected-row' : ''} onClick={() => setSelectedId(img.id)}>
                  <td>
                    <Thumb file={img.file} assetsDir={data.presentation.imageAssetsPath} />
                  </td>
                  <td>{img.title}</td>
                  <td>
                    <span className='small'>{img.moderation.ageRating}</span>
                    {img.moderation.containsNudity && <span className='small' style={{ color: '#b91c1c' }}> · nudity</span>}
                    {img.moderation.reviewRequired && <span className='small'> · review</span>}
                  </td>
                  <td className='small muted'>
                    ax:{axisScoringStatus(img)} / mod:{moderationRunStatus(img)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && <p className='muted'>No images match this filter.</p>}
        </div>

        {selected && (
          <div className='card' style={{ minWidth: 280 }}>
            <h3>{selected.title}</h3>
            <p className='small muted'>{selected.file}</p>
            <pre className='small' style={{ maxHeight: 200, overflow: 'auto', background: '#f3f4f6', padding: 8 }}>
              {JSON.stringify(selected.moderation, null, 2)}
            </pre>
            <p className='small muted'>Axis AI notes</p>
            <pre className='small' style={{ maxHeight: 120, overflow: 'auto', background: '#f3f4f6', padding: 8 }}>
              {JSON.stringify(selected.aiAnalysis, null, 2)}
            </pre>
            <div className='row gap'>
              <button type='button' disabled={!aiConfigured(data.config) || busy} onClick={() => void runModeration()}>
                Re-run moderation
              </button>
              <button
                type='button'
                onClick={() => {
                  updateData((d) => {
                    const i = d.images.find((x) => x.id === selected.id);
                    if (!i) return;
                    i.moderation = { ...i.moderation, reviewRequired: false, reviewedByHuman: true, reviewedAt: nowIso(), source: 'manual' };
                    i.updatedAt = nowIso();
                  });
                  void save();
                }}
              >
                Quick clear review flag
              </button>
              <button type='button' onClick={() => setTab('images')}>
                Edit in Images
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
