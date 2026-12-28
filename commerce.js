class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function requiredText(value, label, minLength, maxLength) {
  if (typeof value !== "string") throw new HttpError(400, `${label} is required.`);
  const text = value.trim();
  if (text.length < minLength || text.length > maxLength) {
    throw new HttpError(400, `${label} must be between ${minLength} and ${maxLength} characters.`);
  }
  return text;
}

function parseRupees(value, label, { optional = false, allowZero = false } = {}) {
  if (optional && (value === "" || value === null || value === undefined)) return null;
  const text = typeof value === "number" ? String(value) : value;
  if (typeof text !== "string" || !/^\d{1,8}(?:\.\d{1,2})?$/.test(text)) {
    throw new HttpError(400, `${label} must be a valid amount in rupees.`);
  }
  const [whole, fraction = ""] = text.split(".");
  const paise = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(paise) || paise > 1_000_000_000 || (!allowZero && paise === 0)) {
    throw new HttpError(400, `${label} is outside the allowed range.`);
  }
  return paise;
}

function parsePercent(value, label, { optional = false } = {}) {
  if (optional && (value === "" || value === null || value === undefined)) return null;
  const text = typeof value === "number" ? String(value) : value;
  if (typeof text !== "string" || !/^\d{1,2}(?:\.\d{1,2})?$/.test(text)) {
    throw new HttpError(400, `${label} must be a percentage from 0 to 28.`);
  }
  const [whole, fraction = ""] = text.split(".");
  const bps = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (bps > 2800) throw new HttpError(400, `${label} must be a percentage from 0 to 28.`);
  return bps;
}

function validateVariant(input) {
  if (!isRecord(input)) throw new HttpError(400, "Variant details are required.");
  const label = requiredText(input.label, "Pack size", 1, 60);
  const sku = typeof input.sku === "string" ? input.sku.trim().toUpperCase() : "";
  if (sku && !/^[A-Z0-9][A-Z0-9._/-]{1,39}$/.test(sku)) {
    throw new HttpError(400, "SKU must contain 2–40 letters, numbers, dots, underscores, slashes or hyphens.");
  }
  const pricePaise = parseRupees(input.price, "Selling price");
  const mrpPaise = parseRupees(input.mrp, "MRP", { optional: true });
  if (mrpPaise !== null && mrpPaise < pricePaise) {
    throw new HttpError(400, "MRP cannot be lower than the selling price.");
  }
  const taxBps = parsePercent(input.taxPercent, "Product tax rate");
  const stock = Number(input.stock);
  if (!Number.isInteger(stock) || stock < 0 || stock > 1_000_000) {
    throw new HttpError(400, "Stock must be a whole number from 0 to 1,000,000.");
  }
  return { label, sku: sku || null, pricePaise, mrpPaise, taxBps, stock, active: input.active === true };
}

function validateSettings(input) {
  if (!isRecord(input)) throw new HttpError(400, "Store settings are required.");
  const shippingFeePaise = parseRupees(input.shippingFee, "Shipping fee", { optional: true, allowZero: true });
  const freeShippingThresholdPaise = parseRupees(input.freeShippingThreshold, "Free-shipping threshold", { optional: true });
  const shippingTaxBps = parsePercent(input.shippingTaxPercent, "Shipping tax rate", { optional: true });
  const codMinimumPaise = parseRupees(input.codMinimum, "COD minimum", { allowZero: true });
  const codMaximumPaise = parseRupees(input.codMaximum, "COD maximum", { optional: true });
  if (codMaximumPaise !== null && codMaximumPaise < codMinimumPaise) {
    throw new HttpError(400, "COD maximum cannot be lower than the COD minimum.");
  }
  if (!Array.isArray(input.serviceablePincodes) || input.serviceablePincodes.length > 10000) {
    throw new HttpError(400, "Serviceable PIN codes must be provided as a list.");
  }
  const serviceablePincodes = [...new Set(input.serviceablePincodes.map((value) => {
    if (typeof value !== "string" || !/^\d{6}$/.test(value.trim())) {
      throw new HttpError(400, "Each serviceable PIN code must contain six digits.");
    }
    return value.trim();
  }))];
  return {
    shippingFeePaise,
    freeShippingThresholdPaise,
    shippingTaxBps,
    pricesIncludeTax: input.pricesIncludeTax === true,
    codEnabled: input.codEnabled === true,
    codMinimumPaise,
    codMaximumPaise,
    serviceablePincodes,
  };
}

function validateOrder(input) {
  if (!isRecord(input)) throw new HttpError(400, "Order details are required.");
  const customerName = requiredText(input.customerName, "Name", 2, 100);
  const email = requiredText(input.email, "Email", 3, 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, "Enter a valid email address.");
  const phone = requiredText(input.phone, "Mobile number", 10, 16).replace(/[\s-]/g, "");
  if (!/^(?:\+91)?[6-9]\d{9}$/.test(phone)) throw new HttpError(400, "Enter a valid Indian mobile number.");
  const addressLine = requiredText(input.addressLine, "Address", 8, 200);
  const addressLine2 = typeof input.addressLine2 === "string" ? input.addressLine2.trim().slice(0, 120) : "";
  const city = requiredText(input.city, "City", 2, 80);
  const state = requiredText(input.state, "State", 2, 80);
  const pincode = requiredText(input.pincode, "PIN code", 6, 6);
  if (!/^\d{6}$/.test(pincode)) throw new HttpError(400, "Enter a valid six-digit PIN code.");
  const deliveryInstructions = typeof input.deliveryInstructions === "string"
    ? input.deliveryInstructions.trim().slice(0, 300)
    : "";
  if (!Array.isArray(input.items) || input.items.length < 1 || input.items.length > 10) {
    throw new HttpError(400, "Your bag must contain between 1 and 10 product variants.");
  }
  const itemMap = new Map();
  for (const item of input.items) {
    if (!isRecord(item) || !Number.isInteger(item.variantId) || item.variantId < 1
      || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 10) {
      throw new HttpError(400, "Each bag item needs a valid variant and quantity.");
    }
    itemMap.set(item.variantId, (itemMap.get(item.variantId) || 0) + item.quantity);
  }
  for (const quantity of itemMap.values()) {
    if (quantity > 10) throw new HttpError(400, "The maximum quantity per variant is 10.");
  }
  return {
    customerName,
    email,
    phone,
    addressLine,
    addressLine2,
    city,
    state,
    pincode,
    deliveryInstructions,
    items: [...itemMap].map(([variantId, quantity]) => ({ variantId, quantity })),
  };
}

function calculateTax(amountPaise, taxBps, includesTax) {
  if (taxBps === 0) return 0;
  return includesTax
    ? Math.round(amountPaise * taxBps / (10000 + taxBps))
    : Math.round(amountPaise * taxBps / 10000);
}

module.exports = {
  HttpError,
  calculateTax,
  parsePercent,
  parseRupees,
  validateOrder,
  validateSettings,
  validateVariant,
};
