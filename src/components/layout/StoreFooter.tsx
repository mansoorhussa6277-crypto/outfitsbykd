import React, { useState } from 'react';
import { Mail, MessageCircle } from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { apiFetch } from '../../utils/api';
import { Button } from '../ui/DesignSystem';

export function StoreFooter() {
  const { settings, menus, navigate, lang, setLang, currency, setCurrency, showToast, t } = useStore();
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setSubmitting(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/newsletter', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      showToast(res.message, 'success');
      setEmail('');
    } catch (err: any) {
      showToast(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const whatsappNumber = settings?.whatsapp_number || '923709317114';

  return (
    <footer className="border-t border-[#262626] bg-[#0a0a0a] text-[#f2efe9] no-print">
      <div className="mx-auto max-w-[1440px] px-4 md:px-[24px] py-14 space-y-12">
        {/* Top Brand & Dispatch Row */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-8 border-b border-[#262626] pb-10">
          <div className="space-y-3 max-w-md">
            <div className="flex items-center gap-3">
              <span className="keep-round flex h-9 w-9 shrink-0 items-center justify-center border border-[#c9a45c] bg-[#131313] font-display text-xs font-semibold tracking-wider text-[#c9a45c]">
                KD
              </span>
              <h3 className="font-display text-xl font-semibold tracking-[0.1em] text-[#f2efe9]">
                {settings?.logo_text || 'OUTFITS BY KD'}
              </h3>
            </div>
            <p className="text-xs leading-relaxed text-[#8a8a8a]">
              Quality fabric, careful stitching, and a comfortable fit for every day. Delivery all over Pakistan.
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <div className="inline-flex border border-[#262626] bg-[#131313] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setLang('en')}
                  className={`px-2.5 py-1 cursor-pointer transition-colors ${lang === 'en' ? 'bg-[#c9a45c] text-[#0a0a0a] font-medium' : 'text-[#8a8a8a]'}`}
                >
                  EN
                </button>
                <button
                  type="button"
                  onClick={() => setLang('ur')}
                  className={`px-2.5 py-1 cursor-pointer transition-colors ${lang === 'ur' ? 'bg-[#c9a45c] text-[#0a0a0a] font-medium' : 'text-[#8a8a8a]'}`}
                >
                  اردو
                </button>
              </div>
              <div className="inline-flex border border-[#262626] bg-[#131313] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setCurrency('PKR')}
                  className={`px-2.5 py-1 cursor-pointer transition-colors ${currency === 'PKR' ? 'bg-[#c9a45c] text-[#0a0a0a] font-medium' : 'text-[#8a8a8a]'}`}
                >
                  PKR
                </button>
                <button
                  type="button"
                  onClick={() => setCurrency('USD')}
                  className={`px-2.5 py-1 cursor-pointer transition-colors ${currency === 'USD' ? 'bg-[#c9a45c] text-[#0a0a0a] font-medium' : 'text-[#8a8a8a]'}`}
                >
                  USD
                </button>
              </div>
            </div>
          </div>

          <form onSubmit={handleSubscribe} className="w-full max-w-md space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#c9a45c]">Atelier Dispatch</p>
            <div className="flex gap-0">
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Enter your email for private releases"
                className="flex-1 border border-[#262626] bg-[#131313] px-3.5 py-2.5 text-sm text-[#f2efe9] placeholder:text-[#6E6E6E] focus:border-[#c9a45c] focus:outline-none"
              />
              <Button type="submit" size="md" disabled={submitting}>
                {submitting ? 'Joining...' : 'Subscribe'}
              </Button>
            </div>
          </form>
        </div>

        {/* Clean 4-Column Navigation Grid: Shop | Help | Policies | Contact */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-8">
          {/* Column 1: Shop */}
          <div className="space-y-3">
            <h4 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#c9a45c]">Shop</h4>
            <ul className="space-y-2 text-sm">
              {menus.footerShop.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => navigate(item.url)}
                    className="text-[#8a8a8a] hover:text-[#f2efe9] hover:underline decoration-[#c9a45c] underline-offset-4 cursor-pointer transition-colors"
                  >
                    {item.label}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          {/* Column 2: Help */}
          <div className="space-y-3">
            <h4 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#c9a45c]">Help</h4>
            <ul className="space-y-2 text-sm">
              {menus.footerHelp.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => navigate(item.url)}
                    className="text-[#8a8a8a] hover:text-[#f2efe9] hover:underline decoration-[#c9a45c] underline-offset-4 cursor-pointer transition-colors"
                  >
                    {item.label}
                  </button>
                </li>
              ))}
              <li>
                <button
                  type="button"
                  onClick={() => navigate('/admin')}
                  className="text-[#c9a45c] font-medium hover:underline underline-offset-4 cursor-pointer"
                >
                  {t('adminPortal')}
                </button>
              </li>
            </ul>
          </div>

          {/* Column 3: Policies */}
          <div className="space-y-3">
            <h4 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#c9a45c]">Policies</h4>
            <ul className="space-y-2 text-sm">
              <li>
                <button
                  type="button"
                  onClick={() => navigate('/pages/return-policy')}
                  className="text-[#8a8a8a] hover:text-[#f2efe9] hover:underline decoration-[#c9a45c] underline-offset-4 cursor-pointer transition-colors"
                >
                  7-Day Return & Exchange
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => navigate('/pages/shipping-policy')}
                  className="text-[#8a8a8a] hover:text-[#f2efe9] hover:underline decoration-[#c9a45c] underline-offset-4 cursor-pointer transition-colors"
                >
                  Shipping Policy
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => navigate('/pages/privacy-policy')}
                  className="text-[#8a8a8a] hover:text-[#f2efe9] hover:underline decoration-[#c9a45c] underline-offset-4 cursor-pointer transition-colors"
                >
                  Privacy Policy
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => navigate('/pages/terms')}
                  className="text-[#8a8a8a] hover:text-[#f2efe9] hover:underline decoration-[#c9a45c] underline-offset-4 cursor-pointer transition-colors"
                >
                  Terms of Service
                </button>
              </li>
            </ul>
          </div>

          {/* Column 4: Contact & Social Icons */}
          <div className="space-y-3">
            <h4 className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#c9a45c]">Contact</h4>
            <div className="space-y-2 text-xs text-[#8a8a8a] leading-relaxed">
              <p>{settings?.address || 'Malikpur, Main Chakri Road Rawalpindi, Pakistan'}</p>
              <p>{settings?.contact_phone || '+923709317114'}</p>
              <p className="break-all">{settings?.contact_email || 'mansoorbalti112@gmail.com'}</p>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <a
                href={`https://wa.me/${whatsappNumber}`}
                target="_blank"
                rel="noreferrer"
                aria-label="WhatsApp"
                className="flex h-8 w-8 items-center justify-center border border-[#262626] bg-[#131313] text-[#8a8a8a] hover:border-[#c9a45c] hover:text-[#c9a45c] transition-colors"
              >
                <MessageCircle className="h-4 w-4" strokeWidth={1.5} />
              </a>
              <a
                href={settings?.social_links?.instagram || 'https://instagram.com'}
                target="_blank"
                rel="noreferrer"
                aria-label="Instagram"
                className="flex h-8 w-8 items-center justify-center border border-[#262626] bg-[#131313] text-[#8a8a8a] hover:border-[#c9a45c] hover:text-[#c9a45c] transition-colors"
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.5">
                  <rect x="3" y="3" width="18" height="18" />
                  <circle cx="12" cy="12" r="4" />
                  <circle cx="17.5" cy="6.5" r="0.8" fill="currentColor" />
                </svg>
              </a>
              <a
                href={settings?.social_links?.facebook || 'https://facebook.com'}
                target="_blank"
                rel="noreferrer"
                aria-label="Facebook"
                className="flex h-8 w-8 items-center justify-center border border-[#262626] bg-[#131313] text-[#8a8a8a] hover:border-[#c9a45c] hover:text-[#c9a45c] transition-colors"
              >
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.5">
                  <path d="M15 3h-3a4 4 0 0 0-4 4v3H5v4h3v7h4v-7h3l1-4h-4V7a1 1 0 0 1 1-1h3z" />
                </svg>
              </a>
              <a
                href={`mailto:${settings?.contact_email || 'mansoorbalti112@gmail.com'}`}
                aria-label="Email"
                className="flex h-8 w-8 items-center justify-center border border-[#262626] bg-[#131313] text-[#8a8a8a] hover:border-[#c9a45c] hover:text-[#c9a45c] transition-colors"
              >
                <Mail className="h-4 w-4" strokeWidth={1.5} />
              </a>
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-[#262626] pt-6 text-xs text-[#8a8a8a]">
          <p>© {new Date().getFullYear()} {settings?.store_name || 'Outfits By KD'}. All rights reserved.</p>
          <div className="flex flex-wrap items-center gap-4">
            <span>JazzCash</span>
            <span>·</span>
            <span>Easypaisa</span>
            <span>·</span>
            <span>Bank Transfer</span>
            <span>·</span>
            <a href="/sitemap.xml" target="_blank" rel="noreferrer" className="hover:text-[#f2efe9]">
              Sitemap
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
