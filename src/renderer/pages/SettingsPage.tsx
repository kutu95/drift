import { useAppStore } from '../store/appStore';

export function SettingsPage() {
  const { data, updateData, save } = useAppStore();

  if (!data) return null;

  return (
    <section>
      <h2>Settings</h2>
      <p className='muted small'>
        Per-presentation options (theme axes, assets folder, capture area, transition preset) are on the Presentations tab.
        Transition preset definitions are on the Transitions tab.
      </p>

      <div className='card'>
        <h3>Input</h3>
        <label>
          Input mode
          <select
            value={data.config.inputMode}
            onChange={(e) =>
              updateData((d) => {
                d.config.inputMode = e.target.value as 'debug_mouse' | 'kinect_websocket';
              })
            }
          >
            <option value='debug_mouse'>Debug mouse</option>
            <option value='kinect_websocket'>Kinect v2 WebSocket</option>
          </select>
        </label>
        <label>
          Kinect WebSocket URL
          <input
            value={data.config.kinect.websocketUrl}
            onChange={(e) =>
              updateData((d) => {
                d.config.kinect.websocketUrl = e.target.value;
              })
            }
            placeholder='ws://127.0.0.1:8765/'
          />
        </label>
      </div>

      <div className='card'>
        <h3>PhotoPrism</h3>
        <label>
          PhotoPrism URL
          <input
            value={data.config.photoPrism?.baseUrl ?? ''}
            onChange={(e) =>
              updateData((d) => {
                d.config.photoPrism = { ...(d.config.photoPrism ?? { baseUrl: '' }), baseUrl: e.target.value };
              })
            }
            placeholder='http://localhost:2342'
          />
        </label>
        <label>
          PhotoPrism API key
          <input
            value={data.config.photoPrism?.apiKey ?? ''}
            onChange={(e) =>
              updateData((d) => {
                d.config.photoPrism = { ...(d.config.photoPrism ?? { baseUrl: '' }), apiKey: e.target.value || undefined };
              })
            }
            placeholder='optional'
          />
        </label>
      </div>

      <div className='row gap'>
        <button onClick={() => void save()}>Save settings</button>
      </div>
    </section>
  );
}
