const productPageState = {
  storefront: null,
  product: null,
  selectedVariant: null,
  quantity: 1,
  galleryIndex: 0,
  images: [],
};

const CART_KEY = "qabila-bag-v2";

function readCart() {
  try {
    const value = JSON.parse(localStorage.getItem(CART_KEY) || "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

function saveCart(cart) {
  try {
    localStorage.setItem(CART_KEY, JSON.stringify(cart));
    return true;
  } catch {
    return false;
  }
}

function slugFromUrl() {
  const fromPath = window.location.pathname.match(/^\/products\/([^/?]+)\/?$/);
  if (fromPath) return decodeURIComponent(fromPath[1]);
  return new URLSearchParams(window.location.search).get("slug") || "royal-tea";
}

function money(paise) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(paise / 100);
}

function paise(value) {
  if (!value) return null;
  const [whole, fraction = ""] = String(value).split(".");
  return /^\d+$/.test(whole) ? Number(whole) * 100 + Number((fraction + "00").slice(0, 2)) : null;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

function showToast(message) {
  const toast = document.querySelector(".toast");
  toast.textContent = message;
  toast.classList.add("is-visible");
  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => toast.classList.remove("is-visible"), 3200);
}

function updateBagCount() {
  const cart = readCart();
  const count = Object.values(cart).reduce((total, quantity) => total + Number(quantity || 0), 0);
  document.querySelectorAll(".bag-count").forEach((node) => { node.textContent = String(count); });
}

function setGallery(index) {
  const images = productPageState.images;
  if (!images.length) return;
  productPageState.galleryIndex = (index + images.length) % images.length;
  const image = document.querySelector(".gallery-image");
  image.src = images[productPageState.galleryIndex];
  image.alt = `${productPageState.product.name} — product image ${productPageState.galleryIndex + 1}`;
  document.querySelector(".gallery-count").textContent = `${productPageState.galleryIndex + 1} / ${images.length}`;
  document.querySelectorAll(".gallery-thumbnail").forEach((thumbnail, thumbnailIndex) => {
    thumbnail.setAttribute("aria-current", thumbnailIndex === productPageState.galleryIndex ? "true" : "false");
  });
  document.querySelector(".gallery-previous").disabled = images.length < 2;
  document.querySelector(".gallery-next").disabled = images.length < 2;
}

function renderGallery() {
  const product = productPageState.product;
  document.body.dataset.product = product.slug;
  const names = new Set([product.image]);
  if (product.slug === "royal-tea") {
    names.add("/images/qabila-tea-ingredients.jpeg");
    names.add("/images/qabila-royal-tea-campaign.jpeg");
  }
  productPageState.images = [...names];
  const thumbnails = document.querySelector(".gallery-thumbnails");
  thumbnails.replaceChildren();
  productPageState.images.forEach((image, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "gallery-thumbnail";
    button.setAttribute("aria-label", `View product image ${index + 1}`);
    button.innerHTML = `<img src="${escapeHtml(image)}" alt="">`;
    button.addEventListener("click", () => setGallery(index));
    thumbnails.append(button);
  });
  setGallery(0);
}

function variantCanBeSold(variant) {
  return Boolean(variant?.available);
}

function renderVariants() {
  const container = document.querySelector(".variant-buttons");
  container.replaceChildren();
  const variants = productPageState.product.variants;
  if (!variants.length) {
    document.querySelector(".variant-unavailable").textContent = "Pack size information has not been configured.";
  }
  variants.forEach((variant) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "variant-choice";
    button.disabled = !variant.active;
    button.setAttribute("aria-pressed", String(productPageState.selectedVariant?.id === variant.id));
    const price = paise(variant.price);
    button.innerHTML = `<strong>${escapeHtml(variant.label)}</strong><small>${variant.available && price !== null ? escapeHtml(money(price)) : "Unavailable"}</small>`;
    button.addEventListener("click", () => {
      productPageState.selectedVariant = variant;
      productPageState.quantity = 1;
      renderSelectedVariant();
      document.querySelector(".detail-quantity-value").textContent = "1";
    });
    container.append(button);
  });
}

function renderSelectedVariant() {
  const variant = productPageState.selectedVariant;
  const price = variant ? paise(variant.price) : null;
  const mrp = variant ? paise(variant.mrp) : null;
  document.querySelectorAll(".variant-choice").forEach((button, index) => {
    button.setAttribute("aria-pressed", String(productPageState.product.variants[index]?.id === variant?.id));
  });
  document.querySelector(".detail-price").textContent = price !== null ? money(price) : "Price to be confirmed";
  const mrpNode = document.querySelector(".detail-mrp");
  const discountNode = document.querySelector(".detail-discount");
  if (mrp !== null && price !== null && mrp > price) {
    mrpNode.hidden = false;
    mrpNode.textContent = money(mrp);
    discountNode.hidden = false;
    discountNode.textContent = `${Math.round((1 - price / mrp) * 100)}% off`;
  } else {
    mrpNode.hidden = true;
    discountNode.hidden = true;
  }
  const canSell = variantCanBeSold(variant);
  document.querySelector(".detail-add-button").disabled = !canSell;
  document.querySelector(".detail-buy-button").disabled = !canSell;
  const stock = document.querySelector(".detail-stock");
  stock.className = "detail-stock";
  if (!variant) {
    stock.textContent = "Pack size unavailable";
    stock.classList.add("out-of-stock");
  } else if (!variant.active) {
    stock.textContent = "This pack size is not available";
    stock.classList.add("out-of-stock");
  } else if (variant.stock <= 0) {
    stock.textContent = "Currently out of stock";
    stock.classList.add("out-of-stock");
  } else if (variant.available) {
    stock.textContent = `${variant.stock} available`;
    stock.classList.add("in-stock");
  } else {
    stock.textContent = "Configuration incomplete";
    stock.classList.add("out-of-stock");
  }
  const quantityButtons = document.querySelectorAll(".detail-quantity button");
  quantityButtons.forEach((button) => {
    button.disabled = !canSell;
  });
}

function addSelectedVariant(buyNow = false) {
  const variant = productPageState.selectedVariant;
  if (!variantCanBeSold(variant)) {
    showToast("This pack size cannot be ordered right now.");
    return;
  }
  const cart = readCart();
  const key = String(variant.id);
  const next = (Number(cart[key]) || 0) + productPageState.quantity;
  if (next > 10 || next > variant.stock) {
    showToast(`Only ${Math.min(10, variant.stock)} of this pack size can be added.`);
    return;
  }
  cart[key] = next;
  if (!saveCart(cart)) {
    showToast("The bag could not be saved in this browser.");
    return;
  }
  updateBagCount();
  document.querySelector(".purchase-feedback").textContent = "Added to your bag.";
  showToast("Added to your shopping bag.");
  if (buyNow) window.location.href = "/#shop";
}

function renderRelatedProducts(products, currentSlug) {
  const grid = document.querySelector(".related-grid");
  if (!grid) return;
  const related = products.filter((product) => product.slug !== currentSlug && product.active).slice(0, 3);
  grid.replaceChildren();
  if (!related.length) {
    grid.hidden = true;
    return;
  }
  related.forEach((product) => {
    const card = document.createElement("a");
    card.className = "related-card";
    card.href = `/products/${encodeURIComponent(product.slug)}`;
    card.innerHTML = `
      <div class="related-card-image"><img src="${escapeHtml(product.image)}" alt="${escapeHtml(product.name)} packaging" loading="lazy"></div>
      <p>${escapeHtml(product.name)}</p>
      <span>Discover <b aria-hidden="true">→</b></span>`;
    grid.append(card);
  });
}

async function loadProduct() {
  try {
    const response = await fetch("/api/storefront");
    if (!response.ok) throw new Error("The catalogue is temporarily unavailable.");
    const data = await response.json();
    productPageState.storefront = data;
    const slug = slugFromUrl();
    productPageState.product = data.products.find((product) => product.slug === slug)
      || data.products.find((product) => product.slug === "royal-tea");
    if (!productPageState.product) throw new Error("This product could not be found.");

    const product = productPageState.product;
    document.title = `${product.name} — Qabila`;
    document.body.dataset.product = product.slug;
    const collectionKicker = document.querySelector(".purchase-panel .product-kicker");
    if (collectionKicker) {
      collectionKicker.textContent = product.slug === "honey"
        ? "QABILA ROYAL HONEY"
        : product.slug === "premium-tea"
          ? "QABILA PREMIUM TEA"
          : "QABILA TEA COLLECTION";
    }
    document.querySelector("#product-name").textContent = product.name;
    document.querySelector(".breadcrumb-current").textContent = product.name;
    document.querySelector(".detail-description").textContent = product.description;
    const ingredients = document.querySelector(".ingredient-detail-list");
    ingredients.replaceChildren();
    if (product.ingredients.length) {
      product.ingredients.forEach((ingredient) => {
        const chip = document.createElement("span");
        chip.textContent = ingredient;
        ingredients.append(chip);
      });
    } else {
      const text = document.createElement("p");
      text.textContent = "Confirmed ingredient information has not been supplied for this product.";
      ingredients.append(text);
    }
    productPageState.selectedVariant = product.variants.find((variant) => variant.available)
      || product.variants.find((variant) => variant.active)
      || product.variants[0]
      || null;
    renderGallery();
    renderVariants();
    renderSelectedVariant();
    renderRelatedProducts(data.products, product.slug);
  } catch (error) {
    const slug = slugFromUrl();
    const staticProducts = [
      { slug: "royal-tea", name: "Qabila Royal Tea", description: "A robust CTC tea blend with green cardamom, rose petal, cinnamon, ginger and fennel.", ingredients: ["CTC Tea", "Green Cardamom Powder", "Rose Petal", "Cinnamon Powder", "Ginger Powder", "Fennel Powder"], image: "/images/qabila-tea-packaging.jpeg", variants: [{ id: 1, label: "Pack size to be confirmed", price: null, mrp: null, taxPercent: null, stock: 0, active: false, available: false }] },
      { slug: "premium-tea", name: "Qabila Premium Tea", description: "Premium tea, as shown on the supplied Qabila package. Pack size, ingredients and specifications are to be confirmed.", ingredients: [], image: "/images/qabila-premium-tea-box.jpeg", variants: [{ id: 2, label: "Pack size to be confirmed", price: null, mrp: null, taxPercent: null, stock: 0, active: false, available: false }] },
      { slug: "honey", name: "Qabila Honey", description: "Honey presented in a supplied Qabila jar. Pack size, weight and product details are to be confirmed.", ingredients: [], image: "/images/qabila-honey-jar.jpeg", variants: [{ id: 3, label: "Pack size to be confirmed", price: null, mrp: null, taxPercent: null, stock: 0, active: false, available: false }] }
    ];
    productPageState.storefront = { products: staticProducts, settings: { codEnabled: false, serviceablePincodes: [], shippingFee: null, shippingTaxPercent: null } };
    productPageState.product = staticProducts.find((product) => product.slug === slug) || staticProducts[0];
    document.title = `${productPageState.product.name} — Qabila`;
    document.querySelector("#product-name").textContent = productPageState.product.name;
    document.querySelector(".breadcrumb-current").textContent = productPageState.product.name;
    document.querySelector(".detail-description").textContent = productPageState.product.description;
    productPageState.selectedVariant = productPageState.product.variants[0];
    renderGallery();
    renderVariants();
    renderSelectedVariant();
    renderRelatedProducts(staticProducts, productPageState.product.slug);
  }
}

document.querySelectorAll(".quantity-change").forEach((button) => {
  button.addEventListener("click", () => {
    const variant = productPageState.selectedVariant;
    if (!variantCanBeSold(variant)) return;
    const next = productPageState.quantity + Number(button.dataset.change);
    productPageState.quantity = Math.max(1, Math.min(10, variant.stock, next));
    document.querySelector(".detail-quantity-value").textContent = String(productPageState.quantity);
  });
});

document.querySelector(".gallery-previous").addEventListener("click", () => setGallery(productPageState.galleryIndex - 1));
document.querySelector(".gallery-next").addEventListener("click", () => setGallery(productPageState.galleryIndex + 1));
document.querySelector(".detail-add-button").addEventListener("click", () => addSelectedVariant(false));
document.querySelector(".detail-buy-button").addEventListener("click", () => addSelectedVariant(true));
document.querySelector(".bag-button").addEventListener("click", () => { window.location.href = "/#shop"; });

document.querySelector(".pincode-check-button").addEventListener("click", () => {
  const input = document.querySelector("#delivery-pincode");
  const message = document.querySelector(".pincode-message");
  const pincode = input.value.trim();
  message.className = "pincode-message";
  if (!/^\d{6}$/.test(pincode)) {
    message.textContent = "Enter a valid six-digit PIN code.";
    message.classList.add("is-error");
    return;
  }
  const settings = productPageState.storefront?.settings;
  if (!settings) {
    message.textContent = "Store delivery settings are temporarily unavailable.";
    message.classList.add("is-error");
  } else if (!settings.codEnabled) {
    message.textContent = "Cash on Delivery is not enabled yet. Delivery options have not been confirmed.";
  } else if (settings.serviceablePincodes.includes(pincode)) {
    message.textContent = `Delivery is configured for PIN code ${pincode}. Final shipping and COD details are shown at checkout.`;
    message.classList.add("is-success");
  } else {
    message.textContent = "This PIN code is not currently configured for delivery.";
    message.classList.add("is-error");
  }
});

const menuToggle = document.querySelector(".menu-toggle");
const nav = document.querySelector("#primary-nav");
function setMenuOpen(open) {
  menuToggle.setAttribute("aria-expanded", String(open));
  menuToggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  nav.classList.toggle("is-open", open);
}
menuToggle.addEventListener("click", () => {
  setMenuOpen(menuToggle.getAttribute("aria-expanded") !== "true");
});
nav.querySelectorAll("a").forEach((link) => link.addEventListener("click", () => setMenuOpen(false)));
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
document.querySelector(".search-toggle").addEventListener("click", () => {
  searchPanel.hidden = !searchPanel.hidden;
  if (!searchPanel.hidden) document.querySelector("#store-search").focus();
});
document.querySelector(".close-search").addEventListener("click", () => { searchPanel.hidden = true; });
searchPanel.addEventListener("submit", (event) => {
  event.preventDefault();
  const query = document.querySelector("#store-search").value.trim().toLowerCase();
  const match = productPageState.storefront?.products.find((product) =>
    `${product.name} ${product.description}`.toLowerCase().includes(query));
  if (match) window.location.href = `/products/${match.slug}`;
  else showToast("No products match that search.");
});

document.querySelector("#current-year").textContent = String(new Date().getFullYear());
updateBagCount();
loadProduct();
