import { db } from './db.ts';

function migrateLegacyBrand() {
  const settings = db.prepare('SELECT store_name, logo_text, contact_email, social_links FROM site_settings WHERE id = 1').get() as any;
  if (!settings) return;

  if (settings.store_name === 'Zayr Atelier' || settings.logo_text === 'ZAYR ATELIER') {
    db.transaction(() => {
      db.prepare(`
        UPDATE site_settings
        SET store_name = 'Outfits By KD',
            logo_text = 'OUTFITS BY KD',
            contact_email = CASE WHEN contact_email = 'concierge@zayratelier.pk' THEN 'concierge@outfitsbykd.pk' ELSE contact_email END,
            social_links = REPLACE(social_links, 'zayratelier', 'outfitsbykd'),
            updated_at = datetime('now')
        WHERE id = 1
      `).run();

      db.prepare(`UPDATE products SET vendor = 'Outfits By KD' WHERE vendor = 'Zayr Atelier'`).run();
      db.prepare(`UPDATE products SET vendor = 'KD Heritage' WHERE vendor = 'Zayr Heritage'`).run();
      db.prepare(`UPDATE products SET vendor = 'KD Footwear' WHERE vendor = 'Zayr Footwear'`).run();
      db.prepare(`UPDATE products SET vendor = 'KD Objects' WHERE vendor = 'Zayr Objects'`).run();
      db.prepare(`UPDATE products SET seo_title = REPLACE(seo_title, 'Zayr Atelier', 'Outfits By KD') WHERE seo_title LIKE '%Zayr Atelier%'`).run();

      db.prepare(`
        UPDATE collections
        SET seo_title = REPLACE(seo_title, 'Zayr Atelier', 'Outfits By KD'),
            seo_description = REPLACE(seo_description, 'Zayr Atelier', 'Outfits By KD')
        WHERE seo_title LIKE '%Zayr Atelier%' OR seo_description LIKE '%Zayr Atelier%'
      `).run();

      db.prepare(`
        UPDATE blog_posts
        SET content = REPLACE(content, 'Zayr Atelier', 'Outfits By KD'),
            author = CASE WHEN author = 'Zayr Editorial' THEN 'Outfits By KD Editorial' ELSE author END,
            seo_title = REPLACE(seo_title, 'Zayr Atelier', 'Outfits By KD')
        WHERE content LIKE '%Zayr Atelier%' OR author = 'Zayr Editorial' OR seo_title LIKE '%Zayr Atelier%'
      `).run();

      db.prepare(`
        UPDATE pages
        SET title = REPLACE(title, 'Zayr Atelier', 'Outfits By KD'),
            content = REPLACE(content, 'Zayr Atelier', 'Outfits By KD')
        WHERE title LIKE '%Zayr Atelier%' OR content LIKE '%Zayr Atelier%'
      `).run();
    })();
  }
}

function resetAdminOwnerOnce() {
  const done = db.prepare("SELECT 1 FROM schema_migrations WHERE key = 'admin_owner_reset_v1'").get();
  if (done) return;
  db.transaction(() => {
    db.prepare("DELETE FROM staff_users WHERE role = 'owner'").run();
    db.prepare("INSERT INTO schema_migrations (key) VALUES ('admin_owner_reset_v1')").run();
  })();
}

function ensureEnhancementSeeds() {
  db.prepare(
    `INSERT OR IGNORE INTO discounts (code, type, value, min_order, usage_limit, used_count, per_customer_limit, starts_at, ends_at, applies_to, is_active)
     VALUES ('LOOK10', 'percentage', 10, 8000, NULL, 0, 5, NULL, NULL, 'all', 1)`
  ).run();

  const fitCareMap: Record<string, { fit: string; care: string }> = {
    'gulberg-ivory-egyptian-cotton-kurta': {
      fit: 'Tailored relaxed silhouette. True to chest chart; model is 6\'0" wearing Medium.',
      care: 'Machine wash cold gentle cycle with mild detergent. Line dry in shade; warm steam iron.',
    },
    'margalla-forest-linen-overshirt': {
      fit: 'Structured boxy layer cut to sit cleanly over tees or kurtas. Take your true size.',
      care: 'Hand wash or gentle cold wash. Avoid tumble drying to preserve natural flax texture.',
    },
    'swat-handwoven-pashmina-shawl': {
      fit: 'Generous 2.5m × 1.1m drape suitable for formal evening wear and winter layering.',
      care: 'Dry clean only. Store folded in a breathable cotton muslin pouch away from direct sunlight.',
    },
    'peshawar-burnished-leather-chappal': {
      fit: 'Standard EU sizing (40–44) with memory-foam footbed. If between sizes, size up.',
      care: 'Wipe with dry soft cloth after wear. Condition full-grain leather every 60 days.',
    },
    'clifton-relaxed-linen-set': {
      fit: 'Easy coastal drape with elastic drawstring waist. True to size for relaxed summer comfort.',
      care: 'Cold wash separately inside-out. Steam while slightly damp for a crisp finish.',
    },
    'karachi-poplin-mandarin-shirt': {
      fit: 'Modern slim-regular studio block with curved hem. Fits cleanly tucked or untucked.',
      care: 'Machine wash 30°C. Hang on wooden hanger immediately and press with medium heat.',
    },
    'shalimar-structured-wool-waistcoat': {
      fit: 'Close-to-body tailored torso with adjustable back cinch. Wear over your kurta size.',
      care: 'Dry clean only. Brush lightly with a soft garment brush after wear.',
    },
    'multan-canvas-studio-tote': {
      fit: 'Fits up to 16-inch laptops with reinforced bridle leather shoulder straps.',
      care: 'Spot clean canvas with damp cloth and mild soap. Keep leather straps dry.',
    },
  };

  const updateFitCare = db.prepare(
    "UPDATE products SET fit_note = CASE WHEN fit_note = '' THEN ? ELSE fit_note END, care_instructions = CASE WHEN care_instructions = '' THEN ? ELSE care_instructions END WHERE slug = ?"
  );
  db.transaction(() => {
    for (const [slug, info] of Object.entries(fitCareMap)) {
      updateFitCare.run(info.fit, info.care, slug);
    }
    db.prepare(
      "UPDATE products SET fit_note = 'True-to-size Lahore studio tailoring.' WHERE fit_note = ''"
    ).run();
    db.prepare(
      "UPDATE products SET care_instructions = 'Cold gentle wash or dry clean recommended; line dry in shade.' WHERE care_instructions = ''"
    ).run();
  })();

  if (!db.prepare("SELECT 1 FROM schema_migrations WHERE key = 'whatsapp_923709317114_v1'").get()) {
    db.transaction(() => {
      db.prepare(`
        UPDATE site_settings
        SET whatsapp_number = CASE WHEN whatsapp_number = '923004128900' OR whatsapp_number = '' THEN '923709317114' ELSE whatsapp_number END,
            contact_phone = CASE WHEN contact_phone = '+92 300 4128900' THEN '+92 370 9317114' ELSE contact_phone END,
            social_links = REPLACE(social_links, '923004128900', '923709317114'),
            updated_at = datetime('now')
        WHERE id = 1
      `).run();
      db.prepare("INSERT INTO schema_migrations (key) VALUES ('whatsapp_923709317114_v1')").run();
    })();
  }

  if (!db.prepare("SELECT 1 FROM schema_migrations WHERE key = 'demo_orders_cleared_v1'").get()) {
    db.transaction(() => {
      db.prepare(
        "DELETE FROM orders WHERE order_number IN ('#1001', '#1002') AND email IN ('ayesha.khan@example.pk', 'bilal.siddiqui@example.pk')"
      ).run();
      db.prepare("INSERT INTO schema_migrations (key) VALUES ('demo_orders_cleared_v1')").run();
    })();
  }

  if (!db.prepare("SELECT 1 FROM schema_migrations WHERE key = 'card_gateway_off_v1'").get()) {
    db.transaction(() => {
      const row = db.prepare('SELECT payment_methods FROM site_settings WHERE id = 1').get() as { payment_methods?: string } | undefined;
      if (row?.payment_methods) {
        try {
          const pm = JSON.parse(row.payment_methods);
          pm.card = false;
          db.prepare("UPDATE site_settings SET payment_methods = ?, updated_at = datetime('now') WHERE id = 1").run(JSON.stringify(pm));
        } catch {
          // ignore malformed JSON
        }
      }
      db.prepare("INSERT INTO schema_migrations (key) VALUES ('card_gateway_off_v1')").run();
    })();
  }
  if (!db.prepare("SELECT 1 FROM schema_migrations WHERE key = 'contact_mansoor_v1'").get()) {
    db.transaction(() => {
      db.prepare(`
        UPDATE site_settings
        SET contact_email = 'mansoorbalti112@gmail.com',
            contact_phone = '+923709317114',
            whatsapp_number = '923709317114',
            social_links = REPLACE(social_links, '923004128900', '923709317114'),
            updated_at = datetime('now')
        WHERE id = 1
      `).run();
      db.prepare("INSERT INTO schema_migrations (key) VALUES ('contact_mansoor_v1')").run();
    })();
  }

  if (!db.prepare("SELECT 1 FROM schema_migrations WHERE key = 'dummy_products_removed_v1'").get()) {
    const dummySlugs = [
      'gulberg-ivory-egyptian-cotton-kurta',
      'margalla-forest-linen-overshirt',
      'swat-handwoven-pashmina-shawl',
      'peshawar-burnished-leather-chappal',
      'clifton-relaxed-linen-set',
      'karachi-poplin-mandarin-shirt',
      'shalimar-structured-wool-waistcoat',
      'multan-canvas-studio-tote',
    ];
    db.transaction(() => {
      const placeholders = dummySlugs.map(() => '?').join(',');
      const rows = db.prepare(`SELECT id FROM products WHERE slug IN (${placeholders})`).all(...dummySlugs) as Array<{ id: number }>;
      for (const r of rows) {
        const variantIds = (db.prepare('SELECT id FROM product_variants WHERE product_id = ?').all(r.id) as Array<{ id: number }>).map((v) => v.id);
        for (const vid of variantIds) {
          db.prepare('DELETE FROM stock_history WHERE variant_id = ?').run(vid);
        }
        db.prepare('DELETE FROM back_in_stock_requests WHERE product_id = ?').run(r.id);
        db.prepare('DELETE FROM products WHERE id = ?').run(r.id);
      }
      db.prepare("INSERT INTO schema_migrations (key) VALUES ('dummy_products_removed_v1')").run();
    })();
  }

  if (!db.prepare("SELECT 1 FROM schema_migrations WHERE key = 'header_home_nav_v1'").get()) {
    db.transaction(() => {
      const headerMenu = db.prepare("SELECT id FROM menus WHERE handle = 'header'").get() as { id: number } | undefined;
      if (headerMenu) {
        const desiredOrder = [
          { label: 'Home', url: '/' },
          { label: 'New In', url: '/collections/new-arrivals' },
          { label: 'Collections', url: '/collections/all' },
          { label: 'Journal', url: '/blog' },
          { label: 'Track Order', url: '/track' },
          { label: 'About', url: '/pages/about' },
        ];
        const existingTop = db
          .prepare('SELECT id, label, url FROM menu_items WHERE menu_id = ? AND parent_id IS NULL ORDER BY position ASC')
          .all(headerMenu.id) as Array<{ id: number; label: string; url: string }>;

        desiredOrder.forEach((item, index) => {
          const match = existingTop.find(
            (e) => e.url === item.url || e.label.toLowerCase() === item.label.toLowerCase()
          );
          if (match) {
            db.prepare('UPDATE menu_items SET label = ?, url = ?, position = ? WHERE id = ?').run(
              item.label,
              item.url,
              index + 1,
              match.id
            );
          } else {
            db.prepare(
              'INSERT INTO menu_items (menu_id, parent_id, label, url, position, featured_image) VALUES (?, NULL, ?, ?, ?, NULL)'
            ).run(headerMenu.id, item.label, item.url, index + 1);
          }
        });
      }
      db.prepare("INSERT INTO schema_migrations (key) VALUES ('header_home_nav_v1')").run();
    })();
  }

  if (!db.prepare("SELECT 1 FROM schema_migrations WHERE key = 'hero_cta_shop_now_v1'").get()) {
    db.transaction(() => {
      const hero = db.prepare("SELECT id, content FROM homepage_sections WHERE type = 'hero'").get() as
        | { id: number; content: string }
        | undefined;
      if (hero) {
        try {
          const parsed = JSON.parse(hero.content || '{}');
          if (!parsed.ctaText || parsed.ctaText === 'Explore Collection') {
            parsed.ctaText = 'Shop Now';
            db.prepare("UPDATE homepage_sections SET content = ?, updated_at = datetime('now') WHERE id = ?").run(
              JSON.stringify(parsed),
              hero.id
            );
          }
        } catch {
          // ignore malformed JSON
        }
      }
      db.prepare("INSERT INTO schema_migrations (key) VALUES ('hero_cta_shop_now_v1')").run();
    })();
  }

  if (!db.prepare("SELECT 1 FROM schema_migrations WHERE key = 'clear_dummy_compare_7500_v1'").get()) {
    db.transaction(() => {
      db.prepare('UPDATE product_variants SET compare_at_price = NULL WHERE compare_at_price = 7500').run();
      db.prepare(
        'UPDATE product_variants SET compare_at_price = NULL WHERE compare_at_price IS NOT NULL AND compare_at_price <= price'
      ).run();
      db.prepare("INSERT INTO schema_migrations (key) VALUES ('clear_dummy_compare_7500_v1')").run();
    })();
  }

  if (!db.prepare("SELECT 1 FROM schema_migrations WHERE key = 'hero_slider_config_v1'").get()) {
    db.transaction(() => {
      const hero = db.prepare("SELECT id, title, subtitle, content FROM homepage_sections WHERE type = 'hero'").get() as
        | { id: number; title: string; subtitle: string; content: string }
        | undefined;
      if (hero) {
        try {
          const parsed = JSON.parse(hero.content || '{}');
          if (!Array.isArray(parsed.slides) || parsed.slides.length === 0) {
            const desktopImg = parsed.image || '/src/assets/images/hero_atelier_campaign_1796040730277.jpg';
            parsed.slides = [
              {
                id: 'slide-1',
                visible: true,
                desktopImage: desktopImg,
                mobileImage: desktopImg,
                fit: 'cover',
                focalX: 50,
                focalY: 35,
                overlayColor: '#000000',
                overlayOpacity: 45,
                eyebrow: parsed.eyebrow || 'Autumn / Summer Atelier Edit',
                heading: hero.title || 'Crafted for Warm Days & Quiet Evenings',
                subheading:
                  hero.subtitle ||
                  'Long-staple Egyptian cotton, washed European flax, and hand-burnished Peshawari leather — tailored with delivery all over Pakistan.',
                buttonText: parsed.ctaText || 'Shop Now',
                buttonLink: parsed.ctaUrl || '/collections/all',
                secondaryText: parsed.secondaryText || 'New Arrivals',
                secondaryLink: parsed.secondaryUrl || '/collections/new-arrivals',
                textAlign: 'left',
                verticalAlign: 'middle',
                textColor: '#FFFFFF',
                fontSize: 'lg',
              },
            ];
          }
          if (!parsed.slider) {
            parsed.slider = {
              autoplay: true,
              speedMs: 5500,
              showArrows: true,
              showDots: true,
              heightDesktopVh: 86,
              heightTabletVh: 74,
              heightMobileVh: 70,
            };
          }
          db.prepare("UPDATE homepage_sections SET content = ?, updated_at = datetime('now') WHERE id = ?").run(
            JSON.stringify(parsed),
            hero.id
          );
        } catch {
          // ignore malformed JSON
        }
      }
      db.prepare("INSERT INTO schema_migrations (key) VALUES ('hero_slider_config_v1')").run();
    })();
  }

  if (!db.prepare("SELECT 1 FROM schema_migrations WHERE key = 'best_sellers_section_v1'").get()) {
    db.transaction(() => {
      const hasBest = db.prepare("SELECT id FROM homepage_sections WHERE type = 'best_sellers'").get();
      if (!hasBest) {
        const count = (db.prepare('SELECT COUNT(*) as c FROM homepage_sections').get() as { c: number }).c;
        if (count > 0) {
          db.prepare(
            'INSERT INTO homepage_sections (type, title, subtitle, content, position, is_visible) VALUES (?, ?, ?, ?, ?, 1)'
          ).run(
            'best_sellers',
            'Best Sellers',
            'Client favorites crafted in small Lahore studio batches.',
            JSON.stringify({ limit: 4 }),
            6
          );
        }
      }
      db.prepare("INSERT INTO schema_migrations (key) VALUES ('best_sellers_section_v1')").run();
    })();
  }

  if (!db.prepare("SELECT 1 FROM schema_migrations WHERE key = 'address_rawalpindi_v1'").get()) {
    db.transaction(() => {
      db.prepare(`
        UPDATE site_settings
        SET address = 'Malikpur, Main Chakri Road Rawalpindi, Pakistan',
            updated_at = datetime('now')
        WHERE id = 1
          AND (address = '42-B Gulberg III, MM Alam Road, Lahore, Pakistan' OR address = '')
      `).run();
      db.prepare("INSERT INTO schema_migrations (key) VALUES ('address_rawalpindi_v1')").run();
    })();
  }

  if (!db.prepare("SELECT 1 FROM schema_migrations WHERE key = 'return_policy_7_days_v1'").get()) {
    db.transaction(() => {
      const policyLine = 'Exchange or return is allowed within 7 days of delivery only. No exchange or return after 7 days.';
      const settingsRow = db.prepare('SELECT announcement_messages FROM site_settings WHERE id = 1').get() as
        | { announcement_messages?: string }
        | undefined;
      if (settingsRow) {
        let msgs: string[] = [];
        try {
          msgs = JSON.parse(settingsRow.announcement_messages || '[]');
        } catch {
          msgs = [];
        }
        const updatedMsgs = msgs.map((m) =>
          m
            .replace(/14[\s-]*days?/gi, '7-day')
            .replace(/\bfourteen\s+days?\b/gi, '7 days')
            .replace(/\btwo\s+weeks?\b/gi, '7 days')
        );
        db.prepare(
          "UPDATE site_settings SET return_days = 7, announcement_messages = ?, updated_at = datetime('now') WHERE id = 1"
        ).run(JSON.stringify(updatedMsgs));
      }

      db.prepare("UPDATE pages SET content = ?, updated_at = datetime('now') WHERE slug = 'return-policy'").run(
        `We stand behind every stitch. ${policyLine} If sizing or fit is not right, request a size exchange or return through our Track Order page. Refunds for Cash on Delivery orders are issued via JazzCash, Easypaisa, or IBFT bank transfer within 48 hours of inspection.`
      );
      db.prepare("UPDATE pages SET content = ?, updated_at = datetime('now') WHERE slug = 'faq'").run(
        `Q: Do you offer Cash on Delivery across Pakistan?\nA: Yes. Cash on Delivery is available nationwide via Leopards, TCS, Trax, and PostEx.\n\nQ: How long does delivery take?\nA: Lahore, Islamabad, and Rawalpindi orders arrive in 1-2 business days. Karachi and major cities take 2-3 business days.\n\nQ: What is your exchange and return policy?\nA: ${policyLine} Unworn items with original tags may be submitted via our Track Order portal.\n\nQ: Are your cotton garments pre-shrunk?\nA: Yes, all Egyptian cotton and washed linen pieces are enzyme-washed prior to stitching.`
      );
      db.prepare("UPDATE pages SET content = ?, updated_at = datetime('now') WHERE slug = 'shipping-policy'").run(
        `Orders placed before 3:00 PM PKT are dispatched the same business day from our fulfillment studio. Delivery is complimentary nationwide on orders above Rs. 5,000. Below Rs. 5,000, flat city-based courier rates apply (Rs. 150 in Lahore, Rs. 200 in Islamabad/Rawalpindi, Rs. 250 in Karachi).\n\n${policyLine}`
      );
      db.prepare("UPDATE pages SET content = ?, updated_at = datetime('now') WHERE slug = 'terms'").run(
        `By placing an order on Outfits By KD, you confirm that shipping information and contact numbers are accurate for courier verification. Promotional codes apply per order and cannot be combined unless specified.\n\nReturn & Exchange Policy: ${policyLine}`
      );
      db.prepare("INSERT INTO schema_migrations (key) VALUES ('return_policy_7_days_v1')").run();
    })();
  }

  if (!db.prepare("SELECT 1 FROM schema_migrations WHERE key = 'remove_cod_lahore_dispatch_v1'").get()) {
    db.transaction(() => {
      const settingsRow = db
        .prepare('SELECT return_days, announcement_messages, payment_methods FROM site_settings WHERE id = 1')
        .get() as { return_days?: number; announcement_messages?: string; payment_methods?: string } | undefined;

      const returnDays = Math.max(1, Number(settingsRow?.return_days || 7));
      const policyLine = `Exchange or return is allowed within ${returnDays} days of delivery only. No exchange or return after ${returnDays} days.`;

      if (settingsRow) {
        let msgs: string[] = [];
        try {
          msgs = JSON.parse(settingsRow.announcement_messages || '[]');
        } catch {
          msgs = [];
        }
        const cleanedMsgs = msgs.map((m) =>
          String(m)
            .replace(/Cash on Delivery available nationwide/gi, 'Delivery all over Pakistan')
            .replace(/Cash on Delivery/gi, 'Delivery all over Pakistan')
            .replace(/dispatched from lahore/gi, 'Delivery all over Pakistan')
            .replace(/lahore dispatch/gi, 'Delivery all over Pakistan')
        );

        let pm: Record<string, boolean> = {};
        try {
          pm = JSON.parse(settingsRow.payment_methods || '{}');
        } catch {
          pm = {};
        }
        pm.cod = false;

        db.prepare(
          "UPDATE site_settings SET announcement_messages = ?, payment_methods = ?, updated_at = datetime('now') WHERE id = 1"
        ).run(JSON.stringify(cleanedMsgs), JSON.stringify(pm));
      }

      const hero = db.prepare("SELECT id, subtitle, content FROM homepage_sections WHERE type = 'hero'").get() as
        | { id: number; subtitle: string; content: string }
        | undefined;
      if (hero) {
        const cleanText = (s: string) =>
          s
            .replace(/tailored in Lahore with nationwide Cash on Delivery\.?/gi, 'tailored with delivery all over Pakistan.')
            .replace(/nationwide Cash on Delivery/gi, 'delivery all over Pakistan')
            .replace(/Cash on Delivery/gi, 'delivery all over Pakistan');
        const nextSubtitle = cleanText(hero.subtitle || '');
        let nextContent = hero.content || '{}';
        try {
          const parsed = JSON.parse(nextContent);
          if (Array.isArray(parsed.slides)) {
            parsed.slides = parsed.slides.map((sl: any) => ({
              ...sl,
              subheading: typeof sl.subheading === 'string' ? cleanText(sl.subheading) : sl.subheading,
            }));
          }
          nextContent = JSON.stringify(parsed);
        } catch {
          // ignore malformed JSON
        }
        db.prepare("UPDATE homepage_sections SET subtitle = ?, content = ?, updated_at = datetime('now') WHERE id = ?").run(
          nextSubtitle,
          nextContent,
          hero.id
        );
      }

      db.prepare("UPDATE pages SET content = ?, updated_at = datetime('now') WHERE slug = 'faq'").run(
        `Q: Where do you deliver?\nA: Delivery is available all over Pakistan via Leopards, TCS, Trax, and PostEx.\n\nQ: How long does delivery take?\nA: Lahore, Islamabad, and Rawalpindi orders arrive in 1-2 business days. Karachi and major cities take 2-3 business days.\n\nQ: What is your exchange and return policy?\nA: ${policyLine} Unworn items with original tags may be submitted via our Track Order portal.\n\nQ: Are your cotton garments pre-shrunk?\nA: Yes, all Egyptian cotton and washed linen pieces are enzyme-washed prior to stitching.`
      );
      db.prepare("UPDATE pages SET content = ?, updated_at = datetime('now') WHERE slug = 'shipping-policy'").run(
        `Orders placed before 3:00 PM PKT are prepared the same business day for delivery all over Pakistan. Delivery is complimentary nationwide on orders above Rs. 5,000. Below Rs. 5,000, flat city-based courier rates apply (Rs. 150 in Lahore, Rs. 200 in Islamabad/Rawalpindi, Rs. 250 in Karachi).\n\n${policyLine}`
      );
      db.prepare("UPDATE pages SET content = ?, updated_at = datetime('now') WHERE slug = 'return-policy'").run(
        `We stand behind every stitch. ${policyLine} If sizing or fit is not right, request a size exchange or return through our Track Order page. Refunds are issued via JazzCash, Easypaisa, or IBFT bank transfer within 48 hours of inspection.`
      );

      db.prepare("INSERT INTO schema_migrations (key) VALUES ('remove_cod_lahore_dispatch_v1')").run();
    })();
  }

  const sectionsCount = (db.prepare('SELECT COUNT(*) as c FROM homepage_sections').get() as { c: number }).c;
  if (sectionsCount === 0) {
    const saleEndsAt = new Date(Date.now() + 1000 * 60 * 60 * 72).toISOString();
    const insertSec = db.prepare(
      'INSERT INTO homepage_sections (type, title, subtitle, content, position, is_visible) VALUES (?, ?, ?, ?, ?, 1)'
    );
    db.transaction(() => {
      insertSec.run(
        'hero',
        'Crafted for Warm Days & Quiet Evenings',
        'Long-staple Egyptian cotton, washed European flax, and hand-burnished Peshawari leather — tailored with delivery all over Pakistan.',
        JSON.stringify({
          ctaText: 'Shop Now',
          ctaUrl: '/collections/all',
          secondaryText: 'New Arrivals',
          secondaryUrl: '/collections/new-arrivals',
          image: '/src/assets/images/hero_atelier_campaign_1796040730277.jpg',
          eyebrow: 'Autumn / Summer Atelier Edit',
        }),
        1
      );
      insertSec.run(
        'collections',
        'Curated Editions',
        'Four foundational silhouettes across apparel, heritage weaves, and leather footwear.',
        JSON.stringify({ limit: 4 }),
        2
      );
      insertSec.run(
        'featured_products',
        'Signature Atelier Pieces',
        'Small-batch garments cut and finished in our Gulberg workshop.',
        JSON.stringify({ limit: 4 }),
        3
      );
      insertSec.run(
        'sale_banner',
        'Seasonal Atelier Archive — Up to 18% Off',
        'Limited seasonal pricing on select Egyptian cotton kurtas and Swat handwoven shawls.',
        JSON.stringify({
          discountCode: 'WELCOME10',
          ctaText: 'Shop Seasonal Edit',
          ctaUrl: '/collections/under-8000',
          saleEndsAt,
        }),
        4
      );
      insertSec.run(
        'new_arrivals',
        'New Arrivals & Best Sellers',
        'Switch between fresh workshop releases and client favorites.',
        JSON.stringify({ limit: 4 }),
        5
      );
      insertSec.run(
        'trust_badges',
        'Studio Guarantees',
        'Built around reliability across every Pakistani city.',
        JSON.stringify({}),
        6
      );
      insertSec.run(
        'reviews',
        'Verified Client Notes',
        'Unfiltered impressions from patrons across Lahore, Karachi, and Islamabad.',
        JSON.stringify({}),
        7
      );
      insertSec.run(
        'newsletter',
        'The Atelier Dispatch',
        'Private previews of small-batch fabric runs, trunk shows, and seasonal lookbooks.',
        JSON.stringify({}),
        8
      );
    })();
  }

  const pagesCount = (db.prepare('SELECT COUNT(*) as c FROM pages').get() as { c: number }).c;
  if (pagesCount === 0) {
    const insertPage = db.prepare('INSERT OR IGNORE INTO pages (title, slug, content) VALUES (?, ?, ?)');
    db.transaction(() => {
      insertPage.run(
        'About Outfits By KD',
        'about',
        'Founded in Lahore, Outfits By KD creates contemporary Pakistani menswear, textiles, and footwear rooted in honest materials. Rather than chasing weekly trends, we produce small-batch seasonal editions crafted with Egyptian cotton, Belgian flax linen, and vegetable-tanned leather.'
      );
      insertPage.run(
        'Frequently Asked Questions',
        'faq',
        'Q: Where do you deliver?\nA: Delivery is available all over Pakistan via Leopards, TCS, Trax, and PostEx.\n\nQ: How long does delivery take?\nA: Lahore, Islamabad, and Rawalpindi orders arrive in 1-2 business days. Karachi and major cities take 2-3 business days.\n\nQ: What is your exchange and return policy?\nA: Exchange or return is allowed within 7 days of delivery only. No exchange or return after 7 days. Unworn items with original tags may be submitted via our Track Order portal.\n\nQ: Are your cotton garments pre-shrunk?\nA: Yes, all Egyptian cotton and washed linen pieces are enzyme-washed prior to stitching.'
      );
      insertPage.run(
        'Shipping Policy',
        'shipping-policy',
        'Orders placed before 3:00 PM PKT are prepared the same business day for delivery all over Pakistan. Delivery is complimentary nationwide on orders above Rs. 5,000. Below Rs. 5,000, flat city-based courier rates apply (Rs. 150 in Lahore, Rs. 200 in Islamabad/Rawalpindi, Rs. 250 in Karachi).\n\nExchange or return is allowed within 7 days of delivery only. No exchange or return after 7 days.'
      );
      insertPage.run(
        'Return & Exchange Policy',
        'return-policy',
        'We stand behind every stitch. Exchange or return is allowed within 7 days of delivery only. No exchange or return after 7 days. If sizing or fit is not right, request a size exchange or return through our Track Order page. Refunds are issued via JazzCash, Easypaisa, or IBFT bank transfer within 48 hours of inspection.'
      );
      insertPage.run(
        'Privacy Policy',
        'privacy-policy',
        'Outfits By KD respects your privacy. Your contact details, delivery address, and phone number are used strictly to fulfill orders, share courier tracking updates, and assist with studio support. We never sell customer data to third parties.'
      );
      insertPage.run(
        'Terms of Service',
        'terms',
        'By placing an order on Outfits By KD, you confirm that shipping information and contact numbers are accurate for courier verification. Promotional codes apply per order and cannot be combined unless specified.\n\nReturn & Exchange Policy: Exchange or return is allowed within 7 days of delivery only. No exchange or return after 7 days.'
      );
    })();
  }

  const postsCount = (db.prepare('SELECT COUNT(*) as c FROM blog_posts').get() as { c: number }).c;
  if (postsCount === 0) {
    const insertPost = db.prepare(
      'INSERT OR IGNORE INTO blog_posts (title, slug, excerpt, content, cover_image, author, seo_title, seo_description) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    );
    db.transaction(() => {
      insertPost.run(
        'Inside Our Gulberg Workshop: Choosing Long-Staple Egyptian Cotton',
        'gulberg-workshop-egyptian-cotton',
        'Why yarn twist, breathable weave density, and pre-washing make all the difference in Pakistani summer tailoring.',
        'Every kurta at Outfits By KD begins with fabric selection long before a pattern is traced. In climates where daytime temperatures cross 40°C, synthetic blends trap heat while overly sheer weaves lose collar structure after a single wash.\n\nWe source two-ply 120s long-staple cotton that breathes naturally while holding a crisp mandarin neckline. Each bolt is enzyme-washed in small batches so shrinkage happens in our studio, never in your wardrobe.',
        '/src/assets/images/collection_summer_edit_1796040732728.jpg',
        'Outfits By KD Editorial',
        'Egyptian Cotton Guide | Outfits By KD Journal',
        'How we select breathable cotton for warm-weather Pakistani kurtas.'
      );
      insertPost.run(
        'The Art of Hand-Burnished Peshawari Footwear',
        'hand-burnished-peshawari-footwear',
        'Pairing traditional vegetable-tanned leather craft with modern orthopedic cushioning for all-day comfort.',
        'Traditional Peshawari chappals are celebrated for their silhouette, yet stiff soles often require weeks to break in. Working alongside master cordwainers, we re-engineered the footbed with dual-density EVA cushioning beneath vegetable-tanned cowhide.\n\nFinished with solid cast brass buckles and wax-burnished edges, every pair develops a rich patina tailored to the wearer.',
        '/src/assets/images/product_leather_chappal_1796040732361.jpg',
        'Tariq Mahmood',
        'Artisanal Peshawari Leather Craft | Outfits By KD',
        'How our cordwainers craft cushioned full-grain leather sandals.'
      );
    })();
  }
}

export function seedDatabaseIfEmpty() {
  const hasSettings = (db.prepare('SELECT COUNT(*) as c FROM site_settings').get() as { c: number }).c > 0;
  if (!hasSettings) {
    const saleEndsAt = new Date(Date.now() + 1000 * 60 * 60 * 72).toISOString();

    db.transaction(() => {
      // 1. Site Settings
  db.prepare(`
    INSERT OR IGNORE INTO site_settings (
      id, store_name, logo_text, primary_color, secondary_color, bg_color,
      announcement_messages, contact_email, contact_phone, whatsapp_number, address,
      social_links, currency, tax_percent, free_shipping_threshold, low_stock_threshold,
      popup_enabled, popup_title, popup_subtitle, popup_discount_code,
      ga4_id, meta_pixel_id, payment_methods
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    1,
    'Outfits By KD',
    'OUTFITS BY KD',
    '#14452F',
    '#18181B',
    '#FAF9F6',
    JSON.stringify([
      'Complimentary express delivery across Pakistan on orders above Rs. 5,000',
      'Delivery all over Pakistan · 7-day studio exchange guarantee',
      'Use code WELCOME10 for 10% off your first tailored order'
    ]),
    'mansoorbalti112@gmail.com',
    '+923709317114',
    '923709317114',
    'Malikpur, Main Chakri Road Rawalpindi, Pakistan',
    JSON.stringify({
      instagram: 'https://instagram.com/outfitsbykd',
      facebook: 'https://facebook.com/outfitsbykd',
      whatsapp: 'https://wa.me/923709317114'
    }),
    'PKR',
    0,
    5000,
    5,
    1,
    '10% Off Your First Studio Order',
    'Receive early access to seasonal Lahore atelier drops and bespoke tailoring notes.',
    'WELCOME10',
    '',
    '',
    JSON.stringify({
      cod: false,
      jazzcash: true,
      easypaisa: true,
      bank_transfer: true,
      card: false
    })
  );

  // 2. Menus & Menu Items
  const menusCount = (db.prepare('SELECT COUNT(*) as c FROM menus').get() as { c: number }).c;
  if (menusCount === 0) {
    const headerMenuId = Number(
      db.prepare("INSERT INTO menus (handle, title) VALUES ('header', 'Main Navigation')").run().lastInsertRowid
    );
    const footerShopId = Number(
      db.prepare("INSERT INTO menus (handle, title) VALUES ('footer_shop', 'Shop')").run().lastInsertRowid
    );
    const footerHelpId = Number(
      db.prepare("INSERT INTO menus (handle, title) VALUES ('footer_help', 'Customer Care')").run().lastInsertRowid
    );

    const insertMenuItem = db.prepare(
      'INSERT INTO menu_items (menu_id, parent_id, label, url, position, featured_image) VALUES (?, ?, ?, ?, ?, ?)'
    );
    insertMenuItem.run(headerMenuId, null, 'Home', '/', 1, null);
    insertMenuItem.run(headerMenuId, null, 'New In', '/collections/new-arrivals', 2, null);
    const collectionsNavId = Number(
      insertMenuItem.run(
        headerMenuId,
        null,
        'Collections',
        '/collections/all',
        3,
        '/src/assets/images/collection_summer_edit_1796040732728.jpg'
      ).lastInsertRowid
    );
    insertMenuItem.run(headerMenuId, collectionsNavId, 'Tailored Kurtas', '/collections/tailored-kurtas', 1, '/src/assets/images/product_kurta_ivory_1796040730669.jpg');
    insertMenuItem.run(headerMenuId, collectionsNavId, 'Linen & Outerwear', '/collections/linen-outerwear', 2, '/src/assets/images/product_linen_overshirt_1796040731439.jpg');
    insertMenuItem.run(headerMenuId, collectionsNavId, 'Artisanal Shawls', '/collections/artisanal-shawls', 3, '/src/assets/images/product_silk_shawl_1796040731851.jpg');
    insertMenuItem.run(headerMenuId, collectionsNavId, 'Leather Footwear', '/collections/leather-footwear', 4, '/src/assets/images/product_leather_chappal_1796040732361.jpg');
    insertMenuItem.run(headerMenuId, collectionsNavId, 'Under Rs. 8,000', '/collections/under-8000', 5, null);

    insertMenuItem.run(headerMenuId, null, 'Journal', '/blog', 4, null);
    insertMenuItem.run(headerMenuId, null, 'Track Order', '/track', 5, null);
    insertMenuItem.run(headerMenuId, null, 'About', '/pages/about', 6, null);

    insertMenuItem.run(footerShopId, null, 'All Pieces', '/collections/all', 1, null);
    insertMenuItem.run(footerShopId, null, 'Tailored Kurtas', '/collections/tailored-kurtas', 2, null);
    insertMenuItem.run(footerShopId, null, 'Linen & Outerwear', '/collections/linen-outerwear', 3, null);
    insertMenuItem.run(footerShopId, null, 'Leather Footwear', '/collections/leather-footwear', 4, null);

    insertMenuItem.run(footerHelpId, null, 'Track Your Order', '/track', 1, null);
    insertMenuItem.run(footerHelpId, null, 'Shipping Policy', '/pages/shipping-policy', 2, null);
    insertMenuItem.run(footerHelpId, null, 'Returns & Exchanges', '/pages/return-policy', 3, null);
    insertMenuItem.run(footerHelpId, null, 'FAQ & Sizing', '/pages/faq', 4, null);
    insertMenuItem.run(footerHelpId, null, 'Contact Studio', '/pages/contact', 5, null);
  }

  // 3. Products, Images, Options & Variants (empty by default so merchant adds real products)
  interface SeedProduct {
    title: string;
    slug: string;
    description: string;
    vendor: string;
    product_type: string;
    tags: string[];
    is_featured: number;
    is_new: number;
    sale_ends_at: string | null;
    images: Array<{ url: string; alt: string }>;
    options: Array<{ name: string; values: string[] }>;
    variants: Array<{
      sku: string;
      price: number;
      compare_at_price: number | null;
      cost: number;
      stock: number;
      weight: number;
      o1: string | null;
      o2: string | null;
    }>;
  }
  const seedProducts: SeedProduct[] = [];

  const insertProd = db.prepare(`
    INSERT INTO products (title, slug, description, vendor, product_type, tags, status, seo_title, seo_description, is_featured, is_new, sale_ends_at)
    VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)
  `);
  const insertImg = db.prepare('INSERT INTO product_images (product_id, url, alt_text, position) VALUES (?, ?, ?, ?)');
  const insertOpt = db.prepare('INSERT INTO product_options (product_id, name, position) VALUES (?, ?, ?)');
  const insertOptVal = db.prepare('INSERT INTO product_option_values (option_id, value) VALUES (?, ?)');
  const insertVar = db.prepare(`
    INSERT INTO product_variants (product_id, sku, price, compare_at_price, cost, stock_quantity, weight, option1, option2, allow_backorder, track_inventory)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1)
  `);

  const productIdsBySlug: Record<string, number> = {};

  for (const p of seedProducts) {
    const pid = Number(
      insertProd.run(
        p.title,
        p.slug,
        p.description,
        p.vendor,
        p.product_type,
        JSON.stringify(p.tags),
        `${p.title} | Outfits By KD`,
        p.description.slice(0, 155),
        p.is_featured,
        p.is_new,
        p.sale_ends_at
      ).lastInsertRowid
    );
    productIdsBySlug[p.slug] = pid;

    p.images.forEach((img, idx) => insertImg.run(pid, img.url, img.alt, idx));
    p.options.forEach((opt, idx) => {
      const oid = Number(insertOpt.run(pid, opt.name, idx).lastInsertRowid);
      opt.values.forEach((v) => insertOptVal.run(oid, v));
    });
    p.variants.forEach((v) =>
      insertVar.run(pid, v.sku, v.price, v.compare_at_price, v.cost, v.stock, v.weight, v.o1, v.o2)
    );
  }

  // 4. Collections (Manual & Automatic)
  if ((db.prepare('SELECT COUNT(*) as c FROM collections').get() as { c: number }).c === 0) {
    const insertCol = db.prepare(`
      INSERT OR IGNORE INTO collections (title, slug, description, image, type, rules, seo_title, seo_description, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertColProd = db.prepare('INSERT OR IGNORE INTO collection_products (collection_id, product_id, position) VALUES (?, ?, ?)');

    const colAll = Number(
      insertCol.run(
        'All Studio Pieces',
        'all',
        'Complete seasonal wardrobe crafted across Lahore, Peshawar, and Swat.',
        '/src/assets/images/collection_summer_edit_1796040732728.jpg',
        'automatic',
        JSON.stringify([]),
        'All Studio Pieces | Outfits By KD',
        'Browse the complete Outfits By KD collection.',
        0
      ).lastInsertRowid
    );
    void colAll;

    const colNew = Number(
      insertCol.run(
        'New Arrivals',
        'new-arrivals',
        'Freshly tailored cotton kurtas, washed flax overshirts, and footwear from our latest atelier drop.',
        '/src/assets/images/hero_atelier_campaign_1796040730277.jpg',
        'automatic',
        JSON.stringify([{ field: 'is_new', operator: 'eq', value: 1 }]),
        'New Arrivals | Outfits By KD',
        'Explore new seasonal arrivals.',
        1
      ).lastInsertRowid
    );
    void colNew;

    const linkColProd = (colId: number, slug: string, pos: number) => {
      if (productIdsBySlug[slug]) insertColProd.run(colId, productIdsBySlug[slug], pos);
    };

    const colKurtas = Number(
      insertCol.run(
        'Tailored Kurtas',
        'tailored-kurtas',
        'Long-staple Egyptian cotton and poplin silhouettes engineered for breathable elegance.',
        '/src/assets/images/product_kurta_ivory_1796040730669.jpg',
        'manual',
        JSON.stringify([]),
        'Tailored Kurtas | Outfits By KD',
        'Breathable cotton kurtas and band-collar shirts.',
        2
      ).lastInsertRowid
    );
    linkColProd(colKurtas, 'gulberg-ivory-egyptian-cotton-kurta', 0);
    linkColProd(colKurtas, 'karachi-poplin-mandarin-shirt', 1);
    linkColProd(colKurtas, 'clifton-relaxed-linen-set', 2);

    const colLinen = Number(
      insertCol.run(
        'Linen & Outerwear',
        'linen-outerwear',
        'Washed Belgian linen overshirts and structured waistcoats built for effortless layering.',
        '/src/assets/images/product_linen_overshirt_1796040731439.jpg',
        'manual',
        JSON.stringify([]),
        'Linen & Outerwear | Outfits By KD',
        'Linen overshirts and structured waistcoats.',
        3
      ).lastInsertRowid
    );
    linkColProd(colLinen, 'margalla-forest-linen-overshirt', 0);
    linkColProd(colLinen, 'shalimar-structured-wool-waistcoat', 1);
    linkColProd(colLinen, 'clifton-relaxed-linen-set', 2);

    const colShawls = Number(
      insertCol.run(
        'Artisanal Shawls',
        'artisanal-shawls',
        'Handwoven Swat pashmina and heritage textiles finished by master weavers.',
        '/src/assets/images/product_silk_shawl_1796040731851.jpg',
        'manual',
        JSON.stringify([]),
        'Artisanal Shawls | Outfits By KD',
        'Handwoven pashmina shawls.',
        4
      ).lastInsertRowid
    );
    linkColProd(colShawls, 'swat-handwoven-pashmina-shawl', 0);

    const colFootwear = Number(
      insertCol.run(
        'Leather Footwear',
        'leather-footwear',
        'Hand-burnished full-grain Peshawari chappals and everyday studio accessories.',
        '/src/assets/images/product_leather_chappal_1796040732361.jpg',
        'manual',
        JSON.stringify([]),
        'Leather Footwear | Outfits By KD',
        'Full-grain Peshawari leather footwear.',
        5
      ).lastInsertRowid
    );
    linkColProd(colFootwear, 'peshawar-burnished-leather-chappal', 0);
    linkColProd(colFootwear, 'multan-canvas-studio-tote', 1);

    insertCol.run(
      'Under Rs. 8,000',
      'under-8000',
      'Automatic edit of everyday atelier essentials priced under Rs. 8,000.',
      '/src/assets/images/product_kurta_ivory_1796040730669.jpg',
      'automatic',
      JSON.stringify([{ field: 'price', operator: 'lt', value: 8000 }]),
      'Under Rs. 8,000 | Outfits By KD',
      'Curated pieces under Rs. 8,000.',
      6
    );
  }

  // 5. Shipping Zones (Pakistan Cities)
  if ((db.prepare('SELECT COUNT(*) as c FROM shipping_zones').get() as { c: number }).c === 0) {
    const insertShip = db.prepare(`
      INSERT INTO shipping_zones (name, city, province, base_rate, rate_per_kg, free_shipping_above, estimated_days, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1)
    `);
    const cities = [
      ['Lahore Metro Express', 'Lahore', 'Punjab', 150, 50, 5000, '1-2 business days'],
      ['Karachi Air Express', 'Karachi', 'Sindh', 250, 80, 5000, '2-3 business days'],
      ['Islamabad Capital Express', 'Islamabad', 'Islamabad Capital Territory', 200, 60, 5000, '1-2 business days'],
      ['Rawalpindi Express', 'Rawalpindi', 'Punjab', 200, 60, 5000, '1-2 business days'],
      ['Faisalabad Standard', 'Faisalabad', 'Punjab', 220, 60, 5000, '2-3 business days'],
      ['Multan Standard', 'Multan', 'Punjab', 250, 70, 5000, '2-4 business days'],
      ['Peshawar Courier', 'Peshawar', 'Khyber Pakhtunkhwa', 280, 80, 5000, '2-4 business days'],
      ['Sialkot Courier', 'Sialkot', 'Punjab', 220, 60, 5000, '2-3 business days'],
      ['Quetta Courier', 'Quetta', 'Balochistan', 350, 100, 5000, '3-5 business days'],
      ['Hyderabad Courier', 'Hyderabad', 'Sindh', 280, 80, 5000, '2-4 business days'],
      ['Other Pakistan Cities', 'Other', 'All Provinces', 300, 90, 5000, '3-5 business days'],
    ];
    cities.forEach((c) => insertShip.run(...c));
  }

  // 6. Discounts & Gift Cards
  const insertDisc = db.prepare(`
    INSERT OR IGNORE INTO discounts (code, type, value, min_order, usage_limit, used_count, per_customer_limit, starts_at, ends_at, applies_to, is_active)
    VALUES (?, ?, ?, ?, ?, 0, 1, NULL, ?, 'all', 1)
  `);
  insertDisc.run('WELCOME10', 'percentage', 10, 3000, 500, saleEndsAt);
  insertDisc.run('LOOK10', 'percentage', 10, 8000, null, null);
  insertDisc.run('LAHORE500', 'fixed', 500, 4000, 200, saleEndsAt);
  insertDisc.run('FREESHIP', 'free_shipping', 0, 2000, 1000, null);
  insertDisc.run('EIDBOGO', 'bogo', 100, 10000, 100, saleEndsAt);

  db.prepare('INSERT OR IGNORE INTO gift_cards (code, balance, initial_balance, expires_at, is_active) VALUES (?, ?, ?, ?, 1)').run(
    'KD-GIFT-5000',
    5000,
    5000,
    null
  );

  // 7. Approved Customer Reviews (skipped when store starts with 0 dummy products)
  if (Object.keys(productIdsBySlug).length > 0) {
    const insertReview = db.prepare(`
      INSERT INTO reviews (product_id, customer_id, author_name, rating, title, body, photos, status, reply, verified_purchase)
      VALUES (?, NULL, ?, ?, ?, ?, '[]', 'approved', ?, 1)
    `);
    if (productIdsBySlug['gulberg-ivory-egyptian-cotton-kurta']) {
      insertReview.run(
        productIdsBySlug['gulberg-ivory-egyptian-cotton-kurta'],
        'Hamza Tariq',
        5,
        'Remarkable cotton weave for Lahore heat',
        'The collar sits cleanly without collapsing and the mother-of-pearl buttons give it an understated finish. Delivered to DHA Lahore within 24 hours.',
        'Thank you Hamza — our 120s Egyptian cotton is pre-washed specifically for humid summers.'
      );
    }
  }

  // 8. Homepage Sections (Admin Theme Editor controllable)
  if ((db.prepare('SELECT COUNT(*) as c FROM homepage_sections').get() as { c: number }).c === 0) {
    const insertSec = db.prepare(`
      INSERT INTO homepage_sections (type, title, subtitle, content, position, is_visible)
      VALUES (?, ?, ?, ?, ?, 1)
    `);
    insertSec.run(
      'hero',
      'Crafted for Warm Days & Quiet Evenings',
      'Long-staple Egyptian cotton, washed European flax, and hand-burnished Peshawari leather — tailored with delivery all over Pakistan.',
      JSON.stringify({
        ctaText: 'Shop Now',
        ctaUrl: '/collections/all',
        secondaryText: 'New Arrivals',
        secondaryUrl: '/collections/new-arrivals',
        image: '/src/assets/images/hero_atelier_campaign_1796040730277.jpg',
        eyebrow: 'Autumn / Summer Atelier Edit'
      }),
      1
    );
    insertSec.run(
      'collections',
      'Curated Editions',
      'Four foundational silhouettes across apparel, heritage weaves, and leather footwear.',
      JSON.stringify({ limit: 4 }),
      2
    );
    insertSec.run(
      'featured_products',
      'Signature Atelier Pieces',
      'Small-batch garments cut and finished in our Gulberg workshop.',
      JSON.stringify({ limit: 4 }),
      3
    );
    insertSec.run(
      'sale_banner',
      'Seasonal Atelier Archive — Up to 18% Off',
      'Limited seasonal pricing on select Egyptian cotton kurtas and Swat handwoven shawls.',
      JSON.stringify({
        discountCode: 'WELCOME10',
        ctaText: 'Shop Seasonal Edit',
        ctaUrl: '/collections/under-8000',
        saleEndsAt
      }),
      4
    );
    insertSec.run(
      'new_arrivals',
      'New Arrivals & Best Sellers',
      'Switch between fresh workshop releases and client favorites.',
      JSON.stringify({ limit: 4 }),
      5
    );
    insertSec.run(
      'trust_badges',
      'Studio Guarantees',
      'Built around reliability across every Pakistani city.',
      JSON.stringify({}),
      6
    );
    insertSec.run(
      'reviews',
      'Verified Client Notes',
      'Unfiltered impressions from patrons across Lahore, Karachi, and Islamabad.',
      JSON.stringify({}),
      7
    );
    insertSec.run(
      'newsletter',
      'The Atelier Dispatch',
      'Private previews of small-batch fabric runs, trunk shows, and seasonal lookbooks.',
      JSON.stringify({}),
      8
    );
  }

  // 9. Blog Posts & Static Pages
  const insertPost = db.prepare(`
    INSERT OR IGNORE INTO blog_posts (title, slug, excerpt, content, cover_image, author, seo_title, seo_description)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertPost.run(
    'Inside Our Gulberg Workshop: Choosing Long-Staple Egyptian Cotton',
    'gulberg-workshop-egyptian-cotton',
    'Why yarn twist, breathable weave density, and pre-washing make all the difference in Pakistani summer tailoring.',
    'Every kurta at Outfits By KD begins with fabric selection long before a pattern is traced. In climates where daytime temperatures cross 40°C, synthetic blends trap heat while overly sheer weaves lose collar structure after a single wash.\n\nWe source two-ply 120s long-staple cotton that breathes naturally while holding a crisp mandarin neckline. Each bolt is enzyme-washed in small batches so shrinkage happens in our studio, never in your wardrobe.',
    '/src/assets/images/collection_summer_edit_1796040732728.jpg',
    'Outfits By KD Editorial',
    'Egyptian Cotton Guide | Outfits By KD Journal',
    'How we select breathable cotton for warm-weather Pakistani kurtas.'
  );
  insertPost.run(
    'The Art of Hand-Burnished Peshawari Footwear',
    'hand-burnished-peshawari-footwear',
    'Pairing traditional vegetable-tanned leather craft with modern orthopedic cushioning for all-day comfort.',
    'Traditional Peshawari chappals are celebrated for their silhouette, yet stiff soles often require weeks to break in. Working alongside master cordwainers, we re-engineered the footbed with dual-density EVA cushioning beneath vegetable-tanned cowhide.\n\nFinished with solid cast brass buckles and wax-burnished edges, every pair develops a rich patina tailored to the wearer.',
    '/src/assets/images/product_leather_chappal_1796040732361.jpg',
    'Tariq Mahmood',
    'Artisanal Peshawari Leather Craft | Outfits By KD',
    'How our cordwainers craft cushioned full-grain leather sandals.'
  );

  const insertPage = db.prepare('INSERT OR IGNORE INTO pages (title, slug, content) VALUES (?, ?, ?)');
  insertPage.run(
    'About Outfits By KD',
    'about',
    'Founded in Lahore, Outfits By KD creates contemporary Pakistani menswear, textiles, and footwear rooted in honest materials. Rather than chasing weekly trends, we produce small-batch seasonal editions crafted with Egyptian cotton, Belgian flax linen, and vegetable-tanned leather.'
  );
  insertPage.run(
    'Frequently Asked Questions',
    'faq',
    'Q: Where do you deliver?\nA: Delivery is available all over Pakistan via Leopards, TCS, Trax, and PostEx.\n\nQ: How long does delivery take?\nA: Lahore, Islamabad, and Rawalpindi orders arrive in 1-2 business days. Karachi and major cities take 2-3 business days.\n\nQ: What is your exchange and return policy?\nA: Exchange or return is allowed within 7 days of delivery only. No exchange or return after 7 days. Unworn items with original tags may be submitted via our Track Order portal.\n\nQ: Are your cotton garments pre-shrunk?\nA: Yes, all Egyptian cotton and washed linen pieces are enzyme-washed prior to stitching.'
  );
  insertPage.run(
    'Shipping Policy',
    'shipping-policy',
    'Orders placed before 3:00 PM PKT are prepared the same business day for delivery all over Pakistan. Delivery is complimentary nationwide on orders above Rs. 5,000. Below Rs. 5,000, flat city-based courier rates apply (Rs. 150 in Lahore, Rs. 200 in Islamabad/Rawalpindi, Rs. 250 in Karachi).\n\nExchange or return is allowed within 7 days of delivery only. No exchange or return after 7 days.'
  );
  insertPage.run(
    'Return & Exchange Policy',
    'return-policy',
    'We stand behind every stitch. Exchange or return is allowed within 7 days of delivery only. No exchange or return after 7 days. If sizing or fit is not right, request a size exchange or return through our Track Order page. Refunds are issued via JazzCash, Easypaisa, or IBFT bank transfer within 48 hours of inspection.'
  );
  insertPage.run(
    'Privacy Policy',
    'privacy-policy',
    'Outfits By KD respects your privacy. Your contact details, delivery address, and phone number are used strictly to fulfill orders, share courier tracking updates, and assist with studio support. We never sell customer data to third parties.'
  );
  insertPage.run(
    'Terms of Service',
    'terms',
    'By placing an order on Outfits By KD, you confirm that shipping information and contact numbers are accurate for courier verification. Promotional codes apply per order and cannot be combined unless specified.\n\nReturn & Exchange Policy: Exchange or return is allowed within 7 days of delivery only. No exchange or return after 7 days.'
  );
    })();
  }

  migrateLegacyBrand();
  resetAdminOwnerOnce();
  ensureEnhancementSeeds();
}
