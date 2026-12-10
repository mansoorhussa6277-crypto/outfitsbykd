import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Info, MessageCircle, ShoppingBag, X } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { COLLECTION_SHOWCASE_DRESSES, type ShowcaseDress } from '../../data/collectionShowcaseData';

type ViewportTier = 'mobile' | 'tablet' | 'desktop';
type BuyPhase = 'idle' | 'folding' | 'dropping' | 'bagged' | 'confirmed';

interface CollectionShowcaseProps {
  dresses?: ShowcaseDress[];
  showPageLink?: boolean;
  isStandalonePage?: boolean;
}

const TAP_DELAY_MS = 280;

function formatShowcasePrice(amount: number): string {
  return `Rs. ${Math.round(amount).toLocaleString('en-PK')}`;
}

export function CollectionShowcase({
  dresses = COLLECTION_SHOWCASE_DRESSES,
  showPageLink = false,
  isStandalonePage = false,
}: CollectionShowcaseProps) {
  const { settings, navigate } = useStore();
  const total = dresses.length;
  const initialCenter = total >= 4 ? 3 : Math.floor(total / 2);

  const [activeIndex, setActiveIndex] = useState<number>(initialCenter);
  const [isFlipped, setIsFlipped] = useState(false);
  const [isFlipping, setIsFlipping] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [selectedSizes, setSelectedSizes] = useState<Record<string, string>>({});
  const [sizeError, setSizeError] = useState(false);
  const [hasInteracted, setHasInteracted] = useState(false);
  const [buyPhase, setBuyPhase] = useState<BuyPhase>('idle');
  const [confirmedOrder, setConfirmedOrder] = useState<{
    name: string;
    size: string;
    price: number;
    waUrl: string;
  } | null>(null);
  const [bagCount, setBagCount] = useState(0);

  const [viewportTier, setViewportTier] = useState<ViewportTier>(() => {
    if (typeof window === 'undefined') return 'desktop';
    if (window.innerWidth < 768) return 'mobile';
    if (window.innerWidth < 1024) return 'tablet';
    return 'desktop';
  });
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  const tapTimeoutRef = useRef<number | null>(null);
  const flipSettleTimerRef = useRef<number | null>(null);
  const buyTimersRef = useRef<number[]>([]);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const sheetDragStartYRef = useRef<number | null>(null);
  const [sheetDragOffsetY, setSheetDragOffsetY] = useState(0);
  const prevOffsetsRef = useRef<Record<string, number>>({});
  const sectionRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const updateViewport = () => {
      if (window.innerWidth < 768) setViewportTier('mobile');
      else if (window.innerWidth < 1024) setViewportTier('tablet');
      else setViewportTier('desktop');
    };
    updateViewport();
    window.addEventListener('resize', updateViewport, { passive: true });

    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const onMotionChange = () => setPrefersReducedMotion(Boolean(mq?.matches));
    if (mq) {
      onMotionChange();
      mq.addEventListener?.('change', onMotionChange);
    }

    return () => {
      window.removeEventListener('resize', updateViewport);
      mq?.removeEventListener?.('change', onMotionChange);
    };
  }, []);

  const clearPendingTap = useCallback(() => {
    if (tapTimeoutRef.current !== null) {
      window.clearTimeout(tapTimeoutRef.current);
      tapTimeoutRef.current = null;
    }
  }, []);

  const clearBuyTimers = useCallback(() => {
    buyTimersRef.current.forEach((id) => window.clearTimeout(id));
    buyTimersRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      clearPendingTap();
      clearBuyTimers();
      if (flipSettleTimerRef.current !== null) {
        window.clearTimeout(flipSettleTimerRef.current);
      }
    };
  }, [clearPendingTap, clearBuyTimers]);

  const activeDress = dresses[activeIndex] || dresses[0];
  const selectedSize = activeDress ? selectedSizes[activeDress.id] || '' : '';

  const halfWindow = viewportTier === 'mobile' ? 1 : viewportTier === 'tablet' ? 2 : 3;
  const slotStepPx = viewportTier === 'mobile' ? 148 : viewportTier === 'tablet' ? 156 : 176;
  const centerWidthPx = viewportTier === 'mobile' ? 228 : viewportTier === 'tablet' ? 250 : 278;
  const stageHeightPx = viewportTier === 'mobile' ? 370 : viewportTier === 'tablet' ? 410 : 450;

  const whatsappNumber = useMemo(() => {
    const cleaned = (settings?.whatsapp_number || '923709317114').replace(/\D/g, '');
    return cleaned || '923709317114';
  }, [settings?.whatsapp_number]);

  const buildWhatsappUrl = useCallback(
    (dress: ShowcaseDress, sizeLabel: string) => {
      const effectivePrice = dress.salePrice ?? dress.price;
      const msg = [
        'Assalam-o-Alaikum Outfits By KD,',
        `I would like to order: ${dress.name}`,
        `Size: ${sizeLabel}`,
        `Price: ${formatShowcasePrice(effectivePrice)}`,
      ].join('\n');
      return `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(msg)}`;
    },
    [whatsappNumber]
  );

  const openWhatsappLink = useCallback((url: string) => {
    const a = document.createElement('a');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }, []);

  const stepCarousel = useCallback(
    (delta: number) => {
      if (total <= 1 || buyPhase !== 'idle') return;
      clearPendingTap();
      setHasInteracted(true);
      setIsFlipped(false);
      setIsFlipping(false);
      setSizeError(false);
      setActiveIndex((prev) => (prev + delta + total * 10) % total);
    },
    [total, buyPhase, clearPendingTap]
  );

  const triggerFlip = useCallback(() => {
    setIsFlipped((prev) => !prev);
    if (!prefersReducedMotion) {
      setIsFlipping(true);
      if (flipSettleTimerRef.current !== null) {
        window.clearTimeout(flipSettleTimerRef.current);
      }
      flipSettleTimerRef.current = window.setTimeout(() => {
        setIsFlipping(false);
      }, 700);
    }
  }, [prefersReducedMotion]);

  const handleOpenDetails = useCallback(() => {
    clearPendingTap();
    setHasInteracted(true);
    setSizeError(false);
    setSheetDragOffsetY(0);
    setDetailsOpen(true);
  }, [clearPendingTap]);

  const handleCloseDetails = useCallback(() => {
    setDetailsOpen(false);
    setSheetDragOffsetY(0);
    setSizeError(false);
  }, []);

  const handleDressTap = useCallback(
    (index: number, offset: number) => {
      if (buyPhase !== 'idle' || detailsOpen) return;
      setHasInteracted(true);

      if (offset !== 0) {
        clearPendingTap();
        setIsFlipped(false);
        setIsFlipping(false);
        setSizeError(false);
        setActiveIndex(index);
        return;
      }

      if (tapTimeoutRef.current !== null) {
        clearPendingTap();
        setSizeError(false);
        setSheetDragOffsetY(0);
        setDetailsOpen(true);
        return;
      }

      tapTimeoutRef.current = window.setTimeout(() => {
        tapTimeoutRef.current = null;
        triggerFlip();
      }, TAP_DELAY_MS);
    },
    [buyPhase, detailsOpen, clearPendingTap, triggerFlip]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

      if (e.key === 'Escape' && detailsOpen) {
        e.preventDefault();
        handleCloseDetails();
        return;
      }
      if (!detailsOpen && buyPhase === 'idle') {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          stepCarousel(-1);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          stepCarousel(1);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [detailsOpen, buyPhase, handleCloseDetails, stepCarousel]);

  const handleBuyNow = useCallback(() => {
    if (!activeDress) return;
    if (!selectedSize) {
      setSizeError(true);
      return;
    }

    const effectivePrice = activeDress.salePrice ?? activeDress.price;
    const waUrl = buildWhatsappUrl(activeDress, selectedSize);

    clearPendingTap();
    clearBuyTimers();
    setDetailsOpen(false);
    setSheetDragOffsetY(0);
    setSizeError(false);
    setConfirmedOrder({
      name: activeDress.name,
      size: selectedSize,
      price: effectivePrice,
      waUrl,
    });

    if (prefersReducedMotion) {
      setBagCount((c) => c + 1);
      setBuyPhase('confirmed');
      openWhatsappLink(waUrl);
      const resetTimer = window.setTimeout(() => setBuyPhase('idle'), 3200);
      buyTimersRef.current = [resetTimer];
      return;
    }

    setBuyPhase('folding');
    const t1 = window.setTimeout(() => setBuyPhase('dropping'), 360);
    const t2 = window.setTimeout(() => {
      setBagCount((c) => c + 1);
      setBuyPhase('bagged');
    }, 780);
    const t3 = window.setTimeout(() => {
      setBuyPhase('confirmed');
      openWhatsappLink(waUrl);
    }, 1280);
    const t4 = window.setTimeout(() => {
      setBuyPhase('idle');
    }, 4400);

    buyTimersRef.current = [t1, t2, t3, t4];
  }, [activeDress, selectedSize, buildWhatsappUrl, clearPendingTap, clearBuyTimers, prefersReducedMotion, openWhatsappLink]);

  const handleDirectWhatsApp = useCallback(() => {
    if (!activeDress) return;
    const sizeLabel = selectedSize || activeDress.sizes[0] || 'Standard';
    openWhatsappLink(buildWhatsappUrl(activeDress, sizeLabel));
  }, [activeDress, selectedSize, buildWhatsappUrl, openWhatsappLink]);

  const positionedItems = useMemo(() => {
    const half = Math.floor(total / 2);
    return dresses.map((dress, index) => {
      let offset = index - activeIndex;
      if (offset > half) offset -= total;
      if (offset < -half) offset += total;
      return { dress, index, offset };
    });
  }, [dresses, activeIndex, total]);

  const nextOffsetsMap: Record<string, number> = {};
  positionedItems.forEach((item) => {
    nextOffsetsMap[item.dress.id] = item.offset;
  });
  const prevOffsets = prevOffsetsRef.current;

  useEffect(() => {
    prevOffsetsRef.current = nextOffsetsMap;
  });

  if (!activeDress) return null;

  const activeEffectivePrice = activeDress.salePrice ?? activeDress.price;

  return (
    <section
      ref={sectionRef}
      id="collection-showcase"
      aria-label="Collection Showcase"
      className="collection-showcase-root relative w-full bg-[#FAFAF8] text-[#181818] py-14 sm:py-20 overflow-x-clip border-y border-[#E9E4DA]"
    >
      {/* Editorial Section Header */}
      <div className="mx-auto max-w-[1440px] px-4 md:px-8 flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-8 sm:pb-10">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.24em] text-[#8E867B]">
            Outfits By KD Atelier
          </p>
          <h2 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#181818] mt-1.5 [text-wrap:balance]">
            Collection Showcase
          </h2>
          <span className="block mt-3 h-[1px] w-10 bg-[#B8975A]" aria-hidden="true" />
        </div>

        <div className="flex items-center gap-4">
          {isStandalonePage ? (
            <button
              type="button"
              onClick={() => navigate('/')}
              className="text-xs font-medium uppercase tracking-[0.16em] text-[#5F584F] hover:text-[#181818] transition-colors whitespace-nowrap cursor-pointer py-2"
            >
              ← Back to Storefront
            </button>
          ) : (
            showPageLink && (
              <button
                type="button"
                onClick={() => navigate('/collection')}
                className="text-xs font-medium uppercase tracking-[0.16em] text-[#8A6D3B] hover:text-[#181818] transition-colors whitespace-nowrap cursor-pointer py-2"
              >
                Open Full Showcase →
              </button>
            )
          )}
        </div>
      </div>

      {/* Faint soft floor-shadow gradient at the bottom */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 z-0 h-36 bg-gradient-to-b from-transparent via-[#F3EFE7]/55 to-[#E9E2D4]/75"
      />

      {/* Main Stage (shifts gently left on desktop/tablet or softly up on mobile when Details Panel opens) */}
      <div
        className="relative z-10 mx-auto max-w-[1440px] px-2 sm:px-6 transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
        style={{
          transform: detailsOpen
            ? viewportTier === 'mobile'
              ? 'translate3d(0, -18px, 0)'
              : `translate3d(${viewportTier === 'desktop' ? -170 : -110}px, 0, 0)`
            : 'translate3d(0, 0, 0)',
          willChange: 'transform',
        }}
      >
        {/* Continuous Horizontal Gold Rail (#B8975A) */}
        <div className="relative mx-auto max-w-[1260px]">
          <div className="relative flex items-center" aria-hidden="true">
            <span className="keep-round h-2 w-2 shrink-0 bg-[#B8975A]" />
            <div className="h-[2px] flex-1 bg-[#B8975A]" />
            <span className="keep-round h-2 w-2 shrink-0 bg-[#B8975A]" />
          </div>

          {/* Left / Right Carousel Arrows */}
          <button
            type="button"
            onClick={() => stepCarousel(-1)}
            aria-label="Previous dress"
            className="keep-round absolute left-1 sm:left-3 top-1/2 -translate-y-1/2 z-40 flex h-11 w-11 items-center justify-center border border-[#DDD5C7] bg-[#FAFAF8] text-[#181818] hover:border-[#B8975A] hover:text-[#B8975A] transition-colors cursor-pointer"
          >
            <ChevronLeft className="h-5 w-5" strokeWidth={1.5} />
          </button>

          <button
            type="button"
            onClick={() => stepCarousel(1)}
            aria-label="Next dress"
            className="keep-round absolute right-1 sm:right-3 top-1/2 -translate-y-1/2 z-40 flex h-11 w-11 items-center justify-center border border-[#DDD5C7] bg-[#FAFAF8] text-[#181818] hover:border-[#B8975A] hover:text-[#B8975A] transition-colors cursor-pointer"
          >
            <ChevronRight className="h-5 w-5" strokeWidth={1.5} />
          </button>

          {/* Horizontal Hanging Line Viewport */}
          <div
            className="relative w-full overflow-visible select-none touch-pan-y"
            style={{ height: `${stageHeightPx}px` }}
            onTouchStart={(e) => {
              const t = e.touches[0];
              if (t) touchStartRef.current = { x: t.clientX, y: t.clientY };
            }}
            onTouchEnd={(e) => {
              if (!touchStartRef.current || detailsOpen || buyPhase !== 'idle') return;
              const t = e.changedTouches[0];
              if (!t) return;
              const dx = t.clientX - touchStartRef.current.x;
              const dy = t.clientY - touchStartRef.current.y;
              touchStartRef.current = null;
              if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy) * 1.2) {
                stepCarousel(dx < 0 ? 1 : -1);
              }
            }}
          >
            {positionedItems.map(({ dress, index, offset }) => {
              const absOffset = Math.abs(offset);
              const isVisibleInTier = absOffset <= halfWindow;
              if (!isVisibleInTier) return null;

              const isCenter = offset === 0;
              const prevOffset = prevOffsets[dress.id];
              const isWrapping = prevOffset !== undefined && Math.abs(offset - prevOffset) > halfWindow;

              const scale = isCenter ? 1 : absOffset === 1 ? 0.75 : absOffset === 2 ? 0.56 : 0.43;
              const opacity = isCenter ? 1 : absOffset === 1 ? 0.78 : absOffset === 2 ? 0.52 : 0.34;
              const blurPx = isCenter || absOffset === 1 ? 0 : absOffset === 2 ? 0.7 : 1.5;
              const translateX = offset * slotStepPx;
              const zIndex = isCenter ? 30 : 20 - absOffset * 4;

              // Center dress buy animation transforms (transform + opacity only)
              let buyTransform = 'translate3d(0, 0, 0) scale(1)';
              let buyOpacity = 1;
              if (isCenter) {
                if (buyPhase === 'folding') {
                  buyTransform = 'translate3d(0, 44px, 0) scaleX(0.54) scaleY(0.22)';
                  buyOpacity = 0.92;
                } else if (buyPhase === 'dropping') {
                  buyTransform = 'translate3d(0, 210px, 0) scale(0.14)';
                  buyOpacity = 0;
                } else if (buyPhase === 'bagged') {
                  buyTransform = 'translate3d(0, 210px, 0) scale(0.14)';
                  buyOpacity = 0;
                }
              }

              const showBack = isCenter && isFlipped;

              return (
                <div
                  key={dress.id}
                  style={{
                    width: `${centerWidthPx}px`,
                    height: `${stageHeightPx - 14}px`,
                    left: '50%',
                    top: 0,
                    zIndex,
                    opacity,
                    filter: blurPx > 0 ? `blur(${blurPx}px)` : 'none',
                    transform: `translate3d(calc(-50% + ${translateX}px), 0, 0) scale(${scale})`,
                    transformOrigin: '50% 0%',
                    transition: isWrapping
                      ? 'none'
                      : 'transform 620ms cubic-bezier(0.22, 1, 0.36, 1), opacity 500ms ease, filter 500ms ease',
                    willChange: 'transform, opacity',
                  }}
                  className="absolute"
                >
                  {/* Gold Hanger Ring & Fine Suspension Stem resting on the top rail */}
                  <span
                    aria-hidden="true"
                    className="keep-round absolute left-1/2 -top-[5px] -translate-x-1/2 h-2.5 w-2.5 border-2 border-[#B8975A] bg-[#FAFAF8] z-10 pointer-events-none"
                  />
                  <span
                    aria-hidden="true"
                    className="absolute left-1/2 top-[3px] -translate-x-1/2 h-5 w-[1.5px] bg-[#B8975A]/80 z-10 pointer-events-none"
                  />

                  {/* Idle Gentle Sway Container */}
                  <div
                    style={{
                      animationDelay: `${-(index * 0.85)}s`,
                    }}
                    className={`showcase-sway h-full w-full ${
                      isCenter && (isFlipped || isFlipping || detailsOpen || buyPhase !== 'idle')
                        ? 'showcase-sway-paused'
                        : ''
                    }`}
                  >
                    {/* Buy Animation Wrapper (transform + opacity only) */}
                    <div
                      style={{
                        transform: buyTransform,
                        opacity: buyOpacity,
                        transition:
                          buyPhase === 'folding'
                            ? 'transform 340ms cubic-bezier(0.22, 1, 0.36, 1), opacity 260ms ease'
                            : buyPhase === 'dropping'
                            ? 'transform 420ms cubic-bezier(0.55, 0, 0.85, 0.35), opacity 360ms ease'
                            : 'transform 380ms cubic-bezier(0.22, 1, 0.36, 1), opacity 300ms ease',
                        willChange: 'transform, opacity',
                      }}
                      className="relative h-full w-full"
                    >
                      {/* Interactive Garment Hit Area */}
                      <button
                        type="button"
                        onClick={() => handleDressTap(index, offset)}
                        aria-label={
                          isCenter
                            ? `${dress.name} — tap to flip, double tap for details`
                            : `Center ${dress.name}`
                        }
                        style={{
                          transform: isCenter && isFlipping ? 'scale(1.035) translate3d(0, -6px, 0)' : 'scale(1) translate3d(0, 0, 0)',
                          filter: isCenter
                            ? isFlipping
                              ? 'drop-shadow(0 28px 34px rgba(24, 20, 14, 0.18))'
                              : 'drop-shadow(0 18px 24px rgba(24, 20, 14, 0.13))'
                            : 'none',
                          transition: 'transform 350ms cubic-bezier(0.22, 1, 0.36, 1), filter 350ms ease',
                          willChange: 'transform',
                        }}
                        className="showcase-perspective relative block h-full w-full cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#B8975A]"
                      >
                        <div
                          className="showcase-flip-inner relative h-full w-full"
                          style={{
                            transform: !prefersReducedMotion && showBack ? 'rotateY(180deg)' : 'rotateY(0deg)',
                          }}
                        >
                          {/* FRONT FACE */}
                          <div
                            className="showcase-face absolute inset-0 flex items-start justify-center"
                            style={{
                              opacity: prefersReducedMotion && showBack ? 0 : 1,
                              transition: prefersReducedMotion ? 'opacity 240ms ease' : undefined,
                            }}
                          >
                            <picture className="h-full w-full flex items-start justify-center">
                              {dress.frontWebp && <source type="image/webp" srcSet={dress.frontWebp} />}
                              <img
                                src={dress.frontImage}
                                alt={`${dress.name} front view`}
                                loading={absOffset <= 1 ? 'eager' : 'lazy'}
                                decoding="async"
                                referrerPolicy="no-referrer"
                                draggable={false}
                                className="h-full w-full object-contain object-top mix-blend-multiply select-none pointer-events-none"
                              />
                            </picture>
                          </div>

                          {/* BACK FACE (rendered only for center item or immediate flip readiness) */}
                          <div
                            className="showcase-face showcase-face-back absolute inset-0 flex items-start justify-center"
                            style={{
                              opacity: prefersReducedMotion ? (showBack ? 1 : 0) : 1,
                              transition: prefersReducedMotion ? 'opacity 240ms ease' : undefined,
                            }}
                          >
                            {absOffset <= 1 && (
                              <picture className="h-full w-full flex items-start justify-center">
                                {dress.backWebp && <source type="image/webp" srcSet={dress.backWebp} />}
                                <img
                                  src={dress.backImage}
                                  alt={`${dress.name} back view`}
                                  loading="lazy"
                                  decoding="async"
                                  referrerPolicy="no-referrer"
                                  draggable={false}
                                  className="h-full w-full object-contain object-top mix-blend-multiply select-none pointer-events-none"
                                />
                              </picture>
                            )}
                          </div>
                        </div>
                      </button>

                      {/* Small Visible "i" Info Button on Center Dress */}
                      {isCenter && buyPhase === 'idle' && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenDetails();
                          }}
                          aria-label={`View details for ${dress.name}`}
                          title="Dress details"
                          className="keep-round absolute top-8 right-2 sm:right-3 z-40 flex h-10 w-10 items-center justify-center border border-[#B8975A] bg-[#FAFAF8] text-[#181818] hover:bg-[#B8975A] hover:text-[#FAFAF8] transition-colors cursor-pointer shadow-sm"
                        >
                          <Info className="h-4 w-4" strokeWidth={1.75} />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Active Dress Caption + Hint + Bottom Shopping Bag */}
        <div className="mt-4 flex flex-col items-center text-center px-4">
          <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-[#8E867B]">
            {activeDress.fabric}
          </p>
          <h3 className="font-display text-2xl sm:text-[28px] font-semibold text-[#181818] mt-1">
            {activeDress.name}
          </h3>
          <div className="mt-1.5 flex items-center justify-center gap-2.5 text-sm tabular-nums">
            <span className="font-semibold text-[#181818]">{formatShowcasePrice(activeEffectivePrice)}</span>
            {activeDress.salePrice !== null && (
              <span className="text-[#8E867B] line-through">{formatShowcasePrice(activeDress.price)}</span>
            )}
          </div>

          {/* Hint text fading out after first interaction */}
          <p
            aria-hidden={hasInteracted}
            className={`mt-2 text-xs tracking-wide text-[#8E867B] transition-opacity duration-500 ${
              hasInteracted ? 'opacity-0 pointer-events-none' : 'opacity-100'
            }`}
          >
            Tap to flip, double tap for details
          </p>

          {/* Boutique Shopping Bag at Bottom of Section */}
          <div className="mt-5 flex flex-col items-center gap-3">
            <button
              type="button"
              onClick={handleOpenDetails}
              aria-label="Open dress details and buy options"
              className={`keep-round relative flex h-14 w-14 items-center justify-center border border-[#D9D0C1] bg-[#FAFAF8] text-[#181818] hover:border-[#B8975A] transition-colors cursor-pointer ${
                buyPhase === 'bagged' ? 'showcase-bag-bounce border-[#B8975A]' : ''
              }`}
            >
              <ShoppingBag className="h-5 w-5 text-[#181818]" strokeWidth={1.4} />
              {(buyPhase === 'bagged' || buyPhase === 'confirmed') && (
                <span className="keep-round absolute -top-1.5 -right-1.5 flex h-6 w-6 items-center justify-center bg-[#B8975A] text-[#FAFAF8] shadow-sm transition-transform duration-300 scale-100">
                  <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                </span>
              )}
              {buyPhase === 'idle' && bagCount > 0 && (
                <span className="keep-round absolute -top-1 -right-1 flex h-5 min-w-[20px] px-1 items-center justify-center bg-[#181818] text-[10px] font-medium text-[#FAFAF8] tabular-nums">
                  {bagCount}
                </span>
              )}
            </button>

            {/* Confirmation Message after Buy Animation */}
            {confirmedOrder && (
              <div
                role="status"
                className="flex flex-wrap items-center justify-center gap-3 border border-[#DED6C8] bg-[#FAFAF8] px-4 py-2.5 text-xs text-[#181818]"
              >
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <Check className="h-3.5 w-3.5 text-[#B8975A]" strokeWidth={2.2} />
                  <span>
                    {confirmedOrder.name} (Size {confirmedOrder.size}) ready for WhatsApp order
                  </span>
                </span>
                <a
                  href={confirmedOrder.waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold uppercase tracking-[0.12em] text-[#8A6D3B] underline underline-offset-4 hover:text-[#181818]"
                >
                  Open WhatsApp
                </a>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Details Panel Backdrop (tapping outside closes) */}
      {detailsOpen && (
        <div
          aria-hidden="true"
          onClick={handleCloseDetails}
          className="fixed inset-0 z-[55] bg-black/20 transition-opacity duration-300"
        />
      )}

      {/* Details Panel: Side panel on desktop/tablet, Bottom sheet on mobile */}
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`${activeDress.name} details`}
        aria-hidden={!detailsOpen}
        style={{
          transform:
            viewportTier === 'mobile'
              ? detailsOpen
                ? `translate3d(0, ${sheetDragOffsetY}px, 0)`
                : 'translate3d(0, 105%, 0)'
              : detailsOpen
              ? 'translate3d(0, 0, 0)'
              : 'translate3d(105%, 0, 0)',
          transition:
            sheetDragOffsetY > 0
              ? 'none'
              : 'transform 420ms cubic-bezier(0.22, 1, 0.36, 1)',
          willChange: 'transform',
        }}
        className={
          viewportTier === 'mobile'
            ? 'fixed inset-x-0 bottom-0 z-[60] max-h-[85dvh] overflow-y-auto bg-[#FAFAF8] text-[#181818] border-t border-[#E2DACB] px-5 pt-3 pb-7 shadow-2xl'
            : 'fixed inset-y-0 right-0 z-[60] w-full max-w-[420px] overflow-y-auto bg-[#FAFAF8] text-[#181818] border-l border-[#E2DACB] p-8 shadow-2xl flex flex-col justify-between'
        }
        onTouchStart={(e) => {
          if (viewportTier !== 'mobile') return;
          sheetDragStartYRef.current = e.touches[0]?.clientY ?? null;
        }}
        onTouchMove={(e) => {
          if (viewportTier !== 'mobile' || sheetDragStartYRef.current === null) return;
          const dy = (e.touches[0]?.clientY ?? sheetDragStartYRef.current) - sheetDragStartYRef.current;
          if (dy > 0) setSheetDragOffsetY(dy);
        }}
        onTouchEnd={() => {
          if (viewportTier !== 'mobile') return;
          if (sheetDragOffsetY > 65) {
            handleCloseDetails();
          } else {
            setSheetDragOffsetY(0);
          }
          sheetDragStartYRef.current = null;
        }}
      >
        <div>
          {/* Mobile Swipe Handle */}
          {viewportTier === 'mobile' && (
            <div className="flex justify-center pb-3" aria-hidden="true">
              <span className="h-1 w-10 bg-[#D2C9B8]" />
            </div>
          )}

          {/* Panel Header + Close */}
          <div className="flex items-start justify-between gap-4 pb-5 border-b border-[#EAE3D7]">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-[#8E867B]">
                {activeDress.fabric}
              </p>
              <h3 className="font-display text-2xl font-semibold text-[#181818] mt-1 leading-snug">
                {activeDress.name}
              </h3>
            </div>
            <button
              type="button"
              onClick={handleCloseDetails}
              aria-label="Close details panel"
              className="keep-round flex h-11 w-11 shrink-0 items-center justify-center border border-[#DDD5C7] text-[#181818] hover:border-[#B8975A] hover:text-[#B8975A] transition-colors cursor-pointer"
            >
              <X className="h-4 w-4" strokeWidth={1.6} />
            </button>
          </div>

          {/* Price */}
          <div className="py-5 border-b border-[#EAE3D7] flex items-baseline gap-3 tabular-nums">
            <span className="text-xl font-semibold text-[#181818]">
              {formatShowcasePrice(activeEffectivePrice)}
            </span>
            {activeDress.salePrice !== null && (
              <span className="text-sm text-[#8E867B] line-through">
                {formatShowcasePrice(activeDress.price)}
              </span>
            )}
          </div>

          {/* Description */}
          <p className="py-5 text-sm leading-relaxed text-[#4F4A43] border-b border-[#EAE3D7]">
            {activeDress.description}
          </p>

          {/* Selectable Sizes */}
          <div className="py-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-[0.14em] text-[#181818]">
                Select Size
              </span>
              {sizeError ? (
                <span className="text-xs font-medium text-[#B33A3A]">Please choose a size</span>
              ) : selectedSize ? (
                <span className="text-xs text-[#8A6D3B] font-medium">Selected: {selectedSize}</span>
              ) : null}
            </div>
            <div className="grid grid-cols-5 gap-2">
              {activeDress.sizes.map((size) => {
                const isSelected = selectedSize === size;
                return (
                  <button
                    key={size}
                    type="button"
                    onClick={() => {
                      setSelectedSizes((prev) => ({ ...prev, [activeDress.id]: size }));
                      setSizeError(false);
                    }}
                    className={`h-11 text-xs font-semibold uppercase tracking-wider border transition-colors cursor-pointer ${
                      isSelected
                        ? 'border-[#181818] bg-[#181818] text-[#FAFAF8]'
                        : sizeError
                        ? 'border-[#B33A3A] bg-[#FAFAF8] text-[#181818] hover:border-[#181818]'
                        : 'border-[#D7CFC1] bg-[#FAFAF8] text-[#181818] hover:border-[#B8975A]'
                    }`}
                  >
                    {size}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Actions: Buy Now + Order on WhatsApp */}
        <div className="pt-4 space-y-3">
          <button
            type="button"
            onClick={handleBuyNow}
            className="w-full min-h-[48px] bg-[#181818] px-6 py-3.5 text-xs font-semibold uppercase tracking-[0.16em] text-[#FAFAF8] hover:bg-[#B8975A] hover:text-[#181818] transition-colors cursor-pointer"
          >
            Buy Now
          </button>
          <button
            type="button"
            onClick={handleDirectWhatsApp}
            className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 border border-[#181818] bg-[#FAFAF8] px-6 py-3.5 text-xs font-semibold uppercase tracking-[0.16em] text-[#181818] hover:border-[#B8975A] hover:text-[#8A6D3B] transition-colors cursor-pointer"
          >
            <MessageCircle className="h-4 w-4" strokeWidth={1.6} />
            <span>Order on WhatsApp</span>
          </button>
        </div>
      </aside>
    </section>
  );
}
