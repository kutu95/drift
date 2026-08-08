import { type CSSProperties, useEffect, useMemo, useState } from 'react';
import { getThemeLayoutEntries } from '../../shared/engine';
import { desktopApi } from '../lib/desktopApi';
import { clamp01 } from '../lib/utils';
import { useAppStore } from '../store/appStore';

function MapImageThumb({
  file,
  assetsDir,
  alt,
  className,
  style
}: {
  file: string;
  assetsDir: string;
  alt: string;
  className?: string;
  style?: CSSProperties;
}) {
  const [src, setSrc] = useState('');
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      setHidden(false);

      if (!file) {
        setSrc('');
        return;
      }
      if (file.startsWith('http://') || file.startsWith('https://') || file.startsWith('data:')) {
        setSrc(file);
        return;
      }

      void desktopApi.getImageDataUrl(file, assetsDir).then((res) => {
        if (!active) return;
        if (res.ok && res.dataUrl) setSrc(res.dataUrl);
        else setSrc('');
      });
    });
    return () => {
      active = false;
    };
  }, [file, assetsDir]);

  if (!src || hidden) return null;
  return <img src={src} alt={alt} className={className} style={style} onError={() => setHidden(true)} />;
}

export function LiveMonitorPage() {
  const {
    data,
    input,
    selectedLiveImageId,
    kinectStatus,
    setInput,
    updateData,
    connectKinect,
    disconnectKinect
  } = useAppStore();
  const [showMapImages, setShowMapImages] = useState(false);

  const themeName = data?.presentation.theme.name;
  const previewImages = useMemo(() => {
    if (!data) return [];
    return data.images.filter((img) => img.enabled);
  }, [data]);

  const scoreLayout = useMemo(
    () =>
      data
        ? getThemeLayoutEntries(previewImages, {
            exhibitionFilterMode: 'unrestricted',
            placements: data.presentation.placements
          })
        : new Map(),
    [data, previewImages]
  );

  if (!data) return null;

  return (
    <section>
      <h2>Live Monitor</h2>
      <p>
        Input mode: {data.config.inputMode} | Theme: {themeName ?? 'None'} | Selected image:{' '}
        {selectedLiveImageId ?? 'None'}
      </p>
      <p>
        Normalized x={input.x.toFixed(3)} y={input.y.toFixed(3)} | Kinect WS:{' '}
        {kinectStatus.connected ? 'Connected' : 'Disconnected'}
      </p>
      <div className='row gap' style={{ flexWrap: 'wrap' }}>
        <label>
          Mode
          <select
            value={data.config.inputMode}
            onChange={(e) =>
              updateData((d) => {
                d.config.inputMode = e.target.value as 'debug_mouse' | 'kinect_websocket';
              })
            }
          >
            <option value='debug_mouse'>Debug Mouse</option>
            <option value='kinect_websocket'>Kinect v2 WebSocket</option>
          </select>
        </label>
        <label>
          Preset
          <select
            value={data.presentation.transitionPresetId ?? ''}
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
      </div>
      <div className='card'>
        <h3>Kinect v2 WebSocket</h3>
        <p>Start DriftKinectBridge first, then connect to its WebSocket URL.</p>
        <label>
          URL
          <input
            type='text'
            value={data.config.kinect.websocketUrl}
            onChange={(e) =>
              updateData((d) => {
                d.config.kinect.websocketUrl = e.target.value;
              })
            }
            placeholder='ws://127.0.0.1:8765/'
          />
        </label>
        <div className='row gap'>
          <button onClick={() => connectKinect(data.config.kinect.websocketUrl || 'ws://127.0.0.1:8765/')}>
            Connect
          </button>
          <button onClick={() => disconnectKinect()}>Disconnect</button>
        </div>
        {kinectStatus.lastError && <p>{kinectStatus.lastError}</p>}
      </div>
      {themeName && (
        <>
          <label className='toggle-switch row gap'>
            <input
              type='checkbox'
              checked={showMapImages}
              onChange={(e) => setShowMapImages(e.target.checked)}
            />
            <span className='toggle-track' aria-hidden='true' />
            Show images on map
          </label>
          <div
            className='map'
            onMouseMove={(e) => {
              if (data.config.inputMode !== 'debug_mouse') return;
              const r = e.currentTarget.getBoundingClientRect();
              const x = clamp01((e.clientX - r.left) / r.width);
              const y = clamp01(1 - (e.clientY - r.top) / r.height);
              setInput(x, y, 'debug_mouse');
            }}
          >
            <div className='axis-label top'>Top</div>
            <div className='axis-label right'>Right</div>
            <div className='axis-label left'>Left</div>
            <div className='axis-label bottom'>Bottom</div>
            {showMapImages
              ? previewImages.map((img) => {
                  const pos = scoreLayout.get(img.id);
                  if (!pos) return null;
                  const cellWidth = 100 / pos.cols;
                  const cellHeight = 100 / pos.rows;
                  return (
                    <div
                      key={img.id}
                      className={`map-image ${selectedLiveImageId === img.id ? 'selected' : ''}`}
                      style={{
                        left: `${pos.x * 100}%`,
                        top: `${pos.y * 100}%`,
                        width: `${cellWidth}%`,
                        height: `${cellHeight}%`,
                        transform: 'translate(-50%, -50%)'
                      }}
                      title={img.title}
                    >
                      <MapImageThumb
                        file={img.file}
                        assetsDir={data.presentation.imageAssetsPath}
                        alt={img.title}
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      />
                    </div>
                  );
                })
              : previewImages.map((img) => {
                  const pos = scoreLayout.get(img.id);
                  if (!pos) return null;
                  return (
                    <div
                      key={img.id}
                      className={`point ${selectedLiveImageId === img.id ? 'selected' : ''}`}
                      style={{ left: `${pos.x * 100}%`, top: `${pos.y * 100}%` }}
                      title={img.title}
                    />
                  );
                })}
            <span
              className='crosshair'
              style={{ left: `${input.x * 100}%`, top: `${(1 - input.y) * 100}%` }}
            />
          </div>
        </>
      )}
    </section>
  );
}
