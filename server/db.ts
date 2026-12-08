import initSqlJs, { type BindParams, type Database as SqlJsDatabase, type SqlValue } from 'sql.js';
import path from 'path';
import fs from 'fs';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'store.db');

function normalizeValue(val: unknown): SqlValue {
  if (val === undefined || val === null) return null;
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (typeof val === 'bigint') return Number(val);
  if (Buffer.isBuffer(val)) return new Uint8Array(val);
  return val as SqlValue;
}

function normalizeParams(args: unknown[]): BindParams | null {
  if (args.length === 0) return null;
  if (args.length === 1 && Array.isArray(args[0])) {
    return args[0].map(normalizeValue);
  }
  if (
    args.length === 1 &&
    args[0] !== null &&
    typeof args[0] === 'object' &&
    !(args[0] instanceof Uint8Array) &&
    !Buffer.isBuffer(args[0])
  ) {
    const obj: Record<string, SqlValue> = {};
    for (const [k, v] of Object.entries(args[0] as Record<string, unknown>)) {
      obj[k] = normalizeValue(v);
    }
    return obj;
  }
  return args.map(normalizeValue);
}

class SqliteCompatDb {
  private rawDb: SqlJsDatabase;
  private txDepth = 0;
  private dirty = false;

  constructor(rawDb: SqlJsDatabase) {
    this.rawDb = rawDb;
  }

  private persist() {
    const data = this.rawDb.export();
    const tmpPath = `${dbPath}.tmp`;
    fs.writeFileSync(tmpPath, Buffer.from(data));
    fs.renameSync(tmpPath, dbPath);
    this.dirty = false;
  }

  private markDirtyAndMaybePersist() {
    this.dirty = true;
    if (this.txDepth === 0) {
      this.persist();
    }
  }

  pragma(statement: string) {
    const normalized = statement.trim().toLowerCase();
    if (normalized.startsWith('journal_mode')) {
      return [];
    }
    this.rawDb.exec(`PRAGMA ${statement}`);
    return [];
  }

  exec(sql: string) {
    this.rawDb.exec(sql);
    this.markDirtyAndMaybePersist();
    return this;
  }

  prepare(sql: string) {
    const self = this;
    return {
      get(...args: unknown[]): any {
        const stmt = self.rawDb.prepare(sql);
        try {
          const bound = normalizeParams(args);
          if (bound) stmt.bind(bound);
          if (!stmt.step()) return undefined;
          return stmt.getAsObject();
        } finally {
          stmt.free();
        }
      },
      all(...args: unknown[]): any[] {
        const stmt = self.rawDb.prepare(sql);
        try {
          const bound = normalizeParams(args);
          if (bound) stmt.bind(bound);
          const rows: any[] = [];
          while (stmt.step()) {
            rows.push(stmt.getAsObject());
          }
          return rows;
        } finally {
          stmt.free();
        }
      },
      run(...args: unknown[]): { changes: number; lastInsertRowid: number } {
        const stmt = self.rawDb.prepare(sql);
        try {
          const bound = normalizeParams(args);
          if (bound) stmt.bind(bound);
          stmt.step();
        } finally {
          stmt.free();
        }
        const changes = self.rawDb.getRowsModified();
        const res = self.rawDb.exec('SELECT last_insert_rowid()');
        const lastInsertRowid = res.length > 0 && res[0].values.length > 0 ? Number(res[0].values[0][0]) : 0;
        self.markDirtyAndMaybePersist();
        return { changes, lastInsertRowid };
      },
    };
  }

  transaction<T extends (...args: any[]) => any>(fn: T): T {
    const self = this;
    return ((...args: any[]) => {
      const isOuter = self.txDepth === 0;
      const savepoint = `sp_${self.txDepth}`;
      self.rawDb.exec(isOuter ? 'BEGIN' : `SAVEPOINT ${savepoint}`);
      self.txDepth++;
      try {
        const result = fn(...args);
        self.txDepth--;
        self.rawDb.exec(isOuter ? 'COMMIT' : `RELEASE SAVEPOINT ${savepoint}`);
        if (isOuter && self.dirty) {
          self.persist();
        }
        return result;
      } catch (err) {
        self.txDepth--;
        try {
          self.rawDb.exec(isOuter ? 'ROLLBACK' : `ROLLBACK TO SAVEPOINT ${savepoint}`);
          if (!isOuter) {
            self.rawDb.exec(`RELEASE SAVEPOINT ${savepoint}`);
          }
        } catch {
          // ignore rollback cleanup errors
        }
        if (isOuter) {
          self.dirty = false;
        }
        throw err;
      }
    }) as T;
  }
}

export let db!: SqliteCompatDb;

export async function initDatabase() {
  if (db) return db;
  const wasmPath = path.resolve(process.cwd(), 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm');
  let wasmBinary: ArrayBuffer | undefined;
  if (fs.existsSync(wasmPath)) {
    const buf = fs.readFileSync(wasmPath);
    wasmBinary = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
  }
  const SQL = await initSqlJs({
    wasmBinary,
    locateFile: (file: string) => path.resolve(process.cwd(), 'node_modules', 'sql.js', 'dist', file),
  });

  const existingBuffer = fs.existsSync(dbPath) ? fs.readFileSync(dbPath) : undefined;
  const rawDb = existingBuffer && existingBuffer.length > 0 ? new SQL.Database(existingBuffer) : new SQL.Database();
  db = new SqliteCompatDb(rawDb);
  db.pragma('foreign_keys = ON');
  return db;
}

export function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      vendor TEXT NOT NULL DEFAULT 'Outfits By KD',
      product_type TEXT NOT NULL DEFAULT 'Apparel',
      tags TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('draft','active','archived')),
      seo_title TEXT,
      seo_description TEXT,
      is_featured INTEGER NOT NULL DEFAULT 0,
      is_new INTEGER NOT NULL DEFAULT 0,
      sale_ends_at TEXT,
      fit_note TEXT NOT NULL DEFAULT '',
      care_instructions TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_products_slug ON products(slug);
    CREATE INDEX IF NOT EXISTS idx_products_status ON products(status);
    CREATE INDEX IF NOT EXISTS idx_products_created ON products(created_at);

    CREATE TABLE IF NOT EXISTS product_images (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      url TEXT NOT NULL,
      alt_text TEXT NOT NULL DEFAULT '',
      position INTEGER NOT NULL DEFAULT 0,
      variant_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS product_options (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      position INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS product_option_values (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      option_id INTEGER NOT NULL REFERENCES product_options(id) ON DELETE CASCADE,
      value TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS product_variants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      sku TEXT NOT NULL,
      barcode TEXT,
      price INTEGER NOT NULL,
      compare_at_price INTEGER,
      cost INTEGER,
      stock_quantity INTEGER NOT NULL DEFAULT 0,
      weight REAL NOT NULL DEFAULT 0.5,
      option1 TEXT,
      option2 TEXT,
      option3 TEXT,
      image_id INTEGER,
      allow_backorder INTEGER NOT NULL DEFAULT 0,
      track_inventory INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_variants_product ON product_variants(product_id);
    CREATE INDEX IF NOT EXISTS idx_variants_sku ON product_variants(sku);

    CREATE TABLE IF NOT EXISTS collections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      image TEXT NOT NULL DEFAULT '',
      type TEXT NOT NULL DEFAULT 'manual' CHECK(type IN ('manual','automatic')),
      rules TEXT NOT NULL DEFAULT '[]',
      seo_title TEXT,
      seo_description TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_collections_slug ON collections(slug);

    CREATE TABLE IF NOT EXISTS collection_products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      collection_id INTEGER NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      position INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(collection_id, product_id)
    );

    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      accepts_marketing INTEGER NOT NULL DEFAULT 0,
      tags TEXT NOT NULL DEFAULT '[]',
      total_spent INTEGER NOT NULL DEFAULT 0,
      orders_count INTEGER NOT NULL DEFAULT 0,
      store_credit INTEGER NOT NULL DEFAULT 0,
      reset_token TEXT,
      reset_expires_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS addresses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      address_line TEXT NOT NULL,
      city TEXT NOT NULL,
      province TEXT NOT NULL,
      postal_code TEXT NOT NULL DEFAULT '',
      is_default INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS carts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id TEXT,
      customer_id INTEGER REFERENCES customers(id) ON DELETE CASCADE,
      items TEXT NOT NULL DEFAULT '[]',
      discount_code TEXT,
      note TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_number TEXT NOT NULL UNIQUE,
      customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
      email TEXT NOT NULL,
      phone TEXT NOT NULL,
      shipping_address TEXT NOT NULL,
      billing_address TEXT,
      subtotal INTEGER NOT NULL,
      discount_total INTEGER NOT NULL DEFAULT 0,
      shipping_total INTEGER NOT NULL DEFAULT 0,
      tax_total INTEGER NOT NULL DEFAULT 0,
      credit_used INTEGER NOT NULL DEFAULT 0,
      total INTEGER NOT NULL,
      payment_method TEXT NOT NULL DEFAULT 'cod',
      payment_status TEXT NOT NULL DEFAULT 'pending',
      fulfillment_status TEXT NOT NULL DEFAULT 'unfulfilled',
      order_status TEXT NOT NULL DEFAULT 'placed',
      notes TEXT,
      tracking_number TEXT,
      courier TEXT,
      discount_code TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_orders_number ON orders(order_number);
    CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(order_status);
    CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at);

    CREATE TABLE IF NOT EXISTS order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      product_id INTEGER NOT NULL,
      variant_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      variant_title TEXT NOT NULL DEFAULT '',
      sku TEXT DEFAULT '',
      price INTEGER NOT NULL,
      quantity INTEGER NOT NULL,
      image TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS order_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      status TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS discounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      type TEXT NOT NULL CHECK(type IN ('percentage','fixed','bogo','free_shipping')),
      value INTEGER NOT NULL DEFAULT 0,
      min_order INTEGER NOT NULL DEFAULT 0,
      usage_limit INTEGER,
      used_count INTEGER NOT NULL DEFAULT 0,
      per_customer_limit INTEGER NOT NULL DEFAULT 1,
      starts_at TEXT,
      ends_at TEXT,
      applies_to TEXT NOT NULL DEFAULT 'all',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS shipping_zones (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      city TEXT NOT NULL,
      province TEXT NOT NULL,
      base_rate INTEGER NOT NULL DEFAULT 250,
      rate_per_kg INTEGER NOT NULL DEFAULT 0,
      free_shipping_above INTEGER NOT NULL DEFAULT 5000,
      estimated_days TEXT NOT NULL DEFAULT '2-4 business days',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
      author_name TEXT NOT NULL,
      rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
      title TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL,
      photos TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
      reply TEXT,
      verified_purchase INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS wishlists (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
      product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(customer_id, product_id)
    );

    CREATE TABLE IF NOT EXISTS back_in_stock_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      variant_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      contact TEXT NOT NULL,
      notified INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS returns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      order_number TEXT NOT NULL,
      customer_email TEXT NOT NULL,
      items TEXT NOT NULL DEFAULT '[]',
      reason TEXT NOT NULL,
      photo TEXT,
      status TEXT NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','approved','rejected','refunded')),
      refund_amount INTEGER NOT NULL DEFAULT 0,
      admin_note TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS gift_cards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      balance INTEGER NOT NULL,
      initial_balance INTEGER NOT NULL,
      expires_at TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS blog_posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      excerpt TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL,
      cover_image TEXT NOT NULL DEFAULT '',
      author TEXT NOT NULL DEFAULT 'Outfits By KD Editorial',
      published_at TEXT NOT NULL DEFAULT (datetime('now')),
      seo_title TEXT,
      seo_description TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS pages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS menus (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      handle TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS menu_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      menu_id INTEGER NOT NULL REFERENCES menus(id) ON DELETE CASCADE,
      parent_id INTEGER REFERENCES menu_items(id) ON DELETE CASCADE,
      label TEXT NOT NULL,
      url TEXT NOT NULL,
      position INTEGER NOT NULL DEFAULT 0,
      featured_image TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS site_settings (
      id INTEGER PRIMARY KEY CHECK(id = 1),
      store_name TEXT NOT NULL DEFAULT 'Outfits By KD',
      logo_text TEXT NOT NULL DEFAULT 'OUTFITS BY KD',
      primary_color TEXT NOT NULL DEFAULT '#14452F',
      secondary_color TEXT NOT NULL DEFAULT '#18181B',
      bg_color TEXT NOT NULL DEFAULT '#FAF9F6',
      bg_image TEXT NOT NULL DEFAULT '',
      announcement_messages TEXT NOT NULL DEFAULT '[]',
      contact_email TEXT NOT NULL DEFAULT 'mansoorbalti112@gmail.com',
      contact_phone TEXT NOT NULL DEFAULT '+923709317114',
      whatsapp_number TEXT NOT NULL DEFAULT '923709317114',
      address TEXT NOT NULL DEFAULT 'Malikpur, Main Chakri Road Rawalpindi, Pakistan',
      social_links TEXT NOT NULL DEFAULT '{}',
      currency TEXT NOT NULL DEFAULT 'PKR',
      tax_percent REAL NOT NULL DEFAULT 0,
      free_shipping_threshold INTEGER NOT NULL DEFAULT 5000,
      low_stock_threshold INTEGER NOT NULL DEFAULT 5,
      return_days INTEGER NOT NULL DEFAULT 7,
      popup_enabled INTEGER NOT NULL DEFAULT 1,
      popup_title TEXT NOT NULL DEFAULT 'Unlock 10% Off Your First Order',
      popup_subtitle TEXT NOT NULL DEFAULT 'Join our Lahore studio dispatch for seasonal edits and early collection previews.',
      popup_discount_code TEXT NOT NULL DEFAULT 'WELCOME10',
      ga4_id TEXT NOT NULL DEFAULT '',
      meta_pixel_id TEXT NOT NULL DEFAULT '',
      payment_methods TEXT NOT NULL DEFAULT '{"cod":true,"jazzcash":true,"easypaisa":true,"bank_transfer":true,"card":false}',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS homepage_sections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      subtitle TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL DEFAULT '{}',
      position INTEGER NOT NULL DEFAULT 0,
      is_visible INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS staff_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'staff' CHECK(role IN ('owner','manager','staff')),
      permissions TEXT NOT NULL DEFAULT '[]',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS abandoned_carts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      cart_id TEXT,
      email TEXT,
      phone TEXT,
      items TEXT NOT NULL DEFAULT '[]',
      subtotal INTEGER NOT NULL DEFAULT 0,
      recovered INTEGER NOT NULL DEFAULT 0,
      reminders_sent INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS newsletter_subscribers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      subscribed_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      staff_id INTEGER,
      staff_email TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      details TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS stock_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      variant_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      delta INTEGER NOT NULL,
      previous_qty INTEGER NOT NULL,
      new_qty INTEGER NOT NULL,
      reason TEXT NOT NULL DEFAULT 'manual',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS redirects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      from_path TEXT NOT NULL UNIQUE,
      to_path TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS email_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recipient TEXT NOT NULL,
      subject TEXT NOT NULL,
      template TEXT NOT NULL,
      body_preview TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS contact_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT DEFAULT '',
      message TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS schema_migrations (
      key TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const siteCols = db.prepare('PRAGMA table_info(site_settings)').all() as Array<{ name: string }>;
  if (!siteCols.some((c) => c.name === 'bg_image')) {
    db.exec("ALTER TABLE site_settings ADD COLUMN bg_image TEXT NOT NULL DEFAULT ''");
  }
  if (!siteCols.some((c) => c.name === 'announcement_config')) {
    db.exec(`ALTER TABLE site_settings ADD COLUMN announcement_config TEXT NOT NULL DEFAULT '{"enabled":true,"bg_color":"#18181B","text_color":"#FAF9F6"}'`);
  }
  if (!siteCols.some((c) => c.name === 'return_days')) {
    db.exec('ALTER TABLE site_settings ADD COLUMN return_days INTEGER NOT NULL DEFAULT 7');
  }

  const productCols = db.prepare('PRAGMA table_info(products)').all() as Array<{ name: string }>;
  if (!productCols.some((c) => c.name === 'fit_note')) {
    db.exec("ALTER TABLE products ADD COLUMN fit_note TEXT NOT NULL DEFAULT ''");
  }
  if (!productCols.some((c) => c.name === 'care_instructions')) {
    db.exec("ALTER TABLE products ADD COLUMN care_instructions TEXT NOT NULL DEFAULT ''");
  }
  if (!productCols.some((c) => c.name === 'image_fit')) {
    db.exec("ALTER TABLE products ADD COLUMN image_fit TEXT NOT NULL DEFAULT 'cover'");
  }

  const imgCols = db.prepare('PRAGMA table_info(product_images)').all() as Array<{ name: string }>;
  if (!imgCols.some((c) => c.name === 'focal_x')) {
    db.exec('ALTER TABLE product_images ADD COLUMN focal_x INTEGER NOT NULL DEFAULT 50');
  }
  if (!imgCols.some((c) => c.name === 'focal_y')) {
    db.exec('ALTER TABLE product_images ADD COLUMN focal_y INTEGER NOT NULL DEFAULT 0');
  }

  const menuItemCols = db.prepare('PRAGMA table_info(menu_items)').all() as Array<{ name: string }>;
  if (!menuItemCols.some((c) => c.name === 'is_visible')) {
    db.exec('ALTER TABLE menu_items ADD COLUMN is_visible INTEGER NOT NULL DEFAULT 1');
  }

  const customerCols = db.prepare('PRAGMA table_info(customers)').all() as Array<{ name: string }>;
  if (!customerCols.some((c) => c.name === 'store_credit')) {
    db.exec('ALTER TABLE customers ADD COLUMN store_credit INTEGER NOT NULL DEFAULT 0');
  }

  const orderCols = db.prepare('PRAGMA table_info(orders)').all() as Array<{ name: string }>;
  if (!orderCols.some((c) => c.name === 'credit_used')) {
    db.exec('ALTER TABLE orders ADD COLUMN credit_used INTEGER NOT NULL DEFAULT 0');
  }
}
