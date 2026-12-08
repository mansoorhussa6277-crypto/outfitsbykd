import React, { useState } from 'react';
import { StoreProvider, useStore } from './context/StoreContext';
import { StoreHeader } from './components/layout/StoreHeader';
import { StoreFooter } from './components/layout/StoreFooter';
import {
  CartSideDrawer,
  GlobalExtras,
  PredictiveSearchOverlay,
  QuickViewModal,
} from './components/storefront/Overlays';
import { HomePage } from './pages/HomePage';
import { CollectionPage } from './pages/CollectionPage';
import { CollectionShowcasePage } from './pages/CollectionShowcasePage';
import { ProductPage } from './pages/ProductPage';
import { CartPage, CheckoutPage, ThankYouPage } from './pages/CartAndCheckoutPages';
import {
  AccountPage,
  BlogListPage,
  NotFoundPage,
  StaticContentPage,
  TrackOrderPage,
  WishlistPage,
} from './pages/AccountAndTrackPages';
import { AdminPage } from './pages/AdminPage';

function StoreRouter() {
  const { routePath, settings } = useStore();
  const [lastOrder, setLastOrder] = useState<any>(null);

  const pathname = routePath.split('?')[0];

  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    return (
      <>
        <AdminPage />
        <GlobalExtras />
      </>
    );
  }

  let content: React.ReactNode;
  if (pathname === '/' || pathname === '' || pathname === '/index.html') {
    content = <HomePage />;
  } else if (pathname === '/collection') {
    content = <CollectionShowcasePage />;
  } else if (pathname.startsWith('/collections/')) {
    const slug = pathname.replace('/collections/', '').split('/')[0] || 'all';
    content = <CollectionPage slug={slug} />;
  } else if (pathname === '/search') {
    content = <CollectionPage slug="all" isSearch />;
  } else if (pathname.startsWith('/products/')) {
    const slug = pathname.replace('/products/', '').split('/')[0];
    content = <ProductPage slug={slug} />;
  } else if (pathname === '/cart') {
    content = <CartPage />;
  } else if (pathname === '/checkout') {
    content = <CheckoutPage onOrderComplete={(order) => setLastOrder(order)} />;
  } else if (pathname === '/thank-you') {
    content = <ThankYouPage lastOrder={lastOrder} />;
  } else if (pathname === '/account') {
    content = <AccountPage />;
  } else if (pathname === '/track') {
    content = <TrackOrderPage />;
  } else if (pathname === '/wishlist') {
    content = <WishlistPage />;
  } else if (pathname === '/blog') {
    content = <BlogListPage />;
  } else if (pathname.startsWith('/blog/')) {
    const slug = pathname.replace('/blog/', '').split('/')[0];
    content = <BlogListPage slug={slug} />;
  } else if (pathname.startsWith('/pages/')) {
    const slug = pathname.replace('/pages/', '').split('/')[0];
    content = <StaticContentPage slug={slug} />;
  } else {
    content = <NotFoundPage />;
  }

  const themeBgImage = settings?.bg_image?.trim() || '';

  return (
    <div className={`relative min-h-[100svh] flex flex-col overflow-x-clip text-[#f2efe9] ${themeBgImage ? '' : 'bg-[#0a0a0a]'}`}>
      {themeBgImage && (
        <div className="fixed inset-0 z-0 pointer-events-none" aria-hidden="true">
          <img src={themeBgImage} alt="" className="h-full w-full object-cover object-center" />
          <div className="absolute inset-0 bg-[#0a0a0a]/85" />
        </div>
      )}
      <StoreHeader />
      <main className="relative z-10 flex-1">{content}</main>
      <div className="relative z-10">
        <StoreFooter />
      </div>
      <CartSideDrawer />
      <PredictiveSearchOverlay />
      <QuickViewModal />
      <GlobalExtras />
    </div>
  );
}

export default function App() {
  return (
    <StoreProvider>
      <StoreRouter />
    </StoreProvider>
  );
}
