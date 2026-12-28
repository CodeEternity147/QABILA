# Qabila commerce foundation

A responsive Qabila storefront with the supplied Qabila logo and Royal Tea/Premium Tea product photography, a persistent SQLite product catalogue, inventory checks, Cash on Delivery checkout, order management, and a password-protected store admin. It uses Node.js built-ins; there are no npm package dependencies.

The homepage Bestsellers carousel displays active catalogue products and uses the same pack selection and bag as the rest of the store. If the storefront API is unavailable, it shows a non-orderable product preview instead of relying on potentially outdated prices or stock.

## Requirements and local setup

- Node.js 24 or newer. The project uses Node's built-in `node:sqlite` API.
- Set a unique admin password of at least 16 characters, then run the server:

```powershell
$env:QABILA_ADMIN_PASSWORD = "use-a-unique-secret-of-at-least-16-chars"
npm start
```

Open `http://localhost:3000` for the storefront and `http://localhost:3000/admin` for store operations. The database is created at `data/qabila.sqlite`; `QABILA_DB_PATH` can set a different database path. `PORT` sets the HTTP port. The development server binds to loopback by default; set `HOST=0.0.0.0` only when intentionally exposing it behind a production-ready reverse proxy.

Run the automated checks with `npm test`.

## Configure the store before taking orders

1. Sign in at `/admin` using `QABILA_ADMIN_PASSWORD`.
2. Set confirmed product pack sizes, SKUs, prices, MRP, tax rates, and real stock counts. A product cannot be ordered while its price, tax, availability, or stock is unset.
3. Configure shipping fees, shipping tax treatment, serviceable PIN codes, COD limits, and COD availability. Verify rates and serviceability with the actual carriers and accountant.
4. Place test orders and check inventory decrement, order records, and fulfilment status updates.

Checkout accepts guest orders using Cash on Delivery only. Orders and inventory are persisted in SQLite. The admin can review orders, confirm/pack/ship/deliver or cancel them, and add carrier/tracking details. COD orders can only be placed for explicitly configured PIN codes and order-value limits.

The Royal Tea + Honey offer applies 20% off each matched pair automatically, including when products are added separately. When multiple pack sizes are in the bag, pairs are formed in ascending variant-ID order; the pair discount is rounded to the nearest paise and allocated to its items before tax. Shipping thresholds use the discounted subtotal. Discounts are recorded with each order.

## Production and integration requirements

This is a single-process commerce foundation, not a fully production-ready deployment. Before accepting real customer data or orders, deploy behind HTTPS, configure `QABILA_COOKIE_SECURE=true` when TLS terminates at a reverse proxy, and migrate SQLite to managed PostgreSQL for multi-instance hosting and resilient backups. Protect and back up the database, add monitoring, durable session storage, persistent rate limiting, staff roles, and operational recovery procedures.

Razorpay/card/UPI payments, OTP/customer accounts, Shiprocket, tax invoices, refunds, transactional email/SMS/WhatsApp, CRM, analytics, reviews moderation, blogs, and customer tracking links are not connected. They require the merchant's provider accounts, credentials, legal/business records, and operational approval. No sample customer reviews, prices, fees, contact details, company history, or certification claims are fabricated.

## Deployment and free-backend setup

Follow [DEPLOYMENT.md](DEPLOYMENT.md) for the exact environment variables and a free/development hosting plan.

Copy `.env.example` locally and never commit a populated `.env` or API secret.
