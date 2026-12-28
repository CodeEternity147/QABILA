const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

function reservePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close((error) => error ? reject(error) : resolve(port));
    });
  });
}

function startServer(port, databasePath) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["server.js"], {
      cwd: path.resolve(__dirname, ".."),
      env: {
        ...process.env,
        PORT: String(port),
        QABILA_DB_PATH: databasePath,
        QABILA_ADMIN_PASSWORD: "test-password-123456789",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    const timeout = setTimeout(() => reject(new Error(`Store server did not start: ${output}`)), 8000);
    child.stdout.on("data", (chunk) => {
      output += chunk;
      if (output.includes("available at")) {
        clearTimeout(timeout);
        resolve(child);
      }
    });
    child.stderr.on("data", (chunk) => { output += chunk; });
    child.once("error", (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    child.once("exit", (code) => {
      if (code !== null && code !== 0) {
        clearTimeout(timeout);
        reject(new Error(`Store server exited with ${code}: ${output}`));
      }
    });
  });
}

function stopServer(child) {
  if (!child || child.exitCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    child.once("exit", resolve);
    child.kill("SIGTERM");
  });
}

async function request(base, route, { method = "GET", body, cookie, csrfToken, origin = base } = {}) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (cookie) headers.Cookie = cookie;
  if (csrfToken) headers["X-CSRF-Token"] = csrfToken;
  if (origin) headers.Origin = origin;
  const response = await fetch(`${base}${route}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json();
  return { response, data };
}

test("server supports secured product configuration, COD orders, stock and order transitions", async () => {
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "qabila-store-test-"));
  const port = await reservePort();
  const base = `http://127.0.0.1:${port}`;
  let child;
  try {
    child = await startServer(port, path.join(temporaryDirectory, "store.sqlite"));

    const storefront = await request(base, "/api/storefront");
    assert.equal(storefront.response.status, 200);
    const product = storefront.data.products.find((item) => item.slug === "royal-tea");
    assert.equal(product.variants[0].available, false);
    const premiumTea = storefront.data.products.find((item) => item.slug === "premium-tea");
    assert.equal(premiumTea.name, "Qabila Premium Tea");
    assert.equal(premiumTea.ingredients.length, 0);
    assert.match(premiumTea.image, /bestseller-premium-tea\.jpeg$/);
    for (const slug of ["acacia-honey", "masala-chai", "forest-honey"]) {
      const item = storefront.data.products.find((entry) => entry.slug === slug);
      assert.ok(item, `Expected ${slug} in the catalogue`);
      assert.equal(item.variants[0].available, false);
      assert.equal((await fetch(`${base}${item.image}`)).status, 200);
      assert.equal((await fetch(`${base}/products/${slug}`)).status, 200);
    }

    const deniedAdmin = await request(base, "/api/admin/orders");
    assert.equal(deniedAdmin.response.status, 401);
    const wrongOrigin = await request(base, "/api/admin/login", {
      method: "POST",
      origin: "https://attacker.example",
      body: { password: "test-password-123456789" },
    });
    assert.equal(wrongOrigin.response.status, 403);

    const login = await request(base, "/api/admin/login", {
      method: "POST",
      body: { password: "test-password-123456789" },
    });
    assert.equal(login.response.status, 200);
    const cookie = login.response.headers.get("set-cookie").split(";")[0];
    const csrfToken = login.data.csrfToken;
    const securityHeaders = await fetch(`${base}/`);
    assert.equal(securityHeaders.headers.get("x-frame-options"), "DENY");
    const logo = await fetch(`${base}/images/qabila-logo.png`);
    assert.equal(logo.status, 200);
    assert.equal(logo.headers.get("content-type"), "image/png");
    assert.equal((await fetch(`${base}/images/qabila-tea-packaging.jpeg`)).status, 200);
    assert.equal((await fetch(`${base}/images/qabila-premium-tea-box.jpeg`)).status, 200);
    assert.equal((await fetch(`${base}/package.json`)).status, 404);
    assert.equal((await fetch(`${base}/admin`)).status, 200);
    for (const route of ["/shop", "/about", "/contact", "/faq", "/privacy-policy", "/shipping-policy", "/return-policy", "/cancellation-policy", "/products/royal-tea", "/products/premium-tea", "/products/honey"]) {
      const page = await fetch(`${base}${route}`);
      assert.equal(page.status, 200, `Expected separate page ${route}`);
    }

    const settings = await request(base, "/api/admin/settings", {
      method: "PUT",
      cookie,
      csrfToken,
      body: {
        shippingFee: "20.00",
        freeShippingThreshold: "",
        shippingTaxPercent: "0",
        pricesIncludeTax: false,
        codEnabled: true,
        codMinimum: "0",
        codMaximum: "",
        serviceablePincodes: ["222139"],
      },
    });
    assert.equal(settings.response.status, 200);

    const variant = await request(base, `/api/admin/variants/${product.variants[0].id}`, {
      method: "PATCH",
      cookie,
      csrfToken,
      body: {
        label: "Pack size confirmed by admin",
        sku: "QAB-TEST-1",
        price: "100.50",
        mrp: "120.00",
        taxPercent: "0",
        stock: 3,
        active: true,
      },
    });
    assert.equal(variant.response.status, 200);
    const liveStorefront = await request(base, "/api/storefront");
    assert.equal(liveStorefront.data.products[0].variants[0].available, true);

    const orderInput = {
      customerName: "Test Customer",
      email: "customer@example.in",
      phone: "9876543210",
      addressLine: "12 Example Market Road",
      city: "Jaunpur",
      state: "Uttar Pradesh",
      pincode: "222139",
      items: [{ variantId: product.variants[0].id, quantity: 1 }],
    };
    const order = await request(base, "/api/orders", { method: "POST", body: orderInput });
    assert.equal(order.response.status, 201);
    assert.equal(order.data.total, 12050);

    const oversold = await request(base, "/api/orders", {
      method: "POST",
      body: { ...orderInput, items: [{ variantId: product.variants[0].id, quantity: 3 }] },
    });
    assert.equal(oversold.response.status, 409);

    const orders = await request(base, "/api/admin/orders", { cookie });
    assert.equal(orders.response.status, 200);
    assert.equal(orders.data.orders[0].orderCode, order.data.orderCode);
    assert.equal(orders.data.orders[0].items[0].quantity, 1);

    let update = await request(base, `/api/admin/orders/${orders.data.orders[0].id}`, {
      method: "PATCH", cookie, csrfToken, body: { status: "confirmed" },
    });
    assert.equal(update.response.status, 200);
    update = await request(base, `/api/admin/orders/${orders.data.orders[0].id}`, {
      method: "PATCH", cookie, csrfToken, body: { status: "packed" },
    });
    assert.equal(update.response.status, 200);
    const missingTracking = await request(base, `/api/admin/orders/${orders.data.orders[0].id}`, {
      method: "PATCH", cookie, csrfToken, body: { status: "shipped" },
    });
    assert.equal(missingTracking.response.status, 400);
    const shipped = await request(base, `/api/admin/orders/${orders.data.orders[0].id}`, {
      method: "PATCH",
      cookie,
      csrfToken,
      body: { status: "shipped", trackingCarrier: "Test Courier", trackingNumber: "TRACK123" },
    });
    assert.equal(shipped.response.status, 200);
    assert.equal(shipped.data.order.status, "shipped");

    const honey = storefront.data.products.find((item) => item.slug === "honey");
    const honeyVariant = await request(base, `/api/admin/variants/${honey.variants[0].id}`, {
      method: "PATCH", cookie, csrfToken,
      body: { label: "Honey pack", sku: "QAB-HONEY-TEST", price: "50.00", mrp: "", taxPercent: "10", stock: 3, active: true },
    });
    assert.equal(honeyVariant.response.status, 200);
    const comboOrder = await request(base, "/api/orders", {
      method: "POST",
      body: { ...orderInput, items: [
        { variantId: product.variants[0].id, quantity: 1 },
        { variantId: honey.variants[0].id, quantity: 1 },
      ] },
    });
    assert.equal(comboOrder.response.status, 201);
    assert.equal(comboOrder.data.total, 14440);
    const comboOrders = await request(base, "/api/admin/orders", { cookie });
    const savedCombo = comboOrders.data.orders.find((item) => item.orderCode === comboOrder.data.orderCode);
    assert.equal(savedCombo.subtotal, "150.50");
    assert.equal(savedCombo.discount, "30.10");
    assert.equal(savedCombo.productTax, "4.00");
    assert.equal(savedCombo.items.find((item) => item.product === "Qabila Royal Tea").discount, "20.10");
    assert.equal(savedCombo.items.find((item) => item.product === "Qabila Honey").discount, "10.00");

    await stopServer(child);
    child = await startServer(port, path.join(temporaryDirectory, "store.sqlite"));
    const restartedStorefront = await request(base, "/api/storefront");
    const restartedRoyalTea = restartedStorefront.data.products.find((item) => item.slug === "royal-tea");
    const restartedPremiumTea = restartedStorefront.data.products.find((item) => item.slug === "premium-tea");
    assert.equal(restartedRoyalTea.variants.length, 1);
    assert.equal(restartedRoyalTea.variants[0].stock, 1);
    const restartLogin = await request(base, "/api/admin/login", {
      method: "POST", body: { password: "test-password-123456789" },
    });
    const restartCookie = restartLogin.response.headers.get("set-cookie").split(";")[0];
    const persistedOrders = await request(base, "/api/admin/orders", { cookie: restartCookie });
    assert.equal(persistedOrders.data.orders.find((item) => item.orderCode === comboOrder.data.orderCode).discount, "30.10");
    assert.equal(restartedPremiumTea.variants.length, 1);
    assert.equal(restartedPremiumTea.ingredients.length, 0);
  } finally {
    await stopServer(child);
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});
