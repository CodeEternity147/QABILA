const menuToggle = document.querySelector(".menu-toggle");
const nav = document.querySelector(".primary-nav");
if (menuToggle && nav) {
  const setMenuOpen = (open) => {
    menuToggle.setAttribute("aria-expanded", String(open));
    menuToggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    nav.classList.toggle("is-open", open);
  };
  setMenuOpen(false);
  menuToggle.addEventListener("click", () => setMenuOpen(menuToggle.getAttribute("aria-expanded") !== "true"));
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
}
const searchPanel = document.querySelector(".search-panel");
document.querySelector(".search-toggle")?.addEventListener("click", () => {
  searchPanel.hidden = !searchPanel.hidden;
  if (!searchPanel.hidden) searchPanel.querySelector("input").focus();
});
document.querySelector(".close-search")?.addEventListener("click", () => { searchPanel.hidden = true; });
searchPanel?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const query = searchPanel.querySelector("input").value.trim().toLowerCase();
  if (!query) return;
  try {
    const data = await fetch("/api/storefront").then((response) => response.json());
    const match = data.products.find((product) =>
      `${product.name} ${product.description} ${product.ingredients.join(" ")}`.toLowerCase().includes(query));
    if (match) window.location.href = `/products/${match.slug}`;
  } finally {
    searchPanel.hidden = true;
  }
});
document.querySelectorAll(".bag-button").forEach((button) => {
  if (!button.hasAttribute("aria-label")) button.setAttribute("aria-label", "View shopping bag");
  button.addEventListener("click", () => { window.location.href = "/"; });
});
document.querySelectorAll(".bag-count").forEach((node) => {
  try {
    const cart = JSON.parse(localStorage.getItem("qabila-bag-v2") || "{}");
    node.textContent = String(Object.values(cart).reduce((total, quantity) => total + Number(quantity || 0), 0));
  } catch {
    node.textContent = "0";
  }
});
document.querySelectorAll("#current-year").forEach((node) => { node.textContent = String(new Date().getFullYear()); });
const contactForm = document.querySelector("#contact-form");
contactForm?.addEventListener("submit", (event) => {
  event.preventDefault();
  const message = contactForm.querySelector(".form-message");
  message.textContent = "Your message was validated locally. It will be submitted when the business email service is configured.";
  contactForm.reset();
});

const shopGrid = document.querySelector("#shop-grid");
if (shopGrid) {
  fetch("/api/storefront")
    .then((response) => response.ok ? response.json() : Promise.reject(new Error("Catalogue unavailable")))
    .then((data) => {
      const products = data.products.filter((product) => product.active);
      shopGrid.innerHTML = products.map((product) => {
        const variant = product.variants.find((item) => item.available) || product.variants[0];
        const price = variant?.price
          ? `₹${Number(variant.price).toFixed(2)} · Available`
          : "Price & availability to be confirmed";
        return `<article class="shop-card">
          <a class="shop-card-image" href="/products/${encodeURIComponent(product.slug)}"><img src="${product.image}" alt="${product.name} packaging" loading="lazy"></a>
          <div class="shop-card-copy">
            <h2>${product.name}</h2>
            <p>${product.description}</p>
            <div style="margin:14px 0;color:#0B3B2E;font-size:9px;font-weight:600;letter-spacing:.08em;text-transform:uppercase">${price}</div>
            <a href="/products/${encodeURIComponent(product.slug)}">View product <span>→</span></a>
          </div>
        </article>`;
      }).join("");
    })
    .catch(() => {
      shopGrid.innerHTML = "<p>The catalogue is temporarily unavailable.</p>";
    });
}

const policyContent = document.querySelector("#policy-content");
if (policyContent) {
  const policyByPath = {
    "/privacy-policy": { title: "Privacy Policy", sections: [
      ["Information collected", "Only information needed to operate the current store, such as delivery address, contact details and order history, should be collected and explained transparently."],
      ["How information is used", "Customer details are used to process orders, provide delivery updates and respond to enquiries, subject to applicable privacy and consent requirements."],
      ["Security", "Payment and customer data must be protected using appropriate access controls, HTTPS and secure provider integrations."],
      ["Policy status", "The final privacy policy must be confirmed by the business and reviewed for applicable Indian privacy requirements before launch."]
    ]},
    "/shipping-policy": { title: "Shipping Policy", sections: [
      ["Delivery coverage", "Delivery coverage is defined by configured PIN codes."],
      ["Shipping charges", "Shipping fees and free-shipping thresholds must be confirmed and set in the store admin."],
      ["Dispatch and tracking", "Carrier tracking should be shown after carrier integration and shipment creation."],
      ["Policy status", "Dispatch timelines and service limitations must be published before real orders are accepted."]
    ]},
    "/return-policy": { title: "Return and Refund Policy", sections: [
      ["Current status", "No official return or refund terms have been supplied."],
      ["Refund requests", "Refunds should not be promised until eligibility, timelines, exceptions and documentation are confirmed."],
      ["Policy status", "The business must review local consumer requirements and publish accurate terms before taking payments."]
    ]},
    "/cancellation-policy": { title: "Cancellation Policy", sections: [
      ["Before confirmation", "Order cancellation rules must be confirmed by the business."],
      ["After dispatch", "Carrier and return procedures must be defined before cancellations are offered after dispatch."],
      ["Policy status", "The final cancellation window and applicable fees or exceptions have not been supplied."]
    ]}
  };
  const current = policyByPath[location.pathname] || policyByPath["/privacy-policy"];
  document.querySelector("#policy-title").textContent = current.title;
  const breadcrumb = document.querySelector("#policy-breadcrumb");
  if (breadcrumb) breadcrumb.textContent = current.title;
  document.title = `${current.title} — Qabila`;
  policyContent.innerHTML = current.sections.map(([title, body]) =>
    `<section><h3>${title}</h3><p>${body}</p></section>`
  ).join("");
}
