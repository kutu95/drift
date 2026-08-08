import { useCallback, useState } from 'react';
import { axisAiGuidance, type Axis } from '../../shared/schemas';
import { nowIso, slugify } from '../lib/utils';
import { useAppStore } from '../store/appStore';

function setAxisAiContext(axis: Axis, text: string) {
  const trimmed = text.trim();
  if (!trimmed) {
    axis.aiPrompt = undefined;
    axis.description = undefined;
    return;
  }
  axis.aiPrompt = text;
  axis.description = text;
}

export function AxesPage() {
  const { data, updateData, save } = useAppStore();
  const [saveMsg, setSaveMsg] = useState('');
  const [saving, setSaving] = useState(false);

  const persist = useCallback(async () => {
    setSaving(true);
    setSaveMsg('');
    try {
      await save();
      setSaveMsg('Saved to axes.json');
    } catch (error) {
      setSaveMsg(error instanceof Error ? error.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  }, [save]);

  const patchAxis = useCallback(
    (axisId: string, index: number, patch: (axis: Axis) => void) => {
      updateData((d) => {
        const axis = d.axes.find((a) => a.id === axisId) ?? d.axes[index];
        if (!axis) return;
        patch(axis);
        axis.updatedAt = nowIso();
      });
    },
    [updateData]
  );

  if (!data) return null;
  return (
    <section>
      <h2>Axes</h2>
      <p className='muted small'>
        Axes are kept for reference and future use. Image layout is manual — arrange tiles on the Images tab. Axis
        scoring no longer places images on the grid.
      </p>
      <div className='row gap'>
        <button
          onClick={() =>
            updateData((d) => {
              const t = nowIso();
              d.axes.push({
                id: `axis_${Date.now()}`,
                name: 'New Axis',
                minLabel: 'Low',
                maxLabel: 'High',
                enabled: true,
                createdAt: t,
                updatedAt: t
              });
            })
          }
        >
          Add Axis
        </button>
        <button disabled={saving} onClick={() => void persist()}>
          {saving ? 'Saving…' : 'Save JSON'}
        </button>
        {saveMsg && <span className={`small ${saveMsg.startsWith('Saved') ? 'muted' : 'error'}`}>{saveMsg}</span>}
      </div>

      {data.axes.map((axis, index) => {
        const axisId = axis.id;
        return (
          <div className='card' key={axis.id}>
            <label>
              ID
              <input
                value={axis.id}
                onChange={(e) =>
                  patchAxis(axisId, index, (a) => {
                    a.id = slugify(e.target.value);
                  })
                }
                onBlur={() => void persist()}
              />
            </label>

            <label>
              Name
              <input
                value={axis.name}
                onChange={(e) =>
                  patchAxis(axisId, index, (a) => {
                    a.name = e.target.value;
                  })
                }
                onBlur={() => void persist()}
              />
            </label>

            <label>
              Min Label
              <input
                value={axis.minLabel}
                onChange={(e) =>
                  patchAxis(axisId, index, (a) => {
                    a.minLabel = e.target.value;
                  })
                }
                onBlur={() => void persist()}
              />
            </label>

            <label>
              Max Label
              <input
                value={axis.maxLabel}
                onChange={(e) =>
                  patchAxis(axisId, index, (a) => {
                    a.maxLabel = e.target.value;
                  })
                }
                onBlur={() => void persist()}
              />
            </label>

            <label>
              AI scoring context
              <textarea
                rows={6}
                value={axis.aiPrompt ?? axis.description ?? ''}
                placeholder='Explain what this axis means for the model — what should score toward 0.0 vs 1.0, with examples if helpful.'
                onChange={(e) =>
                  patchAxis(axisId, index, (a) => {
                    setAxisAiContext(a, e.target.value);
                  })
                }
                onBlur={() => void persist()}
              />
            </label>
            {!axisAiGuidance(axis) && (
              <p className='muted small error'>No AI context yet — scoring quality will be weaker until you add guidance.</p>
            )}

            <label className='row gap' style={{ flexDirection: 'row', margin: 0 }}>
              <input
                type='checkbox'
                checked={axis.enabled}
                onChange={(e) => {
                  patchAxis(axisId, index, (a) => {
                    a.enabled = e.target.checked;
                  });
                  void persist();
                }}
              />
              Enabled
            </label>

            <p className='muted'>Axes no longer drive presentation grids.</p>
            <button
              onClick={() => {
                if (confirm('Delete axis?')) {
                  updateData((d) => {
                    d.axes.splice(index, 1);
                  });
                  void persist();
                }
              }}
            >
              Delete
            </button>
          </div>
        );
      })}
    </section>
  );
}
