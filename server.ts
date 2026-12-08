import 'dotenv/config';
import express from 'express';
import cookieParser from 'cookie-parser';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { z } from 'zod';
import { db, initDatabase, initSchema } from './server/db.ts';
import { seedDatabaseIfEmpty } from './server/seed.ts';
import {
  attachCustomer,
  AuthedRequest,
  clearAuthCookie,
  hashPassword,
  rateLimit,
  requireCustomer,
  setAuthCookie,
  signToken,
  verifyCsrfIfCookieAuth,
  verifyPassword,
} from './server/auth.ts';
import {
  calculateDiscountAmount,
  getCollectionProducts,
  hydrateProducts,
  safeJsonParse,
} from './server/catalog.ts';
import { adminRouter } from './server/adminRoutes.ts';

process.on('uncaughtException', (err) => {
  console.error('[FATAL] Uncaught exception:', err);
  process.exit(1);
});

process.on('unhandledRejection', (reason) => {
  console.error('[FATAL] Unhandled promise rejection:', reason);
  process.exit(1);
});

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '8mb' }));
app.use(cookieParser());

const uploadsDir = path.resolve(process.cwd(), 'data', 'uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}
app.use(
  '/uploads',
  (_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  },
  express.static(uploadsDir, { maxAge: '7d' })
);

app.use('/api', verifyCsrfIfCookieAuth);

// --- Helper to build nested menus ---
function getMenuTree(handle: string) {
  const menu = db.prepare('SELECT * FROM menus WHERE handle = ?').get(handle) as any;
  if (!menu) return [];
  const items = db
    .prepare('SELECT * FROM menu_items WHERE menu_id = ? AND (is_visible IS NULL OR is_visible = 1) ORDER BY position ASC')
    .all(menu.id) as any[];
  const top = items.filter((i) => !i.parent_id);
  return top.map((parent) => ({
    ...parent,
    children: items.filter((c) => c.parent_id === parent.id),
  }));
}

function getSiteSettings() {
  const raw = db.prepare('SELECT * FROM site_settings WHERE id = 1').get() as any;
  return {
    ...raw,
    announcement_messages: safeJsonParse(raw.announcement_messages, []),
    announcement_config: safeJsonParse(raw.announcement_config, {
      enabled: true,
      bg_color: '#18181B',
      text_color: '#FAF9F6',
    }),
    social_links: safeJsonParse(raw.social_links, {}),
    payment_methods: safeJsonParse(raw.payment_methods, {}),
    return_days: Math.max(1, Number(raw?.return_days || 7)),
  };
}

// --- Bootstrap Storefront State ---
app.get('/api/bootstrap', attachCustomer, (req: AuthedRequest, res) => {
  const settings = getSiteSettings();
  const headerMenu = getMenuTree('header');
  const footerShop = getMenuTree('footer_shop');
  const footerHelp = getMenuTree('footer_help');
  const homepageSections = db
    .prepare('SELECT * FROM homepage_sections WHERE is_visible = 1 ORDER BY position ASC')
    .all()
    .map((s: any) => ({ ...s, content: safeJsonParse(s.content, {}) }));

  const collections = db
    .prepare('SELECT * FROM collections ORDER BY sort_order ASC')
    .all()
    .map((c: any) => ({ ...c, rules: safeJsonParse(c.rules, []) }));

  const shippingZones = db.prepare('SELECT * FROM shipping_zones WHERE is_active = 1 ORDER BY city ASC').all();

  let customer: any = null;
  let wishlistIds: number[] = [];
  if (req.customer) {
    customer = db
      .prepare('SELECT id, email, name, phone, accepts_marketing, tags, total_spent, orders_count, store_credit, created_at FROM customers WHERE id = ?')
      .get(req.customer.id);
    if (customer) {
      customer.tags = safeJsonParse(customer.tags, []);
      wishlistIds = db
        .prepare('SELECT product_id FROM wishlists WHERE customer_id = ?')
        .all(customer.id)
        .map((w: any) => w.product_id);
    }
  }

  res.json({
    settings,
    menus: { header: headerMenu, footerShop, footerHelp },
    homepageSections,
    collections,
    shippingZones,
    customer,
    wishlistIds,
  });
});

// --- Home Page Aggregated Data ---
app.get('/api/home', (_req, res) => {
  const allProducts = hydrateProducts();
  const featuredProducts = allProducts.filter((p) => p.is_featured === 1);
  const newArrivals = [...allProducts].sort((a, b) => (b.is_new - a.is_new) || b.created_at.localeCompare(a.created_at));
  const bestSellers = [...allProducts].sort((a, b) => (b.sales_count || 0) - (a.sales_count || 0));

  const reviews = db
    .prepare(
      `SELECT r.*, p.title as product_title, p.slug as product_slug
       FROM reviews r
       JOIN products p ON p.id = r.product_id
       WHERE r.status = 'approved'
       ORDER BY r.created_at DESC LIMIT 8`
    )
    .all()
    .map((r: any) => ({ ...r, photos: safeJsonParse(r.photos, []) }));

  const blogPosts = db.prepare('SELECT * FROM blog_posts ORDER BY published_at DESC LIMIT 3').all();

  res.json({
    featuredProducts,
    newArrivals,
    bestSellers,
    allProducts,
    reviews,
    blogPosts,
  });
});

// --- Collection Page (Server-side Filtering, Sorting, Facets & Pagination) ---
app.get('/api/collections/:slug', (req, res) => {
  const data = getCollectionProducts(req.params.slug);
  if (!data) return res.status(404).json({ error: 'Collection not found.' });

  const baseProducts = data.products;

  // Compute live facet counts across base collection products
  const sizeCounts: Record<string, number> = {};
  const colorCounts: Record<string, number> = {};
  const vendorCounts: Record<string, number> = {};
  const tagCounts: Record<string, number> = {};
  let minPossiblePrice = Infinity;
  let maxPossiblePrice = 0;

  baseProducts.forEach((p) => {
    vendorCounts[p.vendor] = (vendorCounts[p.vendor] || 0) + 1;
    p.tags.forEach((t) => {
      tagCounts[t] = (tagCounts[t] || 0) + 1;
    });
    const sizesSeen = new Set<string>();
    const colorsSeen = new Set<string>();
    p.variants.forEach((v) => {
      if (v.price < minPossiblePrice) minPossiblePrice = v.price;
      if (v.price > maxPossiblePrice) maxPossiblePrice = v.price;
      if (v.option1 && !sizesSeen.has(v.option1)) {
        sizesSeen.add(v.option1);
        sizeCounts[v.option1] = (sizeCounts[v.option1] || 0) + 1;
      }
      if (v.option2 && !colorsSeen.has(v.option2)) {
        colorsSeen.add(v.option2);
        colorCounts[v.option2] = (colorCounts[v.option2] || 0) + 1;
      }
    });
  });

  // Apply URL query filters
  const size = String(req.query.size || '').trim();
  const color = String(req.query.color || '').trim();
  const brand = String(req.query.brand || '').trim();
  const tag = String(req.query.tag || '').trim();
  const inStock = req.query.in_stock === 'true';
  const priceMin = req.query.price_min ? Number(req.query.price_min) : 0;
  const priceMax = req.query.price_max ? Number(req.query.price_max) : Infinity;
  const minRating = req.query.rating ? Number(req.query.rating) : 0;
  const sort = String(req.query.sort || 'featured');
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(48, Math.max(1, Number(req.query.limit || 24)));

  let filtered = baseProducts.filter((p) => {
    const prices = p.variants.map((v) => v.price);
    const pMin = prices.length ? Math.min(...prices) : 0;
    if (pMin < priceMin || pMin > priceMax) return false;
    if (brand && p.vendor !== brand) return false;
    if (tag && !p.tags.includes(tag)) return false;
    if (minRating && (p.avg_rating || 0) < minRating) return false;
    if (inStock && !p.variants.some((v) => v.stock_quantity > 0 || v.allow_backorder)) return false;
    if (size && !p.variants.some((v) => v.option1 === size && (v.stock_quantity > 0 || !inStock))) return false;
    if (color && !p.variants.some((v) => v.option2 === color && (v.stock_quantity > 0 || !inStock))) return false;
    return true;
  });

  // Sorting
  filtered.sort((a, b) => {
    const aPrice = a.variants[0]?.price ?? 0;
    const bPrice = b.variants[0]?.price ?? 0;
    switch (sort) {
      case 'price_asc':
        return aPrice - bPrice;
      case 'price_desc':
        return bPrice - aPrice;
      case 'newest':
        return b.created_at.localeCompare(a.created_at);
      case 'best_selling':
        return (b.sales_count || 0) - (a.sales_count || 0);
      case 'az':
        return a.title.localeCompare(b.title);
      default:
        return b.is_featured - a.is_featured;
    }
  });

  const totalCount = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / limit));
  const paginated = filtered.slice((page - 1) * limit, page * limit);

  res.json({
    collection: data.collection,
    products: paginated,
    totalCount,
    page,
    totalPages,
    facets: {
      sizes: sizeCounts,
      colors: colorCounts,
      vendors: vendorCounts,
      tags: tagCounts,
      priceRange: {
        min: minPossiblePrice === Infinity ? 0 : minPossiblePrice,
        max: maxPossiblePrice || 20000,
      },
    },
  });
});

// --- Product Detail Page ---
app.get('/api/products/:slug', (req, res) => {
  // Check redirects first
  const redir = db.prepare('SELECT to_path FROM redirects WHERE from_path = ?').get(`/products/${req.params.slug}`) as
    | { to_path: string }
    | undefined;
  if (redir) {
    const targetSlug = redir.to_path.replace('/products/', '');
    const targetRow = db.prepare("SELECT id FROM products WHERE slug = ? AND status = 'active'").get(targetSlug) as { id: number } | undefined;
    if (targetRow) return res.json({ redirectTo: redir.to_path });
  }

  const row = db.prepare("SELECT id FROM products WHERE slug = ? AND status = 'active'").get(req.params.slug) as
    | { id: number }
    | undefined;
  if (!row) return res.status(404).json({ error: 'Product not found.' });

  const product = hydrateProducts([row.id])[0];
  const reviews = db
    .prepare("SELECT * FROM reviews WHERE product_id = ? AND status = 'approved' ORDER BY created_at DESC")
    .all(row.id)
    .map((r: any) => ({ ...r, photos: safeJsonParse(r.photos, []) }));

  const breakdown = [5, 4, 3, 2, 1].map((star) => ({
    star,
    count: reviews.filter((r: any) => r.rating === star).length,
  }));

  const related = hydrateProducts()
    .filter((p) => p.id !== row.id)
    .slice(0, 4);

  res.json({
    product,
    reviews,
    breakdown,
    related,
  });
});

// --- Predictive Search & Full Search Results ---
app.get('/api/search', (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  const allProducts = hydrateProducts();
  const allCollections = db.prepare('SELECT * FROM collections ORDER BY sort_order ASC').all() as any[];
  const allPosts = db.prepare('SELECT id, title, slug, excerpt, cover_image FROM blog_posts').all() as any[];

  if (!q) {
    return res.json({
      products: allProducts.slice(0, 8),
      collections: allCollections.slice(0, 4),
      articles: allPosts,
    });
  }

  const matchedProducts = allProducts.filter(
    (p) =>
      p.title.toLowerCase().includes(q) ||
      p.vendor.toLowerCase().includes(q) ||
      p.product_type.toLowerCase().includes(q) ||
      p.tags.some((t) => t.toLowerCase().includes(q)) ||
      p.variants.some((v) => v.sku.toLowerCase().includes(q))
  );

  const matchedCollections = allCollections.filter(
    (c) => c.title.toLowerCase().includes(q) || c.description.toLowerCase().includes(q)
  );

  const matchedArticles = allPosts.filter(
    (a) => a.title.toLowerCase().includes(q) || a.excerpt.toLowerCase().includes(q)
  );

  res.json({
    products: matchedProducts,
    collections: matchedCollections,
    articles: matchedArticles,
  });
});

// --- Cart Verification & Sync ---
app.post('/api/cart/verify', (req, res) => {
  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  const verified: any[] = [];
  for (const item of items) {
    const v = db
      .prepare(
        `SELECT v.*, p.title, p.slug, p.status,
         (SELECT url FROM product_images WHERE product_id = p.id ORDER BY position ASC LIMIT 1) as image
         FROM product_variants v
         JOIN products p ON p.id = v.product_id
         WHERE v.id = ? AND p.status = 'active'`
      )
      .get(Number(item.variant_id)) as any;
    if (!v) continue;
    const maxQty = v.track_inventory && !v.allow_backorder ? v.stock_quantity : 99;
    const clampedQty = Math.min(Math.max(1, Number(item.quantity || 1)), Math.max(0, maxQty));
    if (clampedQty <= 0) continue;
    verified.push({
      product_id: v.product_id,
      variant_id: v.id,
      slug: v.slug,
      title: v.title,
      variant_title: [v.option1, v.option2, v.option3].filter(Boolean).join(' / '),
      sku: v.sku,
      price: v.price,
      compare_at_price: v.compare_at_price,
      quantity: clampedQty,
      weight: v.weight || 0.5,
      image: v.image || 'svg:mandarin-shirt',
      stock_quantity: v.stock_quantity,
    });
  }
  res.json({ items: verified });
});

app.post('/api/cart/sync', attachCustomer, (req: AuthedRequest, res) => {
  const { session_id, items, email, phone, discount_code, note } = req.body || {};
  const serialized = JSON.stringify(items || []);
  if (req.customer) {
    const existing = db.prepare('SELECT id FROM carts WHERE customer_id = ?').get(req.customer.id) as { id: number } | undefined;
    if (existing) {
      db.prepare("UPDATE carts SET items=?, discount_code=?, note=?, updated_at=datetime('now') WHERE id=?").run(
        serialized,
        discount_code || null,
        note || '',
        existing.id
      );
    } else {
      db.prepare('INSERT INTO carts (customer_id, session_id, items, discount_code, note) VALUES (?, ?, ?, ?, ?)').run(
        req.customer.id,
        session_id || null,
        serialized,
        discount_code || null,
        note || ''
      );
    }
  }
  if ((email || phone) && Array.isArray(items) && items.length > 0) {
    const subtotal = items.reduce((s: number, it: any) => s + Number(it.price || 0) * Number(it.quantity || 1), 0);
    const existingAb = db
      .prepare('SELECT id FROM abandoned_carts WHERE cart_id = ? AND recovered = 0')
      .get(String(session_id || email)) as { id: number } | undefined;
    if (existingAb) {
      db.prepare("UPDATE abandoned_carts SET email=?, phone=?, items=?, subtotal=?, updated_at=datetime('now') WHERE id=?").run(
        email || null,
        phone || null,
        serialized,
        subtotal,
        existingAb.id
      );
    } else {
      db.prepare('INSERT INTO abandoned_carts (cart_id, email, phone, items, subtotal) VALUES (?, ?, ?, ?, ?)').run(
        String(session_id || email),
        email || null,
        phone || null,
        serialized,
        subtotal
      );
    }
  }
  res.json({ ok: true });
});

// --- Discount & Gift Card Validation ---
app.post('/api/discounts/validate', (req, res) => {
  const { code, items, city } = req.body as { code: string; items: Array<{ variant_id: number; quantity: number }>; city?: string };
  const cleanCode = String(code || '').trim().toUpperCase();
  if (!cleanCode) return res.status(400).json({ error: 'Enter a discount or gift card code.' });

  // Calculate authoritative subtotal from DB
  let subtotal = 0;
  let totalWeight = 0;
  const resolvedItems: Array<{ price: number; quantity: number }> = [];
  for (const item of items || []) {
    const v = db.prepare('SELECT price, weight FROM product_variants WHERE id = ?').get(Number(item.variant_id)) as any;
    if (v) {
      const qty = Math.max(1, Number(item.quantity || 1));
      subtotal += v.price * qty;
      totalWeight += (v.weight || 0.5) * qty;
      resolvedItems.push({ price: v.price, quantity: qty });
    }
  }

  const settings = getSiteSettings();
  const zone = (city
    ? db.prepare('SELECT * FROM shipping_zones WHERE city = ? AND is_active = 1').get(city)
    : null) as any;
  const shippingTotal =
    subtotal >= (zone?.free_shipping_above ?? settings.free_shipping_threshold)
      ? 0
      : (zone?.base_rate ?? 250) + Math.floor(totalWeight) * (zone?.rate_per_kg ?? 50);

  // Check gift card first
  const gc = db.prepare('SELECT * FROM gift_cards WHERE code = ? AND is_active = 1').get(cleanCode) as any;
  if (gc && gc.balance > 0) {
    const discountAmount = Math.min(gc.balance, subtotal);
    return res.json({
      valid: true,
      kind: 'gift_card',
      code: gc.code,
      discountAmount,
      freeShipping: false,
      message: `Gift card applied (Rs. ${discountAmount.toLocaleString()} off)`,
    });
  }

  const disc = db.prepare('SELECT * FROM discounts WHERE code = ?').get(cleanCode) as any;
  if (!disc) return res.status(404).json({ valid: false, message: 'Code not found.' });

  const result = calculateDiscountAmount(disc, subtotal, resolvedItems, shippingTotal);
  if (!result.valid) return res.status(400).json(result);

  res.json({
    valid: true,
    kind: 'discount',
    code: disc.code,
    type: disc.type,
    discountAmount: result.discountAmount,
    freeShipping: result.freeShipping,
    message: result.freeShipping ? 'Free shipping unlocked' : `Code ${disc.code} applied (Rs. ${result.discountAmount.toLocaleString()} off)`,
  });
});

// --- Checkout (Zod Validated, Transactional Stock Deduction, Auto Order #) ---
const checkoutSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  phone: z
    .string()
    .regex(/^(\+92|0)?3\d{2}[-\s]?\d{7}$/, 'Enter a valid Pakistani mobile number (e.g. 0300-1234567)'),
  name: z.string().min(2, 'Full name is required'),
  address_line: z.string().min(5, 'Complete street address is required'),
  city: z.string().min(2, 'City is required'),
  province: z.string().min(2, 'Province is required'),
  postal_code: z.string().optional().default(''),
  payment_method: z.enum(['cod', 'jazzcash', 'easypaisa', 'bank_transfer', 'card']),
  payment_reference: z.string().optional().default(''),
  discount_code: z.string().optional().default(''),
  notes: z.string().optional().default(''),
  use_store_credit: z.boolean().optional().default(false),
  session_id: z.string().optional().default(''),
  website_hp: z.string().optional().default(''), // honeypot field
  items: z
    .array(
      z.object({
        variant_id: z.number().int().positive(),
        quantity: z.number().int().positive().max(50),
      })
    )
    .min(1, 'Cart cannot be empty'),
});

app.post('/api/checkout', rateLimit('checkout', 12, 60_000), attachCustomer, (req: AuthedRequest, res) => {
  const parsed = checkoutSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid checkout fields.' });
  }
  const input = parsed.data;
  if (input.website_hp && input.website_hp.trim().length > 0) {
    return res.status(400).json({ error: 'Invalid submission.' });
  }

  const settings = getSiteSettings();

  try {
    const orderResult = db.transaction(() => {
      let subtotal = 0;
      let totalWeight = 0;
      const lineItems: Array<{
        product_id: number;
        variant_id: number;
        title: string;
        variant_title: string;
        sku: string;
        price: number;
        quantity: number;
        image: string;
        prevStock: number;
      }> = [];

      for (const reqItem of input.items) {
        const v = db
          .prepare(
            `SELECT v.*, p.title, p.status,
             (SELECT url FROM product_images WHERE product_id = p.id ORDER BY position ASC LIMIT 1) as image
             FROM product_variants v
             JOIN products p ON p.id = v.product_id
             WHERE v.id = ?`
          )
          .get(reqItem.variant_id) as any;

        if (!v || v.status !== 'active') {
          throw new Error('One of the items in your bag is no longer available.');
        }
        if (v.track_inventory && !v.allow_backorder && v.stock_quantity < reqItem.quantity) {
          throw new Error(`Insufficient stock for ${v.title} (${v.option1 || v.sku}). Only ${v.stock_quantity} left.`);
        }

        subtotal += v.price * reqItem.quantity;
        totalWeight += (v.weight || 0.5) * reqItem.quantity;
        lineItems.push({
          product_id: v.product_id,
          variant_id: v.id,
          title: v.title,
          variant_title: [v.option1, v.option2, v.option3].filter(Boolean).join(' / '),
          sku: v.sku,
          price: v.price,
          quantity: reqItem.quantity,
          image: v.image || 'svg:mandarin-shirt',
          prevStock: v.stock_quantity,
        });

        // Deduct stock atomically
        if (v.track_inventory) {
          const nextQty = Math.max(0, v.stock_quantity - reqItem.quantity);
          db.prepare("UPDATE product_variants SET stock_quantity = ?, updated_at = datetime('now') WHERE id = ?").run(
            nextQty,
            v.id
          );
          db.prepare(
            'INSERT INTO stock_history (variant_id, product_id, delta, previous_qty, new_qty, reason) VALUES (?, ?, ?, ?, ?, ?)'
          ).run(v.id, v.product_id, -reqItem.quantity, v.stock_quantity, nextQty, 'order_checkout');
        }
      }

      // Compute city shipping
      const zone = (db.prepare('SELECT * FROM shipping_zones WHERE city = ? AND is_active = 1').get(input.city) ||
        db.prepare("SELECT * FROM shipping_zones WHERE city = 'Other' AND is_active = 1").get()) as any;
      const freeThreshold = zone?.free_shipping_above ?? settings.free_shipping_threshold ?? 5000;
      let shippingTotal =
        subtotal >= freeThreshold ? 0 : (zone?.base_rate ?? 250) + Math.floor(totalWeight) * (zone?.rate_per_kg ?? 50);

      // Discount / Gift card
      let discountTotal = 0;
      const cleanCode = input.discount_code.trim().toUpperCase();
      if (cleanCode) {
        const gc = db.prepare('SELECT * FROM gift_cards WHERE code = ? AND is_active = 1').get(cleanCode) as any;
        if (gc && gc.balance > 0) {
          discountTotal = Math.min(gc.balance, subtotal);
          db.prepare("UPDATE gift_cards SET balance = balance - ?, updated_at = datetime('now') WHERE id = ?").run(
            discountTotal,
            gc.id
          );
        } else {
          const disc = db.prepare('SELECT * FROM discounts WHERE code = ?').get(cleanCode) as any;
          if (disc) {
            const calc = calculateDiscountAmount(disc, subtotal, lineItems, shippingTotal);
            if (calc.valid) {
              if (calc.freeShipping) {
                shippingTotal = 0;
              } else {
                discountTotal = calc.discountAmount;
              }
              db.prepare("UPDATE discounts SET used_count = used_count + 1, updated_at = datetime('now') WHERE id = ?").run(disc.id);
            }
          }
        }
      }

      const taxable = Math.max(0, subtotal - discountTotal);
      const taxTotal = Math.round((taxable * (settings.tax_percent || 0)) / 100);
      const preCreditTotal = taxable + shippingTotal + taxTotal;

      let creditUsed = 0;
      if (input.use_store_credit && req.customer) {
        const custRow = db.prepare('SELECT store_credit FROM customers WHERE id = ?').get(req.customer.id) as { store_credit: number } | undefined;
        const availableCredit = Math.max(0, Number(custRow?.store_credit || 0));
        creditUsed = Math.min(availableCredit, preCreditTotal);
        if (creditUsed > 0) {
          db.prepare("UPDATE customers SET store_credit = store_credit - ?, updated_at = datetime('now') WHERE id = ?").run(
            creditUsed,
            req.customer.id
          );
        }
      }

      const total = Math.max(0, preCreditTotal - creditUsed);

      // Auto order number starting at #1001
      const lastOrder = db.prepare('SELECT MAX(id) as maxId FROM orders').get() as { maxId: number | null };
      const nextNum = 1001 + (lastOrder?.maxId || 0);
      const orderNumber = `#${nextNum}`;

      const paymentStatus = (total === 0 || (input.payment_method === 'card' && input.payment_reference)) ? 'paid' : 'pending';
      const shippingAddr = {
        name: input.name,
        phone: input.phone,
        address_line: input.address_line,
        city: input.city,
        province: input.province,
        postal_code: input.postal_code,
      };

      const orderId = Number(
        db
          .prepare(
            `INSERT INTO orders (
              order_number, customer_id, email, phone, shipping_address,
              subtotal, discount_total, shipping_total, tax_total, credit_used, total,
              payment_method, payment_status, fulfillment_status, order_status, notes, discount_code
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unfulfilled', 'placed', ?, ?)`
          )
          .run(
            orderNumber,
            req.customer?.id ?? null,
            input.email.toLowerCase(),
            input.phone,
            JSON.stringify(shippingAddr),
            subtotal,
            discountTotal,
            shippingTotal,
            taxTotal,
            creditUsed,
            total,
            input.payment_method,
            paymentStatus,
            input.notes || (input.payment_reference ? `Payment Ref: ${input.payment_reference}` : ''),
            cleanCode || null
          ).lastInsertRowid
      );

      const insItem = db.prepare(
        'INSERT INTO order_items (order_id, product_id, variant_id, title, variant_title, sku, price, quantity, image) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      );
      lineItems.forEach((li) =>
        insItem.run(orderId, li.product_id, li.variant_id, li.title, li.variant_title, li.sku, li.price, li.quantity, li.image)
      );

      db.prepare('INSERT INTO order_events (order_id, status, note) VALUES (?, ?, ?)').run(
        orderId,
        'placed',
        creditUsed > 0
          ? `Order placed via ${input.payment_method.toUpperCase()} (Store Credit applied: Rs. ${creditUsed.toLocaleString()})`
          : `Order placed via ${input.payment_method.toUpperCase()}`
      );

      if (req.customer) {
        db.prepare(
          "UPDATE customers SET total_spent = total_spent + ?, orders_count = orders_count + 1, updated_at = datetime('now') WHERE id = ?"
        ).run(total, req.customer.id);
        db.prepare('DELETE FROM carts WHERE customer_id = ?').run(req.customer.id);
      }

      if (input.session_id || input.email) {
        db.prepare("UPDATE abandoned_carts SET recovered = 1, updated_at = datetime('now') WHERE cart_id = ? OR email = ?").run(
          input.session_id,
          input.email.toLowerCase()
        );
      }

      return {
        id: orderId,
        order_number: orderNumber,
        subtotal,
        discount_total: discountTotal,
        shipping_total: shippingTotal,
        tax_total: taxTotal,
        credit_used: creditUsed,
        total,
        payment_method: input.payment_method,
        payment_status: paymentStatus,
        shipping_address: shippingAddr,
        items: lineItems,
      };
    })();

    db.prepare('INSERT INTO email_logs (recipient, subject, template, body_preview) VALUES (?, ?, ?, ?)').run(
      input.email.toLowerCase(),
      `Order ${orderResult.order_number} Confirmed — Outfits By KD`,
      'order_confirmation',
      `Thank you ${input.name}! Order ${orderResult.order_number} confirmed. Payable Total: Rs. ${orderResult.total.toLocaleString()} (${input.payment_method.toUpperCase()}) to ${input.city}.`
    );
    db.prepare('INSERT INTO email_logs (recipient, subject, template, body_preview) VALUES (?, ?, ?, ?)').run(
      settings.contact_email,
      `New Order ${orderResult.order_number} (Rs. ${orderResult.total.toLocaleString()})`,
      'admin_new_order',
      `${input.name} (${input.city}) ordered ${orderResult.items.length} line item(s).`
    );

    res.json({ order: orderResult });
  } catch (err: any) {
    res.status(400).json({ error: err.message || 'Unable to process checkout.' });
  }
});

// --- Payment Webhook (JazzCash / Easypaisa / Card signature verification) ---
app.post('/api/payment/webhook', (req, res) => {
  const sig = String(req.headers['x-payment-signature'] || '');
  const secret = process.env.PAYMENT_WEBHOOK_SECRET || 'zayr_dev_webhook_secret';
  const expected = crypto.createHmac('sha256', secret).update(JSON.stringify(req.body)).digest('hex');
  if (sig && sig.length === expected.length && !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
    return res.status(401).json({ error: 'Invalid webhook signature.' });
  }
  const { order_number, payment_status } = req.body;
  if (!order_number) return res.status(400).json({ error: 'Missing order_number' });
  db.prepare("UPDATE orders SET payment_status = ?, updated_at = datetime('now') WHERE order_number = ?").run(
    payment_status || 'paid',
    order_number
  );
  res.json({ ok: true });
});

// --- Order Tracking & Returns ---
app.post('/api/orders/track', (req, res) => {
  const rawNum = String(req.body?.order_number || '').trim();
  const orderNumber = rawNum.startsWith('#') ? rawNum : `#${rawNum}`;
  const contact = String(req.body?.contact || '').trim().toLowerCase();

  const order = db.prepare('SELECT * FROM orders WHERE order_number = ?').get(orderNumber) as any;
  if (!order) return res.status(404).json({ error: 'No order found with that order number.' });

  const emailMatch = order.email.toLowerCase() === contact;
  const phoneMatch = order.phone.replace(/\D/g, '') === contact.replace(/\D/g, '') && contact.length >= 7;
  if (!emailMatch && !phoneMatch) {
    return res.status(403).json({ error: 'Email or phone number does not match this order.' });
  }

  const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(order.id);
  const events = db.prepare('SELECT * FROM order_events WHERE order_id = ? ORDER BY created_at ASC, id ASC').all(order.id);
  const returns = db.prepare('SELECT * FROM returns WHERE order_id = ?').all(order.id);

  res.json({
    order: {
      ...order,
      shipping_address: safeJsonParse(order.shipping_address, {}),
      items,
      events,
      returns,
    },
  });
});

app.post('/api/returns', rateLimit('returns', 10, 60_000), (req, res) => {
  const { order_number, email, items, reason, photo } = req.body;
  const order = db.prepare('SELECT * FROM orders WHERE order_number = ?').get(order_number) as any;
  if (!order || order.email.toLowerCase() !== String(email || '').toLowerCase()) {
    return res.status(404).json({ error: 'Matching order not found.' });
  }
  const settings = getSiteSettings();
  const returnDays = Math.max(1, Number(settings.return_days || 7));
  const refTimestamp = Date.parse(order.updated_at || order.created_at);
  if (order.fulfillment_status === 'delivered' && Number.isFinite(refTimestamp)) {
    const daysElapsed = (Date.now() - refTimestamp) / (1000 * 60 * 60 * 24);
    if (daysElapsed > returnDays) {
      return res.status(400).json({
        error: `Exchange or return is allowed within ${returnDays} days of delivery only. No exchange or return after ${returnDays} days.`,
      });
    }
  }
  const refundEstimate = Array.isArray(items)
    ? items.reduce((sum: number, i: any) => sum + Number(i.price || 0) * Number(i.quantity || 1), 0)
    : order.total;

  const id = Number(
    db
      .prepare('INSERT INTO returns (order_id, order_number, customer_email, items, reason, photo, status, refund_amount) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(order.id, order.order_number, order.email, JSON.stringify(items || []), reason || 'Size / Fit issue', photo || null, 'requested', refundEstimate)
      .lastInsertRowid
  );
  res.json({ id, status: 'requested' });
});

// --- Reviews, Back in Stock, Newsletter, Contact ---
app.post('/api/reviews', rateLimit('reviews', 10, 60_000), attachCustomer, (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      product_id: z.number().int().positive(),
      author_name: z.string().min(2).max(80),
      rating: z.number().int().min(1).max(5),
      title: z.string().max(120).optional().default(''),
      body: z.string().min(5).max(1500),
      photos: z.array(z.string()).max(3).optional().default([]),
    })
    .safeParse(req.body);

  if (!parsed.success) return res.status(400).json({ error: 'Please complete all review fields.' });

  const verified = req.customer
    ? Boolean(
        db
          .prepare(
            `SELECT oi.id FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.customer_id = ? AND oi.product_id = ? LIMIT 1`
          )
          .get(req.customer.id, parsed.data.product_id)
      )
    : false;

  db.prepare(
    `INSERT INTO reviews (product_id, customer_id, author_name, rating, title, body, photos, status, verified_purchase)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
  ).run(
    parsed.data.product_id,
    req.customer?.id ?? null,
    parsed.data.author_name,
    parsed.data.rating,
    parsed.data.title,
    parsed.data.body,
    JSON.stringify(parsed.data.photos),
    verified ? 1 : 0
  );

  res.json({ ok: true, message: 'Thank you. Your review has been submitted for studio moderation.' });
});

app.post('/api/back-in-stock', rateLimit('bis', 15, 60_000), (req, res) => {
  const { variant_id, product_id, contact } = req.body;
  if (!variant_id || !contact) return res.status(400).json({ error: 'Email or WhatsApp number is required.' });
  db.prepare('INSERT INTO back_in_stock_requests (variant_id, product_id, contact) VALUES (?, ?, ?)').run(
    Number(variant_id),
    Number(product_id),
    String(contact).trim()
  );
  res.json({ ok: true, message: 'You will be notified as soon as this size is restocked.' });
});

app.post('/api/newsletter', rateLimit('newsletter', 15, 60_000), (req, res) => {
  const parsed = z.object({ email: z.string().email() }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Please enter a valid email address.' });
  const email = parsed.data.email.toLowerCase();
  const exists = db.prepare('SELECT id FROM newsletter_subscribers WHERE email = ?').get(email);
  if (exists) return res.json({ ok: true, alreadySubscribed: true, message: 'You are already on our studio dispatch list.' });
  db.prepare('INSERT INTO newsletter_subscribers (email) VALUES (?)').run(email);
  res.json({ ok: true, message: 'Welcome to Outfits By KD. Use WELCOME10 for 10% off.' });
});

app.post('/api/contact', rateLimit('contact', 10, 60_000), (req, res) => {
  const parsed = z
    .object({
      name: z.string().min(2),
      email: z.string().optional().default(''),
      phone: z.string().min(3),
      message: z.string().min(3),
    })
    .safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Please complete all required fields.' });
  db.prepare('INSERT INTO contact_messages (name, email, phone, message) VALUES (?, ?, ?, ?)').run(
    parsed.data.name,
    parsed.data.email || '',
    parsed.data.phone,
    parsed.data.message
  );
  res.json({ ok: true });
});

// --- Blog & Pages ---
app.get('/api/blog', (_req, res) => {
  res.json({ posts: db.prepare('SELECT * FROM blog_posts ORDER BY published_at DESC').all() });
});

app.get('/api/blog/:slug', (req, res) => {
  const post = db.prepare('SELECT * FROM blog_posts WHERE slug = ?').get(req.params.slug);
  if (!post) return res.status(404).json({ error: 'Article not found.' });
  const related = db.prepare('SELECT * FROM blog_posts WHERE slug != ? ORDER BY published_at DESC LIMIT 3').all(req.params.slug);
  res.json({ post, related });
});

app.get('/api/pages/:slug', (req, res) => {
  const page = db.prepare('SELECT * FROM pages WHERE slug = ?').get(req.params.slug);
  if (!page) return res.status(404).json({ error: 'Page not found.' });
  res.json({ page });
});

// --- Customer Authentication & Account Dashboard ---
app.post('/api/auth/signup', rateLimit('auth_signup', 10, 60_000), (req, res) => {
  const parsed = z
    .object({
      name: z.string().min(2),
      email: z.string().email(),
      phone: z.string().optional().default(''),
      password: z.string().min(8),
      accepts_marketing: z.boolean().optional().default(true),
    })
    .safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid signup fields.' });

  const email = parsed.data.email.toLowerCase();
  const exists = db.prepare('SELECT id FROM customers WHERE email = ?').get(email);
  if (exists) return res.status(409).json({ error: 'An account with this email already exists.' });

  const id = Number(
    db
      .prepare('INSERT INTO customers (email, password_hash, name, phone, accepts_marketing) VALUES (?, ?, ?, ?, ?)')
      .run(email, hashPassword(parsed.data.password), parsed.data.name, parsed.data.phone, parsed.data.accepts_marketing ? 1 : 0)
      .lastInsertRowid
  );

  db.prepare('INSERT INTO email_logs (recipient, subject, template, body_preview) VALUES (?, ?, ?, ?)').run(
    email,
    'Welcome to Outfits By KD',
    'welcome_email',
    `Welcome ${parsed.data.name}. Your customer account is ready.`
  );

  const token = signToken({ sub: id, email, kind: 'customer' });
  setAuthCookie(res, 'zayr_customer_session', token);
  const customer = db
    .prepare('SELECT id, email, name, phone, accepts_marketing, tags, total_spent, orders_count, store_credit, created_at FROM customers WHERE id = ?')
    .get(id) as any;
  customer.tags = [];
  res.json({ token, customer });
});

app.post('/api/auth/login', rateLimit('auth_login', 15, 60_000), (req, res) => {
  const parsed = z.object({ email: z.string().email(), password: z.string().min(1) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Valid email and password required.' });

  const row = db.prepare('SELECT * FROM customers WHERE email = ?').get(parsed.data.email.toLowerCase()) as any;
  if (!row || !verifyPassword(parsed.data.password, row.password_hash)) {
    return res.status(401).json({ error: 'Incorrect email or password.' });
  }

  const token = signToken({ sub: row.id, email: row.email, kind: 'customer' });
  setAuthCookie(res, 'zayr_customer_session', token);
  const { password_hash: _ph, reset_token: _rt, ...safeCustomer } = row;
  safeCustomer.tags = safeJsonParse(safeCustomer.tags, []);
  res.json({ token, customer: safeCustomer });
});

app.post('/api/auth/logout', (_req, res) => {
  clearAuthCookie(res, 'zayr_customer_session');
  res.json({ ok: true });
});

app.post('/api/auth/forgot-password', rateLimit('forgot_pw', 8, 60_000), (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const row = db.prepare('SELECT id, name FROM customers WHERE email = ?').get(email) as any;
  if (row) {
    const resetToken = crypto.randomBytes(16).toString('hex');
    const exp = new Date(Date.now() + 3600_000).toISOString();
    db.prepare('UPDATE customers SET reset_token = ?, reset_expires_at = ? WHERE id = ?').run(resetToken, exp, row.id);
    db.prepare('INSERT INTO email_logs (recipient, subject, template, body_preview) VALUES (?, ?, ?, ?)').run(
      email,
      'Reset Your Outfits By KD Password',
      'password_reset',
      `Password reset token issued for ${row.name}.`
    );
  }
  res.json({ ok: true, message: 'If an account matches that email, password reset instructions have been sent.' });
});

app.get('/api/account/dashboard', requireCustomer, (req: AuthedRequest, res) => {
  const cid = req.customer!.id;
  const cust = db.prepare('SELECT store_credit FROM customers WHERE id = ?').get(cid) as { store_credit?: number } | undefined;
  const orders = db
    .prepare('SELECT * FROM orders WHERE customer_id = ? ORDER BY created_at DESC')
    .all(cid)
    .map((o: any) => ({
      ...o,
      shipping_address: safeJsonParse(o.shipping_address, {}),
      items: db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(o.id),
      events: db.prepare('SELECT * FROM order_events WHERE order_id = ? ORDER BY created_at ASC').all(o.id),
    }));
  const addresses = db.prepare('SELECT * FROM addresses WHERE customer_id = ? ORDER BY is_default DESC, id DESC').all(cid);
  const wishlistRows = db.prepare('SELECT product_id FROM wishlists WHERE customer_id = ?').all(cid) as Array<{ product_id: number }>;
  const wishlistProducts = hydrateProducts(wishlistRows.map((w) => w.product_id));
  const returns = db
    .prepare('SELECT * FROM returns WHERE customer_email = ? ORDER BY created_at DESC')
    .all(req.customer!.email)
    .map((r: any) => ({ ...r, items: safeJsonParse(r.items, []) }));
  res.json({ orders, addresses, wishlistProducts, returns, store_credit: cust?.store_credit ?? 0 });
});

app.put('/api/account/profile', requireCustomer, (req: AuthedRequest, res) => {
  const { name, phone, accepts_marketing } = req.body;
  db.prepare("UPDATE customers SET name = ?, phone = ?, accepts_marketing = ?, updated_at = datetime('now') WHERE id = ?").run(
    name,
    phone || '',
    accepts_marketing ? 1 : 0,
    req.customer!.id
  );
  res.json({ ok: true });
});

app.post('/api/account/addresses', requireCustomer, (req: AuthedRequest, res) => {
  const a = req.body;
  db.transaction(() => {
    if (a.is_default) {
      db.prepare('UPDATE addresses SET is_default = 0 WHERE customer_id = ?').run(req.customer!.id);
    }
    db.prepare(
      'INSERT INTO addresses (customer_id, name, phone, address_line, city, province, postal_code, is_default) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(req.customer!.id, a.name, a.phone, a.address_line, a.city, a.province, a.postal_code || '', a.is_default ? 1 : 0);
  })();
  res.json({ ok: true });
});

app.delete('/api/account/addresses/:id', requireCustomer, (req: AuthedRequest, res) => {
  db.prepare('DELETE FROM addresses WHERE id = ? AND customer_id = ?').run(Number(req.params.id), req.customer!.id);
  res.json({ ok: true });
});

app.post('/api/account/wishlist/toggle', requireCustomer, (req: AuthedRequest, res) => {
  const pid = Number(req.body?.product_id);
  const exists = db.prepare('SELECT id FROM wishlists WHERE customer_id = ? AND product_id = ?').get(req.customer!.id, pid);
  if (exists) {
    db.prepare('DELETE FROM wishlists WHERE customer_id = ? AND product_id = ?').run(req.customer!.id, pid);
    return res.json({ saved: false });
  }
  db.prepare('INSERT OR IGNORE INTO wishlists (customer_id, product_id) VALUES (?, ?)').run(req.customer!.id, pid);
  res.json({ saved: true });
});

app.post('/api/account/wishlist/sync', requireCustomer, (req: AuthedRequest, res) => {
  const ids = Array.isArray(req.body?.productIds) ? req.body.productIds : [];
  const ins = db.prepare('INSERT OR IGNORE INTO wishlists (customer_id, product_id) VALUES (?, ?)');
  ids.forEach((pid: number) => ins.run(req.customer!.id, Number(pid)));
  const all = db
    .prepare('SELECT product_id FROM wishlists WHERE customer_id = ?')
    .all(req.customer!.id)
    .map((w: any) => w.product_id);
  res.json({ wishlistIds: all });
});

// --- Admin Panel Routes ---
app.use('/api/admin', adminRouter);

// --- SEO: Dynamic Sitemap, Robots & Google/Meta Product Feeds ---
app.get('/robots.txt', (req, res) => {
  const baseUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
  res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /admin\nSitemap: ${baseUrl}/sitemap.xml\n`);
});

app.get('/sitemap.xml', (req, res) => {
  const baseUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
  const products = db.prepare("SELECT slug, updated_at FROM products WHERE status = 'active'").all() as any[];
  const collections = db.prepare('SELECT slug, updated_at FROM collections').all() as any[];
  const posts = db.prepare('SELECT slug, updated_at FROM blog_posts').all() as any[];
  const pages = db.prepare('SELECT slug, updated_at FROM pages').all() as any[];

  const urls = [
    `<url><loc>${baseUrl}/</loc><priority>1.0</priority></url>`,
    ...collections.map((c) => `<url><loc>${baseUrl}/collections/${c.slug}</loc><priority>0.8</priority></url>`),
    ...products.map((p) => `<url><loc>${baseUrl}/products/${p.slug}</loc><priority>0.9</priority></url>`),
    ...posts.map((p) => `<url><loc>${baseUrl}/blog/${p.slug}</loc><priority>0.6</priority></url>`),
    ...pages.map((p) => `<url><loc>${baseUrl}/pages/${p.slug}</loc><priority>0.5</priority></url>`),
  ];

  res
    .type('application/xml')
    .send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>`);
});

app.get('/api/feed.xml', (req, res) => {
  const baseUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
  const products = hydrateProducts();
  const itemsXml = products
    .map((p) => {
      const v = p.variants[0];
      const inStock = p.variants.some((vr) => vr.stock_quantity > 0) ? 'in stock' : 'out of stock';
      return `    <item>
      <g:id>${v?.sku || p.id}</g:id>
      <g:title><![CDATA[${p.title}]]></g:title>
      <g:description><![CDATA[${p.description}]]></g:description>
      <g:link>${baseUrl}/products/${p.slug}</g:link>
      <g:image_link>${baseUrl}${p.images[0]?.url || ''}</g:image_link>
      <g:availability>${inStock}</g:availability>
      <g:price>${v?.price || 0} PKR</g:price>
      <g:brand><![CDATA[${p.vendor}]]></g:brand>
    </item>`;
    })
    .join('\n');
  res
    .type('application/xml')
    .send(`<?xml version="1.0" encoding="UTF-8"?>\n<rss xmlns:g="http://base.google.com/ns/1.0" version="2.0">\n  <channel>\n    <title>Outfits By KD Product Feed</title>\n    <link>${baseUrl}</link>\n${itemsXml}\n  </channel>\n</rss>`);
});

app.get('/api/feed.csv', (req, res) => {
  const baseUrl = process.env.APP_URL || `${req.protocol}://${req.get('host')}`;
  const products = hydrateProducts();
  const header = 'id,title,description,availability,condition,price,link,image_link,brand\n';
  const rows = products
    .map((p) => {
      const v = p.variants[0];
      const avail = p.variants.some((vr) => vr.stock_quantity > 0) ? 'in stock' : 'out of stock';
      return [
        v?.sku || p.id,
        p.title,
        p.description,
        avail,
        'new',
        `${v?.price || 0} PKR`,
        `${baseUrl}/products/${p.slug}`,
        `${baseUrl}${p.images[0]?.url || ''}`,
        p.vendor,
      ]
        .map((c) => `"${String(c).replace(/"/g, '""')}"`)
        .join(',');
    })
    .join('\n');
  res.type('text/csv').send(header + rows);
});

function getCliArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  const prefix = `${flag}=`;
  const eqArg = process.argv.find((arg) => arg.startsWith(prefix));
  return eqArg ? eqArg.slice(prefix.length) : undefined;
}

async function startServer() {
  try {
    console.log('[Startup] Initializing database...');
    await initDatabase();
    initSchema();
    seedDatabaseIfEmpty();
    console.log('[Startup] Database ready.');

    const cliPort = Number(getCliArg('--port'));
    const PORT = (Number.isFinite(cliPort) && cliPort > 0 ? cliPort : 0) || Number(process.env.PORT) || 3000;
    const HOST = getCliArg('--host') || process.env.HOST || '0.0.0.0';

    app.get('/healthz', (_req, res) => {
      res.status(200).json({ ok: true });
    });

    const publicDir = path.resolve(process.cwd(), 'public');
    if (fs.existsSync(publicDir)) {
      app.get(['/favicon.ico', '/favicon.svg'], (req, res, next) => {
        const target = path.join(publicDir, req.path.replace(/^\/+/, ''));
        if (fs.existsSync(target)) {
          return res.sendFile(target);
        }
        return next();
      });
    }

    if (process.env.NODE_ENV !== 'production') {
      const hmrDisabled = process.env.DISABLE_HMR === 'true';
      if (hmrDisabled) {
        app.get('/@vite/client', (_req, res) => {
          res.type('application/javascript').send(`
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if (typeof document !== 'undefined') {
  document.querySelectorAll('style[data-vite-dev-id]').forEach((el) => {
    sheetsMap.set(el.getAttribute('data-vite-dev-id'), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute('data-vite-dev-id'), el);
  });
}
let lastInsertedStyle;
export function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement('afterend', style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id="' + CSS.escape(id) + '"]').forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export class ErrorOverlay extends HTMLElement {}
`);
        });
      }
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: {
          middlewareMode: true,
          allowedHosts: true,
          ...(hmrDisabled ? { hmr: false, ws: false } : {}),
        },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distPath = path.resolve(process.cwd(), 'dist');
      if (!fs.existsSync(path.join(distPath, 'index.html'))) {
        console.warn('[Startup] Warning: dist/index.html not found. Run "npm run build" before starting in production.');
      }
      app.use(express.static(distPath));
      app.get('*', (req, res) => {
        if (req.path.startsWith('/api/')) {
          return res.status(404).json({ error: 'Not found.' });
        }
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }

    const httpServer = app.listen(PORT, HOST, () => {
      console.log(`Outfits By KD storefront & admin server running on http://${HOST}:${PORT}`);
    });
    httpServer.on('error', (err) => {
      console.error('[FATAL] HTTP server error:', err);
      process.exit(1);
    });
  } catch (err) {
    console.error('[FATAL] Failed to start server:', err);
    process.exit(1);
  }
}

startServer();
