import React, { useEffect, useState } from 'react';
import { ChevronDown, Heart, Menu, Search, ShoppingBag, User, X } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { ProductImage } from '../ui/DesignSystem';
import type { MenuItem } from '../../types/store';

export function StoreHeader() {
  const {
    settings,
    menus,
    routePath,
    navigate,
    cartCount,
    setCartDrawerOpen,
    setSearchOpen,
    wishlistIds,
    customer,
  } = useStore();

  const [barDismissed, setBarDismissed] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [megaOpenId, setMegaOpenId] = useState<number | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileAccordionId, setMobileAccordionId] = useState<number | null>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const announcementMessage = 'Delivery All Over Pakistan | Easy 7-Day Exchange';
  const currentPathname = (routePath.split('?')[0] || '/').replace(/\/+$/, '') || '/';

  const isNavActive = (url: string) => {
    const target = (url.split('?')[0] || '/').replace(/\/+$/, '') || '/';
    if (target === '/' || target === '/index.html') {
      return currentPathname === '/' || currentPathname === '/index.html';
    }
    if (target === '/collections/all') {
      return (
        currentPathname === '/collections/all' ||
        (currentPathname.startsWith('/collections/') && currentPathname !== '/collections/new-arrivals')
      );
    }
    return currentPathname === target || currentPathname.startsWith(`${target}/`);
  };

  const navItems = React.useMemo(() => {
    const defaultItems: MenuItem[] = [
      { id: -1, menu_id: 0, parent_id: null, label: 'Home', url: '/', position: 1, featured_image: null },
      { id: -2, menu_id: 0, parent_id: null, label: 'New In', url: '/collections/new-arrivals', position: 2, featured_image: null },
      { id: -3, menu_id: 0, parent_id: null, label: 'Collections', url: '/collections/all', position: 3, featured_image: null },
      { id: -4, menu_id: 0, parent_id: null, label: 'Journal', url: '/blog', position: 4, featured_image: null },
      { id: -5, menu_id: 0, parent_id: null, label: 'Track Order', url: '/track', position: 5, featured_image: null },
      { id: -6, menu_id: 0, parent_id: null, label: 'About', url: '/pages/about', position: 6, featured_image: null },
    ];
    const raw = menus.header || [];
    if (raw.length === 0) return defaultItems;
    const hasHome = raw.some((m) => m.url === '/' || m.label.trim().toLowerCase() === 'home');
    const list = hasHome ? raw : [defaultItems[0], ...raw];
    const order = ['home', 'new in', 'collections', 'journal', 'track order', 'about'];
    return [...list].sort((a, b) => {
      const ia = order.indexOf(a.label.trim().toLowerCase());
      const ib = order.indexOf(b.label.trim().toLowerCase());
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return (a.position ?? 0) - (b.position ?? 0);
    });
  }, [menus.header]);

  const handleLink = (url: string) => {
    setMegaOpenId(null);
    setMobileMenuOpen(false);
    navigate(url);
  };

  const announcementEnabled = settings?.announcement_config?.enabled !== false;

  return (
    <div className="sticky top-0 z-40 no-print">
      {/* Slim 1-Line Announcement Bar */}
      {announcementEnabled && !barDismissed && (
        <div className="relative flex h-8 items-center justify-center border-b border-[#262626] bg-[#131313] px-9 text-[11px] tracking-[0.12em] uppercase text-[#f2efe9]">
          <p className="truncate whitespace-nowrap text-center">{announcementMessage}</p>
          <button
            type="button"
            onClick={() => setBarDismissed(true)}
            aria-label="Dismiss announcement"
            className="absolute right-2.5 p-1 text-[#8a8a8a] hover:text-[#c9a45c] transition-colors cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Slim 3-Zone Sticky Header with Scroll Blur */}
      <header
        className={`relative border-b border-[#262626] transition-colors duration-200 ${
          scrolled ? 'bg-[#0a0a0a]/85 backdrop-blur-md' : 'bg-[#0a0a0a]'
        }`}
        onMouseLeave={() => setMegaOpenId(null)}
      >
        <div className="mx-auto grid h-16 max-w-[1440px] grid-cols-[44px_1fr_auto] items-center gap-[10px] px-[14px] md:flex md:h-14 md:items-center md:justify-between md:gap-4 lg:gap-7 md:px-[24px]">
          {/* Mobile menu trigger + Brand Wordmark with Round KD Logo */}
          <div className="contents md:flex md:items-center md:gap-2.5 md:min-w-0 md:shrink-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="flex h-11 w-[44px] items-center justify-center text-[#f2efe9] hover:text-[#c9a45c] shrink-0 cursor-pointer md:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => handleLink('/')}
              className="flex items-center gap-2 md:gap-2.5 min-w-0 text-left cursor-pointer group"
            >
              <span className="keep-round flex h-8 w-8 shrink-0 items-center justify-center border border-[#c9a45c] bg-[#131313] font-display text-xs font-semibold tracking-wider text-[#c9a45c] group-hover:bg-[#c9a45c] group-hover:text-[#0a0a0a] transition-colors">
                KD
              </span>
              <span className="font-display text-[13px] tracking-[0.12em] max-[380px]:text-[11px] max-[380px]:tracking-[0.08em] sm:text-base lg:text-lg md:tracking-[0.1em] font-semibold text-[#f2efe9] whitespace-nowrap overflow-hidden text-ellipsis">
                {settings?.logo_text || 'OUTFITS BY KD'}
              </span>
            </button>
          </div>

          {/* Concise Navigation Links */}
          <nav className="hidden md:flex items-center gap-4 lg:gap-7 text-xs font-medium uppercase tracking-[0.12em] text-[#8a8a8a]" aria-label="Main navigation">
            {navItems.slice(0, 6).map((item) => {
              const hasChildren = Boolean(item.children && item.children.length > 0);
              const active = isNavActive(item.url);
              return (
                <div
                  key={item.id}
                  className="relative"
                  onMouseEnter={() => setMegaOpenId(hasChildren ? item.id : null)}
                >
                  <button
                    type="button"
                    onClick={() => handleLink(item.url)}
                    className={`inline-flex items-center gap-1 py-2 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      active
                        ? 'text-[#f2efe9] underline decoration-[#c9a45c] decoration-1 underline-offset-[6px]'
                        : 'text-[#8a8a8a] hover:text-[#f2efe9] hover:underline hover:decoration-[#c9a45c] hover:underline-offset-[6px]'
                    }`}
                  >
                    <span>{item.label}</span>
                    {hasChildren && <ChevronDown className="h-3.5 w-3.5 opacity-70" />}
                  </button>
                </div>
              );
            })}
          </nav>

          {/* Search, Wishlist, Round Profile Picture & Bag */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Search store"
              className="flex h-10 w-10 md:h-9 md:w-9 items-center justify-center text-[#f2efe9] hover:text-[#c9a45c] shrink-0 cursor-pointer transition-colors"
            >
              <Search className="h-[17px] w-[17px]" />
            </button>
            <button
              type="button"
              onClick={() => handleLink('/wishlist')}
              aria-label="Wishlist"
              className="hidden sm:flex relative h-9 w-9 items-center justify-center text-[#f2efe9] hover:text-[#c9a45c] cursor-pointer transition-colors"
            >
              <Heart className="h-[17px] w-[17px]" />
              {wishlistIds.length > 0 && (
                <span className="absolute top-1 right-1 h-3.5 min-w-[14px] px-1 bg-[#c9a45c] text-[9px] font-mono font-semibold text-[#0a0a0a] flex items-center justify-center">
                  {wishlistIds.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => handleLink('/account')}
              aria-label="Customer account"
              className="keep-round hidden sm:flex h-8 w-8 items-center justify-center border border-[#262626] bg-[#131313] text-[#f2efe9] hover:border-[#c9a45c] hover:text-[#c9a45c] transition-colors cursor-pointer"
              title={customer ? customer.name : 'Account'}
            >
              {customer?.name ? (
                <span className="text-[11px] font-semibold uppercase text-[#c9a45c]">
                  {customer.name.trim().slice(0, 1)}
                </span>
              ) : (
                <User className="h-4 w-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setCartDrawerOpen(true)}
              className="inline-flex h-10 md:h-auto items-center justify-center gap-1.5 sm:gap-2 border border-[#c9a45c] bg-[#c9a45c] px-3 md:py-1.5 text-xs font-medium uppercase tracking-[0.08em] text-[#0a0a0a] hover:bg-transparent hover:text-[#f2efe9] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ShoppingBag className="h-3.5 w-3.5 shrink-0" />
              <span className="tabular-nums">
                <span className="max-[380px]:hidden">Bag </span>({cartCount})
              </span>
            </button>
          </div>
        </div>

        {/* Desktop & Tablet Mega Menu Dropdown */}
        {megaOpenId !== null && (
          <div className="hidden md:block absolute inset-x-0 top-full border-b border-[#262626] bg-[#0a0a0a]">
            {(() => {
              const parent = navItems.find((m) => m.id === megaOpenId);
              if (!parent || !parent.children?.length) return null;
              return (
                <div className="mx-auto grid max-w-[1440px] grid-cols-12 gap-8 px-[24px] py-8">
                  <div className="col-span-5 space-y-3">
                    <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#c9a45c]">{parent.label}</p>
                    <ul className="space-y-2.5">
                      {parent.children.map((child) => (
                        <li key={child.id}>
                          <button
                            type="button"
                            onClick={() => handleLink(child.url)}
                            className="text-sm font-medium text-[#f2efe9] hover:text-[#c9a45c] hover:underline underline-offset-4 cursor-pointer"
                          >
                            {child.label}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="col-span-7 grid grid-cols-2 gap-4">
                    {parent.children
                      .filter((c) => c.featured_image)
                      .slice(0, 2)
                      .map((feat) => (
                        <button
                          key={feat.id}
                          type="button"
                          onClick={() => handleLink(feat.url)}
                          className="group relative aspect-[4/3] overflow-hidden border border-[#262626] text-left cursor-pointer"
                        >
                          <ProductImage src={feat.featured_image} alt={feat.label} className="h-full w-full transition-transform duration-500 group-hover:scale-105" />
                          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent" />
                          <span className="absolute bottom-3 left-3 text-xs uppercase tracking-[0.12em] font-medium text-[#f2efe9]">
                            {feat.label}
                          </span>
                        </button>
                      ))}
                  </div>
                </div>
              );
            })()}
          </div>
        )}
      </header>

      {/* Mobile Slide-In Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden bg-black/75">
          <div className="w-80 max-w-[85vw] bg-[#0a0a0a] h-full flex flex-col border-r border-[#262626]">
            <div className="flex items-center justify-between border-b border-[#262626] px-5 py-4">
              <span className="inline-flex items-center gap-2 font-display text-base font-semibold tracking-wider text-[#f2efe9]">
                <span className="keep-round flex h-7 w-7 items-center justify-center border border-[#c9a45c] text-[11px] text-[#c9a45c]">
                  KD
                </span>
                <span>{settings?.logo_text || 'OUTFITS BY KD'}</span>
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close mobile menu"
                className="p-2 text-[#8a8a8a] hover:text-[#f2efe9] cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 divide-y divide-[#262626]">
              {navItems.map((item) => {
                const hasChildren = Boolean(item.children && item.children.length > 0);
                const isOpen = mobileAccordionId === item.id;
                const active = isNavActive(item.url);
                return (
                  <div key={item.id} className="py-3">
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => handleLink(item.url)}
                        className={`text-sm uppercase tracking-[0.1em] text-left flex-1 cursor-pointer ${
                          active
                            ? 'font-semibold text-[#c9a45c] underline decoration-[#c9a45c] underline-offset-4'
                            : 'font-medium text-[#f2efe9]'
                        }`}
                      >
                        {item.label}
                      </button>
                      {hasChildren && (
                        <button
                          type="button"
                          onClick={() => setMobileAccordionId(isOpen ? null : item.id)}
                          aria-label={`Toggle ${item.label} submenu`}
                          className="p-2 text-[#8a8a8a] cursor-pointer"
                        >
                          <ChevronDown className={`h-4 w-4 transition-transform ${isOpen ? 'rotate-180 text-[#c9a45c]' : ''}`} />
                        </button>
                      )}
                    </div>
                    {hasChildren && isOpen && (
                      <div className="mt-2 pl-3 space-y-2 border-l border-[#262626]">
                        {item.children!.map((sub) => (
                          <button
                            key={sub.id}
                            type="button"
                            onClick={() => handleLink(sub.url)}
                            className="block w-full text-left py-1 text-sm text-[#8a8a8a] hover:text-[#f2efe9] cursor-pointer"
                          >
                            {sub.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}

              <div className="pt-4 space-y-2">
                <button
                  type="button"
                  onClick={() => handleLink('/account')}
                  className="flex items-center gap-2.5 w-full py-2 text-sm font-medium text-[#f2efe9] cursor-pointer"
                >
                  <span className="keep-round flex h-6 w-6 items-center justify-center border border-[#c9a45c] text-[10px] text-[#c9a45c]">
                    {customer?.name ? customer.name.trim().slice(0, 1).toUpperCase() : <User className="h-3.5 w-3.5" />}
                  </span>
                  <span>{customer ? customer.name : 'Customer Account'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleLink('/wishlist')}
                  className="flex items-center gap-2.5 w-full py-2 text-sm font-medium text-[#f2efe9] cursor-pointer"
                >
                  <Heart className="h-4 w-4 text-[#c9a45c]" />
                  <span>Wishlist ({wishlistIds.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleLink('/admin')}
                  className="flex items-center gap-2.5 w-full py-2 text-sm font-medium text-[#c9a45c] cursor-pointer"
                >
                  <span>Merchant Admin Console</span>
                </button>
              </div>
            </div>
          </div>
          <div className="flex-1" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}
    </div>
  );
}
