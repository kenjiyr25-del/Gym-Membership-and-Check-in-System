# ChargeUp Gym – Membership & Check-in System (CS-19)

> **Keep your membership energized.**

ELEC3 (Node.js) final project.

**Problem:** Local gyms track memberships on paper cards and can't tell who has expired or how busy the gym is.
**Users:** gym owner, front desk staff, members (each has their own login).

## Features

| Feature | Where |
|---|---|
| Member registration and plans (daily ₱100, monthly ₱1,200, annual ₱12,000) | Members page → **Register member** |
| Payment records and automatic expiry computation | Members → **Renew**, Payments page (owner) |
| Check-in by QR code with a laptop webcam or phone camera (auto check-in), member ID, or USB scanner | Check-in page |
| Expired-member alerts (entry denied) and "expiring soon" warnings | Check-in page, Dashboard |
| Peak-hour attendance chart (Chart.js) | Dashboard |
| **Member portal**: members log in with their member ID and PIN to see their QR pass, battery, plan, payments and check-in history, and change their PIN | `/member` |
| Printable member pass for the front desk (staff login) | `/card?code=GYM-0001` |
| Membership **battery**: shows how much of the current plan is left (full → low → critical → empty) | Members, Check-in, Dashboard, Member portal |
| Owner vs front-desk roles (PIN login) | All pages |

## Design and the membership battery

The interface uses a dark, neon-lime design (Anton display font, pill buttons, rounded cards). The ChargeUp logo (a dumbbell whose bar is a charged battery) is the hero graphic on the dashboard, login screens and 404 page. It is mobile-first: on phones, a bottom tab bar replaces the top navigation.

The battery shows how much of a member's current plan is left:

- **Percent** = days left (counting today) ÷ total days of the latest plan, rounded.
- **Lime (full):** 40% or more left.
- **Amber (low):** under 40% left.
- **Red (critical):** 3 days or fewer left.
- **Empty (0%):** expired or no plan. Entry is denied.

The members list has a **Low battery** filter that sorts members with the least time left to the top. The calculation is `getBattery()` in `src/services/membership.js`, and the API returns it as `battery_percent` and `battery_level`.

## QR scanning with a webcam or phone camera

On the **Check-in** page, tap **Start camera** and hold the member's QR pass (printed, or on their phone at `/member`) in front of the camera.

- **Automatic check-in:** each member is checked in as soon as their code is read. The scanner flashes lime (welcome), white (already in) or red (denied), beeps and vibrates on phones, then is ready for the next member about 2 seconds later. A pass held in front of the camera is not sent twice.
- **Picking a camera:**
  - Phones use the back camera automatically.
  - When there is more than one camera, a picker and a switch button appear. The choice is remembered.
  - A flashlight button appears on phones that support it.
- **Camera state:** the camera stays on between visits to the page and pauses when you switch tabs.
- **Why HTTPS is needed:** browsers only allow web pages to use the camera on a secure `https://` address (or `localhost` while developing). Hostinger gives your domain a free SSL certificate, so open the site as `https://your-domain`. If the page is opened with plain `http://`, the scanner explains this instead of failing silently.
- **Testing on your phone:** deploy to Hostinger and open `https://your-domain/checkin` on the phone. A local `http://192.168.x.x:3000` address will **not** work on a phone, because it is not secure. Laptops can test at `http://localhost:3000`.

## Member portal

Members open **`/member`** (on Hostinger: `https://your-domain/member`) and log in with their **member ID** (e.g. `GYM-0001`) and a **4 to 6 digit PIN**.

- **Getting a PIN:** the front desk types a PIN when registering the member, or leaves it blank and the system makes a random 6-digit PIN. The PIN is shown once on screen to give to the member.
- **Forgot PIN:** staff open the member's details and click **Reset member PIN**. This also logs the member out on every device.
- **Change PIN:** members can change it themselves from the portal.
- **Security:**
  - PINs are stored only as salted `scrypt` hashes, never as plain text.
  - Logins use a random token that lasts 30 days. Only its SHA-256 hash is kept in the database.
  - After 5 wrong PINs, that member ID is locked for 15 minutes.
  - A wrong ID and a wrong PIN give the same message, so nobody can guess which member IDs exist.
- **Privacy:** a member can only see their own data. The member pass (`/api/card/:code`) now needs a login. Staff can open any pass, and members can open only their own. Before this, anyone who knew a member ID could see that member's status.
- **Demo data:** every demo member's PIN is **`2468`**.
- **Older databases:** a database made by an older version gets the new PIN column added automatically on start. Existing members have no PIN until staff set one.

## Tech stack

Node.js · Express · SQLite (via `sql.js`, no native build needed) · Tailwind CSS · Chart.js · `qrcode` · `html5-qrcode` · Jest + Supertest

## Run it locally

```bash
npm install
cp .env.example .env        # optional: change PINs
npm run seed                # optional: demo members + 30 days of check-ins
npm start                   # http://localhost:3000
npm test                    # 66 tests
```

Default PINs: **owner `9999`**, **front desk `1234`**. Change them with `OWNER_PIN` and `STAFF_PIN`. Demo members log in at `/member` with PIN **`2468`**.

## Deploy on Hostinger (Node.js Web App)

You need a Hostinger plan that includes **Node.js Web Apps** (Business Web Hosting, Cloud, or a VPS).

1. Log in to **hPanel** → **Websites** → **Add website** → choose **Node.js Apps**.
2. Pick **Upload your website files** and upload this zip (`cs19-gym-checkin.zip`).
   It already excludes `node_modules`; Hostinger installs packages itself.
3. Check the build settings Hostinger detects (change them if they differ):
   - Framework: **Express** (or "Other")
   - Node.js version: **20.x** or **22.x**
   - Entry file: **`server.js`**
   - Install / build command: **`npm install`** (no build step needed, CSS is pre-built)
   - Start command: **`npm start`**
4. Open **Environment variables** and add:

   | Name | Example value | What it does |
   |---|---|---|
   | `OWNER_PIN` | `4821` | owner login (payments, revenue, delete) |
   | `STAFF_PIN` | `1357` | front desk login |
   | `APP_TZ` | `Asia/Manila` | time zone for "today", expiry and peak hours |
   | `SEED_DEMO` | `true` | fill an **empty** database with demo data (set to `false` for real use) |
   | `DB_PATH` | *(leave empty)* | defaults to `data/gym.sqlite` inside the app |

   Do **not** set `PORT`; Hostinger provides it.
5. Click **Deploy**. When it finishes, open your domain and log in with the owner PIN.
6. Turn on **SSL** for the domain (hPanel → Security → SSL). The QR camera scanner only works over HTTPS.

**Updating:** upload the new zip and redeploy. Before redeploying, download `data/gym.sqlite` with the File Manager as a backup, because a redeploy can replace the app folder. Upload it back to `data/` if your members disappear.

**Troubleshooting:** check the deployment **Logs** in hPanel. The app prints `ChargeUp Gym running on port …` when it starts. `GET /api/health` returns `{"ok":true}`.

## Project structure

```
server.js                 entry file (reads .env, opens DB, starts Express)
src/app.js                Express app: middleware + routes
src/db.js                 SQLite schema, query helpers, transactions, save to file
src/utils/dates.js        date math (add days/months, diff, time zone)
src/services/membership.js  plans object, expiry + status rules
src/services/members.js   member queries
src/services/payments.js  record payment / renewal
src/services/memberAuth.js  member PIN hashing, login sessions, lockout
src/middleware/           auth (PIN roles), validation, logger, error handler
src/routes/               REST API routes
public/                   HTML pages, built Tailwind CSS, Chart.js, QR scanner
scripts/seed.js           demo data
tests/                    Jest + Supertest
```

## How the dates work

- **Daily:** valid only on the day it starts.
- **Monthly:** start date to the day before the same date next month (Nov 24 → Dec 23). If next month is shorter, it ends on that month's last day (Jan 31 → Feb 28).
- **Annual:** 12 months the same way (Nov 24, 2026 → Nov 23, 2027).
- **Renewal while still active:** the new plan starts the day after the current expiry, so no paid days are lost. If already expired, it starts today.
- **Status:** `active`, `expiring` (3 days or fewer left), `expired`, or `none` (never paid). Only active and expiring members can check in.
- **Double scans:** a second check-in within 30 minutes is not counted twice.

## REST API

Staff routes need the header `x-staff-pin: <PIN>`. Member routes need `x-member-token: <token>` from `/api/member/login`.

| Method | Route | Role | Description |
|---|---|---|---|
| GET | `/api/health` | public | health check |
| GET | `/api/plans` | public | list of plans |
| GET | `/api/card/:code` | staff, or that member | pass data with QR image (data URL) |
| POST | `/api/member/login` | public | `{ code, pin }` → `{ token, member }` (429 when locked) |
| GET | `/api/member/me` | member | own pass, QR, payments, check-ins, visit counts |
| PUT | `/api/member/pin` | member | `{ current_pin, new_pin }` |
| POST | `/api/member/logout` | member | ends the login |
| POST | `/api/auth/login` | public | `{ pin }` → `{ role }` |
| GET | `/api/members?q=&status=` | staff | list / search / filter |
| POST | `/api/members` | staff | register (+ optional first payment and `member_pin`), returns the PIN once |
| GET | `/api/members/:id` | staff | details, payments, check-ins |
| PUT | `/api/members/:id` | staff | edit info |
| DELETE | `/api/members/:id` | owner | delete with history |
| POST | `/api/members/:id/payments` | staff | renew `{ plan, amount?, method? }` |
| POST | `/api/members/:id/pin` | staff | set or reset member PIN `{ member_pin? }` |
| GET | `/api/payments?from=&to=` | owner | payment report with totals |
| POST | `/api/checkins` | staff | `{ code, method }` → 201 ok, 200 duplicate, 403 expired, 404 unknown |
| GET | `/api/checkins?date=` | staff | check-ins for a day |
| GET | `/api/stats/summary` | staff | counts (+ revenue for owner) |
| GET | `/api/stats/alerts` | staff | expired and expiring members |
| GET | `/api/stats/peak-hours?days=30` | staff | check-ins per hour |

## Concepts shown (rubric)

- **Date computations:** `src/utils/dates.js`, `computeExpiry`, `computeRenewalStart`, `getStatus`
- **Conditionals:** status rules, check-in allow/deny/duplicate, role checks
- **Objects:** `PLANS`, member/status objects, `reduce` into totals by plan
- **npm packages:** express, sql.js, qrcode, dotenv, jest, supertest, tailwindcss
- **REST API:** `src/routes/*`
- **Middleware:** `identify`, `requireRole`, `requireMember`, `validateBody`, `requestLogger`, `securityHeaders`, `errorHandler`

## Changing the styles

Tailwind is compiled ahead of time into `public/css/app.css`. If you add new Tailwind classes, run `npm run build:css` and include the new file in your zip.
