import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, MessageCircle, RotateCcw, Truck } from 'lucide-react';
import { motion } from 'motion/react';
import { useStore } from '../context/StoreContext';
import { apiFetch } from '../utils/api';
import { hexToRgba, normalizeHeroConfig } from '../utils/themeDefaults';
import { getReturnDays } from '../utils/returnPolicy';
import { Button, ProductCard, ProductImage, RatingStars, Skeleton, Tabs } from '../components/ui/DesignSystem';
import { CollectionShowcase } from '../components/storefront/CollectionShowcase';
import type { BlogPost, HeroSlide, HomepageSection, Product, Review } from '../types/store';

function RevealSection({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.08 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      style={{ transitionTimingFunction: 'cubic-bezier(0.16, 1, 0.3, 1)' }}
      className={`transition-all duration-500 ${
        visible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-4'
      } ${className}`}
    >
      {children}
    </div>
  );
}

function CountdownClock({ targetIso }: { targetIso: string }) {
  const [remaining, setRemaining] = useState({ d: 2, h: 14, m: 30, s: 0 });

  useEffect(() => {
    const update = () => {
      const diff = Math.max(0, new Date(targetIso).getTime() - Date.now());
      const d = Math.floor(diff / (1000 * 60 * 60 * 24));
      const h = Math.floor((diff / (1000 * 60 * 60)) % 24);
      const m = Math.floor((diff / (1000 * 60)) % 60);
      const s = Math.floor((diff / 1000) % 60);
      setRemaining({ d, h, m, s });
    };
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [targetIso]);

  const pad = (n: number) => String(n).padStart(2, '0');

  return (
    <div className="inline-flex items-center gap-2.5 font-mono tabular-nums text-sm">
      {[
        { label: 'Days', val: pad(remaining.d) },
        { label: 'Hrs', val: pad(remaining.h) },
        { label: 'Min', val: pad(remaining.m) },
        { label: 'Sec', val: pad(remaining.s) },
      ].map((unit) => (
        <div key={unit.label} className="flex flex-col items-center border border-[#262626] bg-[#0a0a0a] px-3 py-2 min-w-[54px]">
          <span className="text-lg font-semibold text-[#f2efe9]">{unit.val}</span>
          <span className="text-[10px] uppercase tracking-wider text-[#c9a45c]">{unit.label}</span>
        </div>
      ))}
    </div>
  );
}

const HEADING_SIZE_CLASS: Record<HeroSlide['fontSize'], string> = {
  sm: 'text-[clamp(1.65rem,3.3vw,2.75rem)]',
  md: 'text-[clamp(1.9rem,4.1vw,3.4rem)]',
  lg: 'text-[clamp(2.1rem,5vw,4.25rem)]',
  xl: 'text-[clamp(2.35rem,5.8vw,4.9rem)]',
};

function HeroBannerSlider({ section, navigate }: { section: HomepageSection; navigate: (to: string) => void }) {
  const { slides, slider } = normalizeHeroConfig(section);
  const visibleSlides = slides.filter((s) => s.visible !== false);
  const activeSlides = visibleSlides.length > 0 ? visibleSlides : slides;
  const [slideIdx, setSlideIdx] = useState(0);
  const [imgLoaded, setImgLoaded] = useState(false);
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    if (slideIdx >= activeSlides.length) {
      setSlideIdx(0);
    }
  }, [activeSlides.length, slideIdx]);

  useEffect(() => {
    if (!slider.autoplay || activeSlides.length <= 1) return;
    const timer = setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % activeSlides.length);
    }, Math.max(2000, slider.speedMs));
    return () => clearInterval(timer);
  }, [slider.autoplay, slider.speedMs, activeSlides.length]);

  const current = activeSlides[slideIdx] || activeSlides[0];
  useEffect(() => {
    setImgLoaded(false);
  }, [current?.desktopImage, current?.mobileImage]);

  if (!current) return null;

  const verticalClass =
    current.verticalAlign === 'top'
      ? 'items-start pt-14 sm:pt-20 pb-10'
      : current.verticalAlign === 'bottom'
      ? 'items-end pt-10 pb-14 sm:pb-20'
      : 'items-center py-14 sm:py-20';

  const alignWrapperClass =
    current.textAlign === 'center'
      ? 'items-center text-center mx-auto'
      : current.textAlign === 'right'
      ? 'items-center text-center lg:items-end lg:text-right mx-auto lg:ml-auto lg:mr-0'
      : 'items-center text-center lg:items-start lg:text-left mx-auto lg:mx-0';

  const buttonRowAlign =
    current.textAlign === 'center'
      ? 'justify-center'
      : current.textAlign === 'right'
      ? 'justify-center lg:justify-end'
      : 'justify-center lg:justify-start';

  const desktopSrc = current.desktopImage || '/src/assets/images/hero_atelier_campaign_1796040730277.jpg';
  const mobileSrc = current.mobileImage || desktopSrc;

  return (
    <section
      style={
        {
          ['--hero-h-mobile' as any]: `${slider.heightMobileVh}svh`,
          ['--hero-h-tablet' as any]: `${slider.heightTabletVh}svh`,
          ['--hero-h-desktop' as any]: `${slider.heightDesktopVh}svh`,
        } as React.CSSProperties
      }
      className={`relative w-full overflow-hidden bg-[#0a0a0a] min-h-[var(--hero-h-mobile)] md:min-h-[var(--hero-h-tablet)] lg:min-h-[var(--hero-h-desktop)] flex ${verticalClass} select-none border-b border-[#262626]`}
      onTouchStart={(e) => {
        touchStartX.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        if (touchStartX.current === null || activeSlides.length <= 1) return;
        const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
        const delta = endX - touchStartX.current;
        touchStartX.current = null;
        if (Math.abs(delta) > 40) {
          setSlideIdx((prev) => (delta < 0 ? (prev + 1) % activeSlides.length : (prev - 1 + activeSlides.length) % activeSlides.length));
        }
      }}
    >
      {!imgLoaded && <div className="absolute inset-0 bg-[#131313] animate-pulse" aria-hidden="true" />}
      <picture key={current.id} className="absolute inset-0 h-full w-full overflow-hidden">
        <source media="(max-width: 767px)" srcSet={mobileSrc} />
        <img
          ref={(el) => {
            if (el && el.complete && el.naturalWidth > 0 && !imgLoaded) {
              setImgLoaded(true);
            }
          }}
          src={desktopSrc}
          alt={current.heading || section.title}
          referrerPolicy="no-referrer"
          onLoad={() => setImgLoaded(true)}
          onError={() => setImgLoaded(true)}
          style={current.fit === 'cover' ? { objectPosition: `${current.focalX}% ${current.focalY}%` } : undefined}
          className={`h-full w-full hero-slow-zoom ${current.fit === 'contain' ? 'object-contain bg-[#0a0a0a]' : 'object-cover'} transition-opacity duration-500 ${
            imgLoaded ? 'opacity-100' : 'opacity-0'
          }`}
        />
      </picture>

      {/* Dark Overlay Scrim for Readability */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{ backgroundColor: hexToRgba(current.overlayColor, Math.max(42, current.overlayOpacity)) }}
      />
      <div className="absolute inset-0 pointer-events-none bg-gradient-to-t from-[#0a0a0a]/70 via-black/20 to-black/25" />

      {/* Slide Content: small label, heading, short line, sharp button with hover fill */}
      <div className="relative z-10 mx-auto w-full max-w-[1440px] px-4 md:px-[24px] lg:px-12">
        <motion.div
          key={current.id}
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: 'easeOut' }}
          className={`flex flex-col gap-4 max-w-2xl ${alignWrapperClass}`}
          style={{ color: current.textColor || '#f2efe9' }}
        >
          {current.eyebrow && (
            <p className="text-[11px] font-medium uppercase tracking-[3px] text-[#c9a45c]">
              {current.eyebrow}
            </p>
          )}
          <h1
            className={`font-display ${HEADING_SIZE_CLASS[current.fontSize || 'lg']} font-semibold leading-[1.08] tracking-tight text-[#f2efe9] [text-wrap:balance]`}
          >
            {current.heading}
          </h1>
          {current.subheading && (
            <p className="text-[clamp(0.95rem,1.4vw,1.1rem)] text-[#f2efe9]/85 max-w-xl leading-relaxed">
              {current.subheading}
            </p>
          )}
          {current.buttonText && (
            <div className={`flex flex-wrap items-center pt-2 ${buttonRowAlign}`}>
              <button
                type="button"
                onClick={() => navigate(current.buttonLink || '/collections/all')}
                className="inline-flex items-center gap-2.5 border border-[#c9a45c] bg-[#0a0a0a]/65 px-7 py-3.5 text-xs font-semibold uppercase tracking-[0.14em] text-[#f2efe9] hover:bg-[#c9a45c] hover:text-[#0a0a0a] transition-colors duration-200 cursor-pointer"
              >
                <span>{current.buttonText}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          )}
        </motion.div>
      </div>

      {/* Sharp Slider Arrows */}
      {slider.showArrows && activeSlides.length > 1 && (
        <>
          <button
            type="button"
            aria-label="Previous banner slide"
            onClick={() => setSlideIdx((prev) => (prev - 1 + activeSlides.length) % activeSlides.length)}
            className="hidden sm:flex absolute left-4 top-1/2 -translate-y-1/2 z-20 h-10 w-10 items-center justify-center border border-[#262626] bg-[#0a0a0a]/75 text-[#f2efe9] hover:border-[#c9a45c] hover:text-[#c9a45c] transition-colors cursor-pointer"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button
            type="button"
            aria-label="Next banner slide"
            onClick={() => setSlideIdx((prev) => (prev + 1) % activeSlides.length)}
            className="hidden sm:flex absolute right-4 top-1/2 -translate-y-1/2 z-20 h-10 w-10 items-center justify-center border border-[#262626] bg-[#0a0a0a]/75 text-[#f2efe9] hover:border-[#c9a45c] hover:text-[#c9a45c] transition-colors cursor-pointer"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </>
      )}

      {/* Sharp Bar Dots */}
      {slider.showDots && activeSlides.length > 1 && (
        <div className="absolute bottom-5 inset-x-0 z-20 flex items-center justify-center gap-2">
          {activeSlides.map((s, idx) => (
            <button
              key={s.id}
              type="button"
              aria-label={`Go to slide ${idx + 1}`}
              onClick={() => setSlideIdx(idx)}
              className={`h-1 transition-all cursor-pointer ${
                idx === slideIdx ? 'w-8 bg-[#c9a45c]' : 'w-3 bg-white/35 hover:bg-white/75'
              }`}
            />
          ))}
        </div>
      )}
    </section>
  );
}

export function HomePage() {
  const { homepageSections, collections, settings, navigate, showToast } = useStore();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<{
    featuredProducts: Product[];
    newArrivals: Product[];
    bestSellers: Product[];
    reviews: Array<Review & { product_slug?: string }>;
    blogPosts: BlogPost[];
  }>({
    featuredProducts: [],
    newArrivals: [],
    bestSellers: [],
    reviews: [],
    blogPosts: [],
  });
  const [catalogTab, setCatalogTab] = useState<'new' | 'best'>('new');
  const [newsletterEmail, setNewsletterEmail] = useState('');

  useEffect(() => {
    apiFetch<any>('/api/home')
      .then((res) => setData(res))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const handleNewsletter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newsletterEmail) return;
    try {
      const res = await apiFetch<{ message: string }>('/api/newsletter', {
        method: 'POST',
        body: JSON.stringify({ email: newsletterEmail }),
      });
      showToast(res.message, 'success');
      setNewsletterEmail('');
    } catch (err: any) {
      showToast(err.message, 'error');
    }
  };

  if (loading) {
    return (
      <div className="space-y-[40px] md:space-y-[56px] lg:space-y-[80px] pb-16">
        <Skeleton className="min-h-[70svh] lg:min-h-[86svh] w-full" />
        <div className="mx-auto max-w-[1440px] px-4 md:px-[24px] grid grid-cols-2 lg:grid-cols-4 gap-[12px] md:gap-[20px]">
          {[1, 2, 3, 4].map((i) => (
            <Skeleton key={i} className="aspect-[3/4] w-full" />
          ))}
        </div>
      </div>
    );
  }

  const returnDays = getReturnDays(settings);
  const whatsappNumber = settings?.whatsapp_number || '923709317114';

  return (
    <div className="space-y-[40px] md:space-y-[56px] lg:space-y-[80px] pb-20">
      {homepageSections.map((section) => {
        if (!section.is_visible) return null;

        switch (section.type) {
          case 'hero':
            return <HeroBannerSlider key={section.id} section={section} navigate={navigate} />;

          case 'collections':
            return (
              <RevealSection key={section.id}>
                {/* Intro Text Block Between Banner and Collections */}
                <div className="mx-auto max-w-[1440px] px-4 md:px-[24px] pt-[24px] pb-[24px] md:pt-[48px] md:pb-[32px] lg:pt-[64px] lg:pb-[40px] text-center">
                  <p className="text-[11px] font-medium uppercase tracking-[3px] text-[#8a8a8a]">
                    Outfits By KD Atelier
                  </p>
                  <h2 className="font-display text-2xl sm:text-3xl lg:text-4xl font-semibold text-[#f2efe9] mt-2.5 [text-wrap:balance]">
                    {section.title || 'Tailored Silhouettes for Every Season'}
                  </h2>
                  <span className="block mx-auto my-3.5 h-[1px] w-[40px] bg-[#c9a45c]" aria-hidden="true" />
                  <p className="text-sm text-[#8a8a8a] max-w-xl mx-auto">
                    Quality fabrics crafted for comfort, quiet refinement, and everyday wear.
                  </p>
                </div>

                {/* Seamless 4-Column Collections Strip (Desktop & Tablet) / Mobile 2-Col */}
                <section className="mx-auto max-w-[1440px] px-4 md:px-[24px]">
                  <div className="grid grid-cols-2 gap-[12px] md:grid-cols-4 md:gap-0 border-t border-b border-[#262626]">
                    {collections
                      .filter((c) => c.slug !== 'all' && c.slug !== 'new-arrivals')
                      .slice(0, 4)
                      .map((col) => (
                        <button
                          key={col.id}
                          type="button"
                          onClick={() => navigate(`/collections/${col.slug}`)}
                          className="group relative aspect-[3/4] w-full overflow-hidden border border-[#262626] md:border-y-0 md:border-l md:last:border-r text-left cursor-pointer bg-[#131313]"
                        >
                          <ProductImage
                            src={col.image}
                            alt={col.title}
                            objectPosition="50% 0%"
                            className="h-full w-full"
                            imgClassName="collection-desktop-tablet-img transition-transform duration-700 ease-out group-hover:scale-105"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent" />
                          <div className="absolute inset-x-4 bottom-4 sm:inset-x-5 sm:bottom-5">
                            <p className="font-display text-sm sm:text-base font-medium uppercase tracking-[2px] text-[#f2efe9] leading-snug">
                              {col.title}
                            </p>
                            <p className="hidden md:block text-[11px] font-medium uppercase tracking-[2px] text-[#c9a45c] mt-1.5 opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-300">
                              Shop Now →
                            </p>
                          </div>
                        </button>
                      ))}
                  </div>
                </section>

                {/* Trust Strip Below Collections */}
                <div className="mt-[40px] md:mt-[56px] border-y border-[#262626] bg-[#131313]">
                  <div className="mx-auto max-w-[1440px] px-4 md:px-[24px] py-8 grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[#262626]">
                    <div className="flex items-center justify-center gap-3 py-3 md:py-0 md:px-6 text-center md:text-left">
                      <Truck className="h-5 w-5 shrink-0 text-[#c9a45c]" strokeWidth={1.5} />
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[#f2efe9]">All Pakistan Delivery</p>
                        <p className="text-xs text-[#8a8a8a] mt-0.5">Nationwide dispatch to your doorstep</p>
                      </div>
                    </div>
                    <div className="flex items-center justify-center gap-3 py-3 md:py-0 md:px-6 text-center md:text-left">
                      <RotateCcw className="h-5 w-5 shrink-0 text-[#c9a45c]" strokeWidth={1.5} />
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[#f2efe9]">{returnDays}-Day Exchange</p>
                        <p className="text-xs text-[#8a8a8a] mt-0.5">Easy exchange within {returnDays} days of delivery</p>
                      </div>
                    </div>
                    <a
                      href={`https://wa.me/${whatsappNumber}?text=${encodeURIComponent('Assalam-o-Alaikum, I need order assistance at Outfits By KD.')}`}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center justify-center gap-3 py-3 md:py-0 md:px-6 text-center md:text-left group"
                    >
                      <MessageCircle className="h-5 w-5 shrink-0 text-[#c9a45c]" strokeWidth={1.5} />
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[#f2efe9] group-hover:text-[#c9a45c] transition-colors">
                          Order Support on WhatsApp
                        </p>
                        <p className="text-xs text-[#8a8a8a] mt-0.5">Direct sizing & order assistance</p>
                      </div>
                    </a>
                  </div>
                </div>
              </RevealSection>
            );

          case 'featured_products':
            return (
              <RevealSection key={section.id}>
                <section className="mx-auto max-w-[1440px] px-4 md:px-[24px] space-y-6">
                  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#262626] pb-4">
                    <div>
                      <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#f2efe9]">{section.title}</h2>
                      <span className="block mt-2.5 h-[1px] w-[40px] bg-[#c9a45c]" aria-hidden="true" />
                      <p className="text-sm text-[#8a8a8a] mt-2">{section.subtitle}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate('/collections/all')}
                      className="text-xs font-semibold uppercase tracking-[0.12em] text-[#c9a45c] hover:underline underline-offset-4 whitespace-nowrap cursor-pointer"
                    >
                      Shop All Pieces →
                    </button>
                  </div>
                  {data.featuredProducts.length === 0 ? (
                    <div className="border border-[#262626] bg-[#131313] p-8 text-center text-sm text-[#8a8a8a]">
                      New seasonal pieces are being added soon.
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-[12px] md:gap-[20px]">
                      {data.featuredProducts.slice(0, 4).map((product) => (
                        <ProductCard key={product.id} product={product} />
                      ))}
                    </div>
                  )}
                </section>
              </RevealSection>
            );

          case 'sale_banner':
            return (
              <RevealSection key={section.id}>
                <section className="mx-auto max-w-[1440px] px-4 md:px-[24px]">
                  <div className="border border-[#262626] bg-[#131313] px-6 py-10 sm:px-12 sm:py-12 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-8">
                    <div className="space-y-2.5 max-w-xl">
                      <p className="text-[11px] uppercase tracking-[3px] text-[#c9a45c]">Seasonal Archive · Code WELCOME10</p>
                      <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#f2efe9] [text-wrap:balance]">{section.title}</h2>
                      <p className="text-sm text-[#8a8a8a] leading-relaxed">{section.subtitle}</p>
                    </div>
                    <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5">
                      {section.content?.saleEndsAt && <CountdownClock targetIso={section.content.saleEndsAt} />}
                      <Button
                        variant="primary"
                        size="lg"
                        onClick={() => navigate(section.content?.ctaUrl || '/collections/under-8000')}
                      >
                        {section.content?.ctaText || 'Shop Seasonal Edit'}
                      </Button>
                    </div>
                  </div>
                </section>
              </RevealSection>
            );

          case 'new_arrivals':
            return (
              <RevealSection key={section.id}>
                <section className="mx-auto max-w-[1440px] px-4 md:px-[24px] space-y-6">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#262626] pb-4">
                    <div>
                      <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#f2efe9]">{section.title}</h2>
                      <span className="block mt-2.5 h-[1px] w-[40px] bg-[#c9a45c]" aria-hidden="true" />
                      <p className="text-sm text-[#8a8a8a] mt-2">{section.subtitle}</p>
                    </div>
                    <Tabs
                      tabs={[
                        { id: 'new', label: 'New Arrivals' },
                        { id: 'best', label: 'Best Sellers' },
                      ]}
                      active={catalogTab}
                      onChange={(id) => setCatalogTab(id as 'new' | 'best')}
                    />
                  </div>
                  {(catalogTab === 'new' ? data.newArrivals : data.bestSellers).length === 0 ? (
                    <div className="border border-[#262626] bg-[#131313] p-8 text-center text-sm text-[#8a8a8a]">
                      No products available in this section yet.
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-[12px] md:gap-[20px]">
                      {(catalogTab === 'new' ? data.newArrivals : data.bestSellers).slice(0, 4).map((product) => (
                        <ProductCard key={product.id} product={product} />
                      ))}
                    </div>
                  )}
                </section>
              </RevealSection>
            );

          case 'best_sellers':
            return (
              <RevealSection key={section.id}>
                <section className="mx-auto max-w-[1440px] px-4 md:px-[24px] space-y-6">
                  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#262626] pb-4">
                    <div>
                      <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#f2efe9]">{section.title}</h2>
                      <span className="block mt-2.5 h-[1px] w-[40px] bg-[#c9a45c]" aria-hidden="true" />
                      <p className="text-sm text-[#8a8a8a] mt-2">{section.subtitle}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate('/collections/all?sort=best_selling')}
                      className="text-xs font-semibold uppercase tracking-[0.12em] text-[#c9a45c] hover:underline underline-offset-4 whitespace-nowrap cursor-pointer"
                    >
                      Shop Best Sellers →
                    </button>
                  </div>
                  {data.bestSellers.length === 0 ? (
                    <div className="border border-[#262626] bg-[#131313] p-8 text-center text-sm text-[#8a8a8a]">
                      Best sellers will appear here as orders arrive.
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-[12px] md:gap-[20px]">
                      {data.bestSellers.slice(0, Number(section.content?.limit || 4)).map((product) => (
                        <ProductCard key={product.id} product={product} />
                      ))}
                    </div>
                  )}
                </section>
              </RevealSection>
            );

          case 'trust_badges':
            return null;

          case 'reviews':
            return (
              <RevealSection key={section.id}>
                <section className="mx-auto max-w-[1440px] px-4 md:px-[24px] space-y-10">
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-10">
                    <div className="lg:col-span-7 space-y-5">
                      <div className="border-b border-[#262626] pb-3">
                        <h2 className="font-display text-2xl font-semibold text-[#f2efe9]">{section.title}</h2>
                        <span className="block mt-2 h-[1px] w-[40px] bg-[#c9a45c]" aria-hidden="true" />
                        <p className="text-sm text-[#8a8a8a] mt-2">{section.subtitle}</p>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {data.reviews.slice(0, 4).map((rev) => (
                          <div key={rev.id} className="border border-[#262626] bg-[#131313] p-5 space-y-3">
                            <RatingStars rating={rev.rating} />
                            <p className="text-sm font-semibold text-[#f2efe9]">{rev.title || rev.product_title}</p>
                            <p className="text-xs leading-relaxed text-[#8a8a8a]">{rev.body}</p>
                            <div className="pt-1 flex items-center justify-between text-[11px] text-[#8a8a8a]">
                              <span className="inline-flex items-center gap-2">
                                <span className="keep-round flex h-6 w-6 items-center justify-center border border-[#c9a45c]/40 bg-[#0a0a0a] text-[10px] font-semibold uppercase text-[#c9a45c]">
                                  {(rev.author_name || 'P').slice(0, 1)}
                                </span>
                                <span>{rev.author_name}</span>
                              </span>
                              {rev.verified_purchase ? <span className="text-[#c9a45c] font-medium">Verified Buyer</span> : null}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Journal Highlights */}
                    <div className="lg:col-span-5 space-y-5">
                      <div className="flex items-end justify-between border-b border-[#262626] pb-3">
                        <div>
                          <h2 className="font-display text-2xl font-semibold text-[#f2efe9]">Atelier Journal</h2>
                          <span className="block mt-2 h-[1px] w-[40px] bg-[#c9a45c]" aria-hidden="true" />
                          <p className="text-sm text-[#8a8a8a] mt-2">Material notes & craft stories.</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => navigate('/blog')}
                          className="text-xs font-semibold uppercase tracking-[0.1em] text-[#c9a45c] hover:underline cursor-pointer"
                        >
                          Read All →
                        </button>
                      </div>
                      <div className="space-y-4">
                        {data.blogPosts.slice(0, 2).map((post) => (
                          <button
                            key={post.id}
                            type="button"
                            onClick={() => navigate(`/blog/${post.slug}`)}
                            className="group flex gap-4 border border-[#262626] bg-[#131313] p-3 text-left hover:border-[#c9a45c] transition-colors w-full cursor-pointer"
                          >
                            <ProductImage src={post.cover_image} alt={post.title} className="h-20 w-24 shrink-0" />
                            <div className="min-w-0 space-y-1">
                              <p className="text-[11px] uppercase tracking-wider text-[#c9a45c]">{post.author}</p>
                              <h3 className="text-sm font-semibold text-[#f2efe9] group-hover:text-[#c9a45c] line-clamp-2 transition-colors">
                                {post.title}
                              </h3>
                              <p className="text-xs text-[#8a8a8a] line-clamp-1">{post.excerpt}</p>
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </section>
              </RevealSection>
            );

          case 'newsletter':
            return (
              <RevealSection key={section.id}>
                <section className="mx-auto max-w-[1440px] px-4 md:px-[24px]">
                  <div className="border border-[#262626] bg-[#131313] px-6 py-10 sm:px-12 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
                    <div className="max-w-lg space-y-1.5">
                      <h2 className="font-display text-2xl font-semibold text-[#f2efe9]">{section.title}</h2>
                      <p className="text-sm text-[#8a8a8a]">{section.subtitle}</p>
                    </div>
                    <form onSubmit={handleNewsletter} className="flex flex-col sm:flex-row w-full md:w-auto gap-0">
                      <input
                        type="email"
                        required
                        value={newsletterEmail}
                        onChange={(e) => setNewsletterEmail(e.target.value)}
                        placeholder="Enter your email"
                        className="flex-1 md:w-72 border border-[#262626] bg-[#0a0a0a] px-4 py-2.5 text-sm text-[#f2efe9] placeholder:text-[#6E6E6E] focus:border-[#c9a45c] focus:outline-none"
                      />
                      <Button type="submit">Join Dispatch</Button>
                    </form>
                  </div>
                </section>
              </RevealSection>
            );

          default:
            return null;
        }
      })}
      <div className="-mb-20">
        <CollectionShowcase showPageLink />
      </div>
    </div>
  );
}
