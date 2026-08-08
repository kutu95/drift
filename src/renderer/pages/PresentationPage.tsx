import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { desktopApi } from '../lib/desktopApi';
import { useAppStore } from '../store/appStore';

function preloadDataUrl(src: string): Promise<void> {
  if (!src) return Promise.resolve();
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve();
    img.onerror = () => resolve();
    img.src = src;
  });
}

export function PresentationPage() {
  const { data, selectedLiveImageId, input, setInput, updateData } = useAppStore();
  const [currentFile, setCurrentFile] = useState<string | undefined>(undefined);
  const [currentSrc, setCurrentSrc] = useState<string>('');
  const [previousSrc, setPreviousSrc] = useState<string>('');
  const [previousOpacity, setPreviousOpacity] = useState(0);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [queuedFile, setQueuedFile] = useState<string | undefined>(undefined);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [showExitHint, setShowExitHint] = useState(false);
  const timeoutRef = useRef<number | undefined>(undefined);
  const controlsHideRef = useRef<number | undefined>(undefined);
  const preset =
    data?.transitions.find((p) => p.id === data?.presentation.transitionPresetId) ?? data?.transitions[0];
  const selected = data?.images.find((i) => i.id === selectedLiveImageId);
  const duration = Math.max(preset?.crossfadeMs ?? 500, 250);
  const assetsPath = data?.presentation.imageAssetsPath ?? '';
  const currentStyle = useMemo(() => ({ opacity: 1 } as CSSProperties), []);
  const previousStyle = useMemo(
    () => ({ transition: `opacity ${duration}ms ease`, opacity: previousOpacity } as CSSProperties),
    [duration, previousOpacity]
  );

  const resolveSrc = useCallback(async (file: string) => {
    if (!file) return '';
    if (file.startsWith('http://') || file.startsWith('https://') || file.startsWith('data:')) return file;
    const resolved = await desktopApi.getImageDataUrl(file, assetsPath);
    return resolved.ok && resolved.dataUrl ? resolved.dataUrl : '';
  }, [assetsPath]);

  const startTransition = useCallback(
    async (nextFile: string) => {
      if (!currentFile || nextFile === currentFile) return;
      const nextSrc = await resolveSrc(nextFile);
      if (!nextSrc) return;
      await preloadDataUrl(nextSrc);

      setIsTransitioning(true);
      setPreviousSrc(currentSrc);
      setPreviousOpacity(1);
      setCurrentFile(nextFile);
      setCurrentSrc(nextSrc);

      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          setPreviousOpacity(0);
        });
      });

      if (timeoutRef.current) window.clearTimeout(timeoutRef.current);
      timeoutRef.current = window.setTimeout(() => {
        setPreviousSrc('');
        setPreviousOpacity(0);
        setIsTransitioning(false);
      }, duration + 50);
    },
    [currentFile, currentSrc, duration, resolveSrc]
  );

  useEffect(() => {
    if (!data || !selected?.file) return;

    if (!currentFile) {
      void resolveSrc(selected.file).then((src) => {
        if (!src) return;
        void preloadDataUrl(src).then(() => {
          setCurrentFile(selected.file);
          setCurrentSrc(src);
        });
      });
      return;
    }
    if (selected.file === currentFile) return;
    if (isTransitioning) {
      queueMicrotask(() => setQueuedFile(selected.file));
      return;
    }
    queueMicrotask(() => void startTransition(selected.file));
  }, [data, selected?.file, currentFile, isTransitioning, startTransition, resolveSrc]);

  useEffect(() => {
    if (isTransitioning || !queuedFile || !currentFile || queuedFile === currentFile) return;
    const next = queuedFile;
    queueMicrotask(() => {
      setQueuedFile(undefined);
      void startTransition(next);
    });
  }, [isTransitioning, queuedFile, currentFile, startTransition]);

  useEffect(
    () => () => {
      if (timeoutRef.current) window.clearTimeout(timeoutRef.current);
      if (controlsHideRef.current) window.clearTimeout(controlsHideRef.current);
    },
    []
  );

  useEffect(() => {
    const inExhibition = Boolean(data?.config.exhibitionMode);
    if (!inExhibition) {
      setShowExitHint(false);
      setControlsVisible(true);
      if (controlsHideRef.current) window.clearTimeout(controlsHideRef.current);
      return;
    }
    setShowExitHint(true);
    const hintTimer = window.setTimeout(() => setShowExitHint(false), 10000);
    const scheduleHide = () => {
      if (controlsHideRef.current) window.clearTimeout(controlsHideRef.current);
      controlsHideRef.current = window.setTimeout(() => {
        setControlsVisible(false);
      }, 2000);
    };
    const revealControls = () => {
      setControlsVisible(true);
      scheduleHide();
    };
    revealControls();
    window.addEventListener('mousemove', revealControls);
    window.addEventListener('keydown', revealControls);
    return () => {
      window.removeEventListener('mousemove', revealControls);
      window.removeEventListener('keydown', revealControls);
      if (controlsHideRef.current) window.clearTimeout(controlsHideRef.current);
      window.clearTimeout(hintTimer);
    };
  }, [data?.config.exhibitionMode]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        useAppStore.setState((state) => ({
          data: state.data
            ? { ...state.data, config: { ...state.data.config, exhibitionMode: false } }
            : state.data
        }));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!data) return null;

  return (
    <section
      className='presentation-wrap'
      onMouseMove={(e) => {
        if (data.config.inputMode !== 'debug_mouse') return;
        const r = e.currentTarget.getBoundingClientRect();
        setInput((e.clientX - r.left) / r.width, 1 - (e.clientY - r.top) / r.height, 'debug_mouse');
      }}
    >
      <div className={`row gap overlay-controls ${data.config.exhibitionMode && !controlsVisible ? 'hidden' : ''}`}>
        <button
          onClick={() =>
            updateData((d) => {
              d.config.exhibitionMode = !d.config.exhibitionMode;
            })
          }
        >
          {data.config.exhibitionMode ? 'Exit Exhibition' : 'Enter Exhibition'}
        </button>
        <span>
          x={input.x.toFixed(3)} y={input.y.toFixed(3)}
        </span>
      </div>
      <div className={`presentation-stage ${data.config.exhibitionMode ? 'fullscreen' : ''}`}>
        {showExitHint && data.config.exhibitionMode && (
          <div className='presentation-exit-hint'>
            Exhibition mode — Esc to exit · Ctrl+Shift+A for admin
          </div>
        )}
        {currentSrc ? (
          <>
            <img className='presentation-image current' style={currentStyle} src={currentSrc} alt='' />
            {previousSrc ? (
              <img className='presentation-image previous' style={previousStyle} src={previousSrc} alt='' />
            ) : null}
          </>
        ) : (
          <div className='placeholder'>No eligible image for current theme/input.</div>
        )}
      </div>
    </section>
  );
}
