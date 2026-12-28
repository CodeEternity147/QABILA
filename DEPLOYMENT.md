# Qabila deployment and payment setup

## 1. What is already connected

The store backend is already local and working:

- `server.js` serves the pages and `/api/storefront`, `/api/orders`, and `/api/admin/*`.
- `db.js` opens the SQLite database.
- `commerce.js` validates variants, delivery details, prices, taxes and order quantities.
- `/admin` is password-protected and uses an HttpOnly SameSite cookie plus CSRF validation.
- Cash on Delivery orders are persistent and inventory is decremented server-side.

Start locally:

```powershell
$env:QABILA_ADMIN_PASSWORD="use-a-unique-secret-of-at-least-16-characters"
npm start
```

Open `http://localhost:3000`.

## Vercel deployment

Vercel is configured to deploy only the static frontend; it does not provide the storefront API or checkout. A compatible persistent backend is required before accepting orders. The existing Node server's SQLite database is not suitable for durable serverless storage.

The `.vercelignore` allowlist excludes backend files, local databases and environment files from CLI deployments. Product prices and stock configured in the local SQLite database are not uploaded to Vercel.

```bash
npm install
npm test
npx vercel
npx vercel --prod
```

Set these Vercel project environment variables:

```text
NODE_ENV=production
QABILA_ADMIN_PASSWORD=<16-plus-character unique secret>
QABILA_COOKIE_SECURE=true
```

If the backend is adapted for Vercel, do not set `QABILA_DB_PATH` to a repository-relative path. The app defaults to `/tmp/qabila.sqlite` on Vercel, but `/tmp` is ephemeral and is suitable only for a demo. Admin sessions are also memory-backed and may reset between serverless instances. For real commerce, migrate to managed PostgreSQL and persistent server-side sessions before launch.

## 2. Free and low-cost hosting

For a public prototype, use GitHub to store the project and deploy to a free host:

- **GitHub Pages:** free for static assets only. It cannot run `server.js`, SQLite writes, authentication or payment webhooks.
- **Render Free Web Service:** can run `server.js`, but its free instance sleeps after inactivity. Free Postgres is temporary; use a persistent or paid database for real data.
- **Neon + Vercel:** free managed PostgreSQL and application hosting tiers may suit a future migration. The current app uses SQLite and must be migrated before it is deployed unchanged to serverless hosting.

Use HTTPS in production. Set `QABILA_COOKIE_SECURE=true`, set a strong `QABILA_ADMIN_PASSWORD`, and use a managed PostgreSQL database instead of SQLite when public traffic or multi-instance hosting is required.

Deploy only after:

1. Configuring confirmed prices and pack sizes.
2. Confirming tax treatment with an accountant.
3. Configuring real stock and shipping rates.
4. Configuring actual serviceable PIN codes.
5. Publishing accurate policies and business contact details.

## 3. Razorpay connection

Razorpay is the recommended Indian gateway because it supports UPI, cards, net banking and QR-based payment options. The merchant must create a Razorpay account, complete activation/KYC and obtain API keys.

For testing:

1. Open Razorpay Test Mode.
2. Copy the Test Key ID and Test Key Secret into the hosting provider's secret/environment settings:
   - `RAZORPAY_KEY_ID`
   - `RAZORPAY_KEY_SECRET`
   - `RAZORPAY_WEBHOOK_SECRET`
3. Do not place the Key Secret in HTML or `app.js`.
4. Keep only the public Key ID available to browser checkout code.
5. Create Razorpay orders from `server.js`, never by trusting a browser-calculated total.
6. Verify the payment signature server-side using HMAC-SHA256 over `order_id|payment_id` and the Key Secret.
7. Verify the webhook signature using the Webhook Secret.
8. Confirm the order only after payment authorization/capture and a successful signature/webhook check.
9. Switch to live keys only after KYC activation and test checkout verification.

Razorpay standard integration guidance: https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/

Test and live API keys must never be committed to GitHub or placed in an HTML or JavaScript file.

## 4. Cash on Delivery versus Razorpay

Cash on Delivery is already implemented in the local backend. It requires:

- COD enabled
- Shipping fee and tax configured
- Serviceable PIN codes configured
- COD minimum and maximum configured
- Available, priced stock

Online payments require a separate implementation in `server.js` and the checkout view:

- Server creates the provider order
- Server stores the provider order ID
- Browser opens Razorpay Checkout
- Server verifies the payment signature
- Webhook confirms payment status
- Stock and order status update only after verified payment

Do not enable payment checkout until test payments are verified end to end.

## 5. Free-provider limitations

Payment gateway test mode is typically free; live payment volume normally incurs gateway and settlement fees. Free application and database tiers are suitable for demos but can sleep, expire, limit storage or lose ephemeral files. Qabila should use managed PostgreSQL and HTTPS before real customers place orders.

Official Razorpay, Vercel, Neon and Render documentation must be checked before choosing a provider because free-tier limits can change.
