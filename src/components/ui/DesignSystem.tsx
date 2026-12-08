import React, { useState } from 'react';
import { ChevronDown, Heart, MessageCircle, Plus, Star, X } from 'lucide-react';
import type { Product } from '../../types/store';
import { useStore } from '../../context/StoreContext';
import { formatMoney } from '../../utils/format';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
}

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  children,
  ...rest
}: ButtonProps) {
  const base =
    'inline-flex items-center justify-center gap-2 font-medium transition-colors duration-200 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#c9a45c] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer';
  const sizes = {
    sm: 'px-3.5 py-2 text-xs min-h-[36px]',
    md: 'px-5 py-2.5 text-xs sm:text-sm min-h-[42px]',
    lg: 'px-7 py-3.5 text-xs sm:text-sm min-h-[48px] uppercase tracking-[0.12em]',
  };
  const variants = {
    primary: 'border border-[#c9a45c] bg-[#c9a45c] text-[#0a0a0a] hover:bg-[#131313] hover:text-[#c9a45c]',
    secondary: 'border border-[#262626] bg-[#1a1a1a] text-[#f2efe9] hover:border-[#c9a45c] hover:text-[#c9a45c]',
    outline: 'border border-[#262626] bg-[#131313] text-[#f2efe9] hover:border-[#c9a45c] hover:text-[#c9a45c]',
    ghost: 'bg-transparent text-[#8a8a8a] hover:bg-[#1a1a1a] hover:text-[#f2efe9]',
    danger: 'border border-[#e5534b] bg-[#e5534b] text-[#0a0a0a] hover:bg-[#131313] hover:text-[#e5534b]',
  };
  return (
    <button className={`${base} ${sizes[size]} ${variants[variant]} ${className}`} {...rest}>
      {children}
    </button>
  );
}

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  labelClassName?: string;
}

export function Input({ label, error, className = '', labelClassName = '', id, ...rest }: InputProps) {
  const inputId = id || (label ? `inp-${label.toLowerCase().replace(/\s+/g, '-')}` : undefined);
  return (
    <div className="w-full space-y-1.5">
      {label && (
        <label htmlFor={inputId} className={`block text-xs font-medium text-[#8a8a8a] ${labelClassName}`.trim()}>
          {label}
        </label>
      )}
      <input
        id={inputId}
        className={`w-full border border-[#262626] bg-[#131313] px-3.5 py-2.5 text-sm text-[#f2efe9] placeholder:text-[#6E6E6E] focus:border-[#c9a45c] focus:outline-none min-h-[42px] ${
          error ? 'border-[#e5534b]' : ''
        } ${className}`}
        {...rest}
      />
      {error && <p className="text-xs text-[#e5534b]">{error}</p>}
    </div>
  );
}

export function Badge({
  children,
  tone = 'neutral',
}: {
  children: React.ReactNode;
  tone?: 'neutral' | 'accent' | 'warning' | 'danger' | 'success';
}) {
  const tones = {
    neutral: 'text-[#8a8a8a] border-[#262626] bg-[#131313]',
    accent: 'text-[#c9a45c] border-[#c9a45c]/40 bg-[#c9a45c]/10',
    warning: 'text-[#EAB308] border-[#EAB308]/35 bg-[#EAB308]/10',
    danger: 'text-[#e5534b] border-[#e5534b]/35 bg-[#e5534b]/10',
    success: 'text-[#3fb97a] border-[#3fb97a]/35 bg-[#3fb97a]/10',
  };
  return (
    <span className={`inline-flex items-center px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider border ${tones[tone]}`}>
      {children}
    </span>
  );
}

export function RatingStars({ rating, count }: { rating: number; count?: number }) {
  return (
    <div className="inline-flex items-center gap-1.5 text-xs text-[#8a8a8a]">
      <div className="flex items-center gap-0.5 text-[#c9a45c]" aria-label={`Rated ${rating} out of 5`}>
        {[1, 2, 3, 4, 5].map((n) => (
          <Star
            key={n}
            className={`h-3.5 w-3.5 ${n <= Math.round(rating) ? 'fill-[#c9a45c] text-[#c9a45c]' : 'text-[#262626]'}`}
          />
        ))}
      </div>
      <span className="tabular-nums font-medium text-[#f2efe9]">{rating > 0 ? rating.toFixed(1) : 'New'}</span>
      {count !== undefined && count > 0 && <span className="text-[#8a8a8a] tabular-nums">({count})</span>}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  maxWidth = 'max-w-2xl',
  surface = 'dark',
  children,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  maxWidth?: string;
  surface?: 'dark' | 'light';
  children: React.ReactNode;
}) {
  if (!open) return null;
  const isLight = surface === 'light';
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-[2px]" role="dialog" aria-modal="true">
      <div
        className={`relative w-full ${maxWidth} max-h-[90vh] overflow-y-auto border ${
          isLight ? 'bg-white border-[#E4E1DA] text-[#18181B]' : 'bg-[#131313] border-[#262626] text-[#f2efe9]'
        }`}
      >
        <div
          className={`flex items-center justify-between border-b px-6 py-4 sticky top-0 z-10 ${
            isLight ? 'border-[#E4E1DA] bg-white' : 'border-[#262626] bg-[#131313]'
          }`}
        >
          <h3 className={`font-display text-lg font-semibold ${isLight ? 'text-[#18181B]' : 'text-[#f2efe9]'}`}>{title || ''}</h3>
          <button
            onClick={onClose}
            aria-label="Close modal"
            className={`p-2 cursor-pointer ${
              isLight ? 'text-[#71717A] hover:text-[#18181B] hover:bg-[#F2F0EB]' : 'text-[#8a8a8a] hover:text-[#f2efe9] hover:bg-[#1a1a1a]'
            }`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-6">{children}</div>
      </div>
    </div>
  );
}

export function Drawer({
  open,
  onClose,
  title,
  side = 'right',
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  side?: 'left' | 'right';
  children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex bg-black/70 backdrop-blur-[1px]" role="dialog" aria-modal="true">
      {side === 'right' && <div className="flex-1" onClick={onClose} />}
      <div
        className={`relative w-full max-w-md bg-[#0a0a0a] text-[#f2efe9] h-full flex flex-col border-[#262626] ${
          side === 'right' ? 'border-l' : 'border-r'
        }`}
      >
        <div className="flex items-center justify-between border-b border-[#262626] px-6 py-4">
          <h3 className="font-display text-lg font-semibold text-[#f2efe9]">{title}</h3>
          <button
            onClick={onClose}
            aria-label="Close drawer"
            className="p-2 text-[#8a8a8a] hover:text-[#f2efe9] hover:bg-[#1a1a1a] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto">{children}</div>
      </div>
      {side === 'left' && <div className="flex-1" onClick={onClose} />}
    </div>
  );
}

export function Accordion({ items }: { items: Array<{ title: string; content: React.ReactNode }> }) {
  const [openIdx, setOpenIdx] = useState<number | null>(0);
  return (
    <div className="divide-y divide-[#262626] border-y border-[#262626]">
      {items.map((item, idx) => {
        const isOpen = openIdx === idx;
        return (
          <div key={item.title}>
            <button
              type="button"
              onClick={() => setOpenIdx(isOpen ? null : idx)}
              className="flex w-full items-center justify-between py-4 text-left text-sm font-medium text-[#f2efe9] hover:text-[#c9a45c] cursor-pointer"
            >
              <span>{item.title}</span>
              <ChevronDown className={`h-4 w-4 transition-transform duration-150 ${isOpen ? 'rotate-180 text-[#c9a45c]' : ''}`} />
            </button>
            {isOpen && <div className="pb-4 text-sm leading-relaxed text-[#8a8a8a]">{item.content}</div>}
          </div>
        );
      })}
    </div>
  );
}

export function Tabs({
  tabs,
  active,
  onChange,
}: {
  tabs: Array<{ id: string; label: string }>;
  active: string;
  onChange: (id: string) => void;
}) {
  return (
    <div className="inline-flex items-center gap-1 p-1 bg-[#131313] border border-[#262626]">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          onClick={() => onChange(tab.id)}
          className={`px-4 py-1.5 text-xs font-medium uppercase tracking-[0.08em] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            active === tab.id ? 'bg-[#c9a45c] text-[#0a0a0a]' : 'text-[#8a8a8a] hover:text-[#f2efe9]'
          }`}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse bg-[#1a1a1a] ${className}`} />;
}

/**
 * Renders studio product imagery or bespoke tailored technical garment SVGs
 * with a mandatory zero-broken-image fallback container.
 */
export function ProductImage({
  src,
  alt,
  className = '',
  imgClassName = '',
  fit = 'cover',
  objectPosition = '50% 0%',
  eager = false,
  width,
  height,
}: {
  src?: string | null;
  alt: string;
  className?: string;
  imgClassName?: string;
  fit?: 'cover' | 'contain';
  objectPosition?: string;
  eager?: boolean;
  width?: number;
  height?: number;
}) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);

  React.useEffect(() => {
    setFailed(false);
    setLoaded(false);
  }, [src]);

  if (src && src.startsWith('svg:')) {
    const kind = src.replace('svg:', '');
    return (
      <div className={`relative flex flex-col items-center justify-center bg-[#131313] text-[#f2efe9] overflow-hidden ${className}`}>
        <svg viewBox="0 0 240 180" className="w-3/4 h-3/4 text-[#c9a45c]" fill="none" stroke="currentColor" strokeWidth="1.5">
          {kind === 'wool-waistcoat' ? (
            <>
              <path d="M80 28 L104 22 L120 46 L136 22 L160 28 L174 62 L162 146 L120 156 L78 146 L66 62 Z" fill="#1a1a1a" />
              <path d="M120 46 L120 156" />
              <circle cx="120" cy="72" r="2" fill="currentColor" />
              <circle cx="120" cy="94" r="2" fill="currentColor" />
              <circle cx="120" cy="116" r="2" fill="currentColor" />
              <path d="M84 102 H108 V124 H84 Z" />
              <path d="M132 102 H156 V124 H132 Z" />
            </>
          ) : kind === 'studio-tote' ? (
            <>
              <path d="M96 58 C96 28 144 28 144 58" stroke="#c9a45c" strokeWidth="2.5" />
              <path d="M72 58 H168 L176 150 H64 Z" fill="#1a1a1a" />
              <path d="M64 82 H176" strokeDasharray="3 3" stroke="#c9a45c" />
              <rect x="104" y="98" width="32" height="22" stroke="#c9a45c" />
            </>
          ) : (
            <>
              <path d="M92 28 L120 38 L148 28 L184 52 L170 86 L154 78 L154 152 L86 152 L86 78 L70 86 L56 52 Z" fill="#1a1a1a" />
              <path d="M104 26 Q120 34 136 26 L136 36 Q120 44 104 36 Z" fill="#262626" />
              <path d="M120 38 V96" />
              <circle cx="120" cy="54" r="1.8" fill="currentColor" />
              <circle cx="120" cy="72" r="1.8" fill="currentColor" />
              <circle cx="120" cy="90" r="1.8" fill="currentColor" />
            </>
          )}
        </svg>
        <span className="mt-1 text-[10px] uppercase tracking-[0.16em] text-[#8a8a8a] font-mono">Atelier Pattern Edition</span>
      </div>
    );
  }

  if (!src || failed) {
    return (
      <div className={`flex flex-col items-center justify-center bg-[#131313] p-4 text-center ${className}`}>
        <span className="font-display text-sm text-[#8a8a8a]">{alt}</span>
      </div>
    );
  }

  return (
    <div className={`relative overflow-hidden bg-[#131313] ${className}`}>
      {!loaded && <div className="absolute inset-0 animate-pulse bg-[#1a1a1a]" aria-hidden="true" />}
      <img
        ref={(el) => {
          if (el && el.complete && el.naturalWidth > 0 && !loaded) {
            setLoaded(true);
          }
        }}
        src={src}
        alt={alt}
        width={width}
        height={height}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        referrerPolicy="no-referrer"
        onLoad={() => setLoaded(true)}
        onError={() => {
          setFailed(true);
          setLoaded(true);
        }}
        style={fit === 'cover' ? { objectPosition } : undefined}
        className={`h-full w-full ${fit === 'contain' ? 'object-contain p-1.5' : 'object-cover'} ${imgClassName} transition-opacity duration-300 ${
          loaded ? 'opacity-100' : 'opacity-0'
        }`}
      />
    </div>
  );
}

export function ProductCard({ product }: { product: Product }) {
  const { navigate, currency, wishlistIds, toggleWishlist, addToCart, settings } = useStore();
  const [hovered, setHovered] = useState(false);

  const primaryVariant = product.variants.find((v) => v.stock_quantity > 0) || product.variants[0];
  const inStock = product.variants.some((v) => v.stock_quantity > 0 || v.allow_backorder);
  const price = primaryVariant?.price ?? 0;
  const compareAt = primaryVariant?.compare_at_price ?? null;
  const discountPct = compareAt && compareAt > price ? Math.round(((compareAt - price) / compareAt) * 100) : 0;
  const isSaved = wishlistIds.includes(product.id);

  const primaryObj = product.images[0];
  const secondaryObj = product.images[1];
  const activeImgObj = hovered && secondaryObj ? secondaryObj : primaryObj;
  const activeUrl = activeImgObj?.url;
  const cardFit = product.image_fit === 'contain' ? 'contain' : 'cover';
  const objectPosition = `${activeImgObj?.focal_x ?? 50}% ${activeImgObj?.focal_y ?? 0}%`;

  const statusTag = !inStock ? 'SOLD OUT' : discountPct > 0 ? 'SALE' : product.is_new ? 'NEW' : null;
  const whatsappNumber = settings?.whatsapp_number || '923709317114';
  const whatsappUrl = `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(
    `Assalam-o-Alaikum, I want to order ${product.title} - ${formatMoney(price, 'PKR')}.`
  )}`;

  return (
    <article
      className="group flex flex-col transition-transform duration-200 md:hover:-translate-y-0.5"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div className="relative aspect-[3/4] w-full overflow-hidden bg-[#131313] border border-[#262626] group-hover:border-[#3A3A3A] transition-colors duration-200">
        <button
          type="button"
          onClick={() => navigate(`/products/${product.slug}`)}
          className="block h-full w-full text-left cursor-pointer"
          aria-label={`View ${product.title}`}
        >
          <ProductImage
            src={activeUrl}
            alt={activeImgObj?.alt_text || product.title}
            fit={cardFit}
            objectPosition={objectPosition}
            width={600}
            height={800}
            className="h-full w-full"
            imgClassName="transition-transform duration-500 ease-out group-hover:scale-[1.03]"
          />
        </button>

        {/* Top-left thin sharp rectangle badge only if NEW / SALE / SOLD OUT */}
        {statusTag && (
          <span
            className={`pointer-events-none absolute top-2.5 left-2.5 px-2 py-0.5 text-[10px] font-medium uppercase tracking-[0.14em] border ${
              statusTag === 'SALE'
                ? 'border-[#c9a45c] bg-[#0a0a0a]/90 text-[#c9a45c]'
                : statusTag === 'SOLD OUT'
                ? 'border-[#3A3A3A] bg-[#0a0a0a]/90 text-[#8a8a8a]'
                : 'border-[#f2efe9]/40 bg-[#0a0a0a]/90 text-[#f2efe9]'
            }`}
          >
            {statusTag}
          </span>
        )}

        {/* Top-right sharp wishlist toggle */}
        <button
          type="button"
          onClick={() => toggleWishlist(product.id)}
          aria-label={isSaved ? 'Remove from wishlist' : 'Save to wishlist'}
          className="absolute top-2.5 right-2.5 flex h-8 w-8 items-center justify-center bg-[#0a0a0a]/85 border border-[#262626] text-[#f2efe9] hover:border-[#c9a45c] hover:text-[#c9a45c] transition-colors cursor-pointer"
        >
          <Heart className={`h-3.5 w-3.5 ${isSaved ? 'fill-[#c9a45c] text-[#c9a45c]' : ''}`} />
        </button>

        {/* Slide-up Quick Add & WhatsApp Order strip on desktop/tablet hover (hidden on mobile) */}
        <div className="hidden md:grid grid-cols-2 absolute inset-x-0 bottom-0 z-10 translate-y-full group-hover:translate-y-0 transition-transform duration-200 ease-out border-t border-[#262626] bg-[#0a0a0a]/95">
          {primaryVariant && inStock ? (
            <button
              type="button"
              onClick={() => addToCart(product, primaryVariant, 1, true)}
              className="flex items-center justify-center gap-1.5 py-2.5 text-[11px] font-medium uppercase tracking-[0.1em] text-[#f2efe9] hover:bg-[#c9a45c] hover:text-[#0a0a0a] border-r border-[#262626] transition-colors cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Quick Add</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => navigate(`/products/${product.slug}`)}
              className="flex items-center justify-center gap-1.5 py-2.5 text-[11px] font-medium uppercase tracking-[0.1em] text-[#8a8a8a] hover:text-[#f2efe9] border-r border-[#262626] transition-colors cursor-pointer"
            >
              <span>View Piece</span>
            </button>
          )}
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noreferrer"
            className="flex items-center justify-center gap-1.5 py-2.5 text-[11px] font-medium uppercase tracking-[0.08em] text-[#c9a45c] hover:bg-[#c9a45c] hover:text-[#0a0a0a] transition-colors"
          >
            <MessageCircle className="h-3.5 w-3.5" />
            <span>WhatsApp</span>
          </a>
        </div>
      </div>

      {/* Clean unboxed metadata: small uppercase product name + bold price below */}
      <div className="mt-2.5 flex flex-col gap-1">
        <button
          type="button"
          onClick={() => navigate(`/products/${product.slug}`)}
          className="text-left text-xs font-medium uppercase tracking-[0.08em] text-[#f2efe9] hover:text-[#c9a45c] transition-colors line-clamp-1 cursor-pointer"
        >
          {product.title}
        </button>
        <div className="flex items-baseline gap-2 tabular-nums">
          <span className="text-sm font-bold text-[#f2efe9]">{formatMoney(price, currency)}</span>
          {Boolean(compareAt && compareAt > price) && (
            <span className="text-xs text-[#8a8a8a] line-through">{formatMoney(compareAt!, currency)}</span>
          )}
        </div>
      </div>
    </article>
  );
}
