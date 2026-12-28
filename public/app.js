const CART_KEY = "qabila-bag-v2";
const WISHLIST_KEY = "qabila-wishlist-v1";
const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });

const bagCount = document.querySelector(".bag-count");
const drawer = document.querySelector(".bag-drawer");
const backdrop = document.querySelector(".drawer-backdrop");
const drawerItems = document.querySelector(".drawer-items");
const emptyBag = document.querySelector(".empty-bag");
const drawerFooter = document.querySelector(".drawer-footer");
const bagView = document.querySelector(".bag-view");
const checkoutView = document.querySelector(".checkout-view");
const orderSuccess = document.querySelector(".order-success");
const toast = document.querySelector(".toast");
let toastTimeout;
let storefront = { products: [], settings: null };
let cart = readStorage(CART_KEY, {});
let wishlist = readStorage(WISHLIST_KEY, []);
let selectedVariantId = null;
let productQuantity = 1;
let selectedProduct = null;

if (!cart || typeof cart !== "object" || Array.isArray(cart)) cart = {};
cart = Object.fromEntries(Object.entries(cart).filter(([id, quantity]) => /^\d+$/.test(id) && Number.isInteger(quantity) && quantity > 0 && quantity <= 100));
if (!Array.isArray(wishlist)) wishlist = [];
wishlist = [...new Set(wishlist.filter((slug) => typeof slug === "string"))];

function readStorage(key, fallback) {
  try {
    const stored = localStorage.getItem(key);
    return stored ? JSON.parse(stored) : fallback;
  } catch (error) {
    console.error(`Unable to read ${key} from local storage.`, error);
    return fallback;
  }
}

function saveStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (error) {
    console.error(`Unable to save ${key} to local storage.`, error);
    showToast("Your browser could not save this change. Check its storage settings.");
    return false;
  }
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("is-visible");
  window.clearTimeout(toastTimeout);
  toastTimeout = window.setTimeout(() => toast.classList.remove("is-visible"), 3600);
}

const revealObserver = "IntersectionObserver" in window
  ? new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          revealObserver.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12, rootMargin: "0px 0px -5% 0px" })
  : null;

document.querySelectorAll("[data-reveal]").forEach((node, index) => {
  if (!revealObserver) node.classList.add("is-visible");
  else {
    if (node.classList.contains("hero-copy")) node.style.transitionDelay = "80ms";
    revealObserver.observe(node);
  }
});

const header = document.querySelector(".site-header");
let headerObserverAnchor = document.querySelector(".brand-statement");
if ("IntersectionObserver" in window && headerObserverAnchor) {
  const headerObserver = new IntersectionObserver(([entry]) => {
    header.classList.toggle("is-sticky", !entry.isIntersecting);
  }, { threshold: 0 });
  headerObserver.observe(headerObserverAnchor);
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

function parsePaise(value) {
  if (value === null || value === undefined || value === "") return null;
  const [whole, fraction = ""] = String(value).split(".");
  if (!/^\d+$/.test(whole) || !/^\d{0,2}$/.test(fraction)) return null;
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

function parseBasisPoints(value) {
  if (value === null || value === undefined || value === "") return null;
  const [whole, fraction = ""] = String(value).split(".");
  if (!/^\d+$/.test(whole) || !/^\d{0,2}$/.test(fraction)) return null;
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

function money(paise) {
  return currency.format(paise / 100);
}

function getVariant(id) {
  for (const product of storefront.products) {
    const variant = product.variants.find((item) => String(item.id) === String(id));
    if (variant) return { ...variant, product };
  }
  return null;
}

function getRoyalTea() {
  return storefront.products.find((product) => product.slug === "royal-tea") || null;
}

function totalItems() {
  return Object.values(cart).reduce((total, quantity) => total + quantity, 0);
}

function productPrice(variant) {
  const price = parsePaise(variant.price);
  return price === null ? "Price to be confirmed" : money(price);
}

function variantState(variant) {
  if (!variant) return "Choose a pack size.";
  if (!variant.active) return "This pack size is not available to order.";
  if (parsePaise(variant.price) === null) return "Price has not been configured.";
  if (parseBasisPoints(variant.taxPercent) === null) return "Tax details have not been configured.";
  if (variant.stock <= 0) return "Currently out of stock.";
  return `In stock · ${variant.stock} available`;
}

function setVariantSelect(select, variants, currentId) {
  select.replaceChildren();
  for (const variant of variants) {
    const option = document.createElement("option");
    option.value = String(variant.id);
    option.textContent = `${variant.label}${variant.available ? ` · ${productPrice(variant)}` : " · unavailable"}`;
    option.disabled = !variant.active;
    select.append(option);
  }
  const current = variants.find((variant) => String(variant.id) === String(currentId)) || variants[0];
  if (current) select.value = String(current.id);
  select.disabled = variants.length === 0;
  return current || null;
}

function renderFeaturedProduct() {
  const product = getRoyalTea();
  selectedProduct = product;
  if (!product) {
    const stockMessage = document.querySelector("#stock-message");
    if (stockMessage) stockMessage.textContent = "No featured product is currently published.";
    return;
  }
  const featuredName = document.querySelector(".featured-copy h2");
  if (featuredName) featuredName.innerHTML = `${escapeHtml(product.name)}<br><em>A royal experience.</em>`;
  const featuredDescription = document.querySelector(".featured-description");
  if (featuredDescription) featuredDescription.textContent = product.description;
  const featuredImage = document.querySelector(".featured-package");
  if (featuredImage) {
    featuredImage.src = product.image;
    featuredImage.alt = `${product.name} packaging`;
  }
  const flavourText = document.querySelector("#details .flavour-copy > p:not(.eyebrow):not(.source-note)");
  if (flavourText) flavourText.textContent =
    `Inspired by the flavours chai lovers know, ${product.name} brings together tea and a fragrant mix of ingredients. Brew it your way, and let the aroma set the tone for your day.`;
  const select = document.querySelector("#variant-select");
  const variant = setVariantSelect(select, product.variants, selectedVariantId);
  selectedVariantId = variant ? variant.id : null;
  renderFeaturedVariant();
  select.onchange = () => {
    selectedVariantId = Number(select.value);
    productQuantity = 1;
    document.querySelector("#product-quantity").value = "1";
    renderFeaturedVariant();
  };
}

function renderFeaturedVariant() {
  const product = selectedProduct;
  const variant = product?.variants.find((item) => String(item.id) === String(selectedVariantId)) || null;
  const enabled = Boolean(variant?.available);
  document.querySelector("#variant-price").textContent = variant ? productPrice(variant) : "To be confirmed";
  const featuredPack = document.querySelector("#featured-pack");
  if (featuredPack) featuredPack.textContent = variant?.label || "To be confirmed";
  const stockMessage = document.querySelector("#stock-message");
  if (stockMessage) stockMessage.textContent = variantState(variant);
  document.querySelector("#availability-message").textContent = variant?.stock > 0 && variant.active
    ? `${variant.stock} available`
    : "Not currently available";
  document.querySelector(".add-to-bag[data-product='royal-tea']").disabled = !enabled;
  document.querySelector("#product-quantity").textContent = String(productQuantity);
  const select = document.querySelector("#variant-select");
  if (!product?.variants.length) {
    select.innerHTML = "<option>No pack sizes configured</option>";
    select.disabled = true;
  }
}

function localTax(amount, rate, includesTax) {
  if (!rate) return 0;
  return includesTax
    ? Math.round(amount * rate / (10000 + rate))
    : Math.round(amount * rate / 10000);
}

function calculateTotals() {
  const settings = storefront.settings;
  if (!settings || parsePaise(settings.shippingFee) === null || parseBasisPoints(settings.shippingTaxPercent) === null) return null;
  let subtotal = 0;
  const lines = [];
  for (const [variantId, quantity] of Object.entries(cart)) {
    const variant = getVariant(variantId);
    if (!variant?.available || variant.stock < quantity) return null;
    const price = parsePaise(variant.price);
    const rate = parseBasisPoints(variant.taxPercent);
    if (price === null || rate === null) return null;
    const lineAmount = price * quantity;
    subtotal += lineAmount;
    lines.push({ variant, quantity, unitPrice: price, rate, lineAmount });
  }
  if (!lines.length) return null;
  const { discounts } = QabilaCombo.calculateComboDiscount(lines.map((line) => ({
    variantId: line.variant.id,
    slug: line.variant.product.slug,
    unitPrice: line.unitPrice,
    quantity: line.quantity,
  })));
  const discount = discounts.reduce((sum, value) => sum + value, 0);
  const productTax = lines.reduce((sum, line, index) =>
    sum + localTax(line.lineAmount - discounts[index], line.rate, settings.pricesIncludeTax), 0);
  const threshold = parsePaise(settings.freeShippingThreshold);
  const shipping = threshold !== null && subtotal - discount >= threshold ? 0 : parsePaise(settings.shippingFee);
  const shippingTax = localTax(shipping, parseBasisPoints(settings.shippingTaxPercent), settings.pricesIncludeTax);
  const total = subtotal - discount + shipping + (settings.pricesIncludeTax ? 0 : productTax + shippingTax);
  return { subtotal, discount, productTax, shipping, shippingTax, total, lines };
}

function checkoutReadiness() {
  const settings = storefront.settings;
  if (!settings) return "Store configuration is unavailable.";
  if (!settings.codEnabled) return "Cash on Delivery is not enabled.";
  if (!settings.serviceablePincodes.length) return "No delivery PIN codes have been configured.";
  if (parsePaise(settings.shippingFee) === null) return "Shipping charges have not been configured.";
  if (parseBasisPoints(settings.shippingTaxPercent) === null) return "Shipping tax details have not been configured.";
  if (Object.keys(cart).some((id) => !getVariant(id)?.available)) return "A product in your bag is no longer available.";
  if (Object.entries(cart).some(([id, quantity]) => getVariant(id).stock < quantity)) return "A product quantity exceeds available stock.";
  const totals = calculateTotals();
  if (!totals) return "Price and tax details are required for every item.";
  const minimum = parsePaise(settings.codMinimum) || 0;
  const maximum = parsePaise(settings.codMaximum);
  if (totals.total < minimum || (maximum !== null && totals.total > maximum)) {
    return "This order total is outside the configured Cash on Delivery range.";
  }
  return "";
}

function persistCart() {
  if (!saveStorage(CART_KEY, cart)) return false;
  renderBag();
  return true;
}

function changeQuantity(variantId, delta) {
  const current = cart[String(variantId)] || 0;
  const next = current + delta;
  if (next <= 0) delete cart[String(variantId)];
  else cart[String(variantId)] = Math.min(next, 10);
  return persistCart();
}

function renderBag() {
  const count = totalItems();
  bagCount.textContent = String(count);
  const drawerCount = document.querySelector(".drawer-count");
  if (drawerCount) drawerCount.textContent = `(${count})`;
  drawerItems.replaceChildren();
  emptyBag.hidden = count > 0;
  drawerFooter.hidden = count === 0;
  const bagReadiness = document.querySelector(".bag-readiness");
  if (bagReadiness) bagReadiness.textContent = checkoutReadiness();

  for (const [variantId, quantity] of Object.entries(cart)) {
    const data = getVariant(variantId);
    const item = document.createElement("article");
    item.className = "drawer-item";
    const productName = data?.product.name || "Unavailable product";
    const image = data?.product.image || "";
    const variantLabel = data?.label || "Removed from catalogue";
    const priceText = data?.price ? `${money(parsePaise(data.price))} each` : "Price unavailable";
    item.innerHTML = `
      <img src="${escapeHtml(image)}" alt="">
      <div>
        <h3>${escapeHtml(productName)}</h3>
        <p>${escapeHtml(variantLabel)} · ${escapeHtml(priceText)}</p>
        <div class="quantity-control" aria-label="Quantity">
          <button type="button" data-quantity="-1" aria-label="Remove one">−</button>
          <span>${quantity}</span>
          <button type="button" data-quantity="1" aria-label="Add one" ${quantity >= 10 ? "disabled" : ""}>+</button>
        </div>
      </div>
      <button class="remove-item" type="button">Remove</button>`;
    item.querySelectorAll("[data-quantity]").forEach((button) => {
      button.addEventListener("click", () => changeQuantity(variantId, Number(button.dataset.quantity)));
    });
    item.querySelector(".remove-item").addEventListener("click", () => {
      delete cart[variantId];
      persistCart();
    });
    drawerItems.append(item);
  }

  const totals = calculateTotals();
  const bagSubtotal = document.querySelector("#bag-subtotal");
  const discountRow = document.querySelector("#bag-discount-row");
  const bagDiscount = document.querySelector("#bag-discount");
  const bagShipping = document.querySelector("#bag-shipping");
  const bagTax = document.querySelector("#bag-tax");
  const bagTotal = document.querySelector("#bag-total");
  const checkoutTotal = document.querySelector("#checkout-total");
  if (bagSubtotal) bagSubtotal.textContent = totals ? money(totals.subtotal) : "—";
  if (discountRow) discountRow.hidden = !totals?.discount;
  if (bagDiscount) bagDiscount.textContent = totals ? `−${money(totals.discount)}` : "—";
  if (bagShipping) bagShipping.textContent = totals ? money(totals.shipping) : "—";
  if (bagTax) bagTax.textContent = totals
    ? money(totals.productTax + totals.shippingTax) + (storefront.settings?.pricesIncludeTax ? " included" : "")
    : "—";
  if (bagTotal) bagTotal.textContent = totals ? money(totals.total) : "—";
  if (checkoutTotal) checkoutTotal.textContent = totals ? money(totals.total) : "—";
  const checkoutButton = document.querySelector(".checkout-button");
  if (checkoutButton) checkoutButton.disabled = Boolean(count && checkoutReadiness());
}

function setDrawerView(view) {
  bagView.hidden = view !== "bag";
  checkoutView.hidden = view !== "checkout";
  orderSuccess.hidden = view !== "success";
}

function openBag() {
  setDrawerView("bag");
  renderBag();
  drawer.classList.add("is-open");
  drawer.setAttribute("aria-hidden", "false");
  backdrop.hidden = false;
  document.body.classList.add("drawer-open");
  drawer.querySelector(".close-drawer").focus();
}

function closeBag() {
  drawer.classList.remove("is-open");
  drawer.setAttribute("aria-hidden", "true");
  backdrop.hidden = true;
  document.body.classList.remove("drawer-open");
}

function renderCatalog() {
  const preferredOrder = qabilaPreviewProducts.map((product) => product.slug);
  const products = storefront.products.filter((product) => product.active).sort((a, b) => {
    const aIndex = preferredOrder.indexOf(a.slug);
    const bIndex = preferredOrder.indexOf(b.slug);
    return (aIndex < 0 ? preferredOrder.length : aIndex) - (bIndex < 0 ? preferredOrder.length : bIndex);
  });
  const grid = document.querySelector("#catalog-grid");
  if (!grid) return;
  grid.replaceChildren();
  document.querySelector("#collection").hidden = products.length === 0;

  for (const product of products) {
    const card = document.createElement("article");
    card.className = "catalog-card";
    const options = product.variants.map((variant) =>
      `<option value="${variant.id}" ${variant.active ? "" : "disabled"}>${escapeHtml(variant.label)}${variant.available ? ` · ${escapeHtml(productPrice(variant))}` : " · unavailable"}</option>`
    ).join("");
    const variant = product.variants.find((item) => item.available)
      || product.variants.find((item) => item.active)
      || product.variants[0]
      || null;
    const canAdd = Boolean(variant?.available);
    card.innerHTML = `
      <a class="catalog-card-image" href="/products/${encodeURIComponent(product.slug)}"><img src="${escapeHtml(product.image)}" alt="${escapeHtml(product.name)}" loading="lazy"></a>
      <div class="catalog-card-copy">
        <p class="product-kicker">QABILA COLLECTION</p>
        <h3><a href="/products/${encodeURIComponent(product.slug)}">${escapeHtml(product.name)}</a></h3>
        <p>${escapeHtml(product.description)}</p>
        <label>Pack size<select class="catalog-variant" ${product.variants.length ? "" : "disabled"}>${options || "<option>No pack sizes configured</option>"}</select></label>
        <div class="catalog-card-price">${variant ? escapeHtml(productPrice(variant)) : "Price to be confirmed"}</div>
        <div class="catalog-card-actions">
          <button class="button button-dark catalog-add" type="button" data-variant="${variant?.id || ""}" ${canAdd ? "" : "disabled"}>Add to bag</button>
          <button class="save-button catalog-save" type="button" aria-label="Save ${escapeHtml(product.name)}" aria-pressed="${wishlist.includes(product.slug)}">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.8 8.7c0 4.1-8.8 10-8.8 10s-8.8-5.9-8.8-10a4.7 4.7 0 0 1 8.8-2.2 4.7 4.7 0 0 1 8.8 2.2Z"></path></svg>
          </button>
        </div>
        <small class="catalog-stock">${escapeHtml(variantState(variant))}</small>
      </div>`;
    const select = card.querySelector(".catalog-variant");
    const addButton = card.querySelector(".catalog-add");
    if (variant) select.value = String(variant.id);
    select.addEventListener("change", () => {
      const selected = product.variants.find((item) => String(item.id) === select.value);
      addButton.dataset.variant = selected?.id || "";
      addButton.disabled = !selected?.available;
      card.querySelector(".catalog-card-price").textContent = selected ? productPrice(selected) : "Price to be confirmed";
      card.querySelector(".catalog-stock").textContent = variantState(selected);
    });
    addButton.addEventListener("click", () => addToBag(Number(addButton.dataset.variant), 1));
    const saveButton = card.querySelector(".catalog-save");
    saveButton.addEventListener("click", () => toggleWishlist(product.slug, saveButton));
    grid.append(card);
  }
  updateCatalogControls();
}

const catalogGrid = document.querySelector("#catalog-grid");
const catalogPrevious = document.querySelector(".catalog-previous");
const catalogNext = document.querySelector(".catalog-next");

function updateCatalogControls() {
  const maxScroll = catalogGrid.scrollWidth - catalogGrid.clientWidth;
  catalogPrevious.disabled = catalogGrid.scrollLeft <= 1;
  catalogNext.disabled = catalogGrid.scrollLeft >= maxScroll - 1;
}

function scrollCatalog(direction) {
  const card = catalogGrid.querySelector(".catalog-card");
  if (!card) return;
  const gap = parseFloat(getComputedStyle(catalogGrid).columnGap) || 0;
  catalogGrid.scrollBy({
    left: direction * (card.getBoundingClientRect().width + gap),
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
  });
}

catalogPrevious.addEventListener("click", () => scrollCatalog(-1));
catalogNext.addEventListener("click", () => scrollCatalog(1));
catalogGrid.addEventListener("scroll", updateCatalogControls, { passive: true });
window.addEventListener("resize", updateCatalogControls);

function renderStorefront() {
  renderFeaturedProduct();
  renderCatalog();
  renderCombo();
  renderBag();
}

function renderCombo() {
  const selectors = [
    { slug: "royal-tea", element: document.querySelector("#combo-tea") },
    { slug: "honey", element: document.querySelector("#combo-honey") },
  ];
  for (const { slug, element } of selectors) {
    const previous = element.value;
    const product = storefront.products.find((item) => item.slug === slug && item.active);
    const variants = product ? product.variants.filter((variant) => variant.available) : [];
    element.replaceChildren();
    if (!variants.length) {
      element.add(new Option("Currently unavailable", ""));
      element.disabled = true;
      continue;
    }
    for (const variant of variants) {
      element.add(new Option(`${variant.label} · ${productPrice(variant)}`, String(variant.id)));
    }
    if (variants.some((variant) => String(variant.id) === previous)) element.value = previous;
    element.disabled = false;
  }
  renderComboPrice();
}

function selectedCombo() {
  return ["#combo-tea", "#combo-honey"].map((selector) => getVariant(document.querySelector(selector).value));
}

function renderComboPrice() {
  const variants = selectedCombo();
  const available = variants.every((variant) => variant?.available);
  const price = document.querySelector("#combo-price");
  const saving = document.querySelector("#combo-saving");
  document.querySelector(".combo-add").disabled = !available;
  document.querySelector("#combo-status").textContent = available
    ? "20% off each pair. Final savings depend on your bag; shipping and applicable tax are calculated there."
    : "Both products must be available to order.";
  if (!available) {
    price.textContent = "Price available when both products are ready";
    saving.textContent = "";
    return;
  }
  const lines = variants.map((variant) => ({
    variantId: variant.id,
    slug: variant.product.slug,
    unitPrice: parsePaise(variant.price),
    quantity: 1,
  }));
  const subtotal = lines.reduce((sum, line) => sum + line.unitPrice, 0);
  const discount = QabilaCombo.calculateComboDiscount(lines).discounts.reduce((sum, value) => sum + value, 0);
  price.textContent = money(subtotal - discount);
  saving.textContent = `Save ${money(discount)} on ${money(subtotal)}`;
}

document.querySelectorAll("#combo-tea, #combo-honey").forEach((select) => {
  select.addEventListener("change", renderComboPrice);
});
document.querySelector(".combo-add").addEventListener("click", () => {
  const variants = selectedCombo();
  if (variants.some((variant) => !variant?.available)) {
    showToast("Both products must be available to order.");
    return;
  }
  const nextCart = { ...cart };
  for (const variant of variants) {
    const next = (nextCart[String(variant.id)] || 0) + 1;
    if (next > 10 || next > variant.stock) {
      showToast(`Only ${Math.min(10, variant.stock)} of ${variant.product.name} can be added.`);
      return;
    }
    nextCart[String(variant.id)] = next;
  }
  if (Object.keys(nextCart).length > 10) {
    showToast("Your bag can contain up to 10 product variants.");
    return;
  }
  if (!saveStorage(CART_KEY, nextCart)) return;
  cart = nextCart;
  openBag();
});

function addToBag(variantId, quantity) {
  const variant = getVariant(variantId);
  if (!variant?.available) {
    showToast("This pack size cannot be ordered right now.");
    return;
  }
  const next = (cart[String(variantId)] || 0) + quantity;
  if (next > 10 || next > variant.stock) {
    showToast(`Only ${Math.min(10, variant.stock)} of this pack size can be added.`);
    return;
  }
  cart[String(variantId)] = next;
  if (persistCart()) showToast("Added to your shopping bag.");
}

function toggleWishlist(slug, button) {
  const isSaved = wishlist.includes(slug);
  wishlist = isSaved ? wishlist.filter((item) => item !== slug) : [...wishlist, slug];
  if (!saveStorage(WISHLIST_KEY, wishlist)) return;
  button.setAttribute("aria-pressed", String(!isSaved));
  showToast(isSaved ? "Removed from your saved items." : "Saved in this browser.");
}

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { ...(options.body ? { "Content-Type": "application/json" } : {}), ...options.headers },
  });
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error("The store returned an unreadable response. Please try again.");
  }
  if (!response.ok) throw new Error(data.error || "The request could not be completed.");
  return data;
}

async function loadStorefront() {
  try {
    storefront = await api("/api/storefront");
    document.querySelector("#catalog-notice").hidden = true;
    renderStorefront();
  } catch (error) {
    console.error("Unable to load the storefront.", error);
    storefront = {
      products: qabilaPreviewProducts,
      settings: { shippingFee: null, freeShippingThreshold: null, shippingTaxPercent: null, pricesIncludeTax: false, codEnabled: false, codMinimum: "0.00", codMaximum: null, serviceablePincodes: [] }
    };
    renderStorefront();
    const notice = document.querySelector("#catalog-notice");
    notice.textContent = "The store is temporarily unavailable. Prices and ordering will return when it reconnects.";
    notice.hidden = false;
    document.querySelector("#combo-status").textContent = "The store is temporarily unavailable. Please try again later.";
  }
}

document.querySelectorAll(".product-quantity-change").forEach((button) => {
  button.addEventListener("click", () => {
    const next = productQuantity + Number(button.dataset.change);
    const selected = selectedProduct?.variants.find((item) => String(item.id) === String(selectedVariantId));
    productQuantity = Math.max(1, Math.min(10, selected?.stock || 10, next));
    document.querySelector("#product-quantity").textContent = String(productQuantity);
  });
});

document.querySelector(".add-to-bag[data-product='royal-tea']").addEventListener("click", () => {
  if (selectedVariantId !== null) addToBag(selectedVariantId, productQuantity);
});
document.querySelector(".bag-button").addEventListener("click", openBag);
document.querySelector(".close-drawer").addEventListener("click", closeBag);
document.querySelector(".continue-shopping").addEventListener("click", closeBag);
document.querySelector(".close-success").addEventListener("click", closeBag);
backdrop.addEventListener("click", closeBag);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closeBag();
    document.querySelector(".search-panel").hidden = true;
  }
});

const featuredSaveButton = document.querySelector(".save-button:not(.catalog-save)");
if (featuredSaveButton) {
  featuredSaveButton.addEventListener("click", () => {
    const product = getRoyalTea();
    if (product) toggleWishlist(product.slug, featuredSaveButton);
  });
}

document.querySelector(".checkout-button").addEventListener("click", () => {
  const problem = checkoutReadiness();
  if (problem) {
    showToast(problem);
    return;
  }
  setDrawerView("checkout");
  document.querySelector(".checkout-error").textContent = "";
  checkoutView.querySelector("[name='customerName']").focus();
});
document.querySelector(".back-to-bag").addEventListener("click", () => setDrawerView("bag"));

checkoutView.addEventListener("submit", async (event) => {
  event.preventDefault();
  const submitButton = checkoutView.querySelector(".place-order-button");
  const errorMessage = checkoutView.querySelector(".checkout-error");
  const totals = calculateTotals();
  if (!totals) {
    errorMessage.textContent = "Your bag or store settings changed. Please review your bag.";
    return;
  }
  submitButton.disabled = true;
  submitButton.textContent = "Placing order…";
  errorMessage.textContent = "";
  const formData = new FormData(checkoutView);
  const payload = Object.fromEntries(formData.entries());
  payload.items = Object.entries(cart).map(([variantId, quantity]) => ({ variantId: Number(variantId), quantity }));
  try {
    const result = await api("/api/orders", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    cart = {};
    saveStorage(CART_KEY, cart);
    renderBag();
    document.querySelector(".order-success-code").textContent = result.orderCode;
    document.querySelector(".order-success-total").textContent = `Pay on delivery: ${money(result.total)}`;
    setDrawerView("success");
    loadStorefront();
  } catch (error) {
    errorMessage.textContent = error.message;
  } finally {
    submitButton.disabled = false;
    submitButton.textContent = "Place COD order";
  }
});

const menuToggle = document.querySelector(".menu-toggle");
const nav = document.querySelector(".primary-nav");
function setMenuOpen(open) {
  menuToggle.setAttribute("aria-expanded", String(open));
  menuToggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  nav.classList.toggle("is-open", open);
}
menuToggle.addEventListener("click", () => {
  setMenuOpen(menuToggle.getAttribute("aria-expanded") !== "true");
});
nav.querySelectorAll("a").forEach((link) => {
  link.addEventListener("click", () => setMenuOpen(false));
});
document.addEventListener("click", (event) => {
  if (!event.target.closest(".primary-nav, .menu-toggle")) setMenuOpen(false);
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && menuToggle.getAttribute("aria-expanded") === "true") {
    setMenuOpen(false);
    menuToggle.focus();
  }
});
window.matchMedia("(min-width: 781px)").addEventListener("change", (event) => {
  if (event.matches) setMenuOpen(false);
});

const searchPanel = document.querySelector(".search-panel");
const searchInput = document.querySelector("#store-search");
document.querySelector(".search-toggle").addEventListener("click", () => {
  searchPanel.hidden = !searchPanel.hidden;
  if (!searchPanel.hidden) searchInput.focus();
});
document.querySelector(".close-search").addEventListener("click", () => {
  searchPanel.hidden = true;
});
searchPanel.addEventListener("submit", (event) => {
  event.preventDefault();
  const query = searchInput.value.trim().toLowerCase();
  if (!query) return;
  const match = storefront.products.find((product) =>
    `${product.name} ${product.description} ${product.ingredients.join(" ")}`.toLowerCase().includes(query));
  searchPanel.hidden = true;
  if (!match) {
    showToast("No products match that search.");
    return;
  }
  document.querySelector(match.slug === "royal-tea" ? "#shop" : "#collection")
    .scrollIntoView({ behavior: "smooth" });
});

window.addEventListener("storage", (event) => {
  if (event.key === CART_KEY) {
    cart = readStorage(CART_KEY, {});
    renderBag();
  } else if (event.key === WISHLIST_KEY) {
    wishlist = readStorage(WISHLIST_KEY, []);
    renderStorefront();
  }
});

document.querySelector("#current-year").textContent = String(new Date().getFullYear());
renderBag();
loadStorefront();

const readingProgress = document.querySelector(".reading-progress span");
const scrollHeader = document.querySelector(".site-header");
window.addEventListener("scroll", () => {
  const height = document.documentElement.scrollHeight - window.innerHeight;
  if (readingProgress) readingProgress.style.width = `${height > 0 ? (window.scrollY / height) * 100 : 0}%`;
  if (scrollHeader) scrollHeader.classList.toggle("is-sticky", window.scrollY > 180);
  const heroStage = document.querySelector(".hero-stage");
  if (heroStage && window.matchMedia("(min-width: 781px)").matches) {
    heroStage.style.transform = `translate3d(0, ${Math.min(window.scrollY * 0.035, 28)}px, 0)`;
  }
}, { passive: true });
