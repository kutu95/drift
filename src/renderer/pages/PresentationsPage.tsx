import { useState } from 'react';
import { createStarterPresentation } from '../../shared/schemas';
import { nowIso, slugify } from '../lib/utils';
import { useAppStore } from '../store/appStore';

export function PresentationsPage() {
  const { data, dataPaths, updateData, switchPresentation, createPresentation, deletePresentation, save } = useAppStore();
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!data) return null;

  const activePreset =
    data.transitions.find((p) => p.id === data.presentation.transitionPresetId) ?? data.transitions[0];

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Operation failed');
    } finally {
      setBusy(false);
    }
  };

  const libraryAssetsPath = () => {
    const imagesDir = dataPaths?.imagesDir;
    if (imagesDir) return imagesDir.replace(/\\/g, '/');
    const root = dataPaths?.dataDir ?? 'data';
    return `${root}/library/assets`.replace(/\\/g, '/');
  };

  return (
    <section>
      <h2>Presentations</h2>
      <p className='muted small'>
        Each presentation is one grid with its own theme label and placements. Images live in a shared library and can
        appear on multiple grids.
      </p>

      <div className='card'>
        <h3>All presentations</h3>
        <ul>
          {data.presentations.map((p) => (
            <li key={p.id} className='row gap' style={{ marginBottom: '0.5rem' }}>
              <span>
                {p.name}{' '}
                <span className='muted small'>
                  ({p.id}
                  {p.themeName ? ` · ${p.themeName}` : ''})
                </span>
                {p.id === data.presentation.id ? ' — active' : ''}
              </span>
              {p.id !== data.presentation.id && (
                <button disabled={busy} onClick={() => void run(() => switchPresentation(p.id))}>
                  Switch
                </button>
              )}
              <button
                disabled={busy || data.presentations.length <= 1}
                onClick={() => {
                  if (!confirm(`Delete presentation "${p.name}" and its grid placements? Library images are kept.`))
                    return;
                  void run(() => deletePresentation(p.id));
                }}
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
        <div className='row gap'>
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder='New presentation name'
          />
          <button
            disabled={busy || !newName.trim()}
            onClick={() => {
              const name = newName.trim();
              const id = slugify(name) || `pres_${Date.now()}`;
              if (data.presentations.some((p) => p.id === id)) {
                setError(`Presentation id "${id}" already exists`);
                return;
              }
              const t = nowIso();
              const presentation = createStarterPresentation(id, name, libraryAssetsPath(), t);
              void run(async () => {
                await createPresentation(presentation);
                setNewName('');
              });
            }}
          >
            Create
          </button>
        </div>
        {error && <p className='error'>{error}</p>}
      </div>

      <div className='card'>
        <h3>Active: {data.presentation.name}</h3>
        <label>
          Name
          <input
            value={data.presentation.name}
            onChange={(e) =>
              updateData((d) => {
                d.presentation.name = e.target.value;
              })
            }
          />
        </label>

        <label>
          Theme label
          <input
            value={data.presentation.theme.name}
            onChange={(e) =>
              updateData((d) => {
                d.presentation.theme.name = e.target.value || d.presentation.name;
              })
            }
          />
        </label>

        <label>
          Transition preset
          <select
            value={data.presentation.transitionPresetId ?? activePreset?.id ?? ''}
            onChange={(e) =>
              updateData((d) => {
                d.presentation.transitionPresetId = e.target.value;
              })
            }
          >
            {data.transitions.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>

        <p className='muted small'>
          Shared library assets: <code>{data.presentation.imageAssetsPath}</code>
        </p>
      </div>

      <div className='card'>
        <h3>Kinect capture area</h3>
        <p className='muted small'>
          Physical zone in metres for this presentation. Movement inside the zone maps to full 0..1 input range.
        </p>
        <label className='row gap'>
          <input
            type='checkbox'
            checked={data.presentation.captureArea.enabled}
            onChange={(e) =>
              updateData((d) => {
                d.presentation.captureArea.enabled = e.target.checked;
              })
            }
          />
          Enable capture area remap
        </label>
        <div className='grid3'>
          <label>
            Capture width (m)
            <input
              type='number'
              min={0.1}
              max={10}
              step={0.1}
              value={data.presentation.captureArea.widthMeters}
              onChange={(e) =>
                updateData((d) => {
                  d.presentation.captureArea.widthMeters = Math.max(0.1, Math.min(10, Number(e.target.value) || 2));
                })
              }
            />
          </label>
          <label>
            Front edge distance (m)
            <input
              type='number'
              min={0}
              max={10}
              step={0.1}
              value={data.presentation.captureArea.frontEdgeMeters}
              onChange={(e) =>
                updateData((d) => {
                  d.presentation.captureArea.frontEdgeMeters = Math.max(0, Math.min(10, Number(e.target.value) || 1.5));
                })
              }
            />
          </label>
        </div>
      </div>

      <div className='row gap'>
        <button disabled={busy} onClick={() => void save()}>
          Save
        </button>
      </div>
    </section>
  );
}
