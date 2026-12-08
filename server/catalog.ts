import { db } from './db.ts';
import type { CollectionRule, Product, ProductImage, ProductOption, ProductVariant } from '../src/types/store.ts';

export function hydrateProducts(productIds?: number[], includeNonActive = false): Product[] {
  let baseRows: any[];
  if (productIds && productIds.length === 0) return [];

  if (productIds) {
    const placeholders = productIds.map(() => '?').join(',');
    const statusClause = includeNonActive ? '' : `AND status = 'active'`;
    baseRows = db
      .prepare(`SELECT * FROM products WHERE id IN (${placeholders}) ${statusClause}`)
      .all(...productIds);
  } else {
    const statusClause = includeNonActive ? '' : `WHERE status = 'active'`;
    baseRows = db.prepare(`SELECT * FROM products ${statusClause} ORDER BY created_at DESC`).all();
  }

  if (baseRows.length === 0) return [];
  const ids = baseRows.map((r) => r.id);
  const ph = ids.map(() => '?').join(',');

  const images = db
    .prepare(`SELECT * FROM product_images WHERE product_id IN (${ph}) ORDER BY position ASC, id ASC`)
    .all(...ids) as ProductImage[];

  const options = db
    .prepare(`SELECT * FROM product_options WHERE product_id IN (${ph}) ORDER BY position ASC, id ASC`)
    .all(...ids) as any[];

  const optIds = options.map((o) => o.id);
  const optionValues = optIds.length
    ? (db
        .prepare(`SELECT * FROM product_option_values WHERE option_id IN (${optIds.map(() => '?').join(',')}) ORDER BY id ASC`)
        .all(...optIds) as any[])
    : [];

  const variants = db
    .prepare(`SELECT * FROM product_variants WHERE product_id IN (${ph}) ORDER BY id ASC`)
    .all(...ids) as ProductVariant[];

  const reviewStats = db
    .prepare(
      `SELECT product_id, AVG(rating) as avg_rating, COUNT(*) as review_count
       FROM reviews WHERE product_id IN (${ph}) AND status = 'approved'
       GROUP BY product_id`
    )
    .all(...ids) as Array<{ product_id: number; avg_rating: number; review_count: number }>;

  const salesStats = db
    .prepare(
      `SELECT oi.product_id, COALESCE(SUM(oi.quantity), 0) as sales_count
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       WHERE oi.product_id IN (${ph}) AND o.order_status != 'cancelled'
       GROUP BY oi.product_id`
    )
    .all(...ids) as Array<{ product_id: number; sales_count: number }>;

  const imagesMap = new Map<number, ProductImage[]>();
  images.forEach((img) => {
    const list = imagesMap.get(img.product_id) || [];
    list.push({
      ...img,
      focal_x: img.focal_x ?? 50,
      focal_y: img.focal_y ?? 0,
    });
    imagesMap.set(img.product_id, list);
  });

  const optValMap = new Map<number, string[]>();
  optionValues.forEach((v) => {
    const list = optValMap.get(v.option_id) || [];
    list.push(v.value);
    optValMap.set(v.option_id, list);
  });

  const optionsMap = new Map<number, ProductOption[]>();
  options.forEach((o) => {
    const list = optionsMap.get(o.product_id) || [];
    list.push({
      id: o.id,
      product_id: o.product_id,
      name: o.name,
      position: o.position,
      values: optValMap.get(o.id) || [],
    });
    optionsMap.set(o.product_id, list);
  });

  const variantsMap = new Map<number, ProductVariant[]>();
  variants.forEach((v) => {
    const list = variantsMap.get(v.product_id) || [];
    list.push(v);
    variantsMap.set(v.product_id, list);
  });

  const reviewMap = new Map<number, { avg_rating: number; review_count: number }>();
  reviewStats.forEach((r) => reviewMap.set(r.product_id, { avg_rating: Number(r.avg_rating.toFixed(1)), review_count: r.review_count }));

  const salesMap = new Map<number, number>();
  salesStats.forEach((s) => salesMap.set(s.product_id, s.sales_count));

  return baseRows.map((row) => ({
    id: row.id,
    title: row.title,
    slug: row.slug,
    description: row.description,
    vendor: row.vendor,
    product_type: row.product_type,
    tags: safeJsonParse(row.tags, []),
    status: row.status,
    seo_title: row.seo_title,
    seo_description: row.seo_description,
    is_featured: row.is_featured,
    is_new: row.is_new,
    sale_ends_at: row.sale_ends_at,
    fit_note: row.fit_note || '',
    care_instructions: row.care_instructions || '',
    image_fit: row.image_fit === 'contain' ? 'contain' : 'cover',
    created_at: row.created_at,
    updated_at: row.updated_at,
    images: imagesMap.get(row.id) || [],
    options: optionsMap.get(row.id) || [],
    variants: variantsMap.get(row.id) || [],
    avg_rating: reviewMap.get(row.id)?.avg_rating ?? 0,
    review_count: reviewMap.get(row.id)?.review_count ?? 0,
    sales_count: salesMap.get(row.id) ?? 0,
  }));
}

export function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function matchesCollectionRules(product: Product, rules: CollectionRule[]): boolean {
  if (!rules || rules.length === 0) return true;
  const minPrice = product.variants.length ? Math.min(...product.variants.map((v) => v.price)) : 0;
  return rules.every((rule) => {
    const val = rule.value;
    switch (rule.field) {
      case 'price': {
        const num = Number(val);
        if (rule.operator === 'lt') return minPrice < num;
        if (rule.operator === 'gt') return minPrice > num;
        return minPrice === num;
      }
      case 'tag': {
        const needle = String(val).toLowerCase();
        return product.tags.some((t) => t.toLowerCase().includes(needle));
      }
      case 'vendor': {
        return product.vendor.toLowerCase() === String(val).toLowerCase();
      }
      case 'product_type': {
        return product.product_type.toLowerCase() === String(val).toLowerCase();
      }
      case 'is_featured': {
        return product.is_featured === Number(val);
      }
      case 'is_new': {
        return product.is_new === Number(val);
      }
      default:
        return true;
    }
  });
}

export function getCollectionProducts(collectionSlug: string): { collection: any; products: Product[] } | null {
  const col = db.prepare('SELECT * FROM collections WHERE slug = ?').get(collectionSlug) as any;
  if (!col) return null;

  let products: Product[] = [];
  if (col.type === 'automatic') {
    const allActive = hydrateProducts();
    const rules = safeJsonParse<CollectionRule[]>(col.rules, []);
    products = allActive.filter((p) => matchesCollectionRules(p, rules));
  } else {
    const rows = db
      .prepare('SELECT product_id FROM collection_products WHERE collection_id = ? ORDER BY position ASC')
      .all(col.id) as Array<{ product_id: number }>;
    const ids = rows.map((r) => r.product_id);
    const hydrated = hydrateProducts(ids);
    const orderMap = new Map(ids.map((id, idx) => [id, idx]));
    products = hydrated.sort((a, b) => (orderMap.get(a.id) ?? 0) - (orderMap.get(b.id) ?? 0));
  }

  return {
    collection: {
      ...col,
      rules: safeJsonParse<CollectionRule[]>(col.rules, []),
    },
    products,
  };
}

export function calculateDiscountAmount(
  discountRow: any,
  subtotal: number,
  items: Array<{ price: number; quantity: number }>,
  shippingTotal: number
): { valid: boolean; discountAmount: number; freeShipping: boolean; message?: string } {
  if (!discountRow || !discountRow.is_active) {
    return { valid: false, discountAmount: 0, freeShipping: false, message: 'Discount code is inactive.' };
  }
  const now = Date.now();
  if (discountRow.starts_at && new Date(discountRow.starts_at).getTime() > now) {
    return { valid: false, discountAmount: 0, freeShipping: false, message: 'Discount code is not active yet.' };
  }
  if (discountRow.ends_at && new Date(discountRow.ends_at).getTime() < now) {
    return { valid: false, discountAmount: 0, freeShipping: false, message: 'Discount code has expired.' };
  }
  if (discountRow.usage_limit && discountRow.used_count >= discountRow.usage_limit) {
    return { valid: false, discountAmount: 0, freeShipping: false, message: 'Discount usage limit reached.' };
  }
  if (subtotal < (discountRow.min_order || 0)) {
    return {
      valid: false,
      discountAmount: 0,
      freeShipping: false,
      message: `Minimum order of Rs. ${Number(discountRow.min_order).toLocaleString()} required.`,
    };
  }

  if (discountRow.type === 'percentage') {
    const amount = Math.round((subtotal * discountRow.value) / 100);
    return { valid: true, discountAmount: Math.min(amount, subtotal), freeShipping: false };
  }
  if (discountRow.type === 'fixed') {
    return { valid: true, discountAmount: Math.min(discountRow.value, subtotal), freeShipping: false };
  }
  if (discountRow.type === 'free_shipping') {
    return { valid: true, discountAmount: shippingTotal, freeShipping: true };
  }
  if (discountRow.type === 'bogo') {
    const totalQty = items.reduce((sum, i) => sum + i.quantity, 0);
    if (totalQty < 2) {
      return { valid: false, discountAmount: 0, freeShipping: false, message: 'Add at least 2 items for BOGO offer.' };
    }
    const unitPrices: number[] = [];
    items.forEach((i) => {
      for (let q = 0; q < i.quantity; q++) unitPrices.push(i.price);
    });
    unitPrices.sort((a, b) => a - b);
    const freeItemPrice = unitPrices[0] || 0;
    const discountPct = Math.min(100, Math.max(0, discountRow.value || 100));
    const amount = Math.round((freeItemPrice * discountPct) / 100);
    return { valid: true, discountAmount: amount, freeShipping: false };
  }
  return { valid: false, discountAmount: 0, freeShipping: false, message: 'Unsupported discount type.' };
}
