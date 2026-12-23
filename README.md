# Taana: AI virtual try-on and ethnic fashion commerce

[![CI](https://github.com/codewithmeenalatta/tanna/actions/workflows/ci.yml/badge.svg)](https://github.com/codewithmeenalatta/tanna/actions/workflows/ci.yml)
![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)
![Tailwind CSS v4](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?logo=tailwindcss&logoColor=white)
![Node.js 20](https://img.shields.io/badge/Node.js-20-5FA04E?logo=nodedotjs&logoColor=white)
![Express 5](https://img.shields.io/badge/Express-5-000000?logo=express&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)
![MongoDB Atlas](https://img.shields.io/badge/MongoDB-Atlas-47A248?logo=mongodb&logoColor=white)
![Razorpay](https://img.shields.io/badge/Payments-Razorpay-0C2451?logo=razorpay&logoColor=white)
![Vitest](https://img.shields.io/badge/Tests-Vitest-6E9F18?logo=vitest&logoColor=white)

Taana is a full-stack fashion store for Indian ethnic and western wear where shoppers **try an
outfit on before they buy it**: live through the webcam, or as a photo-real AI render on their own
photo. Around the try-on is a complete store: catalogue, bag, checkout with cash on delivery or
Razorpay, emailed one-time codes, order tracking, GST invoices, plans with try-on credits, and an
admin console with analytics. The whole interface is in English and Hindi.

**Live demo:** [taana-beta.vercel.app](https://taana-beta.vercel.app). The storefront runs on Vercel and the
API on Render's free plan, so the first visit after a quiet spell can take a minute while the API wakes up.

| Storefront | AI try-on studio |
| --- | --- |
| ![Shop page with collection, occasion and category filters beside the product grid](docs/screenshots/storefront.png) | ![Photo try-on: the shopper's photo beside the chosen blazer, ready for an AI render](docs/screenshots/tryon-studio.png) |
| **Order tracking** | **Admin analytics** |
| ![Shipped order with courier, tracking ID, a timed step-by-step timeline from the Jaipur fulfilment centre, items and GST invoice](docs/screenshots/order-tracking.png) | ![Admin dashboard with revenue and try-on KPIs, daily charts, payment split, top sellers and low-stock alerts](docs/screenshots/admin-analytics.png) |

Screens from the running app. The order and the dashboard show sample data, and the shopper photo
is a stock photo from the catalogue.

## Engineering highlights

- **Checkout that cannot double-sell or double-charge.** Each checkout attempt carries an
  idempotency key, so a retried request returns the same order. The bag is claimed and each size's
  stock is reserved with single conditional writes, so two shoppers cannot both buy the last piece.
  Prices, shipping and totals are computed on the server from the catalogue; nothing the browser
  sends about money is used. Status changes are conditional too, so a cancel racing an admin
  update restocks exactly once.
- **Razorpay payments verified twice over.** The server opens the Razorpay order for the amount it
  priced, then confirms the payment only after checking its HMAC-SHA256 signature. A signed webhook
  (`payment.captured`, `order.paid`) confirms it even if the shopper closes the tab. Unpaid online
  orders are cancelled after 30 minutes and their stock goes back on sale.
- **Emailed one-time codes and branded HTML email.** Sign-up, password reset and every cash on
  delivery order need a 6-digit code: stored only as a hash, with an expiry, 5 attempts and a resend
  cooldown. Order emails (placed, each status change, cancelled) are mobile-friendly HTML with a
  plain-text copy, sent through Brevo's HTTPS API or any SMTP service such as Gmail. Without either,
  development prints codes in the console.
- **Order tracking like a courier's.** Every step stores its exact time, place and note. Orders get
  a ship-by date (2 PM India-time cutoff), a delivery date from the PIN-code distance to the
  warehouse, and a courier tracking ID once confirmed. The shopper's page updates when they come
  back to the tab.
- **GST invoices.** A PDF tax invoice for every confirmed order, with GST at 5% or 18% by item value
  and CGST + SGST within the seller's state or IGST across states.
- **AI try-on that fails over.** Photo renders run as background jobs across several Hugging Face
  Spaces (IDM-VTON and backups), FASHN or Replicate. A busy, sleeping or failing engine hands over
  to the next one within a time budget; a failed render refunds its credit and tells the shopper
  why. Identical repeat renders come back from cache at no cost. The live camera try-on runs
  entirely in the browser with MediaPipe pose tracking.
- **Admin analytics.** Revenue (cancelled orders left out), order count, average order value, cash
  on delivery against online, a daily revenue series in India time, try-on success rate and active
  users, plan mix, top sellers, low-stock alerts, and a one-click orders CSV export that is safe to
  open in Excel.
- **Bilingual.** Every screen and message in English and Hindi (i18next), with dates in Indian
  format and India time.

## Architecture

```mermaid
flowchart LR
  Client["Client<br/>React 19, Vite, Tailwind CSS v4<br/>i18next EN/HI, MediaPipe"]
  API["API<br/>Express 5, TypeScript, Zod"]
  DB[("MongoDB Atlas")]
  Pay["Razorpay"]
  Mail["Brevo HTTPS API<br/>or SMTP (Nodemailer)"]
  AI["Hugging Face Spaces<br/>IDM-VTON and backups"]
  Paid["FASHN / Replicate<br/>optional"]

  Client -- "REST /api, HTTP-only JWT cookie" --> API
  Client -- "Checkout popup" --> Pay
  API --> DB
  API -- "Create order, verify signature" --> Pay
  Pay -- "Signed webhook" --> API
  API -- "Codes and order emails" --> Mail
  API -- "Background photo jobs" --> AI
  API -.-> Paid
```

- The **storefront** is a single-page React app. In development Vite proxies `/api` and
  `/uploads` to the API; in production the API can serve the built storefront from the same
  address, or the storefront can live on Vercel.
- The **API** keeps catalogue, bags, orders, accounts and try-on looks in MongoDB Atlas. Sessions
  are an HTTP-only JWT cookie that is invalidated when the password changes. Request bodies and
  queries are validated with Zod; login, sign-up, codes and try-ons are rate-limited.
- **Photo try-ons** reserve a credit, send the photo to the AI engine, save the result under
  `uploads/`, and give the credit back on any failure. The browser polls the job for progress.

| Layer | Built with |
| --- | --- |
| Storefront | React 19, React Router, Vite, Tailwind CSS v4, i18next, MediaPipe Tasks, Recharts, lucide icons |
| API | Node.js 20, Express 5, TypeScript, Mongoose 8, Zod, Helmet, express-rate-limit, sharp, pdfkit, Nodemailer, @gradio/client |
| Data and services | MongoDB Atlas, Razorpay, Hugging Face Spaces (or FASHN / Replicate), Brevo or any SMTP service |
| Tests | Vitest, Supertest and an in-memory MongoDB for the API; Node's test runner for the client |

```
virtual-tryon-app/
  server/   Express + TypeScript API (port 5000): config, models, controllers, services, routes
  client/   React + Vite storefront and admin console (port 5173)
```

## Features

- **Store:** home, shop with filters, product pages with a size finder, stock left per size and a
  delivery date by PIN code, wishlist, bag, checkout (cash on delivery, or UPI/card through
  Razorpay), order tracking and order emails.
- **Try-on studio** (`/studio`): live camera with an outfit rail, fit sliders and snapshots; photo
  try-on with a before/after slider, save, download and share. The studio checks the photo first:
  it warns about group photos or unreadable ones, and offers to extend a waist-up photo to full
  body (beta) before any credit is spent.
- **Plans:** Free (10 photo try-ons a month), Pro Stylist (₹499, 150) and Brand Studio (₹2,999,
  2,000). The live camera is always free.
- **Account:** profile and measurements, addresses, orders with tracking and GST invoices, try-on
  gallery (deleting a look also deletes the photo), plan and credits.
- **Admin** (`/admin`): analytics dashboard with CSV export, products with photo and try-on layer
  uploads, catalogue import (DummyJSON, Platzi or your own JSON feed), the order workflow with
  location and note for each step, customers and credits, and try-on engine settings.

## Local setup

You need **Node.js 20.19 or newer** and a MongoDB Atlas database (the free tier is enough).

1. Copy the settings templates and fill them in. They list every setting with comments; real
   values stay in `.env`, which git ignores.

   ```powershell
   Copy-Item server\.env.example server\.env
   ```

   ```powershell
   Copy-Item client\.env.example client\.env
   ```

   At minimum set `MONGODB_URI` and a `JWT_SECRET` of 48+ random characters in `server/.env`.

2. Install and load the demo catalogue:

   ```powershell
   cd server; npm install; npm run seed
   ```

   ```powershell
   cd ..\client; npm install
   ```

   `npm run seed` adds the 50-piece catalogue (photos are downloaded into `server/uploads/catalog`),
   draws the try-on layers, and creates demo accounts, orders and activity. It is safe to run
   again. `npm install` in `client/` also copies the MediaPipe files and the pose model (about
   6 MB) into `client/public/vendor/mediapipe`.

3. Start the API and the storefront in two terminals:

   ```powershell
   cd server; npm run dev
   ```

   ```powershell
   cd client; npm run dev
   ```

Open http://localhost:5173. The live camera needs `localhost` or `https://`.

When the API starts it says what is switched on, and whether Razorpay accepts the keys, without printing any key:

```
[setup] Email: Brevo HTTPS API (sender: orders@your-shop.in) | Razorpay: test keys + webhook | Try-on: huggingface (HF token set)
[payments] Razorpay accepted the test keys.
```

**Demo logins** for your local copy only, created by `npm run seed`. They are switched off on the
[live demo](https://taana-beta.vercel.app); register your own account there instead.

| Role | Email | Password |
| --- | --- | --- |
| Admin | `admin@taana.test` | `TaanaAdmin@2026` |
| Shopper | `user@taana.test` | `TaanaUser@2026` |

Before the site goes on the internet, register your own account, make it an admin with
`npm run admin:promote -- you@example.com` in `server/`, then deactivate both demo accounts in
Admin > Customers.

### Settings

| Setting (`server/.env`) | Needed? | What it does |
| --- | --- | --- |
| `MONGODB_URI`, `MONGODB_DB_NAME` | Yes | Atlas connection string and database name (`taana`) |
| `JWT_SECRET` | Yes | Signs session cookies; 48+ random characters |
| `JWT_EXPIRES_IN`, `COOKIE_SAMESITE` | No | Session length (`7d`); `none` when storefront and API are on different sites |
| `PORT`, `NODE_ENV`, `CLIENT_URL` | No | API port (5000), `production` when live, the storefront's address (used in email links) |
| `DNS_SERVERS` | No | DNS for `mongodb+srv` lookups (default 8.8.8.8, 1.1.1.1) |
| `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME` | For real email | Codes and order emails over HTTPS; used first when set. The sender must be verified in Brevo; the name defaults to Taana |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Or this | The same emails over SMTP, for local use and hosts that allow it. Production needs one of the two |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | For online payments | Razorpay keys (`rzp_test_` while testing) |
| `RAZORPAY_WEBHOOK_SECRET` | Recommended | Confirms payments when the shopper closes the tab |
| `HF_TOKEN`, `HF_SPACE`, `HF_BACKUP_SPACES` | For AI try-on | Hugging Face token, main Space and backups |
| `FASHN_API_KEY`, `REPLICATE_API_TOKEN`, `REPLICATE_MODEL_VERSION` | No | Paid try-on engines |
| `SELLER_ADDRESS`, `SELLER_STATE`, `SELLER_GSTIN` | For invoices | Printed on GST invoices; the address's PIN code and city set delivery dates and the fulfilment centre in tracking |
| `UPLOAD_DIR` | No | Where photos and results are stored (default `server/uploads`) |

`client/.env` has one setting, `VITE_API_URL`: `/api`, or the API's full address when it is on
another domain.

## API overview

All responses are JSON `{ success, data, message }` (the invoice PDF and the CSV export excepted).
Routes marked **auth** need the session cookie; **verified** also needs a confirmed email.

| Area | Endpoints |
| --- | --- |
| Health | `GET /api/health`: `status`, `db`, `uptime`, `timestamp`; 503 while the database is down |
| Auth | `POST /auth/register`, `/auth/login`, `/auth/logout`, `/auth/verify-email/send`, `/auth/verify-email`, `/auth/password/forgot`, `/auth/password/reset`; `GET /auth/me` |
| Catalogue | `GET /dresses`, `/dresses/meta`, `/dresses/:slug`, `/delivery/:pincode`, `/plans`; `POST /size-finder` |
| Try-on | `POST /tryon/photo` (verified), `/tryon/snapshot` (auth), `/tryon/track`; `GET /tryon/engine`, `/tryon/looks`, `/tryon/looks/:id`; `PATCH`/`DELETE /tryon/looks/:id` |
| Bag | `GET /cart`; `POST /cart/items`, `/cart/merge`; `PATCH`/`DELETE /cart/items/:itemId`; `DELETE /cart` |
| Orders (verified) | `POST /orders/cod-code`, `/orders`; `GET /orders`, `/orders/:number`, `/orders/:number/invoice`; `POST /orders/:number/cancel`, `/orders/:number/pay` |
| Payments | `POST /payments/verify` (auth), `POST /payments/webhook` (Razorpay signature) |
| Account (auth) | overview, profile, measurements, password, addresses, wishlist, credits; `GET /subscription`, `POST /subscription/change` |
| Admin (admin role) | `GET /admin/analytics?range=7\|30\|90`, `GET /admin/orders`, `GET /admin/orders/export.csv`, `PATCH /admin/orders/:id/status`, products, catalogue import, users and credits, try-on engine |

## Tests

```powershell
cd server; npm test
```

GitHub Actions ([`ci.yml`](.github/workflows/ci.yml)) runs the server's typecheck, build and tests and
the client's tests and build on every push and pull request to `main`, with no secrets.

78 tests run against an in-memory MongoDB (the first run downloads it), with email and payment
providers stubbed so no real key is ever used:

- **API (42):** auth and email codes, password-change sign-out, cross-site write refusal, the
  partitioned session cookie,
  verified-only routes, catalogue and bag, checkout pricing from the catalogue only, idempotent
  retries, the last piece sold once, cash on delivery codes (expiry, attempts, resend wait, a failed
  email), one confirmation email per order that never holds the order up, Razorpay signatures
  (valid, forged, wrong payment), refusals and timeouts, and webhooks, invoices, the tracking timeline with exact times and
  places, admin analytics (admin-only, revenue without cancelled orders, IST daily series) and the
  CSV export, health check, background AI try-ons (failure reasons, credit refunds, half-photo
  extension) and engine fallback when a key is missing.
- **Units (36):** try-on fit maths, failure classification, catalogue classification, GST maths,
  size finder, email content, sending over Brevo or SMTP with time limits, ship-date cutoff, CSV escaping and formula safety, the setup line
  never printing a key, restoring catalogue photos and try-on layers on a fresh disk.

The client has photo-framing, signed-out-session and error-message tests (`cd client; npm test`). `npm run typecheck` and `npm run build`
in `server/`, and `npm run build` in `client/`, must pass before a commit.

## Deployment

The storefront and API can run as one service (the API serves `client/dist`) or apart, for example
Vercel for the storefront and Render for the API.

- **Render:** [`render.yaml`](render.yaml) is a Blueprint for all of this (New > Blueprint in the
  Render dashboard); it asks for each secret once. By hand: Root Directory `server`, build with `npm ci --include=dev && npm run build`
  (TypeScript is a dev dependency, which `NODE_ENV=production` would skip), start with
  `npm start`, and set the health check path to `/api/health`. Render's disk is wiped on each
  deploy and restart. The API downloads the catalogue photos again when it starts, but shoppers'
  photos and admin uploads need a disk: attach one and point `UPLOAD_DIR` at it.
- **Email on Render:** the free plan [blocks outgoing SMTP](https://render.com/docs/outbound-connections)
  (ports 25, 465 and 587), so Gmail SMTP times out there. Use Brevo's HTTPS API instead: create a key
  in [Brevo](https://app.brevo.com) (Settings > SMTP & API > API keys; "Transactional email" is the
  only permission it needs), verify the address you send from under Senders, and set `BREVO_API_KEY`,
  `BREVO_SENDER_EMAIL` and `BREVO_SENDER_NAME` in the service's Environment tab. Render does not add new `sync: false` keys to a service that already exists, so type them in
  yourself. Two things to know: Brevo sends for a free address such as `@gmail.com` from its own
  `@brevosend.com` domain, so use your own domain when you have one; and if codes stop with
  `Brevo refused the email (HTTP 401)`, allow the server under Settings > Security > Authorized IPs.
- **Vercel** (Root Directory `client`): set `VITE_API_URL=https://your-api.onrender.com/api`.
  `client/vercel.json` sends every path to `index.html`, so a refresh on `/studio` works.
- **Split domains:** set `COOKIE_SAMESITE=none` and `CLIENT_URL` to the storefront's address.
  The session cookie then travels with cross-site requests, so the API refuses any write whose
  `Origin` is not in `CLIENT_URL`. The cookie is also `Partitioned` (tied to the storefront), so
  browsers that block third-party cookies still keep it: Chrome, Edge, Firefox and Safari 26.2 or
  later. Older browsers are told at sign-in that their cookie was blocked. Invoice and CSV
  downloads go through the session for the same reason, rather than as plain links to the API.
- **Atlas:** add the server's outbound IP addresses to **Network Access**.
- **Razorpay webhook:** `https://your-api.onrender.com/api/payments/webhook` with events `payment.captured`
  and `order.paid`; its secret goes in `RAZORPAY_WEBHOOK_SECRET`.

In production the session cookie is `Secure`, the API trusts the first proxy, and online payments
without Razorpay keys are refused (cash on delivery still works), so no plan can be started for
free.

## Reference

### AI try-on engines

Without any key, photo try-ons use **Smart Pose-Fit**, which finds shoulders and hips and
composites the garment layer onto the photo: free and instant. For photo-real renders add a key and
restart the API:

| Engine | Setting | Where to get it |
| --- | --- | --- |
| IDM-VTON on Hugging Face | `HF_TOKEN` | https://huggingface.co/settings/tokens |
| FASHN AI | `FASHN_API_KEY` | https://app.fashn.ai |
| IDM-VTON on Replicate | `REPLICATE_API_TOKEN` | https://replicate.com/account/api-tokens |

Hugging Face Spaces are tried in this order (change it with `HF_SPACE` and `HF_BACKUP_SPACES`;
an empty `HF_BACKUP_SPACES=` turns the backups off):

| Space | Used for |
| --- | --- |
| `yisol/IDM-VTON` | Tops, shirts, blazers and jackets (its mask covers the upper body) |
| `jallenjia/Change-Clothes-AI` | Dresses, sarees and full-length outfits first; backup for tops |
| `franciszzj/Leffa` | Backup, with its DressCode model for full-length outfits |
| `levihsu/OOTDiffusion` | Last backup |

A render usually takes 20 to 45 seconds. Each Space gets at most 50 seconds and the whole render
95, so a stuck Space fails over quickly. A free Hugging Face account has a daily GPU limit; when it
runs out the studio says so at once and the credit is refunded. **Admin > Try-on engine** shows
which keys the API found and can pin one engine. Best results come from one person facing the
camera, shoulders to knees in view, and a flat product photo marked **AI try-on** in the product
editor. AI providers bill per render, so check their pricing first.

### Codes, emails and payments

- **Sign-up and reset codes:** 6 digits, 10 minutes, 5 tries, resend after a minute.
- **Cash on delivery code:** emailed at checkout; the order is created only with the right code
  (5 minutes, 5 tries), so a stolen session cannot send cash on delivery orders anywhere.
- **Order emails:** "Order placed successfully" with items, total, payment method, ship-by and
  delivery dates and address; each status update with its time, place, tracking ID and expected
  delivery; cancellations with the reason and any refund. They are sent in the background, so a slow
  or failed email never holds up or fails the order. "Order placed" goes out once, when a cash on
  delivery order is placed or an online payment is verified: `confirmationEmailSent` on the order is
  claimed before sending, so the checkout page and the webhook cannot both send it, and it is freed
  again if the email fails, so the later of the two tries once more.
- **Time limits:** an email gets 10 seconds and so does Razorpay. A code that could not be sent answers
  503 (`EMAIL_NOT_SENT`) and can be asked for again without the one-minute wait. Checkout opens the
  code box only after the email service accepted the email.
- **Razorpay:** without keys, development and tests simulate UPI/card payments and paid plans. When
  a payment cannot be opened, the order is undone, the bag and stock go back, and the answer is a 503
  with a plain message and a `code`. Razorpay's own status, error code and reason are in the API log
  on a `[payments]` line.

  | `code` | What happened |
  | --- | --- |
  | `PAYMENT_KEYS_REJECTED` | `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` are wrong or from different pairs |
  | `PAYMENT_REFUSED` | Razorpay refused this payment, for example over the account's limit |
  | `PAYMENT_TIMEOUT` | No answer within 10 seconds |
  | `PAYMENT_UNREACHABLE` | No connection to Razorpay |

### GST invoices

Shop prices include GST: 5% for pieces up to ₹2,500 before tax and 18% above (the rates since
22 September 2025); shipping takes the rate of the main item. Shoppers in the seller's state get
CGST and SGST, everyone else IGST. The invoice number is the order number (unique, not
consecutive), so check with an accountant whether a yearly series is needed.

### Catalogue import

**Admin > Catalogue import** pulls from DummyJSON, Platzi Fake Store or your own `https://` JSON
feed (an array, or an object with `products` or `items`). Each entry needs `name` or `title`,
`price` (rupees, or `"currency": "USD"`) and an `https://` image (`image`, `imageUrl`, `thumbnail`
or `images`). Imports arrive as drafts until published.

### Commands

| Where | Command | What it does |
| --- | --- | --- |
| `server/` | `npm run dev` | API with auto-reload |
| `server/` | `npm run typecheck` | TypeScript check |
| `server/` | `npm run build` / `npm start` | Compile to `dist/` and run it |
| `server/` | `npm test` | The 63 API and unit tests |
| `server/` | `npm run seed` | Load or refresh the demo catalogue and accounts (`-- --photos` downloads photos again) |
| `client/` | `npm run dev` | Storefront with hot reload |
| `client/` | `npm run build` / `npm run preview` | Production build and a local preview |
| `client/` | `npm test` | Photo framing and signed-out-session checks |

### Troubleshooting

- **`querySrv ECONNREFUSED` connecting to Atlas:** some networks block the DNS lookups that
  `mongodb+srv://` needs. The API uses public DNS for them; change `DNS_SERVERS` if those are
  blocked too.
- **"Cannot reach the server":** the API isn't running.
- **Port already in use:** close the old terminal or change `PORT`; then update the proxy targets
  in `client/vite.config.js` to match.
- **Camera blocked:** allow it from the camera icon in the address bar, then press **Start camera**.
- **"Today's free AI time is used up" or "The AI servers are busy":** the Hugging Face daily limit
  or the public queues. Retry later; `[tryon]` lines in the API log say which Space failed and why.
- **Body tracking does not load:** run `npm install` in `client/` again to restore
  `/vendor/mediapipe` (the studio falls back to the jsDelivr CDN meanwhile).

Product photos come from Pexels. The demo catalogue, orders and customers are made up.

## License

[MIT](LICENSE) © 2026 Meena Latta. Product photos come from Pexels under the
[Pexels license](https://www.pexels.com/license/).
