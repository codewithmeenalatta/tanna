# Taana: virtual dress try-on storefront

Taana is a fashion storefront where shoppers try clothes on before buying, either live through
the webcam or on an uploaded photo. It comes with a shopper account area and an admin panel.

**Live site:** _add the URL here once it is deployed._

<!-- Screenshots: save them in docs/screenshots/ and uncomment.
![Shop](docs/screenshots/shop.png)
![Try-on studio](docs/screenshots/studio.png)
![Order tracking and GST invoice](docs/screenshots/order.png)
-->

- **Storefront:** home, shop with filters, product pages with a size finder, stock left per size
  and a delivery date by PIN code, wishlist, bag, checkout (cash on delivery, or UPI/card through
  Razorpay), order tracking and order emails. English and Hindi.
- **Accounts:** sign-up with a 6-digit email code (throwaway inboxes refused), password reset by
  email code. Orders and photo try-on credits open once the email is confirmed.
- **Try-on studio** (`/studio`):
  - Live camera: body tracking in the browser with MediaPipe, an outfit rail, fit sliders and
    snapshots. **Capture & realistic AI try-on** sends the current camera frame to the photo
    try-on.
  - Photo try-on: your photo beside the real product photo, then a realistic AI render (IDM-VTON
    and other models on Hugging Face, FASHN AI or Replicate; the built-in Smart Pose-Fit when no
    AI engine is set up). The result shows in full, with a Compare button for a before/after
    slider, plus save, download and share.
  - Photo check: the studio finds the person in the uploaded photo and warns about group photos or
    photos it cannot read. A waist-up photo with an outfit that reaches below the waist gets a
    notice before any credit is spent: upload a full-body photo, switch to a top or blazer, or turn
    on **Extend half photo to full body (beta)**. That option has a Hugging Face Space
    (`multimodalart/flux-fill-outpaint`) paint the legs and feet first (2-minute limit), then runs
    the normal try-on. If either step fails, the credit comes back.
- **Plans:** Free (10 photo try-ons a month), Pro Stylist (₹499, 150) and Brand Studio (₹2,999,
  2,000). The live camera is always free and unlimited.
- **Account:** profile and measurements, addresses, orders with a tracking timeline (exact time and
  place of each step, ship-by and delivery dates, courier and tracking ID) and a GST
  invoice PDF, try-on gallery (deleting a look also deletes your photo), plan and credits.
- **Admin** (`/admin`):
  - Analytics.
  - Product editing with photo and try-on layer uploads, and a choice of which photo the AI
    try-on drapes.
  - Catalogue import from DummyJSON, Platzi or your own JSON feed.
  - Order status workflow.
  - Customers, plans and credits.
  - Try-on engine settings.

```
virtual-tryon-app/
  server/   Node + Express + TypeScript + Mongoose API (port 5000)
  client/   React + Vite + Tailwind CSS v4 storefront (port 5173)
  _legacy/  the previous version of the project, kept locally only (git-ignored)
```

## How it fits together

- The **storefront** is a single-page React app. In development Vite proxies `/api` and
  `/uploads` to the API; in production the API serves the built storefront from the same address.
- The **API** keeps everything in MongoDB Atlas: catalogue, bags, orders, accounts, try-on looks.
  Sessions are an HTTP-only JWT cookie. Prices, stock and payment amounts are always worked out on
  the server.
- **Photo try-ons** run as background jobs. The API reserves a credit, sends the photo to the AI
  engine (Hugging Face Spaces, FASHN or Replicate), saves the result under `uploads/`, and gives
  the credit back if anything fails. The browser polls the job for progress.
- The **live camera** try-on runs entirely in the browser (MediaPipe pose tracking), so it costs
  nothing and sends no video to the server.
- **Payments** go through Razorpay: the API opens the Razorpay order and only trusts a payment
  after checking its signature. **Email** (codes and order updates) goes through any SMTP service.

| Part | Built with |
| --- | --- |
| Storefront | React 19, React Router, Vite, Tailwind CSS v4, i18next (English, Hindi), MediaPipe, lucide icons |
| API | Node.js 20, Express 5, TypeScript, Mongoose 8, Zod, sharp, pdfkit, Nodemailer, @gradio/client |
| Data and services | MongoDB Atlas, Razorpay, Hugging Face Spaces (or FASHN / Replicate), any SMTP service |
| Tests | Vitest, Supertest and an in-memory MongoDB for the API; Node's test runner for the client |

## Demo logins

`npm run seed` creates these accounts (and refreshes their passwords if they already exist):

| Role    | Email              | Password          |
| ------- | ------------------ | ----------------- |
| Admin   | `admin@taana.test` | `TaanaAdmin@2026` |
| Shopper | `user@taana.test`  | `TaanaUser@2026`  |

The admin panel is at http://localhost:5173/admin. Change or remove these accounts before you put
the site on the internet. To make any registered account an admin, run
`npm run admin:promote -- someone@example.com` in `server/`.

## Your `.env` files

Your existing settings are kept:

- `server/.env`: MongoDB Atlas URI, database name, JWT secret and the rest of the API settings.
- `client/.env`: `VITE_API_URL=/api`.
- Backups of the originals from before the rebuild:
  - `server/.env.backup-2026-12-21`
  - `client/.env.backup-2026-12-21`
  - `_legacy/backend/.env.backup-2026-12-21`
  - `_legacy/frontend/.env.backup-2026-12-21`

None of these are committed to git. `server/.env.example` and `client/.env.example` list every
setting with comments. If you start on a new machine, copy them to `.env` and fill them in.

When the API starts it prints one line saying what is switched on, without printing any key:

```
[setup] Email codes: SMTP (smtp.gmail.com:587) | Razorpay: test keys + webhook | Try-on: huggingface (HF token set)
```

| Setting (`server/.env`) | Needed? | What it does |
| --- | --- | --- |
| `MONGODB_URI`, `MONGODB_DB_NAME` | Yes | Atlas connection string and database name (`taana`) |
| `JWT_SECRET` | Yes | Signs session cookies; 48+ random characters |
| `JWT_EXPIRES_IN`, `COOKIE_SAMESITE` | No | Session length (`7d`); `none` when storefront and API are on different domains |
| `PORT`, `NODE_ENV`, `CLIENT_URL` | No | API port (5000), `production` when live, the storefront's address |
| `DNS_SERVERS` | No | DNS for `mongodb+srv` lookups (default 8.8.8.8, 1.1.1.1) |
| `HF_TOKEN`, `HF_SPACE`, `HF_BACKUP_SPACES` | No | Free Hugging Face try-on: your token, the main Space, backup Spaces |
| `FASHN_API_KEY` | No | Paid FASHN try-on |
| `REPLICATE_API_TOKEN`, `REPLICATE_MODEL_VERSION` | No | Paid Replicate try-on |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | For online payments | Razorpay keys (`rzp_test_` while testing) |
| `RAZORPAY_WEBHOOK_SECRET` | Recommended | Confirms payments when the shopper closes the tab |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | For real email | Sign-up and reset codes, order emails |
| `SELLER_ADDRESS`, `SELLER_STATE`, `SELLER_GSTIN` | For invoices | Printed on GST invoices; the address's PIN code sets delivery dates |
| `UPLOAD_DIR` | No | Where photos and results are stored (default `server/uploads`) |
| `TRYON_PROVIDER`, `TRYON_API_KEY` | No | Old single-key setup, still read |

`client/.env` has one setting, `VITE_API_URL` (`/api` unless the API is on another domain).

## Run it in VS Code

You need Node.js 20.19 or newer. Open the `virtual-tryon-app` folder in VS Code, then open a
terminal with **Terminal > New Terminal** (PowerShell).

**First time only**, install everything and load the demo catalogue:

```powershell
cd server
```

```powershell
npm install
```

```powershell
npm run seed
```

```powershell
cd ..\client
```

```powershell
npm install
```

`npm run seed`:

- Adds the 50-piece catalogue and downloads its photos into `server/uploads/catalog`.
- Draws the try-on layers.
- Creates the demo accounts and some demo orders and activity.

It is safe to run again. `npm run seed -- --photos` downloads the photos again.

`npm install` in `client/` also copies the MediaPipe body-tracking files into
`client/public/vendor/mediapipe` and downloads the pose model (about 6 MB).

**Every time**, start the API and the storefront in two terminals (use the **Split Terminal**
button in the terminal panel):

Terminal 1, the API on http://localhost:5000:

```powershell
cd server; npm run dev
```

Terminal 2, the storefront on http://localhost:5173:

```powershell
cd client; npm run dev
```

Then open http://localhost:5173. Vite forwards `/api` and `/uploads` to the API, so the browser
sees a single site.

The live camera needs `localhost` or `https://`. Browsers block cameras on plain `http://` LAN
addresses.

## Plug in an AI try-on engine

Out of the box, photo try-ons use **Smart Pose-Fit**:

- It finds the shoulders and hips and composites the garment layer onto the photo.
- It is free, instant and needs no key.

For photo-real results, add one of these keys to `server/.env`, then restart the API (press
`Ctrl+C` in terminal 1, then run `npm run dev` again):

| Engine | Setting in `server/.env` | Where to get it |
| --- | --- | --- |
| FASHN AI | `FASHN_API_KEY=...` | https://app.fashn.ai, then API keys |
| IDM-VTON on Replicate | `REPLICATE_API_TOKEN=...` | https://replicate.com/account/api-tokens |
| IDM-VTON on Hugging Face | `HF_TOKEN=...` (optional, raises the free quota) | https://huggingface.co/settings/tokens |

**Replicate:** `REPLICATE_MODEL_VERSION` is optional and defaults to a known IDM-VTON version.
Set it only if you want a different version.

**Hugging Face** uses free public Spaces, tried in this order:

| Space | What it is used for |
| --- | --- |
| `yisol/IDM-VTON` (`HF_SPACE`) | Tops, shirts, blazers and jackets. Its automatic mask covers the upper body only. |
| `jallenjia/Change-Clothes-AI` | IDM-VTON with a dress mode, so the first try for dresses, sarees and full-length outfits. Also the backup for tops. |
| `franciszzj/Leffa` | Backup (its DressCode model for full-length outfits). |
| `levihsu/OOTDiffusion` | Last backup. |

- **How a render runs.** It runs in the background, usually in 20 to 45 seconds. The studio shows
  the queue position and the model in use. The next Space is tried when one is busy, asleep or
  fails. Each Space gets at most 50 seconds and the whole render at most 95, so a stuck Space
  fails over quickly. Photos go to the Space at 768 × 1024, with 20 denoising steps where the
  Space allows it (Leffa needs 30).
- **Repeats are free.** Trying the same photo on the same outfit again returns the earlier
  result at once, without a new render or a credit.
- **Change the order.** Set `HF_SPACE` and `HF_BACKUP_SPACES` (comma-separated) in `server/.env`.
  `HF_BACKUP_SPACES=` with nothing after it turns the backups off.
- **Daily limit.** `HF_TOKEN` is needed in practice. A free Hugging Face account gets a few minutes
  of shared GPU time and a limited number of runs a day; Pro raises both. When either runs out,
  every Space refuses at once ("exceeded your ZeroGPU runs limit") until it resets, and the studio
  says so straight away.
- **No drawn fallback.** When an AI render fails, the shopper sees why (GPU time used up, queue
  busy, Space asleep, took too long, or the model could not drape the photo), gets the credit
  back, and can retry. A failed render is never swapped for a drawn outfit.

Then sign in as admin and open **Admin > Try-on engine**:

- **Automatic** uses the first engine that has a key, otherwise Smart Pose-Fit. You can also pin
  a specific engine.
- The providers list shows which keys the API found, and the Hugging Face Spaces in the order
  they are tried.

**Best results:** one person facing the camera, shoulders to knees in view, in fitted plain
clothes. The AI drapes the photo marked **AI try-on** in the product editor, which is the main
photo unless you pick another. A flat shot of the garment on white works best: add one to the
product's photos and mark it, and the shop keeps showing the first photo. With a lifestyle photo
(a model outdoors) the AI has to pick the garment out of the scene, so small details can be lost.
Sleeves and length tend to follow what the shopper is already wearing.

Every photo render costs the shopper one credit. AI providers also bill you per render, so check
their pricing before you enable one.

## Email codes and online payments

**Email codes.** Sign-up and password reset send a 6-digit code that works for 10 minutes, allows
5 tries, and can be re-sent once a minute. Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER` and `SMTP_PASS`
in `server/.env` to send real emails. Without them, development prints each code in the API
console. Accounts that existed before email codes were added count as confirmed.

**Cash on delivery code.** Choosing cash on delivery at checkout emails a 6-digit code to the
shopper's account email. The order is created only after the right code is entered (5 minutes,
5 tries, a new code after a minute), so a stolen session cannot send cash on delivery orders to
any address. Without SMTP, development prints this code in the API console too.

**Order emails.** All emails (codes and orders) are sent as branded HTML with a plain-text copy
for mail apps that show text only. With SMTP set, shoppers get an "Order placed successfully" email with the order
ID, items, total, payment method (cash on delivery or paid online) and delivery address. Cash on
delivery orders get it once the code is accepted, online orders once the payment is verified.
Status changes from the admin panel and cancellations get a short email with a tracking link
(cancellations also give the reason and any refund). Without SMTP, development logs one line per
email instead. A failed email never fails the order.

**Razorpay.** Set `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` (use the `rzp_test_` keys from the
Razorpay dashboard while testing). Then:

1. The server prices the order or plan from the database and opens a Razorpay order for that
   amount. Nothing the browser sends about prices is used.
2. The shopper pays in Razorpay Checkout.
3. The server checks the payment signature (HMAC-SHA256 with your key secret). Only then is the
   order confirmed or the paid plan and its credits started.

Add the webhook `https://<your-api>/api/payments/webhook` (events `payment.captured` and
`order.paid`) and put its secret in `RAZORPAY_WEBHOOK_SECRET`. It confirms payments even when the
shopper closes the tab. Online orders left unpaid for 30 minutes are cancelled and their stock
goes back on sale.

Without Razorpay keys, development and the tests simulate UPI/card payments and paid plans.
Production refuses them (cash on delivery still works), so no plan can be started for free.

## GST invoices

Confirmed orders have a **Download GST invoice (PDF)** button. The invoice shows each item with its
taxable value and GST, the shipping address and the verified payment ID. Shop prices include GST:
5% for pieces up to ₹2,500 before tax and 18% above that (the rates since 22 September 2025).
Shipping takes the rate of the main item. Set `SELLER_ADDRESS`, `SELLER_STATE` and `SELLER_GSTIN`
in `server/.env`. Shoppers in your state get CGST and SGST; everyone else gets IGST. Each invoice
number is the order number (unique but not consecutive), so check with your accountant whether you
need a yearly series.

## Catalogue import

In **Admin > Catalogue import**:

1. Pick DummyJSON, Platzi Fake Store, or your own feed.
2. Start the import.

Imported products arrive as **drafts**, so they stay out of the shop until you publish them,
either one by one in **Products** or all at once with the **Publish drafts** button on the import page.

A custom feed must be an `https://` URL that returns one of these:

- a JSON array, or
- an object with a `products` or `items` array.

Each entry needs:

- `name` (or `title`)
- `price` (in rupees, or with `"currency": "USD"`)
- at least one `https://` image in `image`, `imageUrl`, `thumbnail` or `images`

Optional fields are `id` or `sku`, `description`, `rating`, `tags`, `brand`, `category`, `type`
and `occasion`. The importer reads the category, type and occasion to file each product under
the right collection.

## Production build

Build both parts, then let the API serve the built storefront from one address:

```powershell
cd client; npm run build
```

```powershell
cd ..\server; npm run build; npm start
```

Open http://localhost:5000. For a real deployment:

- Set `NODE_ENV=production` and `CLIENT_URL=https://your-domain` in `server/.env`.
- Serve over HTTPS. In production the session cookie is marked `Secure`, and the API trusts the
  first proxy (Render, Railway, Nginx) so that works behind one.
- Storefront on a different domain from the API (for example Vercel + Render): also set
  `COOKIE_SAMESITE=none` and `CLIENT_URL` to the storefront's address, and build the client with
  `VITE_API_URL=https://your-api-domain/api`. Keep `lax` when the API serves the storefront.
  Safari blocks cross-site cookies by default, so on iPhones and Macs sign-in only lasts if the
  storefront and API share a site (for example `taana.in` and `api.taana.in`).
- Vercel (Root Directory `client`): `client/vercel.json` sends every path to `index.html`, so a
  refresh on `/studio` or `/account/orders/...` works.
- Render (Root Directory `server`): build with `npm ci --include=dev && npm run build` (TypeScript
  is a dev dependency, which `NODE_ENV=production` would skip) and start with `npm start`. Its disk
  is wiped on each deploy, so uploaded photos do not survive one unless you attach a disk and
  point `UPLOAD_DIR` at it.
- Add your server's IP address to the MongoDB Atlas **Network Access** list.

## Useful commands

| Where | Command | What it does |
| --- | --- | --- |
| `server/` | `npm run dev` | API with auto-reload |
| `server/` | `npm run typecheck` | TypeScript check, no output files |
| `server/` | `npm run build` / `npm start` | Compile to `dist/` and run it |
| `server/` | `npm test` | 57 API and unit tests on an in-memory MongoDB (the first run downloads it) |
| `server/` | `npm run seed` | Load or refresh the demo catalogue and accounts |
| `client/` | `npm run dev` | Storefront with hot reload |
| `client/` | `npm test` | Photo framing checks (Node's built-in test runner) |
| `client/` | `npm run build` / `npm run preview` | Production build and a local preview of it |

## Troubleshooting

- **`querySrv ECONNREFUSED` when the API connects to Atlas:** some Windows networks block the DNS
  lookups that `mongodb+srv://` needs. The API already uses public DNS (8.8.8.8, 1.1.1.1) for
  them. Change `DNS_SERVERS` in `server/.env` if your network blocks those too.
- **"Cannot reach the server" in the storefront:** the API isn't running. Start it in terminal 1.
- **Port already in use:** another copy is still running. Close the old terminal, or change
  `PORT` in `server/.env`. If you change the API port, update the `/api` and `/uploads` proxy
  targets in `client/vite.config.js` to match.
- **Camera blocked:** allow it from the camera icon in the address bar, then press
  **Start camera** again.
- **"Today's free AI time is used up":** the Hugging Face account's daily GPU time has run out.
  It resets within a day; a Hugging Face Pro token, FASHN or Replicate avoids the limit.
- **"The AI servers are busy" or "starting up":** the public Spaces are queued or asleep. Retry
  after a minute; the API log lines starting with `[tryon]` say which Space failed and why.
- **A product photo is missing:** the shop shows a plain Taana placeholder in its place. Fix the
  photo's URL in the admin panel.
- **Body tracking does not load:** the studio loads MediaPipe from `/vendor/mediapipe` and falls
  back to the jsDelivr CDN. Run `npm install` in `client/` again to restore the local copy.

Product photos come from Pexels. The demo catalogue, orders and customers are made up for
testing.
