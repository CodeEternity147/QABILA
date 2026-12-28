const loginPanel = document.querySelector("#login-panel");
const dashboard = document.querySelector("#dashboard");
const loginForm = document.querySelector("#login-form");
const loginError = document.querySelector("#login-error");
const logoutButton = document.querySelector("#logout-button");
const toast = document.querySelector("#admin-toast");
let csrfToken = null;
let toastTimer;

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

function money(value) {
  if (value === null || value === undefined || value === "") return "Not configured";
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(Number(value));
}

function notice(message) {
  toast.textContent = message;
  toast.classList.add("visible");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.remove("visible"), 3500);
}

async function request(url, options = {}) {
  const headers = { ...(options.body ? { "Content-Type": "application/json" } : {}), ...options.headers };
  if (csrfToken && options.method && options.method !== "GET") headers["X-CSRF-Token"] = csrfToken;
  const response = await fetch(url, { ...options, headers });
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error("The server returned an unreadable response.");
  }
  if (!response.ok) throw new Error(data.error || "The request could not be completed.");
  return data;
}

function showDashboard() {
  loginPanel.hidden = true;
  dashboard.hidden = false;
  logoutButton.hidden = false;
}

function showLogin() {
  loginPanel.hidden = false;
  dashboard.hidden = true;
  logoutButton.hidden = true;
}

function formValue(form, name) {
  return form.elements.namedItem(name).value.trim();
}

function setFormError(form, message) {
  form.querySelector(".form-error").textContent = message;
}

async function loadDashboard() {
  const [overview, productData, orderData] = await Promise.all([
    request("/api/admin/overview"),
    request("/api/admin/products"),
    request("/api/admin/orders"),
  ]);
  renderMetrics(overview);
  renderProducts(productData.products);
  renderSettings(productData.settings);
  renderOrders(orderData.orders);
  showDashboard();
}

function renderMetrics(data) {
  const metrics = [
    ["Orders", data.order_count || 0],
    ["Recorded revenue", money(data.revenue)],
    ["Awaiting confirmation", data.pending_count || 0],
    ["Published products", data.productCount || 0],
  ];
  document.querySelector("#metrics").innerHTML = metrics.map(([label, value]) =>
    `<article class="metric"><span>${escapeHtml(label)}</span><strong>${escapeHtml(value)}</strong></article>`
  ).join("");
}

function renderProducts(products) {
  const container = document.querySelector("#product-list");
  if (!products.length) {
    container.innerHTML = '<div class="empty-state">No products in the catalogue.</div>';
    return;
  }
  container.innerHTML = products.map((product) => `
    <article class="admin-card">
      <div class="admin-card-header">
        <div><h3>${escapeHtml(product.name)}</h3><p>${escapeHtml(product.description)}<br>${escapeHtml(product.ingredients.join(", "))}</p></div>
        <img src="${escapeHtml(product.image)}" alt="">
      </div>
      <form class="admin-form product-edit-form" data-product="${product.id}">
        <label>Name<input name="name" value="${escapeHtml(product.name)}" required minlength="2" maxlength="100"></label>
        <label>Description<input name="description" value="${escapeHtml(product.description)}" required minlength="5" maxlength="1000"></label>
        <label>Ingredients<input name="ingredients" value="${escapeHtml(product.ingredients.join(", "))}"></label>
        <label>Photo<select name="image">
          <option value="/images/qabila-tea-packaging.jpeg" ${product.image.includes("qabila-tea-packaging") ? "selected" : ""}>Supplied Royal Tea pack</option>
          <option value="/images/qabila-premium-tea-box.jpeg" ${product.image.includes("premium-tea-box") ? "selected" : ""}>Supplied Premium Tea box</option>
          <option value="/images/qabila-honey-jar.jpeg" ${product.image.includes("honey-jar") ? "selected" : ""}>Supplied Honey jar</option>
          <option value="/images/qabila-royal-tea-campaign.jpeg" ${product.image.includes("campaign") ? "selected" : ""}>Supplied campaign image</option>
        </select></label>
        <label class="check-label"><input name="active" type="checkbox" ${product.active ? "checked" : ""}> Published</label>
        <button class="button" type="submit">Save product</button>
        <p class="form-error" role="alert"></p>
      </form>
      <div class="variant-list">${product.variants.map((variant) => variantForm(product.id, variant)).join("")}</div>
      <details class="create-panel">
        <summary>+ Add pack size</summary>
        ${variantForm(product.id, { id: "", label: "", sku: "", price: "", mrp: "", taxPercent: "", stock: 0, active: false }, true)}
      </details>
    </article>
  `).join("");

  container.querySelectorAll(".product-edit-form").forEach((form) => {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      setFormError(form, "");
      const payload = {
        name: formValue(form, "name"),
        description: formValue(form, "description"),
        ingredients: formValue(form, "ingredients").split(",").map((item) => item.trim()).filter(Boolean),
        image: formValue(form, "image"),
        active: form.elements.namedItem("active").checked,
      };
      try {
        await request(`/api/admin/products/${form.dataset.product}`, { method: "PATCH", body: JSON.stringify(payload) });
        notice("Product details saved.");
        await loadDashboard();
      } catch (error) {
        setFormError(form, error.message);
      }
    });
  });
  container.querySelectorAll(".variant-form").forEach(attachVariantForm);
}

function variantForm(productId, variant, isNew = false) {
  return `<form class="variant-form" data-product="${productId}" data-variant="${variant.id}" data-new="${isNew}">
    <label>Pack size / weight<input name="label" value="${escapeHtml(variant.label)}" required maxlength="60" placeholder="Confirmed pack size"></label>
    <label>SKU<input name="sku" value="${escapeHtml(variant.sku)}" maxlength="40"></label>
    <label>Selling price (₹)<input name="price" type="number" min="0.01" step="0.01" value="${escapeHtml(variant.price ?? "")}" required></label>
    <label>MRP (₹)<input name="mrp" type="number" min="0.01" step="0.01" value="${escapeHtml(variant.mrp ?? "")}"></label>
    <label>Product tax rate (%)<input name="taxPercent" type="number" min="0" max="28" step="0.01" value="${escapeHtml(variant.taxPercent ?? "")}" required></label>
    <label>Stock<input name="stock" type="number" min="0" step="1" value="${escapeHtml(variant.stock)}" required></label>
    <label class="check-label"><input name="active" type="checkbox" ${variant.active ? "checked" : ""}> Enable for sale</label>
    <p class="form-error" role="alert"></p>
    <button class="button" type="submit">${isNew ? "Add pack size" : `Save ${escapeHtml(variant.label)}`}</button>
  </form>`;
}

function attachVariantForm(form) {
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    setFormError(form, "");
    const payload = {
      label: formValue(form, "label"),
      sku: formValue(form, "sku"),
      price: formValue(form, "price"),
      mrp: formValue(form, "mrp"),
      taxPercent: formValue(form, "taxPercent"),
      stock: Number(formValue(form, "stock")),
      active: form.elements.namedItem("active").checked,
    };
    const isNew = form.dataset.new === "true";
    const url = isNew
      ? `/api/admin/products/${form.dataset.product}/variants`
      : `/api/admin/variants/${form.dataset.variant}`;
    try {
      await request(url, { method: isNew ? "POST" : "PATCH", body: JSON.stringify(payload) });
      notice(isNew ? "Pack size added." : "Pack size saved.");
      await loadDashboard();
    } catch (error) {
      setFormError(form, error.message);
    }
  });
}

function renderSettings(settings) {
  const form = document.querySelector("#settings-form");
  form.elements.namedItem("shippingFee").value = settings.shippingFee ?? "";
  form.elements.namedItem("freeShippingThreshold").value = settings.freeShippingThreshold ?? "";
  form.elements.namedItem("shippingTaxPercent").value = settings.shippingTaxPercent ?? "";
  form.elements.namedItem("codMinimum").value = settings.codMinimum ?? "0";
  form.elements.namedItem("codMaximum").value = settings.codMaximum ?? "";
  form.elements.namedItem("pincodes").value = settings.serviceablePincodes.join(", ");
  form.elements.namedItem("pricesIncludeTax").checked = settings.pricesIncludeTax;
  form.elements.namedItem("codEnabled").checked = settings.codEnabled;
}

const nextStatuses = {
  pending: ["confirmed", "cancelled"],
  confirmed: ["packed", "cancelled"],
  packed: ["shipped"],
  shipped: ["delivered"],
  delivered: [],
  cancelled: [],
};

function renderOrders(orders) {
  const container = document.querySelector("#order-list");
  if (!orders.length) {
    container.innerHTML = '<div class="empty-state">No orders have been placed.</div>';
    return;
  }
  container.innerHTML = orders.map((order) => {
    const options = [order.status, ...(nextStatuses[order.status] || [])]
      .map((status) => `<option value="${status}" ${status === order.status ? "selected" : ""}>${status}</option>`).join("");
    const items = order.items.map((item) =>
      `${escapeHtml(item.product)} · ${escapeHtml(item.variant)} × ${item.quantity} (${money(item.unitPrice)} each)`
    ).join("<br>");
    return `<article class="order-card" data-order="${order.id}">
      <div class="order-top">
        <div><h3>${escapeHtml(order.orderCode)}</h3><p>${escapeHtml(order.createdAt)} · ${escapeHtml(order.customerName)} · ${escapeHtml(order.phone)} · ${escapeHtml(order.email)}</p></div>
        <strong class="order-total">${money(order.total)} · COD</strong>
      </div>
      <p class="order-address">${escapeHtml(order.address)}${order.deliveryInstructions ? `<br>Note: ${escapeHtml(order.deliveryInstructions)}` : ""}</p>
      <p class="order-items">${items}</p>
      ${Number(order.discount) > 0 ? `<p class="order-items">Tea + Honey saving: ${money(order.discount)}</p>` : ""}
      ${order.trackingNumber ? `<p class="order-address">Tracking: ${escapeHtml(order.trackingCarrier)} · ${escapeHtml(order.trackingNumber)}</p>` : ""}
      <form class="order-controls">
        <label>Status<select name="status">${options}</select></label>
        <label>Courier<input name="trackingCarrier" value="${escapeHtml(order.trackingCarrier)}" maxlength="80"></label>
        <label>Tracking number<input name="trackingNumber" value="${escapeHtml(order.trackingNumber)}" maxlength="100"></label>
        <button class="button" type="submit">Update order</button>
        <p class="form-error" role="alert"></p>
      </form>
    </article>`;
  }).join("");
  container.querySelectorAll(".order-controls").forEach((form) => {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      setFormError(form, "");
      const orderId = form.closest(".order-card").dataset.order;
      const payload = {
        status: formValue(form, "status"),
        trackingCarrier: formValue(form, "trackingCarrier"),
        trackingNumber: formValue(form, "trackingNumber"),
      };
      try {
        await request(`/api/admin/orders/${orderId}`, { method: "PATCH", body: JSON.stringify(payload) });
        notice("Order updated.");
        await loadDashboard();
      } catch (error) {
        setFormError(form, error.message);
      }
    });
  });
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  loginError.textContent = "";
  const button = loginForm.querySelector("button");
  button.disabled = true;
  try {
    const result = await request("/api/admin/login", {
      method: "POST",
      body: JSON.stringify({ password: loginForm.elements.namedItem("password").value }),
    });
    csrfToken = result.csrfToken;
    await loadDashboard();
  } catch (error) {
    loginError.textContent = error.message;
  } finally {
    button.disabled = false;
    loginForm.reset();
  }
});

document.querySelector("#create-product-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  setFormError(form, "");
  const payload = {
    name: formValue(form, "name"),
    description: formValue(form, "description"),
    ingredients: formValue(form, "ingredients").split(",").map((item) => item.trim()).filter(Boolean),
    image: formValue(form, "image"),
    active: form.elements.namedItem("productActive").checked,
    variants: [{
      label: formValue(form, "label"),
      sku: formValue(form, "sku"),
      price: formValue(form, "price"),
      mrp: formValue(form, "mrp"),
      taxPercent: formValue(form, "taxPercent"),
      stock: Number(formValue(form, "stock")),
      active: form.elements.namedItem("variantActive").checked,
    }],
  };
  try {
    await request("/api/admin/products", { method: "POST", body: JSON.stringify(payload) });
    form.reset();
    form.elements.namedItem("productActive").checked = true;
    form.elements.namedItem("stock").value = "0";
    notice("Product created.");
    await loadDashboard();
  } catch (error) {
    setFormError(form, error.message);
  }
});

document.querySelector("#settings-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  setFormError(form, "");
  const pinsText = formValue(form, "pincodes");
  const payload = {
    shippingFee: formValue(form, "shippingFee"),
    freeShippingThreshold: formValue(form, "freeShippingThreshold"),
    shippingTaxPercent: formValue(form, "shippingTaxPercent"),
    codMinimum: formValue(form, "codMinimum"),
    codMaximum: formValue(form, "codMaximum"),
    serviceablePincodes: pinsText ? pinsText.split(",").map((value) => value.trim()).filter(Boolean) : [],
    pricesIncludeTax: form.elements.namedItem("pricesIncludeTax").checked,
    codEnabled: form.elements.namedItem("codEnabled").checked,
  };
  try {
    await request("/api/admin/settings", { method: "PUT", body: JSON.stringify(payload) });
    notice("Checkout settings saved.");
    await loadDashboard();
  } catch (error) {
    setFormError(form, error.message);
  }
});

document.querySelector("#refresh-orders").addEventListener("click", async () => {
  try {
    const data = await request("/api/admin/orders");
    renderOrders(data.orders);
  } catch (error) {
    notice(error.message);
  }
});

logoutButton.addEventListener("click", async () => {
  try {
    await request("/api/admin/logout", { method: "POST", body: JSON.stringify({}) });
    csrfToken = null;
    showLogin();
  } catch (error) {
    notice(error.message);
  }
});

(async () => {
  try {
    const session = await request("/api/admin/session");
    csrfToken = session.csrfToken;
    if (session.authenticated) await loadDashboard();
    else showLogin();
  } catch (error) {
    showLogin();
    loginError.textContent = error.message;
  }
})();
