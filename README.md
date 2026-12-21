# Taana: virtual dress try-on storefront

Taana is a fashion storefront where shoppers try clothes on before buying, either live through
the webcam or on an uploaded photo. It comes with a shopper account area and an admin panel.

- **Storefront:** home, shop with filters, product pages with a size finder, wishlist, bag,
  checkout (cash on delivery, or UPI/card in test mode) and order tracking. English and Hindi.
- **Try-on studio** (`/studio`):
  - Live camera: body tracking in the browser with MediaPipe, an outfit rail, fit sliders and
    snapshots.
  - Photo try-on: a free preview, then a server render (FASHN AI, IDM-VTON on Replicate or
    Hugging Face, or the built-in Smart Pose-Fit), with a before/after slider, save, download
    and share.
- **Plans:** Free (10 photo try-ons a month), Pro Stylist (₹499, 150) and Brand Studio (₹2,999,
  2,000). The live camera is always free and unlimited.
- **Account:** profile and measurements, addresses, orders, try-on gallery, plan and credits.
- **Admin** (`/admin`):
  - Analytics.
  - Product editing with photo and try-on layer uploads.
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

**Hugging Face:** `HF_SPACE` defaults to `yisol/IDM-VTON`. The public Space is free but slow and
often busy.

Then sign in as admin and open **Admin > Try-on engine**:

- **Automatic** uses the first engine that has a key, otherwise Smart Pose-Fit. You can also pin
  a specific engine.
- The providers list shows which keys the API found.
- **The fallback setting:** when it is on, a failed AI render is made with Smart Pose-Fit instead.
  When it is off, the shopper's credit is refunded.

Every photo render costs the shopper one credit. AI providers also bill you per render, so check
their pricing before you enable one.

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
- Serve over HTTPS. In production the session cookie is marked `Secure`.
- Add your server's IP address to the MongoDB Atlas **Network Access** list.

## Useful commands

| Where | Command | What it does |
| --- | --- | --- |
| `server/` | `npm run dev` | API with auto-reload |
| `server/` | `npm run typecheck` | TypeScript check, no output files |
| `server/` | `npm run build` / `npm start` | Compile to `dist/` and run it |
| `server/` | `npm test` | 28 API and unit tests on an in-memory MongoDB (the first run downloads it) |
| `server/` | `npm run seed` | Load or refresh the demo catalogue and accounts |
| `client/` | `npm run dev` | Storefront with hot reload |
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
- **Body tracking does not load:** the studio loads MediaPipe from `/vendor/mediapipe` and falls
  back to the jsDelivr CDN. Run `npm install` in `client/` again to restore the local copy.

Product photos come from Pexels. The demo catalogue, orders and customers are made up for
testing.
