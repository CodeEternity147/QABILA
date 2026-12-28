const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const defaultDatabasePath = process.env.VERCEL
  ? "/tmp/qabila.sqlite"
  : "data/qabila.sqlite";
const databasePath = path.resolve(__dirname, process.env.QABILA_DB_PATH || defaultDatabasePath);
fs.mkdirSync(path.dirname(databasePath), { recursive: true });

const db = new DatabaseSync(databasePath);
db.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
db.exec(`
  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    ingredients_json TEXT NOT NULL,
    image_path TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS variants (
    id INTEGER PRIMARY KEY,
    product_id INTEGER NOT NULL REFERENCES products(id),
    label TEXT NOT NULL,
    sku TEXT UNIQUE,
    price_paise INTEGER CHECK (price_paise IS NULL OR price_paise > 0),
    mrp_paise INTEGER CHECK (mrp_paise IS NULL OR mrp_paise > 0),
    tax_bps INTEGER CHECK (tax_bps IS NULL OR (tax_bps >= 0 AND tax_bps <= 2800)),
    stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
    active INTEGER NOT NULL DEFAULT 0 CHECK (active IN (0, 1)),
    updated_at TEXT NOT NULL,
    CHECK (mrp_paise IS NULL OR price_paise IS NULL OR mrp_paise >= price_paise)
  );
  CREATE TABLE IF NOT EXISTS store_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    shipping_fee_paise INTEGER CHECK (shipping_fee_paise IS NULL OR shipping_fee_paise >= 0),
    free_shipping_threshold_paise INTEGER CHECK (free_shipping_threshold_paise IS NULL OR free_shipping_threshold_paise >= 0),
    shipping_tax_bps INTEGER CHECK (shipping_tax_bps IS NULL OR (shipping_tax_bps >= 0 AND shipping_tax_bps <= 2800)),
    prices_include_tax INTEGER NOT NULL DEFAULT 0 CHECK (prices_include_tax IN (0, 1)),
    cod_enabled INTEGER NOT NULL DEFAULT 0 CHECK (cod_enabled IN (0, 1)),
    cod_minimum_paise INTEGER NOT NULL DEFAULT 0 CHECK (cod_minimum_paise >= 0),
    cod_maximum_paise INTEGER CHECK (cod_maximum_paise IS NULL OR cod_maximum_paise >= 0),
    serviceable_pincodes_json TEXT NOT NULL DEFAULT '[]',
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY,
    order_code TEXT NOT NULL UNIQUE,
    customer_name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT NOT NULL,
    address_line TEXT NOT NULL,
    address_line_2 TEXT NOT NULL DEFAULT '',
    city TEXT NOT NULL,
    state TEXT NOT NULL,
    pincode TEXT NOT NULL,
    delivery_instructions TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled')),
    payment_method TEXT NOT NULL CHECK (payment_method = 'cod'),
    subtotal_paise INTEGER NOT NULL,
    product_tax_paise INTEGER NOT NULL,
    shipping_paise INTEGER NOT NULL,
    shipping_tax_paise INTEGER NOT NULL,
    total_paise INTEGER NOT NULL,
    tracking_carrier TEXT NOT NULL DEFAULT '',
    tracking_number TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS order_items (
    id INTEGER PRIMARY KEY,
    order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    variant_id INTEGER NOT NULL REFERENCES variants(id),
    product_name TEXT NOT NULL,
    variant_label TEXT NOT NULL,
    sku TEXT NOT NULL DEFAULT '',
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    unit_price_paise INTEGER NOT NULL,
    tax_bps INTEGER NOT NULL,
    line_total_paise INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS order_created_at_idx ON orders(created_at DESC);
  CREATE INDEX IF NOT EXISTS order_status_idx ON orders(status);
`);

if (!db.prepare("PRAGMA table_info(orders)").all().some((column) => column.name === "discount_paise")) {
  db.exec("ALTER TABLE orders ADD COLUMN discount_paise INTEGER NOT NULL DEFAULT 0");
}
if (!db.prepare("PRAGMA table_info(order_items)").all().some((column) => column.name === "discount_paise")) {
  db.exec("ALTER TABLE order_items ADD COLUMN discount_paise INTEGER NOT NULL DEFAULT 0");
}

const now = new Date().toISOString();
db.prepare(`
  INSERT OR IGNORE INTO products (slug, name, description, ingredients_json, image_path, updated_at)
  VALUES (?, ?, ?, ?, ?, ?)
`).run(
  "royal-tea",
  "Qabila Royal Tea",
  "A robust CTC tea blend with green cardamom, rose petal, cinnamon, ginger and fennel.",
  JSON.stringify(["CTC Tea", "Green Cardamom Powder", "Rose Petal", "Cinnamon Powder", "Ginger Powder", "Fennel Powder"]),
  "/images/qabila-tea-packaging.jpeg",
  now,
);
const tea = db.prepare("SELECT id FROM products WHERE slug = ?").get("royal-tea");
db.prepare(`
  INSERT INTO variants (product_id, label, sku, price_paise, mrp_paise, tax_bps, stock, active, updated_at)
  SELECT ?, ?, NULL, NULL, NULL, NULL, 0, 0, ?
  WHERE NOT EXISTS (SELECT 1 FROM variants WHERE product_id = ?)
`).run(tea.id, "Pack size to be configured", now, tea.id);
db.prepare(`
  INSERT OR IGNORE INTO products (slug, name, description, ingredients_json, image_path, updated_at)
  VALUES (?, ?, ?, ?, ?, ?)
`).run(
  "premium-tea",
  "Qabila Premium Tea",
  "Premium tea, as shown on the supplied Qabila package. Ingredients and specifications are to be confirmed.",
  JSON.stringify([]),
  "/images/bestseller-premium-tea.jpeg",
  now,
);
const premiumTea = db.prepare("SELECT id FROM products WHERE slug = ?").get("premium-tea");
db.prepare(`
  INSERT INTO variants (product_id, label, sku, price_paise, mrp_paise, tax_bps, stock, active, updated_at)
  SELECT ?, ?, NULL, NULL, NULL, NULL, 0, 0, ?
  WHERE NOT EXISTS (SELECT 1 FROM variants WHERE product_id = ?)
`).run(premiumTea.id, "Pack size to be configured", now, premiumTea.id);
db.prepare(`
  INSERT OR IGNORE INTO products (slug, name, description, ingredients_json, image_path, updated_at)
  VALUES (?, ?, ?, ?, ?, ?)
`).run(
  "honey",
  "Qabila Honey",
  "Honey presented in a supplied Qabila jar. Product details are to be confirmed.",
  JSON.stringify([]),
  "/images/qabila-honey-jar.jpeg",
  now,
);
const honey = db.prepare("SELECT id FROM products WHERE slug = ?").get("honey");
db.prepare(`
  INSERT INTO variants (product_id, label, sku, price_paise, mrp_paise, tax_bps, stock, active, updated_at)
  SELECT ?, ?, NULL, NULL, NULL, NULL, 0, 0, ?
  WHERE NOT EXISTS (SELECT 1 FROM variants WHERE product_id = ?)
`).run(honey.id, "Pack size to be configured", now, honey.id);
for (const product of [
  { slug: "acacia-honey", name: "Qabila Acacia Honey", description: "Acacia honey from the Qabila collection.", image: "/images/bestseller-acacia-honey.jpeg" },
  { slug: "masala-chai", name: "Qabila Masala Chai Tea", description: "Masala chai from the Qabila collection.", image: "/images/bestseller-masala-chai.jpeg" },
  { slug: "forest-honey", name: "Raw Forest Honey", description: "Raw forest honey from the collection.", image: "/images/bestseller-forest-honey.jpeg" },
]) {
  db.prepare(`
    INSERT OR IGNORE INTO products (slug, name, description, ingredients_json, image_path, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(product.slug, product.name, product.description, JSON.stringify([]), product.image, now);
  const row = db.prepare("SELECT id FROM products WHERE slug = ?").get(product.slug);
  db.prepare(`
    INSERT INTO variants (product_id, label, sku, price_paise, mrp_paise, tax_bps, stock, active, updated_at)
    SELECT ?, ?, NULL, NULL, NULL, NULL, 0, 0, ?
    WHERE NOT EXISTS (SELECT 1 FROM variants WHERE product_id = ?)
  `).run(row.id, "Pack size to be configured", now, row.id);
}
db.prepare(`
  INSERT OR IGNORE INTO store_settings (id, updated_at) VALUES (1, ?)
`).run(now);

module.exports = { db };
