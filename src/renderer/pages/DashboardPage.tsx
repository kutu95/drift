import { useMemo } from 'react';
import { useAppStore } from '../store/appStore';

export function DashboardPage() {
  const { data, input, selectedLiveImageId, setTab } = useAppStore();
  const stats = useMemo(() => {
    if (!data) return null;
    const placed = Object.keys(data.presentation.placements ?? {}).length;
    const unplaced = data.images.filter((img) => !data.presentation.placements?.[img.id]).length;
    return { placed, unplaced, library: data.images.length };
  }, [data]);

  if (!data) return null;
  const presetId = data.presentation.transitionPresetId ?? 'None';
  return (
    <section>
      <h2>Dashboard</h2>
      <div className='grid3'>
        <div className='card'>
          <h3>Library images</h3>
          <p>{data.images.length}</p>
        </div>
        <div className='card'>
          <h3>On active grid</h3>
          <p>{stats?.placed ?? 0}</p>
        </div>
        <div className='card'>
          <h3>Presentations</h3>
          <p>{data.presentations.length}</p>
        </div>
      </div>
      {stats && (
        <div className='card'>
          <h3>Collection snapshot</h3>
          <ul className='small'>
            <li>
              Theme “{data.presentation.theme.name}”: {stats.placed} placed, {stats.unplaced} in library not on this
              grid
            </li>
          </ul>
          <div className='row gap'>
            <button type='button' onClick={() => setTab('images')}>
              Open Images
            </button>
          </div>
        </div>
      )}
      <div className='card'>
        <h3>Current runtime</h3>
        <p>
          Presentation: {data.presentation.name} | Theme: {data.presentation.theme.name} | Preset: {presetId} | Input:{' '}
          {data.config.inputMode}
        </p>
        <p>
          Live input: x={input.x.toFixed(3)} y={input.y.toFixed(3)} | Selected image: {selectedLiveImageId ?? 'None'}
        </p>
      </div>
    </section>
  );
}
