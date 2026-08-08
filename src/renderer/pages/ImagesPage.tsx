import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { defaultModeration, type ImageItem } from '../../shared/schemas';
import {
  getThemeLayoutEntries,
  listEmptyLayoutCells,
  moveImageToLayoutSlot,
  placeImageOnGrid,
  removeImageFromGrid,
  resolveGridMeta,
  sanitizePlacements,
  swapImageLayoutSlots
} from '../../shared/engine';
import { desktopApi } from '../lib/desktopApi';
import { nowIso, slugify } from '../lib/utils';
import { useAppStore } from '../store/appStore';

type PhotoPrismAlbum = { id: string; title: string; thumbToken?: string; photoCount?: number };

function LocalImage({
  file,
  assetsDir,
  alt,
  style,
  fallback = 'hide'
}: {
  file: string;
  assetsDir: string;
  alt: string;
  style: CSSProperties;
  fallback?: 'hide' | 'placeholder';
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
    return () => { active = false; };
  }, [file, assetsDir]);

  if (!src || hidden) {
    if (fallback === 'placeholder') return <div className='image-card-thumb-placeholder'>No preview</div>;
    return null;
  }
  return <img src={src} alt={alt} style={style} onError={() => setHidden(true)} />;
}

function PhotoPrismThumb({ baseUrl, thumbToken, thumbUrl, apiKey, alt }: { baseUrl: string; thumbToken?: string; thumbUrl?: string; apiKey?: string; alt: string }) {
  const [src, setSrc] = useState('');
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      setHidden(false);
      if (!thumbUrl && !thumbToken) {
        setSrc('');
        return;
      }
      void desktopApi.photoPrismThumbDataUrl({ baseUrl, thumbToken, thumbUrl, apiKey }).then((res) => {
        if (!active) return;
        if (res.ok && res.dataUrl) setSrc(res.dataUrl);
        else setSrc('');
      });
    });
    return () => { active = false; };
  }, [baseUrl, thumbToken, thumbUrl, apiKey]);

  if (!src || hidden) return <div style={{ width: 72, height: 72, borderRadius: 6, background: '#e5e7eb' }} />;
  return <img src={src} alt={alt} style={{ width: 72, height: 72, objectFit: 'cover', borderRadius: 6, background: '#e5e7eb' }} onError={() => setHidden(true)} />;
}

export function ImagesPage() {
  const { data, selectedImageId, selectImage, updateData, save } = useAppStore();
  const [photoPrismId, setPhotoPrismId] = useState('');
  const [photoPrismAlbumQuery, setPhotoPrismAlbumQuery] = useState('');
  const [photoPrismAlbums, setPhotoPrismAlbums] = useState<PhotoPrismAlbum[]>([]);
  const [photoPrismStatus, setPhotoPrismStatus] = useState('');
  const [photoPrismAlbumsLoading, setPhotoPrismAlbumsLoading] = useState(false);
  const [previewErrored, setPreviewErrored] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [searchQuery, setSearchQuery] = useState('');
  const [showEnabledOnly, setShowEnabledOnly] = useState(false);

  const toggleSelect = useCallback((id: string, next?: boolean) => {
    setSelectedIds((prev) => {
      const n = new Set(prev);
      const on = next ?? !n.has(id);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });
  }, []);

  const selected = useMemo(() => {
    if (!data?.images.length || !selectedImageId) return undefined;
    return data.images.find((i) => i.id === selectedImageId);
  }, [data, selectedImageId]);

  const selectedPreviewSrc = useMemo(() => (selected ? selected.file : ''), [selected]);
  useEffect(() => {
    queueMicrotask(() => setPreviewErrored(false));
  }, [selected?.id, selected?.file]);

  const filteredImages = useMemo(() => {
    if (!data) return [];
    let list = data.images;
    if (showEnabledOnly) list = list.filter((i) => i.enabled);
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (i) =>
          i.title.toLowerCase().includes(q) ||
          i.file.toLowerCase().includes(q) ||
          (i.tags ?? []).some((t) => t.toLowerCase().includes(q))
      );
    }
    return list;
  }, [data, searchQuery, showEnabledOnly]);

  const allFilteredSelected = filteredImages.length > 0 && filteredImages.every((i) => selectedIds.has(i.id));

  const toggleSelectAllFiltered = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        for (const img of filteredImages) next.delete(img.id);
      } else {
        for (const img of filteredImages) next.add(img.id);
      }
      return next;
    });
  };

  const themeName = data?.presentation.theme.name;

  const [dragSourceId, setDragSourceId] = useState<string | undefined>();
  const [dropTargetId, setDropTargetId] = useState<string | undefined>();
  const [dropTargetCell, setDropTargetCell] = useState<{ col: number; row: number } | undefined>();
  const dragSourceRef = useRef<string | undefined>(undefined);
  const dragMovedRef = useRef(false);
  const pointerOriginRef = useRef<{ x: number; y: number } | null>(null);
  const suppressClickRef = useRef(false);
  const mapRef = useRef<HTMLDivElement | null>(null);

  const placements = data?.presentation.placements ?? {};

  const layoutEntries = useMemo(
    () =>
      data
        ? getThemeLayoutEntries(data.images, {
            includeDisabled: true,
            placements: data.presentation.placements,
            minSide: 3
          })
        : new Map(),
    [data]
  );

  const placementCount = useMemo(() => Object.keys(placements).length, [placements]);

  // Drop stale placements when images or grid size change.
  useEffect(() => {
    if (!data) return;
    const meta = resolveGridMeta(data.images, data.presentation.placements ?? {}, {
      includeDisabled: true,
      minSide: 3
    });
    const imageIds = new Set(data.images.map((img) => img.id));
    const cleaned = sanitizePlacements(data.presentation.placements ?? {}, imageIds, meta.cols, meta.rows);
    const before = JSON.stringify(data.presentation.placements ?? {});
    const after = JSON.stringify(cleaned);
    if (before === after) return;
    updateData((d) => {
      d.presentation.placements = cleaned;
    });
  }, [data, updateData]);

  const { unplacedImages } = useMemo(() => {
    const unplaced: ImageItem[] = [];
    for (const img of filteredImages) {
      if (!layoutEntries.has(img.id)) unplaced.push(img);
    }
    return { unplacedImages: unplaced };
  }, [filteredImages, layoutEntries]);

  const allPlacedImages = useMemo(() => {
    if (!data) return [];
    return data.images.filter((img) => layoutEntries.has(img.id));
  }, [data, layoutEntries]);

  const mapDisplayedImages = useMemo(() => {
    const placedIds = new Set(allPlacedImages.map((img) => img.id));
    return filteredImages.filter((img) => placedIds.has(img.id));
  }, [filteredImages, allPlacedImages]);

  const allUnplacedImages = useMemo(() => {
    if (!data) return [];
    return data.images.filter((img) => !layoutEntries.has(img.id));
  }, [data, layoutEntries]);

  const gridMeta = useMemo(() => {
    if (!data) return undefined;
    return resolveGridMeta(data.images, data.presentation.placements ?? {}, {
      includeDisabled: true,
      minSide: 3
    });
  }, [data]);

  const emptyCells = useMemo(
    () => listEmptyLayoutCells(layoutEntries, gridMeta?.cols, gridMeta?.rows),
    [layoutEntries, gridMeta]
  );

  const cellFromMapPoint = useCallback(
    (clientX: number, clientY: number): { col: number; row: number } | undefined => {
      const map = mapRef.current;
      if (!map || !gridMeta) return undefined;
      const rect = map.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return undefined;
      const x = (clientX - rect.left) / rect.width;
      const y = (clientY - rect.top) / rect.height;
      if (x < 0 || y < 0 || x > 1 || y > 1) return undefined;
      const col = Math.min(gridMeta.cols - 1, Math.max(0, Math.floor(x * gridMeta.cols)));
      const row = Math.min(gridMeta.rows - 1, Math.max(0, Math.floor(y * gridMeta.rows)));
      return { col, row };
    },
    [gridMeta]
  );

  const finishDragSwap = useCallback(
    (sourceId: string, targetId: string) => {
      if (!sourceId || !targetId || sourceId === targetId) return;
      updateData((d) => {
        d.presentation.placements = swapImageLayoutSlots(
          d.presentation.placements ?? {},
          layoutEntries,
          sourceId,
          targetId
        );
      });
    },
    [layoutEntries, updateData]
  );

  const finishDragToCell = useCallback(
    (sourceId: string, col: number, row: number) => {
      if (!sourceId || !gridMeta) return;
      updateData((d) => {
        const current = d.presentation.placements ?? {};
        if (current[sourceId]) {
          d.presentation.placements = moveImageToLayoutSlot(current, layoutEntries, sourceId, col, row);
        } else {
          d.presentation.placements = placeImageOnGrid(
            current,
            layoutEntries,
            sourceId,
            col,
            row,
            gridMeta.cols,
            gridMeta.rows
          );
        }
      });
    },
    [gridMeta, layoutEntries, updateData]
  );

  const endPointerDrag = useCallback(() => {
    dragSourceRef.current = undefined;
    pointerOriginRef.current = null;
    dragMovedRef.current = false;
    setDragSourceId(undefined);
    setDropTargetId(undefined);
    setDropTargetCell(undefined);
  }, []);

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const sourceId = dragSourceRef.current;
      if (!sourceId || !pointerOriginRef.current) return;
      const dx = e.clientX - pointerOriginRef.current.x;
      const dy = e.clientY - pointerOriginRef.current.y;
      if (!dragMovedRef.current && dx * dx + dy * dy < 36) return;
      if (!dragMovedRef.current) {
        dragMovedRef.current = true;
        setDragSourceId(sourceId);
      }
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const tile = el?.closest('[data-image-tile-id]') as HTMLElement | null;
      const targetId = tile?.dataset.imageTileId;
      if (targetId && targetId !== sourceId) {
        setDropTargetId(targetId);
        setDropTargetCell(undefined);
        return;
      }
      setDropTargetId(undefined);
      const cell = cellFromMapPoint(e.clientX, e.clientY);
      if (!cell) {
        setDropTargetCell(undefined);
        return;
      }
      const sourceLayout = layoutEntries.get(sourceId);
      if (sourceLayout && sourceLayout.col === cell.col && sourceLayout.row === cell.row) {
        setDropTargetCell(undefined);
        return;
      }
      const occupiedByOther = [...layoutEntries.entries()].some(
        ([id, entry]) => id !== sourceId && entry.col === cell.col && entry.row === cell.row
      );
      // Highlight empty cells, or occupied cells only when the pointer isn't already on that tile
      // (occupied handled above via tile hit-test). Empty cells are the main new target.
      if (!occupiedByOther) setDropTargetCell(cell);
      else setDropTargetCell(undefined);
    };

    const onPointerUp = (e: PointerEvent) => {
      const sourceId = dragSourceRef.current;
      if (!sourceId) return;
      if (dragMovedRef.current) {
        suppressClickRef.current = true;
        const el = document.elementFromPoint(e.clientX, e.clientY);
        const tile = el?.closest('[data-image-tile-id]') as HTMLElement | null;
        const targetId = tile?.dataset.imageTileId;
        const sourcePlaced = layoutEntries.has(sourceId);
        if (targetId && targetId !== sourceId && sourcePlaced && layoutEntries.has(targetId)) {
          finishDragSwap(sourceId, targetId);
        } else if (targetId && targetId !== sourceId && !sourcePlaced) {
          const target = layoutEntries.get(targetId);
          if (target) finishDragToCell(sourceId, target.col, target.row);
        } else {
          const cell = cellFromMapPoint(e.clientX, e.clientY);
          if (cell) finishDragToCell(sourceId, cell.col, cell.row);
        }
      }
      endPointerDrag();
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', endPointerDrag);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', endPointerDrag);
    };
  }, [cellFromMapPoint, endPointerDrag, finishDragSwap, finishDragToCell, layoutEntries]);

  if (!data) return null;

  const renderCollectionMapTile = (img: ImageItem) => {
    const layout = layoutEntries.get(img.id);
    if (!layout || !gridMeta) return null;
    const isActive = selectedImageId === img.id;
    const isDragging = dragSourceId === img.id;
    const isDropTarget = dropTargetId === img.id && dragSourceId !== img.id;
    const cellWidth = 100 / gridMeta.cols;
    const cellHeight = 100 / gridMeta.rows;
    return (
      <div
        role='button'
        tabIndex={0}
        key={img.id}
        data-image-tile-id={img.id}
        className={`map-image images-collection-tile${isActive ? ' selected' : ''}${img.enabled ? '' : ' disabled-tile'}${isDragging ? ' dragging' : ''}${isDropTarget ? ' drop-target' : ''}`}
        style={{
          left: `${layout.x * 100}%`,
          top: `${layout.y * 100}%`,
          width: `${cellWidth}%`,
          height: `${cellHeight}%`,
          transform: 'translate(-50%, -50%)'
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault();
          dragSourceRef.current = img.id;
          pointerOriginRef.current = { x: e.clientX, y: e.clientY };
          dragMovedRef.current = false;
        }}
        onClick={() => {
          if (suppressClickRef.current) {
            suppressClickRef.current = false;
            return;
          }
          selectImage(img.id);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            selectImage(img.id);
          }
        }}
        aria-label={img.title}
        aria-pressed={isActive}
        title={`${img.title} — col ${layout.col}, row ${layout.row} — drag to rearrange`}
      >
        <div className='images-collection-debug'>
          {layout.col},{layout.row}
        </div>
        <LocalImage
          file={img.file}
          assetsDir={data.presentation.imageAssetsPath}
          alt={img.title}
          fallback='placeholder'
          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
        />
      </div>
    );
  };

  const renderImageCard = (img: ImageItem, opts?: { draggableToGrid?: boolean }) => {
    const isActive = selectedImageId === img.id;
    const isBulk = selectedIds.has(img.id);
    const layout = layoutEntries.get(img.id);
    const draggableToGrid = opts?.draggableToGrid ?? !layout;
    return (
      <article
        key={img.id}
        className={`image-card${isActive ? ' selected' : ''}${isBulk ? ' bulk-selected' : ''}${img.enabled ? '' : ' disabled-card'}${dragSourceId === img.id ? ' dragging' : ''}`}
        onClick={() => selectImage(img.id)}
        onPointerDown={
          draggableToGrid
            ? (e) => {
                if (e.button !== 0) return;
                // Allow starting a drag onto the grid from the library strip.
                dragSourceRef.current = img.id;
                pointerOriginRef.current = { x: e.clientX, y: e.clientY };
                dragMovedRef.current = false;
              }
            : undefined
        }
      >
        <div className='image-card-thumb-wrap'>
          <input
            type='checkbox'
            className='image-card-check'
            checked={isBulk}
            aria-label={`Select ${img.title}`}
            onClick={(e) => e.stopPropagation()}
            onChange={() => toggleSelect(img.id)}
          />
          {!img.enabled && <span className='image-card-status off'>Disabled</span>}
          <LocalImage
            file={img.file}
            assetsDir={data.presentation.imageAssetsPath}
            alt={img.title}
            fallback='placeholder'
            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
          />
        </div>
        <div className='image-card-meta'>
          <div className='image-card-title' title={img.title}>{img.title}</div>
          {layout ? (
            <div className='image-card-scores' title='Grid cell'>
              Cell {layout.col},{layout.row}
            </div>
          ) : (
            <div className='image-card-scores muted' title='Not on this grid'>
              Not on grid — drag onto map
            </div>
          )}
          <div className='image-card-file' title={img.file}>{img.file}</div>
          <div className='image-card-footer' onClick={(e) => e.stopPropagation()}>
            {layout && (
              <button
                type='button'
                onClick={() => {
                  updateData((d) => {
                    d.presentation.placements = removeImageFromGrid(d.presentation.placements ?? {}, img.id);
                  });
                }}
              >
                Remove from grid
              </button>
            )}
            <button type='button' onClick={() => void removeFromCollection([img.id])}>
              Delete from library
            </button>
          </div>
        </div>
      </article>
    );
  };

  const setSelectedFile = (fileName: string) => {
    if (!selected) return;
    setPreviewErrored(false);
    updateData((d) => {
      const i = d.images.find((x) => x.id === selected.id);
      if (!i) return;
      i.file = fileName;
      i.updatedAt = nowIso();
    });
  };

  const importForSelected = async () => {
    if (!selected) return;
    const res = await desktopApi.importImageToAssets(data.presentation.imageAssetsPath);
    if (res.cancelled || !res.fileName) {
      if (res.reason === 'error') {
        setPhotoPrismStatus(`Image import failed: ${res.error ?? 'Unknown error'}`);
      }
      if (res.reason === 'unsupported') {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'image/*';
        input.onchange = () => {
          const file = input.files?.[0];
          if (file) {
            setSelectedFile(file.name);
            void save();
            setPhotoPrismStatus(`Selected file name: ${file.name} (browser fallback, not copied)`);
          }
        };
        input.click();
      }
      return;
    }
    setSelectedFile(res.fileName);
    await save();
    setPhotoPrismStatus(`Imported local image: ${res.fileName} (saved)`);
  };

  const importFolder = async () => {
    const res = await desktopApi.importImageFolderToAssets(data.presentation.imageAssetsPath);
    if (res.cancelled) {
      if (res.reason === 'error') setPhotoPrismStatus(`Folder import failed: ${res.error ?? 'Unknown error'}`);
      return;
    }
    const t = nowIso();
    if (res.imported.length > 0) {
      updateData((d) => {
        const existing = new Set(d.images.map((img) => img.file));
        let importedIndex = 0;
        for (const fileName of res.imported) {
          if (existing.has(fileName)) continue;
          const id = `image_${Date.now()}_${importedIndex}_${Math.random().toString(36).slice(2, 7)}`;
          importedIndex += 1;
          d.images.push({
            id,
            title: fileName.replace(/\.[^.]+$/, ''),
            file: fileName,
            axisScores: {},
            moderation: defaultModeration(),
            enabled: true,
            createdAt: t,
            updatedAt: t
          });
          existing.add(fileName);
        }
      });
      await save();
    }
    setPhotoPrismStatus(`Folder import complete: ${res.imported.length} imported, ${res.skipped} skipped, ${res.failed} failed.`);
  };

  const importByPhotoPrismId = async (id: string) => {
    const baseUrl = data.config.photoPrism?.baseUrl?.trim();
    if (!baseUrl) {
      setPhotoPrismStatus('Set PhotoPrism Base URL first.');
      return;
    }
    const result = await desktopApi.photoPrismImportById({
      baseUrl,
      apiKey: data.config.photoPrism?.apiKey,
      photoId: id,
      targetDir: data.presentation.imageAssetsPath
    });
    if (!result.ok || !result.fileName) {
      setPhotoPrismStatus(result.error ?? 'PhotoPrism import failed');
      return;
    }
    setSelectedFile(result.fileName);
    await save();
    setPhotoPrismStatus(`Imported from PhotoPrism: ${result.fileName} (saved)`);
  };

  const loadPhotoPrismAlbums = async () => {
    const baseUrl = data.config.photoPrism?.baseUrl?.trim();
    if (!baseUrl) {
      setPhotoPrismStatus('Set PhotoPrism Base URL first.');
      return;
    }
    setPhotoPrismAlbumsLoading(true);
    setPhotoPrismStatus('Loading PhotoPrism albums...');
    try {
      const response = await desktopApi.photoPrismAlbums({
        baseUrl,
        apiKey: data.config.photoPrism?.apiKey,
        query: photoPrismAlbumQuery
      });
      if (!response.ok) {
        setPhotoPrismAlbums([]);
        setPhotoPrismStatus(response.error ?? 'PhotoPrism album search failed');
        return;
      }
      setPhotoPrismAlbums(response.items);
      setPhotoPrismStatus(`Found ${response.items.length} PhotoPrism album(s).`);
    } catch (error) {
      setPhotoPrismAlbums([]);
      setPhotoPrismStatus(error instanceof Error ? `PhotoPrism album load error: ${error.message}` : 'PhotoPrism album load error');
    } finally {
      setPhotoPrismAlbumsLoading(false);
    }
  };

  const importPhotoPrismAlbum = async (albumId: string, title: string) => {
    const baseUrl = data.config.photoPrism?.baseUrl?.trim();
    if (!baseUrl) {
      setPhotoPrismStatus('Set PhotoPrism Base URL first.');
      return;
    }
    setPhotoPrismStatus(`Importing album "${title}"...`);
    const result = await desktopApi.photoPrismImportAlbum({
      baseUrl,
      apiKey: data.config.photoPrism?.apiKey,
      albumId,
      targetDir: data.presentation.imageAssetsPath
    });
    if (!result.ok) {
      const details = result.errors?.slice(0, 3).join('; ');
      const debug = result.debug?.slice(0, 2).map((d) => {
        const bits = [`${d.status ?? 'no-status'}`, `ids:${d.idCount ?? 0}`, `rows:${d.listCount ?? 0}`];
        if (d.sampleKeys?.length) bits.push(`keys:${d.sampleKeys.join(',')}`);
        return `${d.triedUrl} [${bits.join(' | ')}]`;
      }).join(' || ');
      const message = details ? `Album import failed: ${details}` : 'Album import failed';
      setPhotoPrismStatus(debug ? `${message} :: ${debug}` : message);
      return;
    }
    const t = nowIso();
    if (result.fileNames.length > 0) {
      updateData((d) => {
        const existing = new Set(d.images.map((img) => img.file));
        let importedIndex = 0;
        for (const fileName of result.fileNames) {
          if (existing.has(fileName)) continue;
          const id = `image_${Date.now()}_${importedIndex}_${Math.random().toString(36).slice(2, 7)}`;
          importedIndex += 1;
          d.images.push({
            id,
            title: fileName.replace(/\.[^.]+$/, ''),
            file: fileName,
            axisScores: {},
            moderation: defaultModeration(),
            enabled: true,
            createdAt: t,
            updatedAt: t
          });
          existing.add(fileName);
        }
      });
      await save();
    }
    setPhotoPrismStatus(`Imported ${result.imported} image(s) from "${title}"${result.failed ? ` (${result.failed} failed)` : ''}${result.fileNames.length ? ' and added to image list.' : ''}`);
  };

  const removeFromCollection = async (ids: string[]) => {
    if (ids.length === 0) return;
    const names = ids.map((id) => data.images.find((i) => i.id === id)?.title ?? id);
    const prompt =
      ids.length === 1
        ? `Delete "${names[0]}" from the shared library? It will be removed from every presentation grid. The file stays in your assets folder.`
        : `Delete ${ids.length} images from the shared library? They will be removed from every presentation grid. Files stay in your assets folder.`;
    if (!confirm(prompt)) return;
    updateData((d) => {
      const drop = new Set(ids);
      d.images = d.images.filter((i) => !drop.has(i.id));
      const next = { ...(d.presentation.placements ?? {}) };
      for (const id of ids) delete next[id];
      d.presentation.placements = next;
    });
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const id of ids) next.delete(id);
      return next;
    });
    if (selectedImageId && ids.includes(selectedImageId)) {
      selectImage(undefined);
    }
    await save();
    setPhotoPrismStatus(`Deleted ${ids.length} image${ids.length === 1 ? '' : 's'} from library.`);
  };

  const clearUnplacedFromLibrary = async () => {
    const ids = allUnplacedImages.map((img) => img.id);
    if (ids.length === 0) return;
    const prompt =
      `Delete all ${ids.length} image${ids.length === 1 ? '' : 's'} that are not on this grid from the shared library? ` +
      'Images placed on this grid stay. Files remain in your assets folder.';
    if (!confirm(prompt)) return;
    updateData((d) => {
      const drop = new Set(ids);
      d.images = d.images.filter((i) => !drop.has(i.id));
    });
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const id of ids) next.delete(id);
      return next;
    });
    if (selectedImageId && ids.includes(selectedImageId)) {
      selectImage(undefined);
    }
    await save();
    setPhotoPrismStatus(`Removed ${ids.length} unplaced image${ids.length === 1 ? '' : 's'} from library.`);
  };

  const deleteUnusedAssetFiles = async () => {
    const referencedFiles = data.images.map((img) => img.file).filter(Boolean);
    const scan = await desktopApi.deleteUnreferencedAssetFiles({
      assetsDir: data.presentation.imageAssetsPath,
      referencedFiles,
      dryRun: true
    });
    if (!scan.ok) {
      setPhotoPrismStatus(scan.error);
      return;
    }
    if (scan.files.length === 0) {
      setPhotoPrismStatus('No unused image files found in the assets folder.');
      return;
    }
    const preview =
      scan.files.length <= 8
        ? `\n\n${scan.files.join('\n')}`
        : `\n\n${scan.files.slice(0, 8).join('\n')}\n...and ${scan.files.length - 8} more`;
    const prompt =
      `Delete ${scan.files.length} unused image file${scan.files.length === 1 ? '' : 's'} from the library assets folder? ` +
      'Files referenced by library images are kept.' +
      preview;
    if (!confirm(prompt)) return;
    const res = await desktopApi.deleteUnreferencedAssetFiles({
      assetsDir: data.presentation.imageAssetsPath,
      referencedFiles,
      dryRun: false
    });
    if (!res.ok) {
      setPhotoPrismStatus(res.error);
      return;
    }
    const failMsg = res.failed.length > 0 ? ` ${res.failed.length} failed.` : '';
    setPhotoPrismStatus(`Deleted ${res.deleted.length} unused asset file${res.deleted.length === 1 ? '' : 's'}.${failMsg}`);
  };

  return (
    <section className='images-page'>
      <h2>Images</h2>

      <div className='images-toolbar'>
        <button
          onClick={() => {
            const t = nowIso();
            const id = `image_${Date.now()}`;
            updateData((d) =>
              d.images.push({
                id,
                title: 'New Image',
                file: 'new-image.jpg',
                axisScores: {},
                moderation: defaultModeration(),
                enabled: true,
                createdAt: t,
                updatedAt: t
              })
            );
            selectImage(id);
          }}
        >
          Add Image
        </button>
        <button onClick={() => void save()}>Save JSON</button>
        <input
          className='search-input'
          type='search'
          placeholder='Search title, file, or tag…'
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
        <label className='row gap' style={{ flexDirection: 'row', margin: 0 }}>
          <input type='checkbox' checked={showEnabledOnly} onChange={(e) => setShowEnabledOnly(e.target.checked)} />
          <span className='small'>Enabled only</span>
        </label>
        <button type='button' onClick={toggleSelectAllFiltered} disabled={filteredImages.length === 0}>
          {allFilteredSelected ? 'Deselect visible' : 'Select visible'}
        </button>
      </div>

      {selectedIds.size > 0 && (
        <div className='card'>
          <h3>Bulk actions ({selectedIds.size} selected)</h3>
          <div className='row gap' style={{ flexWrap: 'wrap' }}>
            <button type='button' onClick={() => void removeFromCollection(Array.from(selectedIds))}>
              Delete from library
            </button>
            <button type='button' onClick={() => setSelectedIds(new Set())}>
              Clear selection
            </button>
          </div>
        </div>
      )}

      <div className='images-layout'>
        <div className='images-gallery-panel'>
          {themeName ? (
            <>
              <div className='images-gallery-count row gap' style={{ alignItems: 'center', flexWrap: 'wrap' }}>
                <span>
                  <strong>{themeName}</strong> — {allPlacedImages.length} on grid
                  {allUnplacedImages.length > 0 ? `, ${allUnplacedImages.length} in library (not on this grid)` : ''}
                  {' '}(showing {filteredImages.length} of {data.images.length})
                  {placementCount > 0 ? ` · ${placementCount} placements` : ''}
                </span>
                <button
                  type='button'
                  disabled={placementCount === 0}
                  onClick={() => {
                    if (!confirm('Clear all placements on this grid? Images stay in the shared library.')) return;
                    updateData((d) => {
                      d.presentation.placements = {};
                    });
                  }}
                >
                  Reset layout
                </button>
              </div>
              <p className='muted small images-map-hint'>
                Drag images from the library onto empty cells to place them. Drag tiles to swap or move. Placements
                drive exhibition selection for this presentation.
              </p>
              <div className='images-collection-scroll'>
                {!gridMeta ? (
                  <div className='images-axis-map-empty'>No presentation configured.</div>
                ) : allPlacedImages.length === 0 && data.images.length === 0 ? (
                  <div className='images-axis-map-empty'>No images yet. Add one or import a folder.</div>
                ) : mapDisplayedImages.length === 0 && allPlacedImages.length > 0 ? (
                  <div className='images-axis-map-empty'>No placed images match your search or filter.</div>
                ) : (
                  <div className='map images-collection-map' ref={mapRef}>
                    <div className='axis-label top'>Top</div>
                    <div className='axis-label right'>Right</div>
                    <div className='axis-label left'>Left</div>
                    <div className='axis-label bottom'>Bottom</div>
                    {emptyCells.map((cell) => {
                      const isDrop =
                        dropTargetCell?.col === cell.col && dropTargetCell?.row === cell.row;
                      return (
                        <div
                          key={`empty-${cell.col}-${cell.row}`}
                          className={`images-collection-empty-cell${isDrop ? ' drop-target' : ''}${dragSourceId ? ' drag-active' : ''}`}
                          style={{
                            left: `${((cell.col + 0.5) / gridMeta.cols) * 100}%`,
                            top: `${((cell.row + 0.5) / gridMeta.rows) * 100}%`,
                            width: `${100 / gridMeta.cols}%`,
                            height: `${100 / gridMeta.rows}%`,
                            transform: 'translate(-50%, -50%)'
                          }}
                          aria-hidden='true'
                        />
                      );
                    })}
                    {mapDisplayedImages.map((img) => renderCollectionMapTile(img))}
                  </div>
                )}
              </div>
              <div className='images-unplaced'>
                <div className='row gap' style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}>
                  {allUnplacedImages.length > 0 ? (
                    <h4 style={{ margin: 0 }}>
                      Library (not on this grid) ({allUnplacedImages.length}
                      {allUnplacedImages.length !== unplacedImages.length ? `, ${unplacedImages.length} visible` : ''})
                    </h4>
                  ) : (
                    <h4 style={{ margin: 0 }}>Asset cleanup</h4>
                  )}
                  <div className='row gap' style={{ flexWrap: 'wrap' }}>
                    {allUnplacedImages.length > 0 && (
                      <button type='button' className='btn-danger' onClick={() => void clearUnplacedFromLibrary()}>
                        Delete unplaced from library
                      </button>
                    )}
                    <button type='button' className='btn-danger' onClick={() => void deleteUnusedAssetFiles()}>
                      Delete unused asset files
                    </button>
                  </div>
                </div>
                {allUnplacedImages.length > 0 && (
                  <>
                    <p className='muted small'>
                      Drag onto an empty cell on the map to place on “{themeName}”. The same image can sit on other
                      presentation grids too.
                    </p>
                    {unplacedImages.length > 0 ? (
                      <div className='images-unplaced-strip'>
                        {unplacedImages.map((img) => renderImageCard(img, { draggableToGrid: true }))}
                      </div>
                    ) : (
                      <p className='muted small'>
                        No unplaced images match the current search or filter.
                      </p>
                    )}
                  </>
                )}
              </div>
            </>
          ) : (
            <div className='images-empty-detail'>No presentation configured. Open the Presentations tab.</div>
          )}
        </div>

        {selected ? (
          <div className='card images-detail-panel'>
            <div className='row gap' style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0 }}>Edit Image</h3>
              <div className='row gap'>
                {layoutEntries.has(selected.id) && (
                  <button
                    type='button'
                    onClick={() => {
                      updateData((d) => {
                        d.presentation.placements = removeImageFromGrid(
                          d.presentation.placements ?? {},
                          selected.id
                        );
                      });
                    }}
                  >
                    Remove from grid
                  </button>
                )}
                <button
                  type='button'
                  className='btn-danger'
                  onClick={() => void removeFromCollection([selected.id])}
                >
                  Delete from library
                </button>
              </div>
            </div>
            {layoutEntries.get(selected.id) ? (
              <p className='muted small' style={{ margin: '4px 0 0' }}>
                On grid at col {layoutEntries.get(selected.id)!.col}, row {layoutEntries.get(selected.id)!.row}
              </p>
            ) : (
              <p className='muted small' style={{ margin: '4px 0 0' }}>
                Not on this grid — drag onto the map to place.
              </p>
            )}
            <div className='row gap' style={{ flexWrap: 'wrap', marginTop: 8 }}>
              <label className='row gap' style={{ flexDirection: 'row', margin: 0 }}>
                <input
                  type='checkbox'
                  checked={selectedIds.has(selected.id)}
                  onChange={() => toggleSelect(selected.id)}
                />
                Include in bulk actions
              </label>
            </div>
            <label>
              Title
              <input
                value={selected.title}
                onChange={(e) =>
                  updateData((d) => {
                    const i = d.images.find((x) => x.id === selected.id);
                    if (!i) return;
                    i.title = e.target.value;
                    i.updatedAt = nowIso();
                  })
                }
              />
            </label>
            <label>
              File
              <input
                value={selected.file}
                onChange={(e) =>
                  updateData((d) => {
                    const i = d.images.find((x) => x.id === selected.id);
                    if (!i) return;
                    i.file = e.target.value;
                    i.updatedAt = nowIso();
                  })
                }
              />
            </label>
            <label className='row gap'>
              <input
                type='checkbox'
                checked={selected.enabled}
                onChange={(e) =>
                  updateData((d) => {
                    const i = d.images.find((x) => x.id === selected.id);
                    if (!i) return;
                    i.enabled = e.target.checked;
                    i.updatedAt = nowIso();
                  })
                }
              />
              Enabled
            </label>
            <div>
              {!previewErrored && selectedPreviewSrc ? (
                <LocalImage
                  file={selectedPreviewSrc}
                  assetsDir={data.presentation.imageAssetsPath}
                  alt={selected.title}
                  style={{ width: '100%', maxHeight: 280, objectFit: 'contain', background: '#111827', borderRadius: 6 }}
                />
              ) : (
                <div className='images-empty-detail' style={{ padding: 24 }}>Preview unavailable (file missing or unreadable).</div>
              )}
            </div>

            <div className='row gap'>
              <button onClick={() => void importForSelected()}>Pick & Import Image</button>
              <button onClick={() => void importFolder()}>Import Folder</button>
              <span className='muted small'>Copies file into shared library assets</span>
            </div>

            <h4>PhotoPrism Import</h4>
            <p className='muted small'>Set PhotoPrism URL and API key in Settings.</p>

            <div className='row gap'>
              <input placeholder='PhotoPrism image ID (UID)' value={photoPrismId} onChange={(e) => setPhotoPrismId(e.target.value)} />
              <button onClick={() => void importByPhotoPrismId(photoPrismId)}>Import by ID</button>
            </div>

            <div className='row gap'>
              <input placeholder='Search albums (optional)' value={photoPrismAlbumQuery} onChange={(e) => setPhotoPrismAlbumQuery(e.target.value)} />
              <button disabled={photoPrismAlbumsLoading} onClick={() => void loadPhotoPrismAlbums()}>{photoPrismAlbumsLoading ? 'Loading...' : 'Load Albums'}</button>
            </div>

            {photoPrismStatus && <p className='muted'>{photoPrismStatus}</p>}
            {photoPrismAlbums.length > 0 && (
              <div className='card'>
                {photoPrismAlbums.map((item) => (
                  <div key={item.id} className='row gap' style={{ alignItems: 'flex-start', marginBottom: 8 }}>
                    <PhotoPrismThumb baseUrl={data.config.photoPrism?.baseUrl ?? ''} thumbToken={item.thumbToken} apiKey={data.config.photoPrism?.apiKey} alt={item.title} />
                    <div style={{ flex: 1 }}>
                      <div>{item.title}</div>
                      <div className='muted small'>
                        {item.id} {item.photoCount ? `- ${item.photoCount} photos` : ''}
                      </div>
                    </div>
                    <button onClick={() => void importPhotoPrismAlbum(item.id, item.title)}>Import Album</button>
                  </div>
                ))}
              </div>
            )}

            <label>
              Description
              <textarea
                value={selected.description ?? ''}
                onChange={(e) =>
                  updateData((d) => {
                    const i = d.images.find((x) => x.id === selected.id);
                    if (!i) return;
                    i.description = e.target.value;
                    i.updatedAt = nowIso();
                  })
                }
              />
            </label>
            <label>
              Tags (comma)
              <input
                value={(selected.tags ?? []).join(', ')}
                onChange={(e) =>
                  updateData((d) => {
                    const i = d.images.find((x) => x.id === selected.id);
                    if (!i) return;
                    i.tags = e.target.value.split(',').map((v) => slugify(v)).filter(Boolean);
                    i.updatedAt = nowIso();
                  })
                }
              />
            </label>

          </div>
        ) : (
          <div className='images-empty-detail images-detail-panel'>
            Select an image from the gallery to edit details.
          </div>
        )}
      </div>

      {themeName && (
        <div className='card'>
          <h3>Active theme: {themeName}</h3>
          <p className='muted small'>
            One grid per presentation. Placements are saved with this presentation; images are shared across grids.
          </p>
        </div>
      )}
    </section>
  );
}
