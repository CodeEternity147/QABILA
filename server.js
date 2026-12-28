const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { db } = require("./db");
const { calculateComboDiscount } = require("./public/combo");
const {
  HttpError,
  calculateTax,
  validateOrder,
  validateSettings,
  validateVariant,
} = require("./commerce");

const root = path.resolve(__dirname);
const port = Number(process.env.PORT) || 3000;
const host = process.env.HOST || "127.0.0.1";
const sessions = new Map();
const limits = new Map();
const sessionLifetime = 8 * 60 * 60 * 1000;
const statuses = new Set(["pending", "confirmed", "packed", "shipped", "delivered", "cancelled"]);
const transitions = {
  pending: new Set(["confirmed", "cancelled"]),
  confirmed: new Set(["packed", "cancelled"]),
  packed: new Set(["shipped"]),
  shipped: new Set(["delivered"]),
  delivered: new Set(),
  cancelled: new Set(),
};
const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".jpeg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".png": "image/png",
};

function json(response, status, payload, extraHeaders = {}) {
  response.writeHead(status, {
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    ...extraHeaders,
  });
  response.end(JSON.stringify(payload));
}

function fail(status, message) {
  throw new HttpError(status, message);
}

function readBody(request, limitBytes = 16 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let length = 0;
    request.on("data", (chunk) => {
      length += chunk.length;
      if (length > limitBytes) {
        reject(new HttpError(413, "Request body is too large."));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => {
      if (length === 0) {
        reject(new HttpError(400, "A JSON request body is required."));
        return;
      }
      if (!String(request.headers["content-type"] || "").toLowerCase().startsWith("application/json")) {
        reject(new HttpError(415, "Content-Type must be application/json."));
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new HttpError(400, "Request body must contain valid JSON."));
      }
    });
    request.on("error", reject);
  });
}

function requireSameOrigin(request) {
  const origin = request.headers.origin;
  if (!origin) fail(403, "A same-origin request is required.");
  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    fail(403, "A same-origin request is required.");
  }
  if (!["http:", "https:"].includes(parsed.protocol) || parsed.host !== request.headers.host) {
    fail(403, "A same-origin request is required.");
  }
}

function rateLimit(request, key, max, windowMs) {
  const address = request.socket.remoteAddress || "unknown";
  const now = Date.now();
  const id = `${key}:${address}`;
  const state = limits.get(id);
  if (!state || state.resetAt <= now) {
    limits.set(id, { count: 1, resetAt: now + windowMs });
    return;
  }
  state.count += 1;
  if (state.count > max) fail(429, "Too many requests. Please try again later.");
}

function cookieOptions(request) {
  const secure = process.env.QABILA_COOKIE_SECURE === "true"
    || (process.env.NODE_ENV === "production" && Boolean(request.socket.encrypted));
  return `HttpOnly; SameSite=Strict; Path=/; Max-Age=${Math.floor(sessionLifetime / 1000)}${secure ? "; Secure" : ""}`;
}

function getSession(request) {
  const cookie = String(request.headers.cookie || "");
  const match = cookie.split(";").map((part) => part.trim()).find((part) => part.startsWith("qabila_admin="));
  if (!match) return null;
  const token = match.slice("qabila_admin=".length);
  const session = sessions.get(token);
  if (!session) return null;
  if (session.expiresAt <= Date.now()) {
    sessions.delete(token);
    return null;
  }
  session.expiresAt = Date.now() + sessionLifetime;
  return { token, ...session };
}

function requireAdmin(request, body) {
  const session = getSession(request);
  if (!session) fail(401, "Please sign in to the admin panel.");
  if (!body || request.headers["x-csrf-token"] !== session.csrfToken) {
    fail(403, "The admin security token is missing or invalid.");
  }
  return session;
}

function amountToRupees(paise) {
  return paise === null || paise === undefined ? null : (paise / 100).toFixed(2);
}

function mapVariant(row) {
  return {
    id: row.id,
    label: row.label,
    sku: row.sku || "",
    price: amountToRupees(row.price_paise),
    mrp: amountToRupees(row.mrp_paise),
    taxPercent: row.tax_bps === null ? null : (row.tax_bps / 100).toFixed(2),
    stock: row.stock,
    active: Boolean(row.active),
    available: Boolean(row.active && row.price_paise > 0 && row.stock > 0 && row.tax_bps !== null),
  };
}

function mapProduct(row, variants) {
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    ingredients: JSON.parse(row.ingredients_json),
    image: row.image_path,
    active: Boolean(row.active),
    variants: variants.map(mapVariant),
  };
}

function getProducts({ includeInactive = false } = {}) {
  const where = includeInactive ? "" : "WHERE active = 1";
  const products = db.prepare(`SELECT * FROM products ${where} ORDER BY id`).all();
  const variants = db.prepare("SELECT * FROM variants ORDER BY id").all();
  return products.map((product) => mapProduct(product, variants.filter((variant) => variant.product_id === product.id)));
}

function getSettingsRow() {
  return db.prepare("SELECT * FROM store_settings WHERE id = 1").get();
}

function mapSettings(row) {
  return {
    shippingFee: amountToRupees(row.shipping_fee_paise),
    freeShippingThreshold: amountToRupees(row.free_shipping_threshold_paise),
    shippingTaxPercent: row.shipping_tax_bps === null ? null : (row.shipping_tax_bps / 100).toFixed(2),
    pricesIncludeTax: Boolean(row.prices_include_tax),
    codEnabled: Boolean(row.cod_enabled),
    codMinimum: amountToRupees(row.cod_minimum_paise),
    codMaximum: amountToRupees(row.cod_maximum_paise),
    serviceablePincodes: JSON.parse(row.serviceable_pincodes_json),
  };
}

function insertVariant(productId, input) {
  const variant = validateVariant(input);
  const now = new Date().toISOString();
  const result = db.prepare(`
    INSERT INTO variants (product_id, label, sku, price_paise, mrp_paise, tax_bps, stock, active, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    productId,
    variant.label,
    variant.sku,
    variant.pricePaise,
    variant.mrpPaise,
    variant.taxBps,
    variant.stock,
    Number(variant.active),
    now,
  );
  return Number(result.lastInsertRowid);
}

function productSlug(name) {
  return name.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
}

function validateProduct(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) fail(400, "Product details are required.");
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const description = typeof input.description === "string" ? input.description.trim() : "";
  if (name.length < 2 || name.length > 100) fail(400, "Product name must be between 2 and 100 characters.");
  if (description.length < 5 || description.length > 1000) fail(400, "Description must be between 5 and 1,000 characters.");
  if (!Array.isArray(input.ingredients) || input.ingredients.length > 30
    || input.ingredients.some((item) => typeof item !== "string" || item.trim().length < 1 || item.trim().length > 100)) {
    fail(400, "Provide up to 30 ingredient names, each no longer than 100 characters.");
  }
  const image = input.image;
  if (![
    "/images/qabila-tea-packaging.jpeg",
    "/images/qabila-premium-tea-box.jpeg",
    "/images/qabila-honey-jar.jpeg",
    "/images/qabila-royal-tea-campaign.jpeg",
  ].includes(image)) {
    fail(400, "Choose one of the supplied Qabila product images.");
  }
  return { name, description, ingredients: input.ingredients.map((item) => item.trim()), image };
}

function getOrderLines(items, settings) {
  let subtotal = 0;
  let productTax = 0;
  const lines = [];
  for (const item of items) {
    const variant = db.prepare(`
      SELECT v.*, p.name AS product_name, p.slug AS product_slug, p.active AS product_active
      FROM variants v JOIN products p ON p.id = v.product_id
      WHERE v.id = ?
    `).get(item.variantId);
    if (!variant || !variant.active || !variant.product_active || variant.price_paise === null) {
      fail(409, "A product in your bag is no longer available.");
    }
    if (variant.stock < item.quantity) fail(409, `${variant.label} has only ${variant.stock} available.`);
    if (variant.tax_bps === null) fail(409, "Product tax details are not configured yet.");
    const lineSubtotal = variant.price_paise * item.quantity;
    subtotal += lineSubtotal;
    lines.push({
      variant,
      quantity: item.quantity,
      lineSubtotal,
    });
  }
  const { discounts } = calculateComboDiscount(lines.map((line) => ({
    variantId: line.variant.id,
    slug: line.variant.product_slug,
    unitPrice: line.variant.price_paise,
    quantity: line.quantity,
  })));
  let discount = 0;
  lines.forEach((line, index) => {
    line.discount = discounts[index];
    discount += line.discount;
    const discountedSubtotal = line.lineSubtotal - line.discount;
    line.lineTax = calculateTax(discountedSubtotal, line.variant.tax_bps, Boolean(settings.prices_include_tax));
    productTax += line.lineTax;
    line.lineTotal = discountedSubtotal + (settings.prices_include_tax ? 0 : line.lineTax);
  });
  if (settings.shipping_fee_paise === null) fail(409, "Shipping charges are not configured yet.");
  if (settings.shipping_tax_bps === null) fail(409, "Shipping tax details are not configured yet.");
  const freeShipping = settings.free_shipping_threshold_paise !== null
    && subtotal - discount >= settings.free_shipping_threshold_paise;
  const shipping = freeShipping ? 0 : settings.shipping_fee_paise;
  const shippingTax = calculateTax(shipping, settings.shipping_tax_bps, Boolean(settings.prices_include_tax));
  const total = subtotal - discount + shipping
    + (settings.prices_include_tax ? 0 : productTax + shippingTax);
  return { lines, subtotal, discount, productTax, shipping, shippingTax, total };
}

function createOrder(input) {
  const order = validateOrder(input);
  const settings = getSettingsRow();
  if (!settings.cod_enabled) fail(409, "Cash on Delivery is not enabled yet.");
  if (!JSON.parse(settings.serviceable_pincodes_json).includes(order.pincode)) {
    fail(409, "Delivery is not configured for this PIN code.");
  }
  const totals = getOrderLines(order.items, settings);
  if (totals.total < settings.cod_minimum_paise
    || (settings.cod_maximum_paise !== null && totals.total > settings.cod_maximum_paise)) {
    fail(409, "This order total is outside the configured Cash on Delivery range.");
  }

  const now = new Date().toISOString();
  const orderCode = `QBL-${now.slice(2, 10).replace(/-/g, "")}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const line of totals.lines) {
      const inventory = db.prepare("UPDATE variants SET stock = stock - ?, updated_at = ? WHERE id = ? AND stock >= ?")
        .run(line.quantity, now, line.variant.id, line.quantity);
      if (inventory.changes !== 1) fail(409, `${line.variant.label} just went out of stock.`);
    }
    db.prepare(`
      INSERT INTO orders (
        order_code, customer_name, email, phone, address_line, address_line_2, city, state, pincode,
        delivery_instructions, payment_method, subtotal_paise, product_tax_paise, shipping_paise,
        shipping_tax_paise, total_paise, created_at, updated_at, discount_paise
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'cod', ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      orderCode, order.customerName, order.email, order.phone, order.addressLine, order.addressLine2,
      order.city, order.state, order.pincode, order.deliveryInstructions, totals.subtotal, totals.productTax,
      totals.shipping, totals.shippingTax, totals.total, now, now, totals.discount,
    );
    const orderId = Number(db.prepare("SELECT id FROM orders WHERE order_code = ?").get(orderCode).id);
    const insertItem = db.prepare(`
      INSERT INTO order_items (order_id, variant_id, product_name, variant_label, sku, quantity, unit_price_paise, tax_bps, line_total_paise, discount_paise)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const line of totals.lines) {
      insertItem.run(
        orderId, line.variant.id, line.variant.product_name, line.variant.label, line.variant.sku || "",
        line.quantity, line.variant.price_paise, line.variant.tax_bps, line.lineTotal, line.discount,
      );
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
  return { orderCode, status: "pending", paymentMethod: "cod", total: totals.total };
}

function adminOverview() {
  const totals = db.prepare(`
    SELECT COUNT(*) AS order_count,
      COALESCE(SUM(CASE WHEN status != 'cancelled' THEN total_paise ELSE 0 END), 0) AS revenue_paise,
      SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_count,
      SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END) AS delivered_count
    FROM orders
  `).get();
  const productCount = db.prepare("SELECT COUNT(*) AS count FROM products WHERE active = 1").get().count;
  const lowStock = db.prepare(`
    SELECT p.name, v.label, v.stock FROM variants v JOIN products p ON p.id = v.product_id
    WHERE p.active = 1 AND v.active = 1 AND v.stock <= 5 ORDER BY v.stock ASC LIMIT 10
  `).all();
  return { ...totals, revenue: amountToRupees(totals.revenue_paise), productCount, lowStock };
}

function listOrders() {
  const orders = db.prepare("SELECT * FROM orders ORDER BY created_at DESC LIMIT 200").all();
  const itemQuery = db.prepare("SELECT * FROM order_items WHERE order_id = ? ORDER BY id");
  return orders.map((order) => ({
    id: order.id,
    orderCode: order.order_code,
    customerName: order.customer_name,
    email: order.email,
    phone: order.phone,
    address: [order.address_line, order.address_line_2, order.city, order.state, order.pincode].filter(Boolean).join(", "),
    pincode: order.pincode,
    deliveryInstructions: order.delivery_instructions,
    status: order.status,
    paymentMethod: order.payment_method,
    subtotal: amountToRupees(order.subtotal_paise),
    discount: amountToRupees(order.discount_paise),
    productTax: amountToRupees(order.product_tax_paise),
    shipping: amountToRupees(order.shipping_paise),
    shippingTax: amountToRupees(order.shipping_tax_paise),
    total: amountToRupees(order.total_paise),
    trackingCarrier: order.tracking_carrier,
    trackingNumber: order.tracking_number,
    createdAt: order.created_at,
    items: itemQuery.all(order.id).map((item) => ({
      product: item.product_name,
      variant: item.variant_label,
      sku: item.sku,
      quantity: item.quantity,
      unitPrice: amountToRupees(item.unit_price_paise),
      discount: amountToRupees(item.discount_paise),
    })),
  }));
}

function routePath(url) {
  try {
    return new URL(url, "http://localhost").pathname;
  } catch {
    fail(400, "Invalid request URL.");
  }
}

async function handleApi(request, response, pathname) {
  if (request.method === "GET" && pathname === "/api/storefront") {
    return json(response, 200, { products: getProducts(), settings: mapSettings(getSettingsRow()) });
  }
  if (request.method === "POST" && pathname === "/api/orders") {
    requireSameOrigin(request);
    rateLimit(request, "order", 12, 60 * 60 * 1000);
    const body = await readBody(request);
    const result = createOrder(body);
    return json(response, 201, result);
  }
  if (request.method === "GET" && pathname === "/api/admin/session") {
    const session = getSession(request);
    return json(response, 200, { authenticated: Boolean(session), csrfToken: session?.csrfToken || null });
  }
  if (request.method === "POST" && pathname === "/api/admin/login") {
    requireSameOrigin(request);
    rateLimit(request, "admin-login", 8, 15 * 60 * 1000);
    const body = await readBody(request);
    const configuredPassword = process.env.QABILA_ADMIN_PASSWORD || "";
    if (configuredPassword.length < 16) fail(503, "Admin access is not configured. Set QABILA_ADMIN_PASSWORD to at least 16 characters.");
    const supplied = typeof body.password === "string" ? Buffer.from(body.password) : Buffer.alloc(0);
    const expected = Buffer.from(configuredPassword);
    const matches = supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
    if (!matches) fail(401, "The admin password is incorrect.");
    const token = crypto.randomBytes(32).toString("base64url");
    const csrfToken = crypto.randomBytes(24).toString("base64url");
    sessions.set(token, { csrfToken, expiresAt: Date.now() + sessionLifetime });
    return json(response, 200, { authenticated: true, csrfToken }, {
      "Set-Cookie": `qabila_admin=${token}; ${cookieOptions(request)}`,
    });
  }
  if (request.method === "POST" && pathname === "/api/admin/logout") {
    const body = await readBody(request);
    const session = requireAdmin(request, body);
    sessions.delete(session.token);
    return json(response, 200, { authenticated: false }, {
      "Set-Cookie": "qabila_admin=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0",
    });
  }

  if (pathname.startsWith("/api/admin/")) {
    let session = getSession(request);
    let body;
    if (["POST", "PUT", "PATCH", "DELETE"].includes(request.method)) {
      requireSameOrigin(request);
      body = await readBody(request);
      session = requireAdmin(request, body);
    } else if (request.method !== "GET") {
      return json(response, 405, { error: "Method not allowed." }, { Allow: "GET, POST, PATCH" });
    }
    if (!session) fail(401, "Please sign in to the admin panel.");

    if (request.method === "GET" && pathname === "/api/admin/overview") {
      return json(response, 200, adminOverview());
    }
    if (request.method === "GET" && pathname === "/api/admin/products") {
      return json(response, 200, { products: getProducts({ includeInactive: true }), settings: mapSettings(getSettingsRow()) });
    }
    if (request.method === "POST" && pathname === "/api/admin/products") {
      const product = validateProduct(body);
      if (!Array.isArray(body.variants) || body.variants.length < 1 || body.variants.length > 20) {
        fail(400, "Add at least one product pack size.");
      }
      const slug = productSlug(product.name);
      if (!slug) fail(400, "Product name must include letters or numbers.");
      const now = new Date().toISOString();
      db.exec("BEGIN IMMEDIATE");
      try {
        const inserted = db.prepare(`
          INSERT INTO products (slug, name, description, ingredients_json, image_path, active, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(slug, product.name, product.description, JSON.stringify(product.ingredients), product.image, Number(body.active !== false), now);
        const productId = Number(inserted.lastInsertRowid);
        body.variants.forEach((variant) => insertVariant(productId, variant));
        db.exec("COMMIT");
        return json(response, 201, { product: getProducts({ includeInactive: true }).find((item) => item.id === productId) });
      } catch (error) {
        db.exec("ROLLBACK");
        if (error.code === "SQLITE_CONSTRAINT_UNIQUE") fail(409, "A product with that name or SKU already exists.");
        throw error;
      }
    }
    const productMatch = pathname.match(/^\/api\/admin\/products\/(\d+)$/);
    if (request.method === "PATCH" && productMatch) {
      const product = validateProduct(body);
      const result = db.prepare(`
        UPDATE products SET name = ?, description = ?, ingredients_json = ?, image_path = ?, active = ?, updated_at = ?
        WHERE id = ?
      `).run(product.name, product.description, JSON.stringify(product.ingredients), product.image, Number(body.active === true), new Date().toISOString(), Number(productMatch[1]));
      if (result.changes !== 1) fail(404, "Product not found.");
      return json(response, 200, { product: getProducts({ includeInactive: true }).find((item) => item.id === Number(productMatch[1])) });
    }
    if (request.method === "PUT" && pathname === "/api/admin/settings") {
      const settings = validateSettings(body);
      db.prepare(`
        UPDATE store_settings SET shipping_fee_paise = ?, free_shipping_threshold_paise = ?, shipping_tax_bps = ?,
          prices_include_tax = ?, cod_enabled = ?, cod_minimum_paise = ?, cod_maximum_paise = ?,
          serviceable_pincodes_json = ?, updated_at = ? WHERE id = 1
      `).run(
        settings.shippingFeePaise, settings.freeShippingThresholdPaise, settings.shippingTaxBps,
        Number(settings.pricesIncludeTax), Number(settings.codEnabled), settings.codMinimumPaise,
        settings.codMaximumPaise, JSON.stringify(settings.serviceablePincodes), new Date().toISOString(),
      );
      return json(response, 200, { settings: mapSettings(getSettingsRow()) });
    }
    const newVariantMatch = pathname.match(/^\/api\/admin\/products\/(\d+)\/variants$/);
    if (request.method === "POST" && newVariantMatch) {
      const productId = Number(newVariantMatch[1]);
      if (!db.prepare("SELECT id FROM products WHERE id = ?").get(productId)) fail(404, "Product not found.");
      try {
        const variantId = insertVariant(productId, body);
        return json(response, 201, { variant: mapVariant(db.prepare("SELECT * FROM variants WHERE id = ?").get(variantId)) });
      } catch (error) {
        if (error.code === "SQLITE_CONSTRAINT_UNIQUE") fail(409, "That SKU is already in use.");
        throw error;
      }
    }
    const variantMatch = pathname.match(/^\/api\/admin\/variants\/(\d+)$/);
    if (request.method === "PATCH" && variantMatch) {
      const variant = validateVariant(body);
      try {
        const result = db.prepare(`
          UPDATE variants SET label = ?, sku = ?, price_paise = ?, mrp_paise = ?, tax_bps = ?, stock = ?, active = ?, updated_at = ?
          WHERE id = ?
        `).run(
          variant.label, variant.sku, variant.pricePaise, variant.mrpPaise, variant.taxBps,
          variant.stock, Number(variant.active), new Date().toISOString(), Number(variantMatch[1]),
        );
        if (result.changes !== 1) fail(404, "Pack size not found.");
        return json(response, 200, { variant: mapVariant(db.prepare("SELECT * FROM variants WHERE id = ?").get(Number(variantMatch[1]))) });
      } catch (error) {
        if (error.code === "SQLITE_CONSTRAINT_UNIQUE") fail(409, "That SKU is already in use.");
        if (error.code === "SQLITE_CONSTRAINT_CHECK") fail(400, "MRP must not be less than the selling price.");
        throw error;
      }
    }
    if (request.method === "GET" && pathname === "/api/admin/orders") {
      return json(response, 200, { orders: listOrders() });
    }
    const orderMatch = pathname.match(/^\/api\/admin\/orders\/(\d+)$/);
    if (request.method === "PATCH" && orderMatch) {
      const id = Number(orderMatch[1]);
      const order = db.prepare("SELECT id, status FROM orders WHERE id = ?").get(id);
      if (!order) fail(404, "Order not found.");
      if (!statuses.has(body.status) || !transitions[order.status].has(body.status)) {
        fail(409, `Cannot move an order from ${order.status} to ${String(body.status)}.`);
      }
      const carrier = typeof body.trackingCarrier === "string" ? body.trackingCarrier.trim().slice(0, 80) : "";
      const trackingNumber = typeof body.trackingNumber === "string" ? body.trackingNumber.trim().slice(0, 100) : "";
      if (body.status === "shipped" && (!carrier || !trackingNumber)) {
        fail(400, "Add a courier and tracking number before marking an order shipped.");
      }
      db.prepare("UPDATE orders SET status = ?, tracking_carrier = ?, tracking_number = ?, updated_at = ? WHERE id = ?")
        .run(body.status, carrier, trackingNumber, new Date().toISOString(), id);
      return json(response, 200, { order: listOrders().find((item) => item.id === id) });
    }
    return json(response, 404, { error: "Admin endpoint not found." });
  }
  return json(response, 404, { error: "API endpoint not found." });
}

function staticFile(pathname) {
  if (/^\/products\/[a-z0-9-]+\/?$/.test(pathname)) return path.join(root, "product.html");
  const files = {
    "/": "index.html",
    "/admin": "admin.html",
    "/admin/": "admin.html",
    "/index.html": "index.html",
    "/admin.html": "admin.html",
    "/styles.css": "styles.css",
    "/admin.css": "admin.css",
    "/pages.css": "pages.css",
    "/product.css": "product.css",
    "/preloader.css": "public/preloader.css",
    "/preloader.js": "public/preloader.js",
    "/combo.js": "public/combo.js",
    "/catalog-preview.js": "public/catalog-preview.js",
    "/app.js": "public/app.js",
    "/admin.js": "public/admin.js",
    "/info.js": "public/info.js",
    "/product.js": "public/product.js",
    "/public/app.js": "public/app.js",
    "/public/admin.js": "public/admin.js",
    "/public/info.js": "public/info.js",
    "/public/product.js": "public/product.js",
    "/shop": "shop.html",
    "/shop.html": "shop.html",
    "/about": "about.html",
    "/about.html": "about.html",
    "/pages/about-us": "about.html",
    "/pages/our-story": "about.html",
    "/our-story": "about.html",
    "/contact": "contact.html",
    "/contact.html": "contact.html",
    "/pages/contact-us": "contact.html",
    "/faq": "faq.html",
    "/faq.html": "faq.html",
    "/pages/faq": "faq.html",
    "/product": "product.html",
    "/product.html": "product.html",
    "/products/royal-tea": "product.html",
    "/products/premium-tea": "product.html",
    "/products/honey": "product.html",
    "/privacy-policy": "policy.html",
    "/pages/privacy-policy": "policy.html",
    "/shipping-policy": "policy.html",
    "/return-policy": "policy.html",
    "/cancellation-policy": "policy.html",
    "/product.css": "product.css",
    "/product.js": "public/product.js",
    "/pages.css": "pages.css",
    "/info.js": "public/info.js",
    "/shop": "shop.html",
    "/shop.html": "shop.html",
    "/products/royal-tea": "product.html",
    "/products/premium-tea": "product.html",
    "/product": "product.html",
    "/product.html": "product.html",
    "/pages/about-us": "about.html",
    "/about": "about.html",
    "/pages/our-story": "about.html",
    "/our-story": "about.html",
    "/contact": "contact.html",
    "/pages/contact-us": "contact.html",
    "/faq": "faq.html",
    "/pages/faq": "faq.html",
    "/faq.html": "faq.html",
    "/contact.html": "contact.html",
    "/about.html": "about.html",
    "/shop.html": "shop.html",
    "/policy.html": "policy.html",
    "/privacy": "policy.html",
    "/privacy-policy": "policy.html",
    "/pages/privacy-policy": "policy.html",
    "/shipping-policy": "policy.html",
    "/return-policy": "policy.html",
    "/cancellation-policy": "policy.html",
    "/images/qabila-tea-packaging.jpeg": "public/images/qabila-tea-packaging.jpeg",
    "/images/qabila-tea-ingredients.jpeg": "public/images/qabila-tea-ingredients.jpeg",
    "/images/qabila-premium-tea-box.jpeg": "public/images/qabila-premium-tea-box.jpeg",
    "/images/qabila-honey-jar.jpeg": "public/images/qabila-honey-jar.jpeg",
    "/images/qabila-royal-tea-campaign.jpeg": "public/images/qabila-royal-tea-campaign.jpeg",
    "/images/qabila-logo.png": "public/images/qabila-logo.png",
    "/images/codeeternity-logo.png": "public/images/codeeternity-logo.png",
    "/images/qabila-royal-composition.png": "public/images/qabila-royal-composition.png",
    "/images/qabila-tea-lifestyle-1.png": "public/images/qabila-tea-lifestyle-1.png",
    "/images/qabila-honey-lifestyle-1.png": "public/images/qabila-honey-lifestyle-1.png",
    "/images/qabila-pantry-lifestyle-1.png": "public/images/qabila-pantry-lifestyle-1.png",
    "/images/qabila-tea-honey-lifestyle-1.png": "public/images/qabila-tea-honey-lifestyle-1.png",
    "/images/bestseller-premium-tea.jpeg": "public/images/bestseller-premium-tea.jpeg",
    "/images/bestseller-forest-honey.jpeg": "public/images/bestseller-forest-honey.jpeg",
    "/images/bestseller-acacia-honey.jpeg": "public/images/bestseller-acacia-honey.jpeg",
    "/images/bestseller-masala-chai.jpeg": "public/images/bestseller-masala-chai.jpeg",
  };
  const relative = files[pathname];
  if (!relative) return null;
  return path.join(root, relative);
}

const server = http.createServer(async (request, response) => {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("X-Frame-Options", "DENY");
  response.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  response.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  response.setHeader("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self'; connect-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'");

  try {
    const pathname = routePath(request.url);
    if (pathname.startsWith("/api/")) {
      await handleApi(request, response, pathname);
      return;
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405, { Allow: "GET, HEAD" }).end("Method not allowed.");
      return;
    }
    const filePath = staticFile(pathname);
    if (!filePath) {
      response.writeHead(404).end("Not found");
      return;
    }
    const contentType = mimeTypes[path.extname(filePath).toLowerCase()];
    fs.stat(filePath, (error, stats) => {
      if (error || !stats.isFile()) {
        response.writeHead(404).end("Not found");
        return;
      }
      response.writeHead(200, {
        "Cache-Control": "no-cache",
        "Content-Type": contentType,
      });
      if (request.method === "HEAD") response.end();
      else fs.createReadStream(filePath).pipe(response);
    });
  } catch (error) {
    if (response.headersSent || response.destroyed) return;
    if (error instanceof HttpError) {
      json(response, error.status, { error: error.message });
      return;
    }
    console.error("Request failed:", error);
    json(response, 500, { error: "The request could not be completed. Please try again." });
  }
});

function start() {
  server.listen(port, host, () => {
    console.log(`Qabila storefront available at http://localhost:${port}`);
    console.log(`Listening on ${host}:${port}`);
    console.log(`Commerce database: ${path.relative(root, path.resolve(__dirname, process.env.QABILA_DB_PATH || "data/qabila.sqlite"))}`);
  });
}

if (require.main === module) start();

const httpHandler = (request, response) => server.emit("request", request, response);
module.exports = httpHandler;

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
