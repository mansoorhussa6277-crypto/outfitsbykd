import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch, setCustomerMemoryToken } from '../utils/api';
import { trackAnalyticsEvent, TRANSLATIONS } from '../utils/format';
import type {
  CartItem,
  Collection,
  CurrencyCode,
  CustomerUser,
  HomepageSection,
  LangCode,
  MenuItem,
  Product,
  ProductVariant,
  ShippingZone,
  SiteSettings,
} from '../types/store';

export interface ToastItem {
  id: string;
  message: string;
  tone?: 'neutral' | 'success' | 'error';
}

interface StoreContextValue {
  routePath: string;
  navigate: (to: string) => void;
  loadingBootstrap: boolean;
  refreshBootstrap: () => Promise<void>;
  settings: SiteSettings | null;
  menus: { header: MenuItem[]; footerShop: MenuItem[]; footerHelp: MenuItem[] };
  homepageSections: HomepageSection[];
  collections: Collection[];
  shippingZones: ShippingZone[];
  customer: CustomerUser | null;
  setCustomer: (c: CustomerUser | null, token?: string | null) => void;
  logoutCustomer: () => Promise<void>;
  cart: CartItem[];
  cartCount: number;
  cartSubtotal: number;
  cartNote: string;
  setCartNote: (note: string) => void;
  appliedDiscountCode: string;
  setAppliedDiscountCode: (code: string) => void;
  addToCart: (product: Product, variant: ProductVariant, quantity?: number, openDrawer?: boolean) => Promise<void>;
  updateCartQuantity: (variantId: number, quantity: number) => void;
  removeFromCart: (variantId: number) => void;
  clearCart: () => void;
  cartDrawerOpen: boolean;
  setCartDrawerOpen: (open: boolean) => void;
  searchOpen: boolean;
  setSearchOpen: (open: boolean) => void;
  quickViewProduct: Product | null;
  setQuickViewProduct: (p: Product | null) => void;
  wishlistIds: number[];
  toggleWishlist: (productId: number) => Promise<void>;
  recentlyViewedIds: number[];
  recordProductView: (product: Product) => void;
  currency: CurrencyCode;
  setCurrency: (c: CurrencyCode) => void;
  lang: LangCode;
  setLang: (l: LangCode) => void;
  t: (key: string) => string;
  toasts: ToastItem[];
  showToast: (message: string, tone?: 'neutral' | 'success' | 'error') => void;
  dismissToast: (id: string) => void;
}

const StoreContext = createContext<StoreContextValue | null>(null);

const CART_STORAGE_KEY = 'zayr_cart_v1';
const WISHLIST_STORAGE_KEY = 'zayr_wishlist_v1';
const RECENT_STORAGE_KEY = 'zayr_recent_v1';
const SESSION_ID_KEY = 'zayr_guest_sid';

function getOrCreateSessionId(): string {
  try {
    let sid = localStorage.getItem(SESSION_ID_KEY);
    if (!sid) {
      sid = `sid_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
      localStorage.setItem(SESSION_ID_KEY, sid);
    }
    return sid;
  } catch {
    return 'guest';
  }
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [routePath, setRoutePath] = useState<string>(() => {
    const pathname = window.location.pathname || '/';
    if (window.location.hash) {
      window.history.replaceState({}, '', pathname + window.location.search);
    }
    return pathname + window.location.search;
  });
  const [loadingBootstrap, setLoadingBootstrap] = useState(true);
  const [settings, setSettings] = useState<SiteSettings | null>(null);
  const [menus, setMenus] = useState<{ header: MenuItem[]; footerShop: MenuItem[]; footerHelp: MenuItem[] }>({
    header: [],
    footerShop: [],
    footerHelp: [],
  });
  const [homepageSections, setHomepageSections] = useState<HomepageSection[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [shippingZones, setShippingZones] = useState<ShippingZone[]>([]);
  const [customer, setCustomerState] = useState<CustomerUser | null>(null);

  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem(CART_STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [cartNote, setCartNote] = useState('');
  const [appliedDiscountCode, setAppliedDiscountCode] = useState('');
  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [quickViewProduct, setQuickViewProduct] = useState<Product | null>(null);

  const [wishlistIds, setWishlistIds] = useState<number[]>(() => {
    try {
      const saved = localStorage.getItem(WISHLIST_STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [recentlyViewedIds, setRecentlyViewedIds] = useState<number[]>(() => {
    try {
      const saved = localStorage.getItem(RECENT_STORAGE_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [currency, setCurrency] = useState<CurrencyCode>('PKR');
  const [lang, setLangState] = useState<LangCode>('en');
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const showToast = useCallback((message: string, tone: 'neutral' | 'success' | 'error' = 'neutral') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const setLang = useCallback((nextLang: LangCode) => {
    setLangState(nextLang);
    document.documentElement.dir = nextLang === 'ur' ? 'rtl' : 'ltr';
    document.documentElement.lang = nextLang;
  }, []);

  const t = useCallback((key: string) => TRANSLATIONS[lang]?.[key] || TRANSLATIONS.en[key] || key, [lang]);

  const scrollToTopInstant = useCallback(() => {
    try {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
    } catch {
      window.scrollTo(0, 0);
    }
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
  }, []);

  useEffect(() => {
    if ('scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual';
    }
    scrollToTopInstant();
  }, [scrollToTopInstant]);

  useEffect(() => {
    scrollToTopInstant();
  }, [routePath, scrollToTopInstant]);

  const navigate = useCallback(
    (to: string) => {
      if (to === window.location.pathname + window.location.search) {
        window.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
        return;
      }
      window.history.pushState({}, '', to);
      setRoutePath(to);
      scrollToTopInstant();
    },
    [scrollToTopInstant]
  );

  useEffect(() => {
    const onPop = () => {
      setRoutePath(window.location.pathname + window.location.search);
      scrollToTopInstant();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [scrollToTopInstant]);

  const refreshBootstrap = useCallback(async () => {
    try {
      const data = await apiFetch<any>('/api/bootstrap');
      setSettings(data.settings);
      setMenus(data.menus);
      setHomepageSections(data.homepageSections);
      setCollections(data.collections);
      setShippingZones(data.shippingZones);
      if (data.customer) {
        setCustomerState(data.customer);
        if (Array.isArray(data.wishlistIds) && data.wishlistIds.length > 0) {
          setWishlistIds((prev) => Array.from(new Set([...prev, ...data.wishlistIds])));
        }
      }
    } catch {
      // keep fallback
    } finally {
      setLoadingBootstrap(false);
    }
  }, []);

  useEffect(() => {
    refreshBootstrap();
  }, [refreshBootstrap]);

  // Verify cart prices & stock against server on mount and when opening bag/checkout
  useEffect(() => {
    if (cart.length === 0) return;
    apiFetch<{ items: CartItem[] }>('/api/cart/verify', {
      method: 'POST',
      body: JSON.stringify({ items: cart.map((c) => ({ variant_id: c.variant_id, quantity: c.quantity })) }),
    })
      .then((res) => {
        if (Array.isArray(res.items)) {
          const changed =
            res.items.length !== cart.length ||
            res.items.some((item, idx) => item.price !== cart[idx]?.price || item.quantity !== cart[idx]?.quantity);
          if (changed) setCart(res.items);
        }
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartDrawerOpen, routePath]);

  useEffect(() => {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // ignore
    }
  }, [cart]);

  useEffect(() => {
    try {
      localStorage.setItem(WISHLIST_STORAGE_KEY, JSON.stringify(wishlistIds));
    } catch {
      // ignore
    }
  }, [wishlistIds]);

  const setCustomer = useCallback(
    (c: CustomerUser | null, token?: string | null) => {
      if (token !== undefined) setCustomerMemoryToken(token);
      setCustomerState(c);
      if (c) {
        apiFetch<{ wishlistIds: number[] }>('/api/account/wishlist/sync', {
          method: 'POST',
          body: JSON.stringify({ productIds: wishlistIds }),
        })
          .then((res) => {
            if (Array.isArray(res.wishlistIds)) setWishlistIds(res.wishlistIds);
          })
          .catch(() => {});

        apiFetch('/api/cart/sync', {
          method: 'POST',
          body: JSON.stringify({
            session_id: getOrCreateSessionId(),
            items: cart,
            discount_code: appliedDiscountCode,
            note: cartNote,
          }),
        }).catch(() => {});
      }
    },
    [appliedDiscountCode, cart, cartNote, wishlistIds]
  );

  const logoutCustomer = useCallback(async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setCustomerMemoryToken(null);
    setCustomerState(null);
    showToast('Signed out of your account');
  }, [showToast]);

  const addToCart = useCallback(
    async (product: Product, variant: ProductVariant, quantity = 1, openDrawer = true) => {
      if (variant.track_inventory && !variant.allow_backorder && variant.stock_quantity <= 0) {
        showToast('This variant is currently sold out', 'error');
        return;
      }

      const existing = cart.find((i) => i.variant_id === variant.id);
      const nextQty = (existing?.quantity || 0) + quantity;
      if (variant.track_inventory && !variant.allow_backorder && nextQty > variant.stock_quantity) {
        showToast(`Only ${variant.stock_quantity} unit(s) available in stock`, 'error');
        return;
      }

      const variantTitle = [variant.option1, variant.option2, variant.option3].filter(Boolean).join(' / ');
      const image = product.images[0]?.url || 'svg:mandarin-shirt';

      const newItem: CartItem = {
        product_id: product.id,
        variant_id: variant.id,
        slug: product.slug,
        title: product.title,
        variant_title: variantTitle,
        sku: variant.sku,
        price: variant.price,
        compare_at_price: variant.compare_at_price,
        quantity: nextQty,
        weight: variant.weight || 0.5,
        image,
      };

      const nextCart = existing ? cart.map((i) => (i.variant_id === variant.id ? newItem : i)) : [...cart, newItem];
      setCart(nextCart);

      trackAnalyticsEvent('add_to_cart', {
        currency: 'PKR',
        value: variant.price * quantity,
        items: [{ item_id: variant.sku, item_name: product.title, price: variant.price, quantity }],
      });

      if (openDrawer) setCartDrawerOpen(true);
      else showToast(`Added ${product.title} to bag`, 'success');

      apiFetch('/api/cart/sync', {
        method: 'POST',
        body: JSON.stringify({ session_id: getOrCreateSessionId(), items: nextCart }),
      }).catch(() => {});
    },
    [cart, showToast]
  );

  const updateCartQuantity = useCallback(
    (variantId: number, quantity: number) => {
      if (quantity <= 0) {
        setCart((prev) => prev.filter((i) => i.variant_id !== variantId));
        return;
      }
      setCart((prev) => prev.map((i) => (i.variant_id === variantId ? { ...i, quantity } : i)));
    },
    []
  );

  const removeFromCart = useCallback((variantId: number) => {
    setCart((prev) => prev.filter((i) => i.variant_id !== variantId));
  }, []);

  const clearCart = useCallback(() => {
    setCart([]);
    setAppliedDiscountCode('');
    setCartNote('');
  }, []);

  const toggleWishlist = useCallback(
    async (productId: number) => {
      const exists = wishlistIds.includes(productId);
      setWishlistIds((prev) => (exists ? prev.filter((id) => id !== productId) : [...prev, productId]));
      showToast(exists ? 'Removed from wishlist' : 'Saved to wishlist', 'success');
      if (customer) {
        apiFetch('/api/account/wishlist/toggle', {
          method: 'POST',
          body: JSON.stringify({ product_id: productId }),
        }).catch(() => {});
      }
    },
    [customer, showToast, wishlistIds]
  );

  const recordProductView = useCallback((product: Product) => {
    trackAnalyticsEvent('view_item', {
      currency: 'PKR',
      value: product.variants[0]?.price || 0,
      items: [{ item_id: product.variants[0]?.sku || product.id, item_name: product.title }],
    });
    setRecentlyViewedIds((prev) => {
      const next = [product.id, ...prev.filter((id) => id !== product.id)].slice(0, 8);
      try {
        localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const cartCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const cartSubtotal = cart.reduce((sum, item) => sum + item.price * item.quantity, 0);

  return (
    <StoreContext.Provider
      value={{
        routePath,
        navigate,
        loadingBootstrap,
        refreshBootstrap,
        settings,
        menus,
        homepageSections,
        collections,
        shippingZones,
        customer,
        setCustomer,
        logoutCustomer,
        cart,
        cartCount,
        cartSubtotal,
        cartNote,
        setCartNote,
        appliedDiscountCode,
        setAppliedDiscountCode,
        addToCart,
        updateCartQuantity,
        removeFromCart,
        clearCart,
        cartDrawerOpen,
        setCartDrawerOpen,
        searchOpen,
        setSearchOpen,
        quickViewProduct,
        setQuickViewProduct,
        wishlistIds,
        toggleWishlist,
        recentlyViewedIds,
        recordProductView,
        currency,
        setCurrency,
        lang,
        setLang,
        t,
        toasts,
        showToast,
        dismissToast,
      }}
    >
      {children}
    </StoreContext.Provider>
  );
}

export function useStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error('useStore must be used inside StoreProvider');
  return ctx;
}
