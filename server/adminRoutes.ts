import { Router } from 'express';
import { z } from 'zod';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { db } from './db.ts';
import {
  AuthedRequest,
  clearAuthCookie,
  hashPassword,
  rateLimit,
  recordAudit,
  requireStaff,
  setAuthCookie,
  signToken,
  verifyPassword,
} from './auth.ts';
import { hydrateProducts, safeJsonParse } from './catalog.ts';

export const adminRouter = Router();

// --- Admin Auth Status / First-Run Setup / Login ---
adminRouter.get('/auth/status', (req: AuthedRequest, res) => {
  const ownerCount = (db.prepare("SELECT COUNT(*) as c FROM staff_users WHERE role = 'owner' AND is_active = 1").get() as { c: number }).c;
  const envPasscodeSet = Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
  const needsClaim = ownerCount === 0;

  // Check current session
  let staff: any = null;
  requireStaff()(req, { status: () => ({ json: () => null }) } as any, () => {
    staff = req.staff || null;
  });

  res.json({
    needsClaim,
    envPasscodeSet,
    authenticated: Boolean(staff),
    staff,
  });
});

adminRouter.post('/auth/claim', rateLimit('admin_claim', 15, 60_000), (req, res) => {
  const ownerCount = (db.prepare("SELECT COUNT(*) as c FROM staff_users WHERE role = 'owner' AND is_active = 1").get() as { c: number }).c;
  if (ownerCount > 0) {
    return res.status(409).json({ error: 'Store owner account is already set up. Please sign in.' });
  }
  const parsed = z
    .object({
      name: z.string().trim().min(2, 'Please enter an admin name (min 2 characters).').max(80),
      email: z.string().trim().email('Please enter a valid email address.'),
      password: z.string().min(8, 'Password must be at least 8 characters.').max(120),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Please provide a valid name, email, and password (min 8 chars).' });
  }

  const normalizedEmail = parsed.data.email.toLowerCase();
  const hash = hashPassword(parsed.data.password);
  const existingByEmail = db.prepare('SELECT id FROM staff_users WHERE email = ?').get(normalizedEmail) as { id: number } | undefined;

  let staffId: number;
  if (existingByEmail) {
    db.prepare(
      "UPDATE staff_users SET name = ?, password_hash = ?, role = 'owner', permissions = ?, is_active = 1, updated_at = datetime('now') WHERE id = ?"
    ).run(parsed.data.name, hash, JSON.stringify(['*']), existingByEmail.id);
    staffId = existingByEmail.id;
  } else {
    const result = db
      .prepare("INSERT INTO staff_users (name, email, password_hash, role, permissions, is_active) VALUES (?, ?, ?, 'owner', ?, 1)")
      .run(parsed.data.name, normalizedEmail, hash, JSON.stringify(['*']));
    staffId = Number(result.lastInsertRowid);
  }

  const token = signToken({
    sub: staffId,
    email: normalizedEmail,
    kind: 'staff',
    role: 'owner',
  });
  setAuthCookie(res, 'zayr_admin_session', token);
  recordAudit({ id: staffId, email: normalizedEmail, name: parsed.data.name, role: 'owner', permissions: ['*'] }, 'CLAIM_OWNER', 'staff_user', staffId);

  res.json({
    token,
    staff: { id: staffId, name: parsed.data.name, email: normalizedEmail, role: 'owner', permissions: ['*'] },
  });
});

adminRouter.post('/auth/login', rateLimit('admin_login', 20, 60_000), (req, res) => {
  const parsed = z
    .object({
      email: z.string().trim().email().optional().or(z.literal('')),
      password: z.string().min(1),
    })
    .safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid credentials payload.' });

  const normalizedEmail = (parsed.data.email || '').trim().toLowerCase();

  if (normalizedEmail) {
    const row = db
      .prepare('SELECT * FROM staff_users WHERE lower(email) = ? AND is_active = 1')
      .get(normalizedEmail) as any;
    if (row && verifyPassword(parsed.data.password, row.password_hash)) {
      const token = signToken({ sub: row.id, email: row.email, kind: 'staff', role: row.role });
      setAuthCookie(res, 'zayr_admin_session', token);
      recordAudit({ id: row.id, email: row.email, name: row.name, role: row.role, permissions: [] }, 'ADMIN_LOGIN', 'staff_user', row.id);
      return res.json({
        token,
        staff: {
          id: row.id,
          name: row.name,
          email: row.email,
          role: row.role,
          permissions: safeJsonParse(row.permissions, []),
        },
      });
    }
  }

  const envPasscode = process.env.ADMIN_PASSCODE?.trim();
  if (envPasscode && parsed.data.password.length === envPasscode.length) {
    const a = Buffer.from(parsed.data.password);
    const b = Buffer.from(envPasscode);
    if (crypto.timingSafeEqual(a, b)) {
      const email = normalizedEmail || 'owner@outfitsbykd.pk';
      const token = signToken({ sub: 0, email, kind: 'staff', role: 'owner' });
      setAuthCookie(res, 'zayr_admin_session', token);
      return res.json({ token, staff: { id: 0, name: 'Store Owner', email, role: 'owner', permissions: ['*'] } });
    }
  }

  if (!normalizedEmail) {
    return res.status(400).json({ error: 'Staff email and password are required.' });
  }

  return res.status(401).json({ error: 'Invalid email or password. Please verify your admin credentials.' });
});

adminRouter.post('/auth/logout', (_req, res) => {
  clearAuthCookie(res, 'zayr_admin_session');
  res.json({ ok: true });
});

// Protect all routes below
adminRouter.use(requireStaff());

// --- Update Logged-in Admin Name, Email & Password ---
adminRouter.put('/auth/profile', (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      name: z.string().trim().min(2, 'Admin name must be at least 2 characters.').max(80),
      email: z.string().trim().email('Enter a valid email address.'),
      new_password: z.string().min(8, 'New password must be at least 8 characters.').max(120).optional().or(z.literal('')),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid admin profile details.' });
  }

  const normalizedEmail = parsed.data.email.toLowerCase();
  const currentId = req.staff!.id;

  const conflict = db
    .prepare('SELECT id FROM staff_users WHERE lower(email) = ? AND id != ?')
    .get(normalizedEmail, currentId) as { id: number } | undefined;
  if (conflict) {
    return res.status(409).json({ error: 'Another staff member already uses this email.' });
  }

  let updatedId = currentId;
  let updatedRole = req.staff!.role;
  let updatedPerms = req.staff!.permissions;

  if (currentId === 0) {
    const existingOwner = db.prepare("SELECT * FROM staff_users WHERE role = 'owner' ORDER BY id ASC LIMIT 1").get() as any;
    if (existingOwner) {
      updatedId = existingOwner.id;
      const nextHash = parsed.data.new_password ? hashPassword(parsed.data.new_password) : existingOwner.password_hash;
      db.prepare("UPDATE staff_users SET name = ?, email = ?, password_hash = ?, updated_at = datetime('now') WHERE id = ?").run(
        parsed.data.name,
        normalizedEmail,
        nextHash,
        updatedId
      );
      updatedPerms = safeJsonParse(existingOwner.permissions, ['*']);
    } else {
      if (!parsed.data.new_password) {
        return res.status(400).json({ error: 'Please enter a new password (min 8 chars) to save your owner account.' });
      }
      const resInsert = db
        .prepare("INSERT INTO staff_users (name, email, password_hash, role, permissions, is_active) VALUES (?, ?, ?, 'owner', ?, 1)")
        .run(parsed.data.name, normalizedEmail, hashPassword(parsed.data.new_password), JSON.stringify(['*']));
      updatedId = Number(resInsert.lastInsertRowid);
      updatedRole = 'owner';
      updatedPerms = ['*'];
    }
  } else {
    const currentRow = db.prepare('SELECT * FROM staff_users WHERE id = ?').get(currentId) as any;
    if (!currentRow) return res.status(404).json({ error: 'Staff account not found.' });
    const nextHash = parsed.data.new_password ? hashPassword(parsed.data.new_password) : currentRow.password_hash;
    db.prepare("UPDATE staff_users SET name = ?, email = ?, password_hash = ?, updated_at = datetime('now') WHERE id = ?").run(
      parsed.data.name,
      normalizedEmail,
      nextHash,
      currentId
    );
  }

  const token = signToken({ sub: updatedId, email: normalizedEmail, kind: 'staff', role: updatedRole });
  setAuthCookie(res, 'zayr_admin_session', token);
  recordAudit(
    { id: updatedId, email: normalizedEmail, name: parsed.data.name, role: updatedRole, permissions: updatedPerms },
    'UPDATE_ADMIN_PROFILE',
    'staff_user',
    updatedId,
    parsed.data.new_password ? 'Updated name, email & password' : 'Updated name & email'
  );

  res.json({
    token,
    staff: {
      id: updatedId,
      name: parsed.data.name,
      email: normalizedEmail,
      role: updatedRole,
      permissions: updatedPerms,
    },
  });
});

// --- 6.1 Dashboard & 6.11 Analytics ---
adminRouter.get('/dashboard', (req, res) => {
  const range = String(req.query.range || '30d');
  let dateFilter = '';
  if (range === 'today') dateFilter = `AND created_at >= date('now', 'start of day')`;
  else if (range === '7d') dateFilter = `AND created_at >= datetime('now', '-7 days')`;
  else if (range === '30d') dateFilter = `AND created_at >= datetime('now', '-30 days')`;

  const orderAgg = db
    .prepare(
      `SELECT COUNT(*) as orders_count, COALESCE(SUM(total), 0) as revenue, COALESCE(AVG(total), 0) as aov
       FROM orders WHERE order_status != 'cancelled' ${dateFilter}`
    )
    .get() as { orders_count: number; revenue: number; aov: number };

  const customersCount = (db.prepare('SELECT COUNT(*) as c FROM customers').get() as { c: number }).c;
  const abandonedCount = (db.prepare('SELECT COUNT(*) as c FROM abandoned_carts WHERE recovered = 0').get() as { c: number }).c;
  const pendingReviews = (db.prepare("SELECT COUNT(*) as c FROM reviews WHERE status = 'pending'").get() as { c: number }).c;
  const pendingReturns = (db.prepare("SELECT COUNT(*) as c FROM returns WHERE status = 'requested'").get() as { c: number }).c;

  const settings = db.prepare('SELECT low_stock_threshold FROM site_settings WHERE id = 1').get() as { low_stock_threshold: number } | undefined;
  const lowStockThreshold = settings?.low_stock_threshold ?? 5;

  const lowStockVariants = db
    .prepare(
      `SELECT v.id, v.sku, v.stock_quantity, v.option1, v.option2, p.title as product_title, p.id as product_id
       FROM product_variants v
       JOIN products p ON p.id = v.product_id
       WHERE v.track_inventory = 1 AND v.stock_quantity <= ? AND p.status = 'active'
       ORDER BY v.stock_quantity ASC LIMIT 12`
    )
    .all(lowStockThreshold);

  const topProducts = db
    .prepare(
      `SELECT oi.product_id, oi.title, SUM(oi.quantity) as units_sold, SUM(oi.price * oi.quantity) as revenue
       FROM order_items oi
       JOIN orders o ON o.id = oi.order_id
       WHERE o.order_status != 'cancelled' ${dateFilter.replace(/created_at/g, 'o.created_at')}
       GROUP BY oi.product_id, oi.title
       ORDER BY revenue DESC LIMIT 5`
    )
    .all();

  const recentOrders = db
    .prepare('SELECT id, order_number, email, shipping_address, total, payment_method, payment_status, order_status, created_at FROM orders ORDER BY created_at DESC LIMIT 8')
    .all()
    .map((o: any) => ({ ...o, shipping_address: safeJsonParse(o.shipping_address, {}) }));

  const salesByDay = db
    .prepare(
      `SELECT substr(created_at, 1, 10) as day, COALESCE(SUM(total), 0) as revenue, COUNT(*) as orders
       FROM orders WHERE order_status != 'cancelled' ${dateFilter}
       GROUP BY substr(created_at, 1, 10)
       ORDER BY day ASC LIMIT 30`
    )
    .all();

  const allOrdersForCity = db
    .prepare(`SELECT shipping_address, total, email FROM orders WHERE order_status != 'cancelled' ${dateFilter}`)
    .all() as any[];

  const cityMap = new Map<string, { city: string; revenue: number; orders: number }>();
  const emailOrdersCount = new Map<string, number>();
  allOrdersForCity.forEach((o) => {
    const addr = safeJsonParse<any>(o.shipping_address, {});
    const city = addr.city || 'Other';
    const curr = cityMap.get(city) || { city, revenue: 0, orders: 0 };
    curr.revenue += o.total;
    curr.orders += 1;
    cityMap.set(city, curr);
    emailOrdersCount.set(o.email, (emailOrdersCount.get(o.email) || 0) + 1);
  });

  let newCustomers = 0;
  let returningCustomers = 0;
  emailOrdersCount.forEach((cnt) => {
    if (cnt > 1) returningCustomers++;
    else newCustomers++;
  });

  res.json({
    metrics: {
      revenue: Math.round(orderAgg.revenue),
      ordersCount: orderAgg.orders_count,
      aov: Math.round(orderAgg.aov),
      customersCount,
      abandonedCount,
      pendingReviews,
      pendingReturns,
      newCustomers,
      returningCustomers,
    },
    lowStockVariants,
    topProducts,
    recentOrders,
    salesByDay,
    citySales: Array.from(cityMap.values()).sort((a, b) => b.revenue - a.revenue),
  });
});

// --- 6.2 Orders Management ---
adminRouter.get('/orders', (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  const status = String(req.query.status || '');
  const payment = String(req.query.payment || '');

  let rows = db.prepare('SELECT * FROM orders ORDER BY created_at DESC').all() as any[];
  if (status) rows = rows.filter((r) => r.order_status === status);
  if (payment) rows = rows.filter((r) => r.payment_status === payment);
  if (q) {
    rows = rows.filter(
      (r) =>
        r.order_number.toLowerCase().includes(q) ||
        r.email.toLowerCase().includes(q) ||
        r.phone.toLowerCase().includes(q) ||
        r.shipping_address.toLowerCase().includes(q)
    );
  }

  const enriched = rows.map((r) => {
    const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(r.id);
    const events = db.prepare('SELECT * FROM order_events WHERE order_id = ? ORDER BY created_at ASC, id ASC').all(r.id);
    return {
      ...r,
      shipping_address: safeJsonParse(r.shipping_address, {}),
      items,
      events,
    };
  });

  res.json({ orders: enriched });
});

adminRouter.patch('/orders/:id', (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM orders WHERE id = ?').get(id) as any;
  if (!existing) return res.status(404).json({ error: 'Order not found.' });

  const { order_status, payment_status, tracking_number, courier, notes, event_note } = req.body;
  const newOrderStatus = order_status || existing.order_status;
  const newPaymentStatus = payment_status || (newOrderStatus === 'delivered' ? 'paid' : existing.payment_status);
  const newFulfillment =
    newOrderStatus === 'delivered'
      ? 'delivered'
      : newOrderStatus === 'shipped'
      ? 'shipped'
      : newOrderStatus === 'packed'
      ? 'packed'
      : existing.fulfillment_status;

  db.prepare(
    `UPDATE orders SET order_status = ?, payment_status = ?, fulfillment_status = ?, tracking_number = ?, courier = ?, notes = ?, updated_at = datetime('now') WHERE id = ?`
  ).run(
    newOrderStatus,
    newPaymentStatus,
    newFulfillment,
    tracking_number ?? existing.tracking_number,
    courier ?? existing.courier,
    notes ?? existing.notes,
    id
  );

  if (order_status && order_status !== existing.order_status) {
    const noteText =
      event_note ||
      (order_status === 'shipped' && tracking_number
        ? `Dispatched via ${courier || 'Courier'} (${tracking_number})`
        : `Order status updated to ${order_status}`);
    db.prepare('INSERT INTO order_events (order_id, status, note) VALUES (?, ?, ?)').run(id, order_status, noteText);
    db.prepare('INSERT INTO email_logs (recipient, subject, template, body_preview) VALUES (?, ?, ?, ?)').run(
      existing.email,
      `Order ${existing.order_number} Update: ${order_status.toUpperCase()}`,
      `order_${order_status}`,
      noteText
    );
  }

  recordAudit(req.staff, 'UPDATE_ORDER', 'order', existing.order_number, `Status=${newOrderStatus}, Courier=${courier || ''}`);
  res.json({ ok: true });
});

adminRouter.post('/orders/bulk', (req: AuthedRequest, res) => {
  const { ids, order_status } = req.body as { ids: number[]; order_status: string };
  if (!Array.isArray(ids) || !order_status) return res.status(400).json({ error: 'Invalid bulk payload.' });
  const stmt = db.prepare("UPDATE orders SET order_status = ?, updated_at = datetime('now') WHERE id = ?");
  const evStmt = db.prepare('INSERT INTO order_events (order_id, status, note) VALUES (?, ?, ?)');
  db.transaction(() => {
    ids.forEach((id) => {
      stmt.run(order_status, id);
      evStmt.run(id, order_status, `Bulk status update to ${order_status}`);
    });
  })();
  recordAudit(req.staff, 'BULK_ORDER_STATUS', 'order', ids.join(','), order_status);
  res.json({ ok: true });
});

adminRouter.get('/orders/export/csv', (_req, res) => {
  const rows = db.prepare('SELECT * FROM orders ORDER BY created_at DESC').all() as any[];
  const header = 'Order Number,Date,Email,Phone,City,Total (PKR),Payment Method,Payment Status,Order Status,Courier,Tracking\n';
  const body = rows
    .map((r) => {
      const addr = safeJsonParse<any>(r.shipping_address, {});
      return [
        r.order_number,
        r.created_at,
        r.email,
        r.phone,
        addr.city || '',
        r.total,
        r.payment_method,
        r.payment_status,
        r.order_status,
        r.courier || '',
        r.tracking_number || '',
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(',');
    })
    .join('\n');
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="orders-export.csv"');
  res.send(header + body);
});

// --- 6.3 Products & 6.4 Inventory ---
adminRouter.get('/products', (_req, res) => {
  res.json({ products: hydrateProducts(undefined, true) });
});

adminRouter.post('/products', (req: AuthedRequest, res) => {
  const p = req.body;
  if (!p.title || !p.slug) return res.status(400).json({ error: 'Title and slug are required.' });
  const exists = db.prepare('SELECT id FROM products WHERE slug = ?').get(p.slug);
  const finalSlug = exists ? `${p.slug}-${Date.now().toString().slice(-4)}` : p.slug;

  const variants = p.variants?.length
    ? p.variants
    : p.price !== undefined && Number(p.price) > 0
    ? [{ sku: '', price: Number(p.price), compare_at_price: p.compare_at_price ?? null, stock_quantity: 10, weight: 0.5 }]
    : [];

  if (variants.length === 0 || variants.some((v: any) => !Number.isFinite(Number(v.price)) || Number(v.price) <= 0)) {
    return res.status(400).json({ error: 'A valid positive Selling Price is required.' });
  }

  const imageFit = p.image_fit === 'contain' ? 'contain' : 'cover';

  const pid = db.transaction(() => {
    const newId = Number(
      db
        .prepare(
          `INSERT INTO products (title, slug, description, vendor, product_type, tags, status, seo_title, seo_description, is_featured, is_new, sale_ends_at, fit_note, care_instructions, image_fit)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          p.title,
          finalSlug,
          p.description || '',
          p.vendor || 'Outfits By KD',
          p.product_type || 'Apparel',
          JSON.stringify(p.tags || []),
          p.status || 'active',
          p.seo_title || p.title,
          p.seo_description || '',
          p.is_featured ? 1 : 0,
          p.is_new ? 1 : 0,
          p.sale_ends_at || null,
          String(p.fit_note || ''),
          String(p.care_instructions || ''),
          imageFit
        ).lastInsertRowid
    );

    (p.images || []).forEach((img: any, idx: number) => {
      const fx = Math.max(0, Math.min(100, Math.round(Number(img.focal_x ?? 50))));
      const fy = Math.max(0, Math.min(100, Math.round(Number(img.focal_y ?? 0))));
      db.prepare('INSERT INTO product_images (product_id, url, alt_text, position, focal_x, focal_y) VALUES (?, ?, ?, ?, ?, ?)').run(
        newId,
        img.url,
        img.alt_text || p.title,
        idx,
        fx,
        fy
      );
    });

    (p.options || []).forEach((opt: any, idx: number) => {
      const oid = Number(db.prepare('INSERT INTO product_options (product_id, name, position) VALUES (?, ?, ?)').run(newId, opt.name, idx).lastInsertRowid);
      (opt.values || []).forEach((val: string) => {
        db.prepare('INSERT INTO product_option_values (option_id, value) VALUES (?, ?)').run(oid, val);
      });
    });

    variants.forEach((v: any, idx: number) => {
      const sellingPrice = Math.round(Number(v.price));
      const rawCompare = v.compare_at_price !== null && v.compare_at_price !== undefined && v.compare_at_price !== ''
        ? Math.round(Number(v.compare_at_price))
        : null;
      const compareAt = rawCompare && Number.isFinite(rawCompare) && rawCompare > sellingPrice ? rawCompare : null;
      db.prepare(
        `INSERT INTO product_variants (product_id, sku, barcode, price, compare_at_price, cost, stock_quantity, weight, option1, option2, option3, allow_backorder, track_inventory)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        newId,
        v.sku || `KD-${newId}-${idx + 1}`,
        v.barcode || null,
        sellingPrice,
        compareAt,
        v.cost ? Number(v.cost) : null,
        Number(v.stock_quantity ?? 0),
        Number(v.weight ?? 0.5),
        v.option1 || null,
        v.option2 || null,
        v.option3 || null,
        v.allow_backorder ? 1 : 0,
        v.track_inventory === 0 ? 0 : 1
      );
    });

    return newId;
  })();

  recordAudit(req.staff, 'CREATE_PRODUCT', 'product', pid, p.title);
  res.json({ product: hydrateProducts([pid], true)[0] });
});

adminRouter.put('/products/:id', (req: AuthedRequest, res) => {
  const pid = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(pid) as any;
  if (!existing) return res.status(404).json({ error: 'Product not found.' });
  const p = req.body;

  if (Array.isArray(p.variants) && (p.variants.length === 0 || p.variants.some((v: any) => !Number.isFinite(Number(v.price)) || Number(v.price) <= 0))) {
    return res.status(400).json({ error: 'Each variant must have a positive Selling Price.' });
  }

  db.transaction(() => {
    if (p.slug && p.slug !== existing.slug) {
      db.prepare('INSERT OR REPLACE INTO redirects (from_path, to_path) VALUES (?, ?)').run(
        `/products/${existing.slug}`,
        `/products/${p.slug}`
      );
    }

    const nextImageFit = p.image_fit !== undefined ? (p.image_fit === 'contain' ? 'contain' : 'cover') : (existing.image_fit || 'cover');

    db.prepare(
      `UPDATE products SET title=?, slug=?, description=?, vendor=?, product_type=?, tags=?, status=?, seo_title=?, seo_description=?, is_featured=?, is_new=?, sale_ends_at=?, fit_note=?, care_instructions=?, image_fit=?, updated_at=datetime('now') WHERE id=?`
    ).run(
      p.title ?? existing.title,
      p.slug ?? existing.slug,
      p.description ?? existing.description,
      p.vendor ?? existing.vendor,
      p.product_type ?? existing.product_type,
      JSON.stringify(p.tags ?? safeJsonParse(existing.tags, [])),
      p.status ?? existing.status,
      p.seo_title ?? existing.seo_title,
      p.seo_description ?? existing.seo_description,
      p.is_featured !== undefined ? (p.is_featured ? 1 : 0) : existing.is_featured,
      p.is_new !== undefined ? (p.is_new ? 1 : 0) : existing.is_new,
      p.sale_ends_at !== undefined ? p.sale_ends_at : existing.sale_ends_at,
      p.fit_note !== undefined ? String(p.fit_note) : (existing.fit_note || ''),
      p.care_instructions !== undefined ? String(p.care_instructions) : (existing.care_instructions || ''),
      nextImageFit,
      pid
    );

    if (Array.isArray(p.images)) {
      db.prepare('DELETE FROM product_images WHERE product_id = ?').run(pid);
      p.images.forEach((img: any, idx: number) => {
        const fx = Math.max(0, Math.min(100, Math.round(Number(img.focal_x ?? 50))));
        const fy = Math.max(0, Math.min(100, Math.round(Number(img.focal_y ?? 0))));
        db.prepare('INSERT INTO product_images (product_id, url, alt_text, position, focal_x, focal_y) VALUES (?, ?, ?, ?, ?, ?)').run(
          pid,
          img.url,
          img.alt_text || p.title || existing.title,
          idx,
          fx,
          fy
        );
      });
    }

    if (Array.isArray(p.options)) {
      db.prepare('DELETE FROM product_options WHERE product_id = ?').run(pid);
      p.options.forEach((opt: any, idx: number) => {
        const oid = Number(db.prepare('INSERT INTO product_options (product_id, name, position) VALUES (?, ?, ?)').run(pid, opt.name, idx).lastInsertRowid);
        (opt.values || []).forEach((val: string) => {
          db.prepare('INSERT INTO product_option_values (option_id, value) VALUES (?, ?)').run(oid, val);
        });
      });
    }

    if (Array.isArray(p.variants)) {
      db.prepare('DELETE FROM product_variants WHERE product_id = ?').run(pid);
      p.variants.forEach((v: any, idx: number) => {
        const sellingPrice = Math.round(Number(v.price));
        const rawCompare = v.compare_at_price !== null && v.compare_at_price !== undefined && v.compare_at_price !== ''
          ? Math.round(Number(v.compare_at_price))
          : null;
        const compareAt = rawCompare && Number.isFinite(rawCompare) && rawCompare > sellingPrice ? rawCompare : null;
        db.prepare(
          `INSERT INTO product_variants (product_id, sku, barcode, price, compare_at_price, cost, stock_quantity, weight, option1, option2, option3, allow_backorder, track_inventory)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          pid,
          v.sku || `KD-${pid}-${idx + 1}`,
          v.barcode || null,
          sellingPrice,
          compareAt,
          v.cost ? Number(v.cost) : null,
          Number(v.stock_quantity ?? 0),
          Number(v.weight ?? 0.5),
          v.option1 || null,
          v.option2 || null,
          v.option3 || null,
          v.allow_backorder ? 1 : 0,
          v.track_inventory === 0 ? 0 : 1
        );
      });
    }
  })();

  recordAudit(req.staff, 'UPDATE_PRODUCT', 'product', pid, p.title || existing.title);
  res.json({ product: hydrateProducts([pid], true)[0] });
});

adminRouter.post('/products/:id/duplicate', (req: AuthedRequest, res) => {
  const orig = hydrateProducts([Number(req.params.id)], true)[0];
  if (!orig) return res.status(404).json({ error: 'Product not found.' });
  const slug = `${orig.slug}-copy-${Date.now().toString().slice(-4)}`;
  const newId = db.transaction(() => {
    const pid = Number(
      db
        .prepare(
          `INSERT INTO products (title, slug, description, vendor, product_type, tags, status, seo_title, seo_description, is_featured, is_new, fit_note, care_instructions, image_fit)
           VALUES (?, ?, ?, ?, ?, ?, 'draft', ?, ?, 0, 0, ?, ?, ?)`
        )
        .run(
          `${orig.title} (Copy)`,
          slug,
          orig.description,
          orig.vendor,
          orig.product_type,
          JSON.stringify(orig.tags),
          orig.seo_title,
          orig.seo_description,
          orig.fit_note || '',
          orig.care_instructions || '',
          orig.image_fit || 'cover'
        ).lastInsertRowid
    );
    orig.images.forEach((img, idx) =>
      db
        .prepare('INSERT INTO product_images (product_id, url, alt_text, position, focal_x, focal_y) VALUES (?, ?, ?, ?, ?, ?)')
        .run(pid, img.url, img.alt_text, idx, img.focal_x ?? 50, img.focal_y ?? 0)
    );
    orig.options.forEach((opt, idx) => {
      const oid = Number(db.prepare('INSERT INTO product_options (product_id, name, position) VALUES (?, ?, ?)').run(pid, opt.name, idx).lastInsertRowid);
      opt.values.forEach((v) => db.prepare('INSERT INTO product_option_values (option_id, value) VALUES (?, ?)').run(oid, v));
    });
    orig.variants.forEach((v, idx) =>
      db
        .prepare(
          `INSERT INTO product_variants (product_id, sku, price, compare_at_price, cost, stock_quantity, weight, option1, option2, option3)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(pid, `${v.sku}-COPY-${idx}`, v.price, v.compare_at_price, v.cost, v.stock_quantity, v.weight, v.option1, v.option2, v.option3)
    );
    return pid;
  })();
  recordAudit(req.staff, 'DUPLICATE_PRODUCT', 'product', newId, orig.title);
  res.json({ product: hydrateProducts([newId], true)[0] });
});

adminRouter.delete('/products/:id', (req: AuthedRequest, res) => {
  const pid = Number(req.params.id);
  if (!Number.isInteger(pid) || pid <= 0) {
    return res.status(400).json({ error: 'Invalid product ID.' });
  }
  const existing = db.prepare('SELECT id, title FROM products WHERE id = ?').get(pid) as { id: number; title: string } | undefined;
  if (!existing) {
    return res.status(404).json({ error: 'Product not found.' });
  }
  db.transaction(() => {
    db.prepare('DELETE FROM back_in_stock_requests WHERE product_id = ?').run(pid);
    db.prepare('DELETE FROM products WHERE id = ?').run(pid);
  })();
  recordAudit(req.staff, 'DELETE_PRODUCT', 'product', pid, existing.title);
  res.json({ ok: true, id: pid });
});

adminRouter.post('/products/bulk', (req: AuthedRequest, res) => {
  const { ids, action } = req.body as { ids: number[]; action: 'active' | 'draft' | 'archived' | 'delete' };
  if (!Array.isArray(ids) || !ids.length) return res.status(400).json({ error: 'No products selected.' });
  db.transaction(() => {
    if (action === 'delete') {
      const del = db.prepare('DELETE FROM products WHERE id = ?');
      ids.forEach((id) => del.run(id));
    } else {
      const upd = db.prepare("UPDATE products SET status = ?, updated_at = datetime('now') WHERE id = ?");
      ids.forEach((id) => upd.run(action, id));
    }
  })();
  recordAudit(req.staff, 'BULK_PRODUCTS', 'product', ids.join(','), action);
  res.json({ ok: true });
});

adminRouter.get('/products/export/csv', (_req, res) => {
  const products = hydrateProducts(undefined, true);
  const header = 'ID,Title,Slug,Vendor,Type,Status,Price (PKR),Stock,SKU\n';
  const rows = products
    .map((p) => {
      const v = p.variants[0];
      return [p.id, p.title, p.slug, p.vendor, p.product_type, p.status, v?.price || 0, v?.stock_quantity || 0, v?.sku || '']
        .map((c) => `"${String(c).replace(/"/g, '""')}"`)
        .join(',');
    })
    .join('\n');
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', 'attachment; filename="products-export.csv"');
  res.send(header + rows);
});

adminRouter.post('/products/import/csv', (req: AuthedRequest, res) => {
  const { csv } = req.body as { csv: string };
  if (!csv) return res.status(400).json({ error: 'CSV content is required.' });
  const lines = csv.trim().split(/\r?\n/).slice(1);
  let imported = 0;
  db.transaction(() => {
    for (const line of lines) {
      if (!line.trim()) continue;
      const cols = line.split(',').map((s) => s.replace(/^"|"$/g, '').trim());
      const title = cols[0];
      if (!title) continue;
      const slug = (cols[1] || title.toLowerCase().replace(/[^a-z0-9]+/g, '-')) + '-' + Math.floor(Math.random() * 900 + 100);
      const vendor = cols[2] || 'Outfits By KD';
      const type = cols[3] || 'Apparel';
      const price = Math.max(100, Number(cols[4] || 5000));
      const stock = Math.max(0, Number(cols[5] || 10));
      const pid = Number(
        db
          .prepare("INSERT INTO products (title, slug, vendor, product_type, status) VALUES (?, ?, ?, ?, 'active')")
          .run(title, slug, vendor, type).lastInsertRowid
      );
      db.prepare('INSERT INTO product_images (product_id, url, alt_text, position) VALUES (?, ?, ?, 0)').run(
        pid,
        'svg:mandarin-shirt',
        title
      );
      db.prepare('INSERT INTO product_variants (product_id, sku, price, stock_quantity) VALUES (?, ?, ?, ?)').run(
        pid,
        `IMP-${pid}`,
        price,
        stock
      );
      imported++;
    }
  })();
  recordAudit(req.staff, 'IMPORT_PRODUCTS_CSV', 'product', null, `${imported} rows`);
  res.json({ imported });
});

adminRouter.get('/inventory', (_req, res) => {
  const items = db
    .prepare(
      `SELECT v.*, p.title as product_title, p.slug as product_slug, p.status as product_status
       FROM product_variants v
       JOIN products p ON p.id = v.product_id
       ORDER BY v.stock_quantity ASC, p.title ASC`
    )
    .all();
  const history = db
    .prepare(
      `SELECT sh.*, p.title as product_title, v.sku
       FROM stock_history sh
       LEFT JOIN products p ON p.id = sh.product_id
       LEFT JOIN product_variants v ON v.id = sh.variant_id
       ORDER BY sh.created_at DESC LIMIT 30`
    )
    .all();
  res.json({ items, history });
});

adminRouter.patch('/inventory/:variantId', (req: AuthedRequest, res) => {
  const vid = Number(req.params.variantId);
  const { stock_quantity, reason } = req.body;
  const variant = db.prepare('SELECT * FROM product_variants WHERE id = ?').get(vid) as any;
  if (!variant) return res.status(404).json({ error: 'Variant not found.' });
  const nextQty = Math.max(0, Number(stock_quantity));
  const delta = nextQty - variant.stock_quantity;

  db.transaction(() => {
    db.prepare("UPDATE product_variants SET stock_quantity = ?, updated_at = datetime('now') WHERE id = ?").run(nextQty, vid);
    db.prepare('INSERT INTO stock_history (variant_id, product_id, delta, previous_qty, new_qty, reason) VALUES (?, ?, ?, ?, ?, ?)').run(
      vid,
      variant.product_id,
      delta,
      variant.stock_quantity,
      nextQty,
      reason || 'admin_adjustment'
    );
  })();
  recordAudit(req.staff, 'ADJUST_STOCK', 'variant', vid, `${variant.stock_quantity} -> ${nextQty}`);
  res.json({ ok: true });
});

// --- 6.5 Collections ---
adminRouter.get('/collections', (_req, res) => {
  const cols = db.prepare('SELECT * FROM collections ORDER BY sort_order ASC').all() as any[];
  const enriched = cols.map((c) => {
    const manualIds = db
      .prepare('SELECT product_id FROM collection_products WHERE collection_id = ? ORDER BY position ASC')
      .all(c.id)
      .map((r: any) => r.product_id);
    return {
      ...c,
      rules: safeJsonParse(c.rules, []),
      product_ids: manualIds,
    };
  });
  res.json({ collections: enriched });
});

adminRouter.post('/collections', (req: AuthedRequest, res) => {
  const c = req.body;
  if (!c.title || !c.slug) return res.status(400).json({ error: 'Title and slug required.' });
  const cid = Number(
    db
      .prepare(
        `INSERT INTO collections (title, slug, description, image, type, rules, seo_title, seo_description, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        c.title,
        c.slug,
        c.description || '',
        c.image || '/src/assets/images/collection_summer_edit_1796040732728.jpg',
        c.type || 'manual',
        JSON.stringify(c.rules || []),
        c.seo_title || c.title,
        c.seo_description || '',
        Number(c.sort_order || 0)
      ).lastInsertRowid
  );
  if (c.type !== 'automatic' && Array.isArray(c.product_ids)) {
    const ins = db.prepare('INSERT OR IGNORE INTO collection_products (collection_id, product_id, position) VALUES (?, ?, ?)');
    c.product_ids.forEach((pid: number, idx: number) => ins.run(cid, pid, idx));
  }
  recordAudit(req.staff, 'CREATE_COLLECTION', 'collection', cid, c.title);
  res.json({ id: cid });
});

adminRouter.put('/collections/:id', (req: AuthedRequest, res) => {
  const cid = Number(req.params.id);
  const c = req.body;
  db.prepare(
    `UPDATE collections SET title=?, slug=?, description=?, image=?, type=?, rules=?, seo_title=?, seo_description=?, sort_order=?, updated_at=datetime('now') WHERE id=?`
  ).run(
    c.title,
    c.slug,
    c.description || '',
    c.image || '',
    c.type || 'manual',
    JSON.stringify(c.rules || []),
    c.seo_title || c.title,
    c.seo_description || '',
    Number(c.sort_order || 0),
    cid
  );
  if (c.type !== 'automatic' && Array.isArray(c.product_ids)) {
    db.prepare('DELETE FROM collection_products WHERE collection_id = ?').run(cid);
    const ins = db.prepare('INSERT OR IGNORE INTO collection_products (collection_id, product_id, position) VALUES (?, ?, ?)');
    c.product_ids.forEach((pid: number, idx: number) => ins.run(cid, pid, idx));
  }
  recordAudit(req.staff, 'UPDATE_COLLECTION', 'collection', cid, c.title);
  res.json({ ok: true });
});

adminRouter.delete('/collections/:id', (req: AuthedRequest, res) => {
  db.prepare('DELETE FROM collections WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

// --- 6.6 Customers ---
adminRouter.get('/customers', (_req, res) => {
  const customers = db
    .prepare('SELECT id, email, name, phone, accepts_marketing, tags, total_spent, orders_count, store_credit, created_at FROM customers ORDER BY created_at DESC')
    .all()
    .map((c: any) => ({ ...c, tags: safeJsonParse(c.tags, []) }));
  res.json({ customers });
});

adminRouter.patch('/customers/:id', (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const { tags } = req.body;
  db.prepare("UPDATE customers SET tags = ?, updated_at = datetime('now') WHERE id = ?").run(JSON.stringify(tags || []), id);
  recordAudit(req.staff, 'UPDATE_CUSTOMER_TAGS', 'customer', id);
  res.json({ ok: true });
});

// --- 6.7 Discounts & Gift Cards ---
adminRouter.get('/discounts', (_req, res) => {
  res.json({ discounts: db.prepare('SELECT * FROM discounts ORDER BY created_at DESC').all() });
});

adminRouter.post('/discounts', (req: AuthedRequest, res) => {
  const d = req.body;
  const code = String(d.code || '').trim().toUpperCase();
  if (!code) return res.status(400).json({ error: 'Discount code is required.' });
  const id = Number(
    db
      .prepare(
        `INSERT INTO discounts (code, type, value, min_order, usage_limit, ends_at, applies_to, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        code,
        d.type || 'percentage',
        Number(d.value || 10),
        Number(d.min_order || 0),
        d.usage_limit ? Number(d.usage_limit) : null,
        d.ends_at || null,
        d.applies_to || 'all',
        d.is_active === 0 ? 0 : 1
      ).lastInsertRowid
  );
  recordAudit(req.staff, 'CREATE_DISCOUNT', 'discount', code);
  res.json({ id });
});

adminRouter.patch('/discounts/:id', (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const { is_active } = req.body;
  db.prepare("UPDATE discounts SET is_active = ?, updated_at = datetime('now') WHERE id = ?").run(is_active ? 1 : 0, id);
  res.json({ ok: true });
});

adminRouter.delete('/discounts/:id', (req, res) => {
  db.prepare('DELETE FROM discounts WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

adminRouter.get('/gift-cards', (_req, res) => {
  res.json({ giftCards: db.prepare('SELECT * FROM gift_cards ORDER BY created_at DESC').all() });
});

adminRouter.post('/gift-cards', (req: AuthedRequest, res) => {
  const { code, balance } = req.body;
  const cleanCode = String(code || `KD-${Math.random().toString(36).slice(2, 8).toUpperCase()}`).toUpperCase();
  const amt = Math.max(100, Number(balance || 5000));
  db.prepare('INSERT INTO gift_cards (code, balance, initial_balance, is_active) VALUES (?, ?, ?, 1)').run(cleanCode, amt, amt);
  recordAudit(req.staff, 'CREATE_GIFT_CARD', 'gift_card', cleanCode, `Rs. ${amt}`);
  res.json({ code: cleanCode });
});

// --- 6.8 Reviews & 6.2 Returns ---
adminRouter.get('/reviews', (_req, res) => {
  const reviews = db
    .prepare(
      `SELECT r.*, p.title as product_title
       FROM reviews r
       LEFT JOIN products p ON p.id = r.product_id
       ORDER BY r.created_at DESC`
    )
    .all()
    .map((r: any) => ({ ...r, photos: safeJsonParse(r.photos, []) }));
  res.json({ reviews });
});

adminRouter.patch('/reviews/:id', (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const { status, reply } = req.body;
  const existing = db.prepare('SELECT * FROM reviews WHERE id = ?').get(id) as any;
  if (!existing) return res.status(404).json({ error: 'Review not found.' });
  db.prepare("UPDATE reviews SET status = ?, reply = ?, updated_at = datetime('now') WHERE id = ?").run(
    status || existing.status,
    reply !== undefined ? reply : existing.reply,
    id
  );
  recordAudit(req.staff, 'MODERATE_REVIEW', 'review', id, status);
  res.json({ ok: true });
});

adminRouter.get('/returns', (_req, res) => {
  const rows = db
    .prepare('SELECT * FROM returns ORDER BY created_at DESC')
    .all()
    .map((r: any) => ({ ...r, items: safeJsonParse(r.items, []) }));
  res.json({ returns: rows });
});

adminRouter.patch('/returns/:id', (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const parsed = z
    .object({
      status: z.enum(['requested', 'approved', 'rejected', 'refunded']).optional(),
      refund_amount: z.number().min(0).optional(),
      admin_note: z.string().max(500).optional(),
      refund_to_credit: z.boolean().optional(),
    })
    .safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Invalid return update payload.' });

  const { status, refund_amount, admin_note, refund_to_credit } = parsed.data;
  const existing = db.prepare('SELECT * FROM returns WHERE id = ?').get(id) as any;
  if (!existing) return res.status(404).json({ error: 'Return request not found.' });

  const nextStatus = status || existing.status;
  const refundVal = Math.max(0, Math.round(refund_amount !== undefined ? refund_amount : existing.refund_amount));

  try {
    db.transaction(() => {
      db.prepare("UPDATE returns SET status = ?, refund_amount = ?, admin_note = ?, updated_at = datetime('now') WHERE id = ?").run(
        nextStatus,
        refundVal,
        admin_note ?? existing.admin_note,
        id
      );
      if (nextStatus === 'refunded' && existing.status !== 'refunded') {
        if (refund_to_credit) {
          const order = db.prepare('SELECT customer_id, email FROM orders WHERE id = ?').get(existing.order_id) as any;
          const targetCust = (order?.customer_id
            ? db.prepare('SELECT id, email FROM customers WHERE id = ?').get(order.customer_id)
            : db.prepare('SELECT id, email FROM customers WHERE lower(email) = lower(?)').get(existing.customer_email)) as any;

          if (!targetCust) {
            throw new Error('Customer does not have a registered Store Credit wallet. Issue a bank/JazzCash refund instead.');
          }
          db.prepare("UPDATE customers SET store_credit = store_credit + ?, updated_at = datetime('now') WHERE id = ?").run(
            refundVal,
            targetCust.id
          );
          db.prepare('INSERT INTO order_events (order_id, status, note) VALUES (?, ?, ?)').run(
            existing.order_id,
            'refunded',
            `Credited Rs. ${refundVal.toLocaleString()} to customer Store Credit wallet`
          );
        } else {
          db.prepare("UPDATE orders SET payment_status = 'refunded', updated_at = datetime('now') WHERE id = ?").run(existing.order_id);
          db.prepare('INSERT INTO order_events (order_id, status, note) VALUES (?, ?, ?)').run(
            existing.order_id,
            'refunded',
            `Return refunded (Rs. ${refundVal.toLocaleString()})`
          );
        }
      }
    })();
  } catch (err: any) {
    return res.status(400).json({ error: err.message || 'Unable to update return request.' });
  }

  if (nextStatus === 'refunded' || nextStatus === 'approved') {
    const msg =
      nextStatus === 'refunded' && refund_to_credit
        ? `Your return for ${existing.order_number} has been credited Rs. ${refundVal.toLocaleString()} to your Outfits By KD Store Credit wallet.`
        : `Your return for ${existing.order_number} status is now: ${nextStatus.toUpperCase()}.`;
    db.prepare('INSERT INTO email_logs (recipient, subject, template, body_preview) VALUES (?, ?, ?, ?)').run(
      existing.customer_email,
      `Return Update for ${existing.order_number}`,
      'return_update',
      msg
    );
  }

  recordAudit(req.staff, 'UPDATE_RETURN', 'return', id, `${nextStatus}${refund_to_credit ? ' (store_credit)' : ''}`);
  res.json({ ok: true });
});

// --- 6.9 Marketing & Abandoned Carts ---
adminRouter.get('/marketing', (_req, res) => {
  const abandonedCarts = db
    .prepare('SELECT * FROM abandoned_carts ORDER BY created_at DESC LIMIT 50')
    .all()
    .map((c: any) => ({ ...c, items: safeJsonParse(c.items, []) }));
  const subscribers = db.prepare('SELECT * FROM newsletter_subscribers ORDER BY subscribed_at DESC').all();
  const emailLogs = db.prepare('SELECT * FROM email_logs ORDER BY created_at DESC LIMIT 40').all();
  const backInStock = db
    .prepare(
      `SELECT b.*, p.title as product_title, v.sku, v.option1, v.option2
       FROM back_in_stock_requests b
       LEFT JOIN products p ON p.id = b.product_id
       LEFT JOIN product_variants v ON v.id = b.variant_id
       ORDER BY b.created_at DESC`
    )
    .all();
  const contactMessages = db.prepare('SELECT * FROM contact_messages ORDER BY created_at DESC LIMIT 40').all();
  res.json({ abandonedCarts, subscribers, emailLogs, backInStock, contactMessages });
});

adminRouter.post('/marketing/recover/:id', (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const cart = db.prepare('SELECT * FROM abandoned_carts WHERE id = ?').get(id) as any;
  if (!cart) return res.status(404).json({ error: 'Abandoned cart not found.' });
  db.prepare("UPDATE abandoned_carts SET reminders_sent = reminders_sent + 1, updated_at = datetime('now') WHERE id = ?").run(id);
  db.prepare('INSERT INTO email_logs (recipient, subject, template, body_preview) VALUES (?, ?, ?, ?)').run(
    cart.email || cart.phone || 'customer',
    'Complete your Outfits By KD order — your pieces are reserved',
    'abandoned_cart_recovery',
    `Recovery reminder sent for cart total Rs. ${cart.subtotal.toLocaleString()}. Use WELCOME10 at checkout.`
  );
  recordAudit(req.staff, 'SEND_CART_RECOVERY', 'abandoned_cart', id);
  res.json({ ok: true });
});

// --- 6.10 Content & Theme Editor ---
adminRouter.get('/content', (_req, res) => {
  const sections = db
    .prepare('SELECT * FROM homepage_sections ORDER BY position ASC')
    .all()
    .map((s: any) => ({ ...s, content: safeJsonParse(s.content, {}) }));
  const pages = db.prepare('SELECT * FROM pages ORDER BY id ASC').all();
  const posts = db.prepare('SELECT * FROM blog_posts ORDER BY published_at DESC').all();
  const menus = db.prepare('SELECT * FROM menus').all() as any[];
  const menuItems = db.prepare('SELECT * FROM menu_items ORDER BY position ASC').all();
  const rawSettings = db.prepare('SELECT announcement_messages, announcement_config, bg_image FROM site_settings WHERE id = 1').get() as any;
  res.json({
    sections,
    pages,
    posts,
    menus,
    menuItems,
    announcementMessages: safeJsonParse(rawSettings?.announcement_messages, []),
    announcementConfig: safeJsonParse(rawSettings?.announcement_config, {
      enabled: true,
      bg_color: '#18181B',
      text_color: '#FAF9F6',
    }),
    bgImage: rawSettings?.bg_image || '',
  });
});

adminRouter.patch('/announcement-bar', (req: AuthedRequest, res) => {
  const { messages, config } = req.body as {
    messages?: string[];
    config?: { enabled?: boolean; bg_color?: string; text_color?: string };
  };
  const cleanMessages = Array.isArray(messages)
    ? messages.map((m) => String(m || '').trim()).filter(Boolean)
    : undefined;
  const existing = db.prepare('SELECT announcement_messages, announcement_config FROM site_settings WHERE id = 1').get() as any;
  const nextMessages = cleanMessages ?? safeJsonParse(existing?.announcement_messages, []);
  const prevConfig = safeJsonParse(existing?.announcement_config, {
    enabled: true,
    bg_color: '#18181B',
    text_color: '#FAF9F6',
  });
  const nextConfig = {
    enabled: config?.enabled !== undefined ? Boolean(config.enabled) : prevConfig.enabled,
    bg_color: String(config?.bg_color || prevConfig.bg_color || '#18181B'),
    text_color: String(config?.text_color || prevConfig.text_color || '#FAF9F6'),
  };
  db.prepare("UPDATE site_settings SET announcement_messages = ?, announcement_config = ?, updated_at = datetime('now') WHERE id = 1").run(
    JSON.stringify(nextMessages),
    JSON.stringify(nextConfig)
  );
  recordAudit(req.staff, 'UPDATE_ANNOUNCEMENT_BAR', 'site_settings', 1);
  res.json({ ok: true, announcementMessages: nextMessages, announcementConfig: nextConfig });
});

adminRouter.put('/homepage-sections', (req: AuthedRequest, res) => {
  const { sections } = req.body as { sections: any[] };
  if (!Array.isArray(sections)) return res.status(400).json({ error: 'Invalid sections array.' });
  const stmt = db.prepare(
    "UPDATE homepage_sections SET title = ?, subtitle = ?, content = ?, position = ?, is_visible = ?, updated_at = datetime('now') WHERE id = ?"
  );
  db.transaction(() => {
    sections.forEach((s, idx) => {
      stmt.run(s.title, s.subtitle || '', JSON.stringify(s.content || {}), idx + 1, s.is_visible ? 1 : 0, s.id);
    });
  })();
  recordAudit(req.staff, 'UPDATE_THEME_SECTIONS', 'homepage_sections', null);
  res.json({ ok: true });
});

adminRouter.put('/pages/:id', (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const { title, content } = req.body;
  db.prepare("UPDATE pages SET title = ?, content = ?, updated_at = datetime('now') WHERE id = ?").run(title, content, id);
  recordAudit(req.staff, 'UPDATE_PAGE', 'page', id, title);
  res.json({ ok: true });
});

adminRouter.post('/blog', (req: AuthedRequest, res) => {
  const b = req.body;
  const slug = b.slug || String(b.title).toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const id = Number(
    db
      .prepare('INSERT INTO blog_posts (title, slug, excerpt, content, cover_image, author) VALUES (?, ?, ?, ?, ?, ?)')
      .run(
        b.title,
        slug,
        b.excerpt || '',
        b.content || '',
        b.cover_image || '/src/assets/images/collection_summer_edit_1796040732728.jpg',
        b.author || req.staff?.name || 'Outfits By KD Editorial'
      ).lastInsertRowid
  );
  recordAudit(req.staff, 'CREATE_BLOG_POST', 'blog_post', id, b.title);
  res.json({ id });
});

adminRouter.delete('/blog/:id', (req: AuthedRequest, res) => {
  db.prepare('DELETE FROM blog_posts WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});

adminRouter.put('/menus/:id/items', (req: AuthedRequest, res) => {
  const menuId = Number(req.params.id);
  const { items } = req.body as { items: Array<{ label: string; url: string; is_visible?: number | boolean }> };
  if (!Array.isArray(items)) return res.status(400).json({ error: 'Invalid menu items.' });
  db.transaction(() => {
    db.prepare('DELETE FROM menu_items WHERE menu_id = ? AND parent_id IS NULL').run(menuId);
    const ins = db.prepare('INSERT INTO menu_items (menu_id, parent_id, label, url, position, is_visible) VALUES (?, NULL, ?, ?, ?, ?)');
    items.forEach((it, idx) => {
      const visible = it.is_visible === 0 || it.is_visible === false ? 0 : 1;
      ins.run(menuId, String(it.label || '').trim() || 'Link', String(it.url || '/').trim() || '/', idx + 1, visible);
    });
  })();
  recordAudit(req.staff, 'UPDATE_MENU', 'menu', menuId);
  res.json({ ok: true });
});

// --- 6.12 Settings, Shipping Zones, Staff Roles & Audit Logs ---
adminRouter.get('/settings', (_req, res) => {
  const raw = db.prepare('SELECT * FROM site_settings WHERE id = 1').get() as any;
  const shippingZones = db.prepare('SELECT * FROM shipping_zones ORDER BY city ASC').all();
  const staff = db.prepare('SELECT id, name, email, role, permissions, is_active, created_at FROM staff_users').all();
  const auditLogs = db.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 40').all();
  res.json({
    settings: {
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
    },
    shippingZones,
    staff,
    auditLogs,
  });
});

function isSafeImagePath(val: unknown): string {
  const s = String(val || '').trim();
  if (!s) return '';
  if (s.startsWith('/uploads/') || s.startsWith('/src/assets/')) return s;
  try {
    const u = new URL(s);
    if (u.protocol === 'https:' || u.protocol === 'http:') return s;
  } catch {
    // invalid url
  }
  return '';
}

adminRouter.post('/upload', (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      dataUrl: z.string().min(20),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Valid image data is required.' });
  }

  const match = parsed.data.dataUrl.match(/^data:image\/(jpeg|jpg|png|webp|gif);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    return res.status(400).json({ error: 'Only JPEG, PNG, WebP, or GIF images are allowed.' });
  }

  const extMap: Record<string, string> = {
    jpeg: '.jpg',
    jpg: '.jpg',
    png: '.png',
    webp: '.webp',
    gif: '.gif',
  };
  const ext = extMap[match[1]];
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0 || buffer.length > 5 * 1024 * 1024) {
    return res.status(400).json({ error: 'Image must be smaller than 5 MB.' });
  }

  const uploadsDir = path.resolve(process.cwd(), 'data', 'uploads');
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }

  const filename = `theme_${Date.now()}_${crypto.randomBytes(8).toString('hex')}${ext}`;
  const targetPath = path.resolve(uploadsDir, filename);
  if (!targetPath.startsWith(uploadsDir + path.sep)) {
    return res.status(400).json({ error: 'Invalid upload path.' });
  }

  fs.writeFileSync(targetPath, buffer);
  const url = `/uploads/${filename}`;
  recordAudit(req.staff, 'UPLOAD_IMAGE', 'media', filename);
  res.json({ url });
});

adminRouter.patch('/theme-background', (req: AuthedRequest, res) => {
  const raw = String(req.body?.bg_image || '').trim();
  const safeUrl = raw === '' ? '' : isSafeImagePath(raw);
  if (raw !== '' && !safeUrl) {
    return res.status(400).json({ error: 'Invalid background image URL.' });
  }
  db.prepare("UPDATE site_settings SET bg_image = ?, updated_at = datetime('now') WHERE id = 1").run(safeUrl);
  recordAudit(req.staff, 'UPDATE_THEME_BACKGROUND', 'site_settings', 1, safeUrl || 'default');
  res.json({ ok: true, bg_image: safeUrl });
});

adminRouter.put('/settings', (req: AuthedRequest, res) => {
  const s = req.body;
  const safeBgImage = s.bg_image !== undefined ? isSafeImagePath(s.bg_image) : undefined;
  const currentRow = db.prepare('SELECT return_days FROM site_settings WHERE id = 1').get() as { return_days?: number } | undefined;
  const prevReturnDays = Math.max(1, Number(currentRow?.return_days || 7));
  const nextReturnDays = Math.max(1, Math.min(90, Math.round(Number(s.return_days ?? prevReturnDays))));

  const rawMsgs: string[] = Array.isArray(s.announcement_messages) ? s.announcement_messages : [];
  const syncedMsgs =
    nextReturnDays !== prevReturnDays
      ? rawMsgs.map((m) =>
          String(m).replace(new RegExp(`\\b${prevReturnDays}([\\s-]*)days?\\b`, 'gi'), `${nextReturnDays}$1day`)
        )
      : rawMsgs;

  db.transaction(() => {
    db.prepare(
      `UPDATE site_settings SET
        store_name=?, logo_text=?, primary_color=?, secondary_color=?, bg_color=?,
        bg_image=COALESCE(?, bg_image),
        announcement_messages=?, contact_email=?, contact_phone=?, whatsapp_number=?, address=?,
        tax_percent=?, free_shipping_threshold=?, low_stock_threshold=?, return_days=?,
        popup_enabled=?, popup_title=?, popup_subtitle=?, popup_discount_code=?,
        ga4_id=?, meta_pixel_id=?, payment_methods=?, updated_at=datetime('now')
       WHERE id = 1`
    ).run(
      s.store_name,
      s.logo_text,
      s.primary_color,
      s.secondary_color,
      s.bg_color,
      safeBgImage ?? null,
      JSON.stringify(syncedMsgs),
      s.contact_email,
      s.contact_phone,
      s.whatsapp_number,
      s.address,
      Number(s.tax_percent || 0),
      Number(s.free_shipping_threshold || 5000),
      Number(s.low_stock_threshold || 5),
      nextReturnDays,
      s.popup_enabled ? 1 : 0,
      s.popup_title || '',
      s.popup_subtitle || '',
      s.popup_discount_code || '',
      s.ga4_id || '',
      s.meta_pixel_id || '',
      JSON.stringify(s.payment_methods || {})
    );

    if (nextReturnDays !== prevReturnDays) {
      const policyRegex = new RegExp(`\\b${prevReturnDays}([\\s-]*)days?\\b`, 'gi');
      const policySlugs = ['faq', 'return-policy', 'shipping-policy', 'terms'];
      for (const slug of policySlugs) {
        const page = db.prepare('SELECT id, content FROM pages WHERE slug = ?').get(slug) as
          | { id: number; content: string }
          | undefined;
        if (page) {
          const updated = page.content.replace(policyRegex, `${nextReturnDays}$1days`);
          db.prepare("UPDATE pages SET content = ?, updated_at = datetime('now') WHERE id = ?").run(updated, page.id);
        }
      }
    }
  })();

  recordAudit(req.staff, 'UPDATE_SETTINGS', 'site_settings', 1);
  res.json({ ok: true, return_days: nextReturnDays });
});

adminRouter.post('/shipping-zones', (req: AuthedRequest, res) => {
  const z = req.body;
  const id = Number(
    db
      .prepare(
        'INSERT INTO shipping_zones (name, city, province, base_rate, rate_per_kg, free_shipping_above, estimated_days, is_active) VALUES (?, ?, ?, ?, ?, ?, ?, 1)'
      )
      .run(z.name || z.city, z.city, z.province || 'Punjab', Number(z.base_rate || 250), Number(z.rate_per_kg || 50), Number(z.free_shipping_above || 5000), z.estimated_days || '2-3 business days')
      .lastInsertRowid
  );
  recordAudit(req.staff, 'CREATE_SHIPPING_ZONE', 'shipping_zone', id, z.city);
  res.json({ id });
});

adminRouter.put('/shipping-zones/:id', (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const z = req.body;
  db.prepare(
    "UPDATE shipping_zones SET base_rate=?, rate_per_kg=?, free_shipping_above=?, estimated_days=?, is_active=?, updated_at=datetime('now') WHERE id=?"
  ).run(Number(z.base_rate), Number(z.rate_per_kg || 0), Number(z.free_shipping_above), z.estimated_days, z.is_active ? 1 : 0, id);
  recordAudit(req.staff, 'UPDATE_SHIPPING_ZONE', 'shipping_zone', id);
  res.json({ ok: true });
});

adminRouter.post('/staff', requireStaff(['owner']), (req: AuthedRequest, res) => {
  const parsed = z
    .object({
      name: z.string().min(2),
      email: z.string().email(),
      password: z.string().min(8),
      role: z.enum(['owner', 'manager', 'staff']),
    })
    .safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Provide valid name, email, role, and 8+ char password.' });

  const id = Number(
    db
      .prepare('INSERT INTO staff_users (name, email, password_hash, role, permissions, is_active) VALUES (?, ?, ?, ?, ?, 1)')
      .run(parsed.data.name, parsed.data.email.toLowerCase(), hashPassword(parsed.data.password), parsed.data.role, JSON.stringify([]))
      .lastInsertRowid
  );
  recordAudit(req.staff, 'CREATE_STAFF', 'staff_user', id, `${parsed.data.email} (${parsed.data.role})`);
  res.json({ id });
});

adminRouter.post('/launch-cleanup', requireStaff(['owner']), (req: AuthedRequest, res) => {
  const deletedOrders = db.transaction(() => {
    const info = db
      .prepare(
        "DELETE FROM orders WHERE order_number IN ('#1001', '#1002') AND email IN ('ayesha.khan@example.pk', 'bilal.siddiqui@example.pk')"
      )
      .run();
    return info.changes;
  })();

  recordAudit(req.staff, 'LAUNCH_CLEANUP', 'orders', null, `Removed ${deletedOrders} sample demo order(s)`);
  res.json({ ok: true, deletedOrders });
});
