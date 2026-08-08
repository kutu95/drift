import { useState } from 'react';
import type { ModerationAIResponse } from '../../../../shared/ai/outputs';
import { applyAcceptedModerationRecord, markModerationHumanReviewed } from '../../../../shared/imageAiMutations';
import type { DataBundle, ImageItem, Moderation } from '../../../../shared/schemas';
import { aiConfigured, defaultAiSettings } from '../../../../shared/schemas';
import { desktopApi } from '../../../lib/desktopApi';
import { nowIso } from '../../../lib/utils';
import { moderationFromAiResponse } from './moderationMappers';

type Props = {
  data: DataBundle;
  image: ImageItem;
  updateData: (fn: (d: DataBundle) => void) => void;
  save: () => Promise<void>;
};

function patchModeration(updateData: Props['updateData'], imageId: string, patch: Partial<Moderation>) {
  updateData((d) => {
    const i = d.images.find((x) => x.id === imageId);
    if (!i) return;
    const prev = i.moderation;
    const nextSource: Moderation['source'] =
      prev.source === 'ai_initial' || prev.source === 'ai_plus_manual' ? 'ai_plus_manual' : 'manual';
    i.moderation = { ...prev, ...patch, source: nextSource };
    i.updatedAt = nowIso();
  });
}

export function ImageModerationPanel({ data, image, updateData, save }: Props) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [lastAi, setLastAi] = useState<ModerationAIResponse | null>(null);
  const [lastModel, setLastModel] = useState('');
  const configured = aiConfigured(data.config);
  const aiSettings = defaultAiSettings();
  const m = image.moderation;

  const warn =
    m.ageRating === 'adult_only' || m.containsNudity || m.reviewRequired
      ? 'Moderation warning: this record is flagged for adult content, nudity, or required review.'
      : '';

  const runMod = async () => {
    if (!configured) return;
    setBusy(true);
    setMsg('');
    setLastAi(null);
    const t = nowIso();
    updateData((d) => {
      const i = d.images.find((x) => x.id === image.id);
      if (!i) return;
      i.aiAnalysis = {
        ...i.aiAnalysis,
        moderation: { status: 'pending', lastRunAt: t, model: aiSettings.moderationModel }
      };
      i.updatedAt = t;
    });
    try {
      const res = await desktopApi.aiModerate({ imageId: image.id });
      if (!res.ok) {
        updateData((d) => {
          const i = d.images.find((x) => x.id === image.id);
          if (!i) return;
          i.aiAnalysis = {
            ...i.aiAnalysis,
            moderation: { status: 'failed', lastRunAt: nowIso(), model: aiSettings.moderationModel, notes: res.error }
          };
          i.updatedAt = nowIso();
        });
        setMsg(res.error);
        return;
      }
      setLastAi(res.moderation);
      setLastModel(res.model);
      updateData((d) => {
        const i = d.images.find((x) => x.id === image.id);
        if (!i) return;
        i.aiAnalysis = {
          ...i.aiAnalysis,
          moderation: {
            status: 'completed',
            lastRunAt: nowIso(),
            model: res.model,
            notes: res.moderation.notes ?? 'AI moderation complete — accept to persist.'
          }
        };
        i.updatedAt = nowIso();
      });
      setMsg('Moderation model returned JSON. Review, then accept or edit manually.');
      await save();
    } finally {
      setBusy(false);
    }
  };

  const acceptAi = () => {
    if (!lastAi) {
      setMsg('Run AI moderation first.');
      return;
    }
    updateData((d) => {
      const i = d.images.find((x) => x.id === image.id);
      if (!i) return;
      applyAcceptedModerationRecord(i, moderationFromAiResponse(lastAi), lastModel || aiSettings.moderationModel);
    });
    void save();
    setMsg('Accepted AI moderation into the image record.');
  };

  return (
    <div className='card'>
      <h4>Moderation / safety</h4>
      {warn && (
        <p style={{ padding: 8, background: '#fef3c7', borderRadius: 6, color: '#92400e' }}>{warn}</p>
      )}
      {!configured && <p className='muted small'>Configure AI in Settings to run automated moderation.</p>}
      <label>
        Age rating
        <select
          value={m.ageRating}
          onChange={(e) => {
            patchModeration(updateData, image.id, { ageRating: e.target.value as Moderation['ageRating'] });
            void save();
          }}
        >
          <option value='unreviewed'>unreviewed</option>
          <option value='kids_safe'>kids_safe</option>
          <option value='teen'>teen</option>
          <option value='adult_only'>adult_only</option>
        </select>
      </label>
      {(
        [
          ['safeForKids', 'Safe for kids'],
          ['containsNudity', 'Contains nudity'],
          ['containsPartialNudity', 'Contains partial nudity'],
          ['containsSexualContent', 'Contains sexual content'],
          ['containsGraphicViolence', 'Contains graphic violence'],
          ['containsDisturbingContent', 'Contains disturbing content'],
          ['reviewRequired', 'Review required']
        ] as const
      ).map(([key, label]) => (
        <label key={key} className='row gap'>
          <input
            type='checkbox'
            checked={Boolean(m[key])}
            onChange={(e) => {
              patchModeration(updateData, image.id, { [key]: e.target.checked } as Partial<Moderation>);
              void save();
            }}
          />
          {label}
        </label>
      ))}
      <label>
        Confidence (0–1)
        <input
          type='number'
          step={0.01}
          min={0}
          max={1}
          value={m.confidence ?? ''}
          placeholder='optional'
          onChange={(e) => {
            const v = e.target.value === '' ? undefined : Number(e.target.value);
            patchModeration(updateData, image.id, { confidence: v });
            void save();
          }}
        />
      </label>
      <p className='small muted'>
        Source: {m.source} | Human reviewed: {m.reviewedByHuman ? 'yes' : 'no'}
        {m.reviewedAt ? ` at ${m.reviewedAt}` : ''}
      </p>
      <label>
        Review notes
        <textarea
          value={m.reviewNotes ?? ''}
          onChange={(e) => {
            patchModeration(updateData, image.id, { reviewNotes: e.target.value });
            void save();
          }}
          rows={3}
        />
      </label>
      {lastAi && (
        <div className='card'>
          <h5>Latest AI moderation JSON</h5>
          <pre className='small' style={{ whiteSpace: 'pre-wrap' }}>{JSON.stringify(lastAi, null, 2)}</pre>
        </div>
      )}
      <div className='row gap'>
        <button type='button' disabled={!configured || busy} onClick={() => void runMod()}>
          {busy ? 'Running…' : 'Run moderation on this image'}
        </button>
        <button type='button' disabled={!configured || !lastAi} onClick={() => acceptAi()}>
          Accept AI moderation
        </button>
        <button
          type='button'
          onClick={() => {
            updateData((d) => {
              const i = d.images.find((x) => x.id === image.id);
              if (!i) return;
              markModerationHumanReviewed(i, i.moderation.reviewNotes);
            });
            void save();
          }}
        >
          Mark human reviewed
        </button>
      </div>
      {msg && <p className='muted'>{msg}</p>}
    </div>
  );
}
