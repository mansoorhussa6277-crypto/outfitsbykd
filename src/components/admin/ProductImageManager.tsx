import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Crop,
  Crosshair,
  GripVertical,
  Image as ImageIcon,
  Star,
  Trash2,
  Upload,
  X,
  ZoomIn,
} from 'lucide-react';
import { Button, ProductImage } from '../ui/DesignSystem';
import { canvasToCompressedWebP, compressFileToWebP } from '../../utils/themeDefaults';

export interface EditableProductImage {
  id?: number;
  url: string;
  alt_text?: string;
  focal_x?: number;
  focal_y?: number;
}

interface ProductImageManagerProps {
  productTitle: string;
  images: EditableProductImage[];
  imageFit: 'cover' | 'contain';
  onChangeImages: (next: EditableProductImage[]) => void;
  onChangeImageFit: (fit: 'cover' | 'contain') => void;
  uploadDataUrl: (dataUrl: string) => Promise<string>;
  showToast: (msg: string, tone?: 'neutral' | 'success' | 'error') => void;
}

interface CropSession {
  src: string;
  replaceIdx: number | null;
  aspectMode: '3:4' | 'free';
  zoom: number;
  offsetX: number;
  offsetY: number;
  freeWidthPct: number;
  freeHeightPct: number;
  naturalWidth: number;
  naturalHeight: number;
}

export function ProductImageManager({
  productTitle,
  images,
  imageFit,
  onChangeImages,
  onChangeImageFit,
  uploadDataUrl,
  showToast,
}: ProductImageManagerProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [cropSession, setCropSession] = useState<CropSession | null>(null);
  const cropDragRef = useRef<{ startX: number; startY: number; baseX: number; baseY: number } | null>(null);
  const cropViewportRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (selectedIdx >= images.length && images.length > 0) {
      setSelectedIdx(images.length - 1);
    }
  }, [images.length, selectedIdx]);

  const activeImg = images[selectedIdx] || images[0] || null;
  const focalX = activeImg?.focal_x ?? 50;
  const focalY = activeImg?.focal_y ?? 0;

  const openCropForSrc = (src: string, replaceIdx: number | null) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => {
      setCropSession({
        src,
        replaceIdx,
        aspectMode: '3:4',
        zoom: 1,
        offsetX: 0,
        offsetY: 0,
        freeWidthPct: 90,
        freeHeightPct: 90,
        naturalWidth: el.naturalWidth || 1200,
        naturalHeight: el.naturalHeight || 1600,
      });
    };
    el.onerror = () => {
      showToast('Could not load image into cropper.', 'error');
    };
    el.src = src;
  };

  const handleFilesSelected = async (files: File[]) => {
    if (files.length === 0) return;

    // Single file opens the interactive cropper right away
    if (files.length === 1 && files[0].type !== 'image/gif') {
      const file = files[0];
      const reader = new FileReader();
      reader.onload = () => {
        const rawUrl = String(reader.result || '');
        if (rawUrl) openCropForSrc(rawUrl, null);
      };
      reader.readAsDataURL(file);
      return;
    }

    // Multiple files: auto-compress each to WebP <= 480KB and upload
    setUploading(true);
    try {
      const added: EditableProductImage[] = [];
      for (const file of files) {
        if (!file.type.startsWith('image/')) continue;
        const compressed = await compressFileToWebP(file, {
          maxWidth: 1200,
          maxHeight: 1600,
          maxBytes: 480 * 1024,
        });
        const uploadedUrl = await uploadDataUrl(compressed.dataUrl);
        added.push({
          url: uploadedUrl,
          alt_text: productTitle || 'Product photo',
          focal_x: 50,
          focal_y: 0,
        });
      }
      if (added.length > 0) {
        const next = [...images, ...added];
        onChangeImages(next);
        setSelectedIdx(images.length);
        showToast(`Uploaded ${added.length} WebP image(s) (under 500KB each)`, 'success');
      }
    } catch (err: any) {
      showToast(err.message || 'Failed to upload images', 'error');
    } finally {
      setUploading(false);
    }
  };

  const applyCropAndUpload = async () => {
    if (!cropSession || !cropViewportRef.current) return;
    setUploading(true);
    try {
      const imgEl = await new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('Could not decode image for cropping.'));
        img.src = cropSession.src;
      });

      const viewportRect = cropViewportRef.current.getBoundingClientRect();
      const vpW = Math.max(1, viewportRect.width);
      const vpH = Math.max(1, viewportRect.height);

      // Compute rendered size of image inside viewport (contained at base zoom = 1)
      const imgAspect = imgEl.naturalWidth / Math.max(1, imgEl.naturalHeight);
      const vpAspect = vpW / vpH;
      let baseW = vpW;
      let baseH = vpH;
      if (cropSession.aspectMode === '3:4') {
        // Cover the 3:4 frame cleanly at zoom=1
        if (imgAspect > vpAspect) {
          baseH = vpH;
          baseW = vpH * imgAspect;
        } else {
          baseW = vpW;
          baseH = vpW / imgAspect;
        }
      } else {
        // Free crop: fit full image in viewport
        if (imgAspect > vpAspect) {
          baseW = vpW;
          baseH = vpW / imgAspect;
        } else {
          baseH = vpH;
          baseW = vpH * imgAspect;
        }
      }

      const drawnW = baseW * cropSession.zoom;
      const drawnH = baseH * cropSession.zoom;

      // Center of viewport minus offset -> map crop rectangle to natural pixels
      const cropRectW = cropSession.aspectMode === 'free' ? vpW * (cropSession.freeWidthPct / 100) : vpW;
      const cropRectH = cropSession.aspectMode === 'free' ? vpH * (cropSession.freeHeightPct / 100) : vpH;
      const cropLeft = (vpW - cropRectW) / 2;
      const cropTop = (vpH - cropRectH) / 2;

      const imgLeft = (vpW - drawnW) / 2 + cropSession.offsetX;
      const imgTop = (vpH - drawnH) / 2 + cropSession.offsetY;

      const scaleX = imgEl.naturalWidth / drawnW;
      const scaleY = imgEl.naturalHeight / drawnH;

      const sx = Math.max(0, (cropLeft - imgLeft) * scaleX);
      const sy = Math.max(0, (cropTop - imgTop) * scaleY);
      const sw = Math.min(imgEl.naturalWidth - sx, cropRectW * scaleX);
      const sh = Math.min(imgEl.naturalHeight - sy, cropRectH * scaleY);

      const outW = cropSession.aspectMode === '3:4' ? 1200 : Math.min(1600, Math.max(400, Math.round(sw)));
      const outH = cropSession.aspectMode === '3:4' ? 1600 : Math.min(1600, Math.max(400, Math.round(sh)));

      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas not supported.');

      ctx.fillStyle = '#0a0a0a';
      ctx.fillRect(0, 0, outW, outH);
      if (sw > 2 && sh > 2) {
        ctx.drawImage(imgEl, sx, sy, sw, sh, 0, 0, outW, outH);
      } else {
        ctx.drawImage(imgEl, 0, 0, outW, outH);
      }

      const compressed = await canvasToCompressedWebP(canvas, 480 * 1024);
      const uploadedUrl = await uploadDataUrl(compressed.dataUrl);

      if (cropSession.replaceIdx !== null && images[cropSession.replaceIdx]) {
        const next = [...images];
        next[cropSession.replaceIdx] = {
          ...next[cropSession.replaceIdx],
          url: uploadedUrl,
        };
        onChangeImages(next);
        setSelectedIdx(cropSession.replaceIdx);
      } else {
        const next = [
          ...images,
          {
            url: uploadedUrl,
            alt_text: productTitle || 'Product photo',
            focal_x: 50,
            focal_y: 0,
          },
        ];
        onChangeImages(next);
        setSelectedIdx(next.length - 1);
      }
      setCropSession(null);
      showToast(`Cropped & optimized to WebP (${Math.round(compressed.byteSize / 1024)}KB)`, 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to crop & upload image', 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleSetMain = (idx: number) => {
    if (idx <= 0 || idx >= images.length) return;
    const copy = [...images];
    const [picked] = copy.splice(idx, 1);
    copy.unshift(picked);
    onChangeImages(copy);
    setSelectedIdx(0);
  };

  const moveImage = (from: number, to: number) => {
    if (to < 0 || to >= images.length || from === to) return;
    const copy = [...images];
    const [moved] = copy.splice(from, 1);
    copy.splice(to, 0, moved);
    onChangeImages(copy);
    setSelectedIdx(to);
  };

  const handleFocalPick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!activeImg) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(100, Math.round(((e.clientX - rect.left) / rect.width) * 100)));
    const y = Math.max(0, Math.min(100, Math.round(((e.clientY - rect.top) / rect.height) * 100)));
    const next = [...images];
    const targetIdx = images[selectedIdx] ? selectedIdx : 0;
    next[targetIdx] = { ...next[targetIdx], focal_x: x, focal_y: y };
    onChangeImages(next);
  };

  return (
    <div className="border border-[#262626] bg-[#121212] p-4 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <span className="text-xs font-semibold uppercase tracking-[0.1em] text-[#f2efe9] block">
            Product Gallery Photos ({images.length})
          </span>
          <p className="text-[11px] text-[#8a8a8a] mt-0.5">
            Recommended: <strong className="text-[#f2efe9]">1200×1600 px (3:4)</strong>, JPG/WebP, under <strong className="text-[#f2efe9]">500KB</strong>. Auto-compressed to WebP on upload.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            multiple
            disabled={uploading}
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files || []);
              e.target.value = '';
              handleFilesSelected(files);
            }}
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="h-3.5 w-3.5"/>
            <span>{uploading ? 'Processing WebP...' : 'Upload Photo(s)'}</span>
          </Button>
        </div>
      </div>

      {/* Card Fit Mode Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2 border border-[#262626] bg-[#1a1a1a] px-3 py-2.5">
        <div>
          <p className="text-xs font-medium text-[#f2efe9]">Storefront Card Fit Mode (3:4)</p>
          <p className="text-[11px] text-[#8a8a8a]">
            {imageFit === 'contain'
              ? 'Fit mode shows 100% of the photo inside a dark studio frame (zero cropping).'
              : 'Fill mode fills the 3:4 card edge-to-edge centered on your chosen focal point.'}
          </p>
        </div>
        <div className="inline-flex border border-[#262626] bg-[#121212] p-0.5 text-xs">
          <button
            type="button"
            onClick={() => onChangeImageFit('cover')}
            className={`px-3 py-1 cursor-pointer transition-colors ${
              imageFit === 'cover' ? 'bg-[#c9a45c] text-[#0a0a0a] font-medium' : 'text-[#8a8a8a] hover:text-[#f2efe9]'
            }`}
          >
            Fill (Cover)
          </button>
          <button
            type="button"
            onClick={() => onChangeImageFit('contain')}
            className={`px-3 py-1 cursor-pointer transition-colors ${
              imageFit === 'contain' ? 'bg-[#c9a45c] text-[#0a0a0a] font-medium' : 'text-[#8a8a8a] hover:text-[#f2efe9]'
            }`}
          >
            Fit (Full Image)
          </button>
        </div>
      </div>

      {/* Interactive Cropper Panel */}
      {cropSession && (
        <div className="border border-[#c9a45c] bg-[#121212] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#262626] pb-2.5">
            <div className="flex items-center gap-2">
              <Crop className="h-4 w-4 text-[#c9a45c]"/>
              <span className="text-xs font-semibold uppercase tracking-[0.08em] text-[#f2efe9]">Crop & Convert to WebP</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCropSession((prev) => (prev ? { ...prev, aspectMode: '3:4', offsetX: 0, offsetY: 0 } : prev))}
                className={`px-2.5 py-1 text-[11px] font-medium border cursor-pointer transition-colors ${
                  cropSession.aspectMode === '3:4'
                    ? 'border-[#c9a45c] bg-[#c9a45c] text-[#0a0a0a]'
                    : 'border-[#262626] bg-[#1a1a1a] text-[#8a8a8a] hover:text-[#f2efe9]'
                }`}
              >
                3:4 Portrait
              </button>
              <button
                type="button"
                onClick={() => setCropSession((prev) => (prev ? { ...prev, aspectMode: 'free', offsetX: 0, offsetY: 0 } : prev))}
                className={`px-2.5 py-1 text-[11px] font-medium border cursor-pointer transition-colors ${
                  cropSession.aspectMode === 'free'
                    ? 'border-[#c9a45c] bg-[#c9a45c] text-[#0a0a0a]'
                    : 'border-[#262626] bg-[#1a1a1a] text-[#8a8a8a] hover:text-[#f2efe9]'
                }`}
              >
                Free Crop
              </button>
              <button
                type="button"
                onClick={() => setCropSession(null)}
                className="p-1 text-[#8a8a8a] hover:text-[#f2efe9] cursor-pointer"
                aria-label="Cancel crop"
              >
                <X className="h-4 w-4"/>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
            <div className="md:col-span-7 flex justify-center bg-[#0a0a0a] border border-[#262626] p-3">
              <div
                ref={cropViewportRef}
                onMouseDown={(e) => {
                  cropDragRef.current = {
                    startX: e.clientX,
                    startY: e.clientY,
                    baseX: cropSession.offsetX,
                    baseY: cropSession.offsetY,
                  };
                }}
                onMouseMove={(e) => {
                  if (!cropDragRef.current) return;
                  const dx = e.clientX - cropDragRef.current.startX;
                  const dy = e.clientY - cropDragRef.current.startY;
                  setCropSession((prev) =>
                    prev ? { ...prev, offsetX: cropDragRef.current!.baseX + dx, offsetY: cropDragRef.current!.baseY + dy } : prev
                  );
                }}
                onMouseUp={() => {
                  cropDragRef.current = null;
                }}
                onMouseLeave={() => {
                  cropDragRef.current = null;
                }}
                onTouchStart={(e) => {
                  const t = e.touches[0];
                  if (!t) return;
                  cropDragRef.current = {
                    startX: t.clientX,
                    startY: t.clientY,
                    baseX: cropSession.offsetX,
                    baseY: cropSession.offsetY,
                  };
                }}
                onTouchMove={(e) => {
                  const t = e.touches[0];
                  if (!cropDragRef.current || !t) return;
                  const dx = t.clientX - cropDragRef.current.startX;
                  const dy = t.clientY - cropDragRef.current.startY;
                  setCropSession((prev) =>
                    prev ? { ...prev, offsetX: cropDragRef.current!.baseX + dx, offsetY: cropDragRef.current!.baseY + dy } : prev
                  );
                }}
                onTouchEnd={() => {
                  cropDragRef.current = null;
                }}
                className="relative w-full max-w-[260px] aspect-[3/4] overflow-hidden bg-[#1a1a1a] border border-[#f2efe9]/30 cursor-grab active:cursor-grabbing select-none touch-none flex items-center justify-center"
              >
                <img
                  src={cropSession.src}
                  alt="Crop preview"
                  draggable={false}
                  style={{
                    transform: `translate(${cropSession.offsetX}px, ${cropSession.offsetY}px) scale(${cropSession.zoom})`,
                  }}
                  className={`pointer-events-none select-none ${
                    cropSession.aspectMode === '3:4' ? 'h-full w-full object-cover' : 'max-h-full max-w-full object-contain'
                  }`}
                />
                {cropSession.aspectMode === 'free' && (
                  <div
                    className="pointer-events-none absolute border-2 border-dashed border-[#f2efe9] shadow-[0_0_0_9999px_rgba(0,0,0,0.55)]"
                    style={{
                      width: `${cropSession.freeWidthPct}%`,
                      height: `${cropSession.freeHeightPct}%`,
                    }}
                  />
                )}
              </div>
            </div>

            <div className="md:col-span-5 space-y-3 text-xs text-[#f2efe9]">
              <p className="text-[11px] text-[#8a8a8a]">
                Drag the photo inside the frame to reposition. Use zoom to frame the garment cleanly.
              </p>
              <div className="space-y-1">
                <div className="flex justify-between font-medium">
                  <span className="inline-flex items-center gap-1">
                    <ZoomIn className="h-3.5 w-3.5 text-[#c9a45c]"/> Zoom
                  </span>
                  <span className="font-mono text-[#c9a45c]">{cropSession.zoom.toFixed(2)}×</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={3}
                  step={0.05}
                  value={cropSession.zoom}
                  onChange={(e) => setCropSession({ ...cropSession, zoom: Number(e.target.value) })}
                  className="w-full accent-[#c9a45c]"
                />
              </div>

              {cropSession.aspectMode === 'free' && (
                <>
                  <div className="space-y-1">
                    <div className="flex justify-between font-medium">
                      <span>Crop Width</span>
                      <span className="font-mono">{cropSession.freeWidthPct}%</span>
                    </div>
                    <input
                      type="range"
                      min={35}
                      max={100}
                      value={cropSession.freeWidthPct}
                      onChange={(e) => setCropSession({ ...cropSession, freeWidthPct: Number(e.target.value) })}
                      className="w-full accent-[#c9a45c]"
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between font-medium">
                      <span>Crop Height</span>
                      <span className="font-mono">{cropSession.freeHeightPct}%</span>
                    </div>
                    <input
                      type="range"
                      min={35}
                      max={100}
                      value={cropSession.freeHeightPct}
                      onChange={(e) => setCropSession({ ...cropSession, freeHeightPct: Number(e.target.value) })}
                      className="w-full accent-[#c9a45c]"
                    />
                  </div>
                </>
              )}

              <div className="flex flex-wrap gap-2 pt-2">
                <Button type="button" size="sm" disabled={uploading} onClick={applyCropAndUpload} className="flex-1">
                  <Check className="h-3.5 w-3.5"/>
                  <span>{uploading ? 'Optimizing...' : 'Apply & Save WebP'}</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={uploading}
                  onClick={() => setCropSession({ ...cropSession, zoom: 1, offsetX: 0, offsetY: 0 })}
                >
                  Reset
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Multi-Image Thumbnails (Drag to reorder + Set Main + Crop + Remove) */}
      {images.length > 0 ? (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2.5">
            {images.map((im, i) => (
              <div
                key={`${im.url}-${i}`}
                draggable
                onDragStart={() => setDragIdx(i)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragIdx !== null && dragIdx !== i) {
                    moveImage(dragIdx, i);
                  }
                  setDragIdx(null);
                }}
                onClick={() => setSelectedIdx(i)}
                className={`group relative w-24 border bg-[#1a1a1a] p-1 transition-all cursor-pointer ${
                  selectedIdx === i ? 'border-[#c9a45c] ring-1 ring-[#c9a45c]/40' : 'border-[#262626] hover:border-[#8a8a8a]'
                }`}
              >
                <div className="relative aspect-[3/4] w-full overflow-hidden bg-[#0a0a0a]">
                  <ProductImage
                    src={im.url}
                    alt={im.alt_text || 'Product'}
                    fit={imageFit}
                    objectPosition={`${im.focal_x ?? 50}% ${im.focal_y ?? 0}%`}
                    className="h-full w-full"
                  />
                  <span className="absolute top-1 left-1 bg-[#0a0a0a]/75 p-0.5 text-[#f2efe9]" title="Drag to reorder">
                    <GripVertical className="h-3 w-3"/>
                  </span>
                  {i === 0 && (
                    <span className="absolute bottom-1 left-1 bg-[#c9a45c] px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-[#0a0a0a]">
                      Main
                    </span>
                  )}
                  <button
                    type="button"
                    aria-label="Remove image"
                    onClick={(e) => {
                      e.stopPropagation();
                      const next = images.filter((_, idx) => idx !== i);
                      onChangeImages(next);
                    }}
                    className="absolute top-1 right-1 bg-[#0a0a0a]/80 p-0.5 text-[#f2efe9] hover:bg-[#e5534b] hover:text-[#0a0a0a] cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3"/>
                  </button>
                </div>

                <div className="mt-1.5 flex items-center justify-between gap-1">
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      disabled={i === 0}
                      onClick={(e) => {
                        e.stopPropagation();
                        moveImage(i, i - 1);
                      }}
                      className="border border-[#262626] bg-[#121212] p-0.5 text-[#8a8a8a] hover:text-[#f2efe9] disabled:opacity-30 cursor-pointer"
                      title="Move left"
                    >
                      <ArrowLeft className="h-2.5 w-2.5"/>
                    </button>
                    <button
                      type="button"
                      disabled={i === images.length - 1}
                      onClick={(e) => {
                        e.stopPropagation();
                        moveImage(i, i + 1);
                      }}
                      className="border border-[#262626] bg-[#121212] p-0.5 text-[#8a8a8a] hover:text-[#f2efe9] disabled:opacity-30 cursor-pointer"
                      title="Move right"
                    >
                      <ArrowRight className="h-2.5 w-2.5"/>
                    </button>
                  </div>
                  <div className="flex items-center gap-1">
                    {i !== 0 && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSetMain(i);
                        }}
                        className="border border-[#262626] bg-[#121212] px-1 py-0.5 text-[9px] font-medium text-[#c9a45c] hover:bg-[#c9a45c] hover:text-[#0a0a0a] cursor-pointer"
                        title="Set as Main Image"
                      >
                        <Star className="h-2.5 w-2.5 inline"/>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openCropForSrc(im.url, i);
                      }}
                      className="border border-[#262626] bg-[#121212] px-1 py-0.5 text-[9px] font-medium text-[#8a8a8a] hover:border-[#c9a45c] hover:text-[#f2efe9] cursor-pointer"
                      title="Crop this photo"
                    >
                      <Crop className="h-2.5 w-2.5 inline"/>
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Focal Point Selector + Live Card & Detail Page Previews */}
          {activeImg && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 border border-[#262626] bg-[#1a1a1a] p-3.5">
              {/* Focal Point Click Picker */}
              <div className="lg:col-span-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-[#f2efe9] inline-flex items-center gap-1">
                    <Crosshair className="h-3.5 w-3.5 text-[#c9a45c]"/>
                    Focal Point Picker
                  </span>
                  <span className="text-[10px] font-mono text-[#8a8a8a]">{focalX}% {focalY}%</span>
                </div>
                <div
                  onClick={handleFocalPick}
                  className="relative aspect-[3/4] max-h-56 w-full overflow-hidden border border-[#262626] bg-[#0a0a0a] cursor-crosshair select-none"
                  title="Click anywhere on image to set focal point"
                >
                  <img
                    src={activeImg.url}
                    alt="Focal point target"
                    className="h-full w-full object-contain"
                  />
                  <span
                    className="pointer-events-none absolute h-5 w-5 -translate-x-1/2 -translate-y-1/2 border-2 border-[#f2efe9] bg-[#c9a45c]/85 ring-2 ring-[#c9a45c]/45"
                    style={{ left: `${focalX}%`, top: `${focalY}%` }}
                  />
                </div>
                <div className="flex flex-wrap gap-1">
                  {[
                    { label: 'Top (Default)', x: 50, y: 0 },
                    { label: 'Upper', x: 50, y: 25 },
                    { label: 'Center', x: 50, y: 50 },
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        const next = [...images];
                        const targetIdx = images[selectedIdx] ? selectedIdx : 0;
                        next[targetIdx] = { ...next[targetIdx], focal_x: preset.x, focal_y: preset.y };
                        onChangeImages(next);
                      }}
                      className="border border-[#262626] bg-[#121212] px-2 py-0.5 text-[10px] text-[#8a8a8a] hover:border-[#c9a45c] hover:text-[#f2efe9] cursor-pointer"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Live Card Preview (3:4) */}
              <div className="lg:col-span-4 space-y-2">
                <p className="text-[11px] font-semibold text-[#f2efe9]">Live Card Preview (3:4 Grid)</p>
                <div className="max-w-[175px] border border-[#262626] bg-[#121212] p-2 space-y-1.5">
                  <div className="aspect-[3/4] w-full overflow-hidden border border-[#262626] bg-[#0a0a0a]">
                    <ProductImage
                      src={activeImg.url}
                      alt={productTitle || 'Card preview'}
                      fit={imageFit}
                      objectPosition={`${focalX}% ${focalY}%`}
                      className="h-full w-full"
                    />
                  </div>
                  <p className="text-[11px] font-semibold text-[#f2efe9] truncate">{productTitle || 'Product Title'}</p>
                  <p className="text-[10px] text-[#8a8a8a]">
                    Mode: {imageFit === 'contain' ? 'Fit (Full)' : `Cover (${focalX}% ${focalY}%)`}
                  </p>
                </div>
              </div>

              {/* Live Detail Page Preview (Uncropped Contain) */}
              <div className="lg:col-span-4 space-y-2">
                <p className="text-[11px] font-semibold text-[#f2efe9]">Live Detail Page Preview (Full)</p>
                <div className="max-w-[175px] border border-[#262626] bg-[#121212] p-2 space-y-1.5">
                  <div className="aspect-[3/4] w-full overflow-hidden border border-[#262626] bg-[#0a0a0a]">
                    <ProductImage
                      src={activeImg.url}
                      alt={productTitle || 'Detail preview'}
                      fit="contain"
                      className="h-full w-full"
                    />
                  </div>
                  <p className="text-[10px] text-[#8a8a8a]">Detail page always displays full uncropped image.</p>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div
          onClick={() => fileInputRef.current?.click()}
          className="flex flex-col items-center justify-center border border-dashed border-[#262626] bg-[#1a1a1a] py-8 text-center cursor-pointer hover:border-[#c9a45c]"
        >
          <ImageIcon className="h-7 w-7 text-[#8a8a8a] mb-2"/>
          <p className="text-xs font-medium text-[#f2efe9]">Click to upload & crop your product photos</p>
          <p className="text-[11px] text-[#8a8a8a] mt-0.5">Recommended: 1200×1600 px (3:4), JPG/WebP under 500KB</p>
        </div>
      )}
    </div>
  );
}
