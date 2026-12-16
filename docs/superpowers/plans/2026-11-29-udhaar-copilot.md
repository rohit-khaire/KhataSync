# Udhaar Copilot Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship a demo-ready AI copilot for Paytm merchants: udhaar ledger with Credit Score, text/voice billing agent, pooled ordering with supplier dashboard, nearby map, Telegram notifications.

**Architecture:** npm-workspaces monorepo. `packages/shared` holds pure domain logic (score, pool math, geo, FIFO allocation) + zod schemas. `apps/server` is Express + Drizzle/SQLite with integrations (Telegram long-polling, ElevenLabs, Groq) and node-cron jobs. `apps/web` is Vite + React, mobile-first, proxying `/api` to :4000.

**Tech Stack:** TypeScript, Node 26, Express 5, drizzle-orm + better-sqlite3, zod, jose (JWT), multer, node-cron, groq-sdk, Vitest, supertest, React 19, React Router, TanStack Query, Leaflet/react-leaflet, qrcode.

**Spec:** `docs/superpowers/specs/2026-11-29-udhaar-copilot-design.md`

## Global Constraints

- TypeScript only; ESM (`"type": "module"`) in all packages.
- Use GLOSSARY.md terms in code and UI: Merchant, Customer, Supplier, Udhaar, Credit Score, Pooled Order, Share.
- Secrets only from `.env` (root); never committed.
- Groq model `openai/gpt-oss-120b`; STT fallback `whisper-large-v3-turbo`.
- Score range 300–900, base 650, default threshold 600, default credit limit ₹5,000, default due +30 days, pool radius 5 km, pool closes +48 h.
- Money stored as integer paise.
- Demo OTP `1234`. Timezone `Asia/Kolkata` for jobs.
- Agent never writes to DB; only Confirm endpoints persist (ADR 0002).
- Map popovers show stock categories only.

## Review Focus

1. Payment larger than outstanding balance → reject with 400 (no negative balances). Test in Task 3.
2. Agent asked for an unknown product / quantity zero → draft unchanged and reply says so; no crash. Test in Task 4.
3. Confirming a bill whose quantity exceeds stock → 409 with product name; stock never negative. Test in Task 3.
4. Merchant joining a pool farther than 5 km or after close → 400. Test in Task 5.
5. Telegram/ElevenLabs/Groq outage → feature degrades (notification logged with `failed`, TTS skipped, STT falls back), request still succeeds. Test in Task 6 (telegram) and Task 4 (STT fallback).

---

### Task 1: Workspace + shared domain logic

**Files:**
- Create: `package.json` (workspaces, scripts `dev`, `test`, `seed`, `build`), `tsconfig.base.json`
- Create: `packages/shared/src/{index,credit,pool,geo,ledger,schemas,money}.ts`
- Test: `packages/shared/test/{credit,pool,geo,ledger}.test.ts`

**Interfaces — Produces:**
- `creditScore(input: { entries: { amount: number; takenAt: Date; dueAt: Date; settledAt: Date | null }[]; outstanding: number; creditLimit: number; threshold: number; now: Date }): { score: number; band: 'good'|'watch'|'risky'; reasons: string[] }`
- `pickTier(tiers: {minQty:number; discountPct:number}[], totalQty: number): {minQty:number; discountPct:number}`
- `computeShares(input: { listPrice: number; tiers; deliveryFee: number; shares: {merchantId: string; qty: number}[] }): { totalQty; discountPct; gross; shares: {merchantId; qty; goods: number; delivery: number; total: number; savedVsAlone: number}[] }` (paise)
- `haversineKm(a:{lat,lng}, b:{lat,lng}): number`, `withinKm(a,b,km): boolean`
- `allocatePayment(open: {id: string; remaining: number}[] /* oldest first */, amount: number): { id: string; applied: number }[]` — throws `RangeError` if amount > total remaining.
- `rupees(paise): string` formatter (`₹1,234.50`).

- [ ] Step 1: tests — `credit.test.ts`: no history, 0 outstanding, utilisation 0 → 650 + 20 = 670, band `watch`; perfect on-time 10 entries over 180 days, 0 outstanding → ≥ 820, band `good`; 45 days overdue → reasons[0] contains `"overdue 45 days"`, score < 600, band `risky`; clamped never < 300 / > 900. `pool.test.ts`: tiers [{0,0},{50,5},{100,10}] with qty 120 → 10%; shares 70/50 with listPrice 1000, fee 30000 → delivery 17500/12500, totals sum exactly; remainder paise go to largest share; savedVsAlone = (alone price at own tier + full delivery) − total. `geo.test.ts`: Indiranagar→Koramangala ≈ 4–6 km. `ledger.test.ts`: allocate 700 over [500,500] → [500,200]; 1200 over [500,500] throws.
- [ ] Step 2: run `npm test -w packages/shared` → FAIL.
- [ ] Step 3: implement per spec formulas.
- [ ] Step 4: run → PASS.
- [ ] Step 5: commit `feat(shared): domain logic`.

### Task 2: Server foundation — DB, seed, auth

**Files:**
- Create: `apps/server/src/{index,app,env}.ts`, `src/db/{schema,client}.ts`, `src/seed.ts`, `src/auth.ts`, `src/routes/auth.ts`
- Test: `apps/server/test/auth.test.ts`, `test/helpers.ts` (temp DB + seeded app)

**Tables:** `merchants(id, name, ownerName, phone, address, lat, lng, upiId, scoreThreshold, telegramChatId, telegramLinkToken)`, `suppliers(id, name, phone, address, lat, lng)`, `customers(id, merchantId, name, phone, creditLimit, telegramChatId, telegramLinkToken, createdAt)`, `products(id, merchantId, name, aliases json, category, unit, price, stockQty, reorderLevel)`, `bills(id, merchantId, customerId?, total, paymentMode, createdAt)`, `billLines(id, billId, productId, name, qty, unitPrice)`, `udhaarEntries(id, merchantId, customerId, billId, amount, remaining, takenAt, dueAt, settledAt?)`, `payments(id, merchantId, customerId, amount, mode, createdAt)`, `supplierProducts(id, supplierId, name, category, unit, listPrice, tiers json, deliveryFee, radiusKm)`, `pools(id, supplierProductId, creatorMerchantId, status, closesAt, totalQty?, discountPct?, createdAt)`, `poolShares(id, poolId, merchantId, qty, goods?, delivery?, total?)`, `notifications(id, audience 'merchant'|'customer', merchantId, customerId?, kind, text, status 'sent'|'logged'|'failed', createdAt)`.

**Interfaces — Produces:** `createApp(db): Express`; `requireRole('merchant'|'supplier')` middleware setting `req.actor = {role, id}`; `POST /api/auth/login {phone, otp}`, `GET /api/auth/me`, `POST /api/auth/logout`, `GET /api/auth/demo-accounts`; `seed(db)` deterministic (fixed RNG seed).

- [ ] Step 1: tests — wrong OTP → 401; seeded merchant phone + `1234` → 200 + cookie; `/me` returns role; merchant route with supplier cookie → 403.
- [ ] Step 2: run → FAIL. Step 3: implement (schema created via drizzle `push`-free SQL bootstrap in `client.ts`). Seed per spec "Seed data". Step 4: PASS. Step 5: commit.

### Task 3: Ledger — products, customers, bills, udhaar, payments

**Files:** `apps/server/src/services/{ledger,inventory,customers}.ts`, `src/routes/{products,customers,bills,payments}.ts`; Test `test/ledger.test.ts`

**Interfaces — Produces:**
- `GET/POST/PATCH /api/products`, `GET /api/products/low`
- `GET /api/customers` (each with `credit` from `creditScore`, sorted risky first), `GET /api/customers/:id` (ledger + payments + credit + telegram link), `POST /api/customers`, `PATCH /api/customers/:id`
- `POST /api/bills/confirm` body `BillDraft = { customerId?: string; lines: {productId; qty}[]; paymentMode }` → `{ bill, warning?: {score, reasons} }`; emits `events.emit('stock.changed', merchantId, productIds)` and `'udhaar.risky'`.
- `POST /api/payments/confirm` body `PaymentDraft = { customerId; amount; mode }`.
- `getCustomerCredit(db, customerId, now)`; `events` = typed EventEmitter in `src/events.ts`.

- [ ] Step 1: tests — udhaar bill requires customerId; confirm decrements stock; qty > stock → 409; risky customer udhaar → 200 with `warning`; payment FIFO updates remaining/settledAt; payment > outstanding → 400.
- [ ] Steps 2–5: fail, implement, pass, commit.

### Task 4: Billing agent + voice

**Files:** `apps/server/src/agent/{tools,billingAgent,prompt}.ts`, `src/integrations/{groq,elevenlabs}.ts`, `src/routes/{agent,voice}.ts`; Test `test/agent.test.ts`

**Interfaces:**
- `type Draft = { kind: 'bill'|'payment'; customerId?: string; customerName?: string; lines: {productId; name; qty; unitPrice}[]; paymentMode: 'cash'|'upi'|'udhaar'; amount?: number; credit?: {score; band; reasons} }`
- `applyTool(ctx:{db, merchantId}, draft: Draft, name: string, args: unknown): { draft: Draft; result: unknown }` — pure over draft, reads DB only.
- `runAgent(ctx, draft, message, llm = groqChat): Promise<{ draft; reply; transcript? }>` — loop max 6 tool rounds.
- `POST /api/agent/bill {message, draft?}`; `POST /api/voice/transcribe` (multipart `audio`) → `{text, provider: 'elevenlabs'|'groq'}`; `POST /api/voice/speak {text}` → `audio/mpeg`.
- ElevenLabs STT: `POST https://api.elevenlabs.io/v1/speech-to-text` (model `scribe_v1`); TTS `POST /v1/text-to-speech/{voiceId}` model `eleven_multilingual_v2`/`eleven_flash_v2_5`.

- [ ] Step 1: tests (fake `llm` returning scripted tool calls) — "2 kilo chawal" scripted → line rice qty 2; unknown product search → draft unchanged; set_customer on risky customer attaches credit; STT falls back to groq when elevenlabs throws.
- [ ] Steps 2–5. Manual smoke: `npm run smoke:ai -w apps/server` hits real Groq + ElevenLabs.

### Task 5: Pools, supplier, nearby

**Files:** `apps/server/src/services/pools.ts`, `src/routes/{pools,supplier,nearby}.ts`; Test `test/pools.test.ts`

**Interfaces:**
- Merchant: `GET /api/nearby` → merchants within 5 km `{id,name,distanceKm,lat,lng,categories[],openPools[]}`; `GET /api/supplier-products`; `GET /api/pools` (mine + nearby open, each with my Share detail and participant list `{shopName, qty}`); `POST /api/pools {supplierProductId, qty, closesInHours?}`; `POST /api/pools/:id/join {qty}`; `POST /api/pools/:id/close`.
- Supplier: `GET /api/supplier/orders` (no per-merchant cost: `{product, totalQty, discountPct, gross, deliveryFee, drops:[{shopName,address,qty}]}`), `POST /api/supplier/orders/:id/status {status}`, `GET/POST/PATCH /api/supplier/products`.
- `closePool(db, poolId)`, `closeDuePools(db, now)`; on delivered → inventory increment. Events `pool.joined|closed|status`.

- [ ] Step 1: tests — join beyond 5 km → 400; join after close → 400; close computes shares matching `computeShares`; supplier response has no `goods`/`total` per drop; delivered adds stock; invalid transition → 400.
- [ ] Steps 2–5.

### Task 6: Telegram, notifications, scheduler, copilot nudge

**Files:** `apps/server/src/integrations/telegram.ts`, `src/notify/{index,messages,summary,nudge}.ts`, `src/jobs/scheduler.ts`, `src/routes/notifications.ts`; Test `test/notify.test.ts`

**Interfaces:**
- `TelegramBot` = `{ send(chatId, text, opts?), start(onUpdate) }` long-polling `getUpdates` with offset; handlers for `/start c_…|m_…`, `/balance`, `/today`, `/lowstock`, `/help`.
- `notify(db, {audience, merchantId, customerId?, kind, text})` → writes `notifications` row; status `sent` if chat linked & send ok, `logged` if unlinked, `failed` on error.
- Jobs: `runDuesReminders`, `runLowStockCheck(merchantId, productIds?)`, `runWeeklySummary`, `runMonthlySummary` (Groq-written, fallback template if Groq fails), `closeDuePools`.
- `findNudge(db, merchantId, productId): {poolId, text, savings} | null`.
- `POST /api/notifications/run/:job`, `GET /api/notifications`, `GET /api/me/telegram-link`.
- Disable bots when `NODE_ENV=test` or `TELEGRAM_DISABLED=1`.

- [ ] Step 1: tests — send throws → row `failed`, caller resolves; unlinked → `logged`; low-stock dedupe same day; dues reminder text contains `upi://pay` and amount; nudge returns savings when open pool exists.
- [ ] Steps 2–5.

### Task 7: Web shell, design system, login

Load `frontend-design` + `impeccable` skills first. Files: `apps/web/{index.html,vite.config.ts}`, `src/{main,App,api,auth}.tsx`, `src/styles/*.css`, `src/components/*`, `src/pages/Login.tsx`. Vite proxies `/api` → `http://localhost:4000`. Login with quick-pick demo accounts; role-based routing (`/m/*`, `/s/*`).

- [ ] Build passes (`npm run build -w apps/web`); manual check in browser.

### Task 8: Merchant screens

Files: `apps/web/src/pages/merchant/{Home,Bill,Udhaar,CustomerDetail,Stock,Pools,Settings}.tsx`, `src/components/{MicButton,DraftBill,ScoreGauge,PoolCard,NearbyMap}.tsx`. MicButton: hold-to-record `MediaRecorder` (webm/opus) → transcribe → agent → speak. Customer detail shows QR (qrcode) for Telegram deep link.

- [ ] Build passes; manual run of full merchant flow.

### Task 9: Supplier screens

Files: `apps/web/src/pages/supplier/{Orders,Products}.tsx`. Status action buttons follow allowed transitions.

- [ ] Build passes; manual supplier flow.

### Task 10: End-to-end verification + README

- [ ] `npm test` all green; `npm run seed && npm run dev`; drive demo flow in browser; real Telegram message received; README with setup, demo script, architecture; commit.
