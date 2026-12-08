import type { HeroSlide, HeroSliderSettings, HomepageSection } from '../types/store';

export const DEFAULT_HERO_IMAGE = '/src/assets/images/hero_atelier_campaign_1796040730277.jpg';

export const DEFAULT_HERO_SLIDER: HeroSliderSettings = {
  autoplay: true,
  speedMs: 5500,
  showArrows: true,
  showDots: true,
  heightDesktopVh: 86,
  heightTabletVh: 74,
  heightMobileVh: 70,
};

export function createDefaultHeroSlide(overrides: Partial<HeroSlide> = {}): HeroSlide {
  return {
    id: overrides.id || `slide-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    visible: true,
    desktopImage: DEFAULT_HERO_IMAGE,
    mobileImage: DEFAULT_HERO_IMAGE,
    fit: 'cover',
    focalX: 50,
    focalY: 35,
    overlayColor: '#000000',
    overlayOpacity: 45,
    eyebrow: 'Autumn / Summer Atelier Edit',
    heading: 'Crafted for Warm Days & Quiet Evenings',
    subheading:
      'Long-staple Egyptian cotton, washed European flax, and hand-burnished Peshawari leather — tailored with delivery all over Pakistan.',
    buttonText: 'Shop Now',
    buttonLink: '/collections/all',
    secondaryText: 'New Arrivals',
    secondaryLink: '/collections/new-arrivals',
    textAlign: 'left',
    verticalAlign: 'middle',
    textColor: '#FFFFFF',
    fontSize: 'lg',
    ...overrides,
  };
}

export function normalizeHeroConfig(section?: Partial<HomepageSection> | null): {
  slides: HeroSlide[];
  slider: HeroSliderSettings;
} {
  const content = (section?.content || {}) as Record<string, any>;
  const rawSlider = content.slider || {};
  const slider: HeroSliderSettings = {
    autoplay: rawSlider.autoplay !== undefined ? Boolean(rawSlider.autoplay) : DEFAULT_HERO_SLIDER.autoplay,
    speedMs: Number(rawSlider.speedMs) >= 1500 ? Number(rawSlider.speedMs) : DEFAULT_HERO_SLIDER.speedMs,
    showArrows: rawSlider.showArrows !== undefined ? Boolean(rawSlider.showArrows) : DEFAULT_HERO_SLIDER.showArrows,
    showDots: rawSlider.showDots !== undefined ? Boolean(rawSlider.showDots) : DEFAULT_HERO_SLIDER.showDots,
    heightDesktopVh: clampNum(rawSlider.heightDesktopVh, 40, 100, DEFAULT_HERO_SLIDER.heightDesktopVh),
    heightTabletVh: clampNum(rawSlider.heightTabletVh, 35, 95, DEFAULT_HERO_SLIDER.heightTabletVh),
    heightMobileVh: clampNum(rawSlider.heightMobileVh, 35, 95, DEFAULT_HERO_SLIDER.heightMobileVh),
  };

  if (Array.isArray(content.slides) && content.slides.length > 0) {
    const slides: HeroSlide[] = content.slides.map((s: any, i: number) =>
      createDefaultHeroSlide({
        id: String(s.id || `slide-${i + 1}`),
        visible: s.visible !== false,
        desktopImage: s.desktopImage || content.image || DEFAULT_HERO_IMAGE,
        mobileImage: s.mobileImage || s.desktopImage || content.image || DEFAULT_HERO_IMAGE,
        fit: s.fit === 'contain' ? 'contain' : 'cover',
        focalX: clampNum(s.focalX, 0, 100, 50),
        focalY: clampNum(s.focalY, 0, 100, 35),
        overlayColor: s.overlayColor || '#000000',
        overlayOpacity: clampNum(s.overlayOpacity, 0, 90, 45),
        eyebrow: s.eyebrow ?? '',
        heading: s.heading ?? section?.title ?? 'Crafted for Warm Days & Quiet Evenings',
        subheading: s.subheading ?? section?.subtitle ?? '',
        buttonText: s.buttonText ?? content.ctaText ?? 'Shop Now',
        buttonLink: s.buttonLink ?? content.ctaUrl ?? '/collections/all',
        secondaryText: s.secondaryText ?? '',
        secondaryLink: s.secondaryLink ?? '/collections/new-arrivals',
        textAlign: s.textAlign === 'center' || s.textAlign === 'right' ? s.textAlign : 'left',
        verticalAlign: s.verticalAlign === 'top' || s.verticalAlign === 'bottom' ? s.verticalAlign : 'middle',
        textColor: s.textColor || '#FFFFFF',
        fontSize: ['sm', 'md', 'lg', 'xl'].includes(s.fontSize) ? s.fontSize : 'lg',
      })
    );
    return { slides, slider };
  }

  return {
    slides: [
      createDefaultHeroSlide({
        id: 'slide-1',
        desktopImage: content.image || DEFAULT_HERO_IMAGE,
        mobileImage: content.image || DEFAULT_HERO_IMAGE,
        eyebrow: content.eyebrow || 'Autumn / Summer Atelier Edit',
        heading: section?.title || 'Crafted for Warm Days & Quiet Evenings',
        subheading: section?.subtitle || '',
        buttonText: content.ctaText || 'Shop Now',
        buttonLink: content.ctaUrl || '/collections/all',
        secondaryText: content.secondaryText || '',
        secondaryLink: content.secondaryUrl || '/collections/new-arrivals',
      }),
    ],
    slider,
  };
}

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function hexToRgba(hex: string, opacityPct: number): string {
  const clean = (hex || '#000000').replace('#', '').trim();
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) {
    return `rgba(0, 0, 0, ${Math.max(0, Math.min(1, opacityPct / 100))})`;
  }
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  const a = Math.max(0, Math.min(1, opacityPct / 100));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

export function dataUrlByteSize(dataUrl: string): number {
  const idx = dataUrl.indexOf(',');
  if (idx < 0) return dataUrl.length;
  const base64 = dataUrl.slice(idx + 1);
  return Math.floor((base64.length * 3) / 4);
}

export async function canvasToCompressedWebP(
  canvas: HTMLCanvasElement,
  maxBytes = 480 * 1024
): Promise<{ dataUrl: string; width: number; height: number; byteSize: number }> {
  let workingCanvas = canvas;
  const qualities = [0.85, 0.78, 0.7, 0.6, 0.5];

  for (let pass = 0; pass < 3; pass++) {
    for (const q of qualities) {
      let url = workingCanvas.toDataURL('image/webp', q);
      if (!url.startsWith('data:image/webp')) {
        url = workingCanvas.toDataURL('image/jpeg', q);
      }
      const size = dataUrlByteSize(url);
      if (size <= maxBytes) {
        return { dataUrl: url, width: workingCanvas.width, height: workingCanvas.height, byteSize: size };
      }
    }
    // Downscale by 20% and retry if still larger than maxBytes
    const nextW = Math.max(480, Math.round(workingCanvas.width * 0.8));
    const nextH = Math.max(480, Math.round(workingCanvas.height * 0.8));
    const scaled = document.createElement('canvas');
    scaled.width = nextW;
    scaled.height = nextH;
    const ctx = scaled.getContext('2d');
    if (!ctx) break;
    ctx.drawImage(workingCanvas, 0, 0, nextW, nextH);
    workingCanvas = scaled;
  }

  let fallbackUrl = workingCanvas.toDataURL('image/webp', 0.65);
  if (!fallbackUrl.startsWith('data:image/webp')) {
    fallbackUrl = workingCanvas.toDataURL('image/jpeg', 0.7);
  }
  return {
    dataUrl: fallbackUrl,
    width: workingCanvas.width,
    height: workingCanvas.height,
    byteSize: dataUrlByteSize(fallbackUrl),
  };
}

export async function compressFileToWebP(
  file: File,
  opts: { maxWidth?: number; maxHeight?: number; maxBytes?: number } = {}
): Promise<{ dataUrl: string; width: number; height: number; byteSize: number }> {
  const maxWidth = opts.maxWidth ?? 1600;
  const maxHeight = opts.maxHeight ?? 1600;
  const maxBytes = opts.maxBytes ?? 480 * 1024;

  const raw = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => resolve(String(reader.result || ''));
    reader.readAsDataURL(file);
  });

  if (file.type === 'image/gif') {
    return { dataUrl: raw, width: 0, height: 0, byteSize: file.size };
  }

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Invalid or unsupported image file.'));
    el.src = raw;
  });

  let { width, height } = img;
  if (width > maxWidth || height > maxHeight) {
    const ratio = Math.min(maxWidth / width, maxHeight / height);
    width = Math.max(1, Math.round(width * ratio));
    height = Math.max(1, Math.round(height * ratio));
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { dataUrl: raw, width, height, byteSize: dataUrlByteSize(raw) };
  }
  ctx.drawImage(img, 0, 0, width, height);
  return canvasToCompressedWebP(canvas, maxBytes);
}
