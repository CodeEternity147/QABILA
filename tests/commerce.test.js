const test = require("node:test");
const assert = require("node:assert/strict");
const { calculateTax, parsePercent, parseRupees, validateOrder, validateSettings, validateVariant } = require("../commerce");
const { calculateComboDiscount } = require("../public/combo");

test("discounts each tea and honey pair, including mixed variants and paise rounding", () => {
  const lines = [
    { variantId: 5, slug: "honey", unitPrice: 1001, quantity: 1 },
    { variantId: 3, slug: "royal-tea", unitPrice: 1999, quantity: 2 },
    { variantId: 4, slug: "honey", unitPrice: 1002, quantity: 1 },
    { variantId: 7, slug: "premium-tea", unitPrice: 1000, quantity: 1 },
  ];
  assert.deepEqual(calculateComboDiscount(lines), { discounts: [200, 800, 200, 0], pairs: 2 });
  assert.deepEqual(calculateComboDiscount(lines.slice(0, 1)), { discounts: [0], pairs: 0 });
  assert.deepEqual(calculateComboDiscount([
    { variantId: 1, slug: "royal-tea", unitPrice: 3, quantity: 1 },
    { variantId: 2, slug: "honey", unitPrice: 3, quantity: 1 },
  ]), { discounts: [1, 0], pairs: 1 });
});

test("parses rupees and percentage values without accepting excess precision", () => {
  assert.equal(parseRupees("19.5", "price"), 1950);
  assert.equal(parseRupees("0.00", "shipping", { allowZero: true }), 0);
  assert.equal(parseRupees("", "threshold", { optional: true }), null);
  assert.equal(parsePercent("5.00", "tax"), 500);
  assert.equal(parsePercent("0", "tax"), 0);
  assert.throws(() => parseRupees("1.234", "price"), /valid amount/);
  assert.throws(() => parsePercent("28.01", "tax"), /0 to 28/);
});

test("validates variants and rejects an MRP below the selling price", () => {
  const variant = validateVariant({
    label: "250 g",
    sku: "QAB-250-G",
    price: "199.00",
    mrp: "220",
    taxPercent: "5",
    stock: 7,
    active: true,
  });
  assert.equal(variant.pricePaise, 19900);
  assert.equal(variant.taxBps, 500);
  assert.equal(variant.active, true);
  assert.throws(() => validateVariant({
    label: "Pack",
    price: "200",
    mrp: "199",
    taxPercent: "0",
    stock: 1,
  }), /MRP cannot be lower/);
});

test("validates Indian delivery details and bounded bag quantities", () => {
  const order = validateOrder({
    customerName: "A Customer",
    email: "customer@example.in",
    phone: "+91 98765 43210",
    addressLine: "12 Example Road",
    city: "Jaunpur",
    state: "Uttar Pradesh",
    pincode: "222139",
    items: [{ variantId: 1, quantity: 2 }],
  });
  assert.equal(order.phone, "+919876543210");
  assert.equal(order.items[0].quantity, 2);
  assert.throws(() => validateOrder({
    customerName: "A Customer",
    email: "customer@example.in",
    phone: "1234567890",
    addressLine: "12 Example Road",
    city: "Jaunpur",
    state: "Uttar Pradesh",
    pincode: "222139",
    items: [{ variantId: 1, quantity: 2 }],
  }), /valid Indian mobile/);
  assert.throws(() => validateOrder({
    customerName: "A Customer",
    email: "customer@example.in",
    phone: "9876543210",
    addressLine: "12 Example Road",
    city: "Jaunpur",
    state: "Uttar Pradesh",
    pincode: "222139",
    items: [{ variantId: 1, quantity: 11 }],
  }), /quantity/);
});

test("requires usable PIN configuration and calculates inclusive tax", () => {
  const settings = validateSettings({
    shippingFee: "0",
    freeShippingThreshold: "",
    shippingTaxPercent: "0",
    pricesIncludeTax: true,
    codEnabled: true,
    codMinimum: "0",
    codMaximum: "",
    serviceablePincodes: ["222139", "222139"],
  });
  assert.equal(settings.serviceablePincodes.length, 1);
  assert.equal(calculateTax(10500, 500, true), 500);
  assert.throws(() => validateSettings({
    shippingFee: "0",
    shippingTaxPercent: "0",
    codMinimum: "0",
    serviceablePincodes: ["123"],
  }), /six digits/);
});
