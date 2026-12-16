# KhataSync

An AI business partner for small Indian kirana merchants. Built for unified voice-first billing and shop operations, udhaar (credit) ledger management, pooled stock ordering, and merchant-approved customer payment reminders.

| Feature | What the merchant gets |
| --- | --- |
| **Unified Voice + Chat Copilot (Merged with Billing)** | One all-in-one workspace (`/m/bill`, `/m/ask`, `/m/copilot`) accessible from the center **Copilot** mic button, with **session memory** across turns and an inline draft/customer picker. Speak or type in **Hindi (हिंदी), Marathi (मराठी), English, or Hinglish** to build & confirm bills/repayments, add or update customers, manage stock, confirm/reject Telegram UPI payment claims, start/join/close pooled orders, check shop analytics & settings, run notification jobs, and prepare/edit/approve payment reminders. |
| **Free Speech-to-Text & Text-to-Speech** | Zero ElevenLabs dependencies and zero Groq quota spent on STT. Server STT warms up on startup and runs **100% locally** via offline-first cached `faster-whisper` (`base` int8 CPU default, `tiny` fallback, `small` optional for higher accuracy) plus browser `SpeechRecognition` fallback. Server TTS uses free **Microsoft Edge Neural voices** (`en-IN-NeerjaNeural`, `hi-IN-SwaraNeural`, `mr-IN-AarohiNeural`) with **Google Translate TTS** and browser `speechSynthesis` fallbacks. |
| **Payment Reminder Preparation & Approval** | Prepare localized payment reminders (Hindi, Marathi, English, Hinglish) via Copilot or from Udhaar/Customer screens. Reminders stay as pending drafts until the merchant reviews, optionally edits, and approves them (via UI **Approve & Send** or explicit Copilot approval), sending with a UPI QR on Telegram or 1-tap WhatsApp. |
| **Udhaar ledger + Credit Score** | A record of every buy-now-pay-later purchase. Each customer gets a 300–900 score (modelled on CIBIL, but our own) with reasons. A red warning and Telegram alert fire when giving udhaar below _your_ threshold — warns without blocking. |
| **Interest (optional)** | 0% by default. The merchant can set a monthly rate per customer (0–5%); the app suggests one from the score. Simple interest only after the due date, never charged backwards ([ADR 0003](docs/adr/0003-interest-is-simple-and-locked-in.md)). |
| **Customers and transactions** | Full customer profiles (mobile with call/WhatsApp, address, lifetime spend, udhaar taken and repaid), numbered invoices and receipts, and a Transactions view across all customers. |
| **Pooled stock orders & Nearby map** | Join or start a pool with shops within 5 km to unlock bulk supplier tiers and split delivery. Leaflet/OpenStreetMap view shows nearby shop categories, contacts, and open pools. |
| **Stock editing** | Merchants add, edit, restock, or remove items via Stock or Copilot. Suppliers track stock on hand and reserve inventory upon accepting pooled orders. |
| **Analytics + export** | Charts for any period (sales by payment mode, udhaar flow, best sellers, categories, weekdays, hours, ageing, credit bands) and downloads as Excel, PDF, or CSV. |
| **Telegram notifications** | Customers get invoices, receipts, `/balance`, and approved dues reminders where they can send a custom amount, get a UPI QR, and tap **"I've paid"**. Merchants get udhaar updates, payment-claim confirmation buttons, low-stock nudges, and AI weekly/monthly reports. |

---

## Setup & Commands

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure `.env` (no ElevenLabs key needed) and Python local STT (`pip install faster-whisper`):
   - `GROQ_API_KEY`: used **only** for Groq LLM logical reasoning and tool-calling.
   - `LOCAL_STT_MODEL`: optional local `faster-whisper` model size (`base` default, or `small` for higher Marathi/Hindi accuracy; `LOCAL_STT_PYTHON` overrides the Python executable).
   - `TELEGRAM_MERCHANT_BOT_TOKEN`, `TELEGRAM_MERCHANT_BOT_USERNAME`, `TELEGRAM_CUSTOMER_BOT_TOKEN`, `TELEGRAM_CUSTOMER_BOT_USERNAME`: optional for live Telegram bot polling.
   - `EDGE_TTS_VOICE_EN`, `EDGE_TTS_VOICE_HI`, `EDGE_TTS_VOICE_MR`, `EDGE_TTS_VOICE_HINGLISH`: optional overrides for Edge Neural TTS voices.
3. Run locally:
   ```bash
   npm run dev
   ```
   To reset the database to a fresh demo state with unlinked Telegram tokens (stop `npm run dev` first):
   ```bash
   npm run seed
   ```
4. Verify tests, typecheck, build, and live AI smoke check:
   ```bash
   npm test
   npm run typecheck
   npm run build
   npm run smoke:ai -w apps/server
   ```

### Demo logins

Every account uses OTP **1234** (no SMS is sent). The login screen has one-tap buttons, or use a direct link:

- Merchant (demo shop): <http://localhost:5173/api/auth/demo/9000000001?next=/m>
- Supplier: <http://localhost:5173/api/auth/demo/9100000001?next=/s>
- Other shops: `9000000002` to `9000000008`. `9000000009` is Patel Stores in Whitefield, outside the 5 km radius. Second supplier: `9100000002`.

---

## Testing the Entire Workflow with Another Person

You can test the full two-person **Merchant ↔ Customer** workflow using two devices (your browser as the **Merchant** and a friend's phone on Telegram as the **Customer**):

1. **Connect both people:**
   - **Merchant (Person 1):** Log in as Sharma Kirana Store (`9000000001`, OTP `1234`), open **Settings**, scan the QR / tap **Open Telegram**, and press Start in the merchant bot.
   - **Customer (Person 2):** Open **Udhaar → Ramesh Yadav**, and have the second person scan Ramesh's QR code with their Telegram app and press Start in the customer bot.
2. **Voice billing + Invoice:**
   - Tap the center **Copilot** mic button (`/m/bill`, `/m/ask`, or `/m/copilot`), select **Hinglish** (or **हिंदी / मराठी / English**), hold the mic and say: _"do kilo chawal aur ek Parle-G, Ramesh ke udhaar mein"_.
   - Review the inline draft bill card (adjust quantities, payment mode, or customer via the inline picker) and tap **Confirm udhaar bill** (or tell Copilot to confirm) — Person 2 immediately receives the numbered Invoice on Telegram.
3. **Session memory follow-up + Reminder preparation:**
   - In the same Copilot session, ask: _"uska credit score kya hai?"_ (Copilot remembers Ramesh from the session).
   - Then say: _"usko Marathi mein payment reminder prepare karo"_ (or Hindi / English / Hinglish).
   - Copilot creates a **pending reminder draft** without sending it yet.
4. **Merchant review & approval:**
   - Inspect the prepared reminder card inside Copilot (or on **Home / Udhaar / Customer**), click **Edit** to customize the text if desired, and click **Approve & Send** (or instruct Copilot to approve and send).
   - Person 2 immediately receives the approved payment reminder with a UPI QR code and repayment buttons on Telegram.
5. **Partial payment + Receipt:**
   - **Person 2 (Customer)** replies `500` in Telegram, receives a ₹500 UPI QR, and taps **"Maine ₹500 pay kar diye"**.
   - **Person 1 (Merchant)** gets a payment claim alert on Telegram and on **Home**, taps **Received** (or asks Copilot to confirm the payment claim), and Person 2 receives the numbered Receipt while their KhataSync balance updates automatically.

---

## Architecture

```mermaid
flowchart TB
  subgraph Client["apps/web (React 19 + Vite + TanStack Query + Leaflet)"]
    CopilotUI["Merged Copilot & Billing (/m/bill, /m/ask, /m/copilot)"]
    MerchantUI["Home · Udhaar · Customer · Stock · Pools · Analytics · Settings"]
    SupplierUI["Supplier Orders & Catalogue (/s)"]
    VoiceUI["VoiceComposer (Mic + Browser Speech Fallback + Audio Playback)"]
  end

  subgraph Shared["packages/shared (Pure Domain Logic & Zod Schemas)"]
    Domain["creditScore · allocateWithInterest · computeShares · haversine · schemas"]
  end

  subgraph Server["apps/server (Express 5 + node:sqlite)"]
    Routes["REST API (/api/*)"]
    Copilot["Copilot Orchestrator + SessionMemoryStore"]
    Tools["Full Merchant Toolset (Billing Draft & Confirm · Customers · Stock · Claims · Reminders · Pools · Settings · Analytics Q&A)"]
    Services["Services (ledger · customers · inventory · claims · reminders · pools · analytics · exports)"]
    Notify["Notification Engine & Bot Handlers (notify/jobs + bots)"]
    Scheduler["node-cron Scheduler (Dues · Weekly/Monthly AI · Close Pools)"]
    DB[("SQLite (udhaar.db)")]
  end

  subgraph External["AI, Voice & Messaging Integrations"]
    Groq["Groq LLM (Model Failover Chain)"]
    LocalSTT["Local faster-whisper Worker (local_stt.py, warmed on boot)"]
    FreeTTS["Edge Neural TTS + Google Translate TTS Fallback"]
    Telegram["Telegram Bot API (Merchant & Customer Long Polling)"]
  end

  CopilotUI --> VoiceUI
  CopilotUI --> Routes
  MerchantUI --> Routes
  SupplierUI --> Routes

  Routes --> Copilot
  Routes --> Services
  Copilot --> Tools
  Tools --> Services
  Tools --> Notify
  Services --> DB
  Services --> Notify
  Scheduler --> Notify
  Scheduler --> Services

  Client -.-> Shared
  Server -.-> Shared

  Copilot --> Groq
  Notify --> Groq
  Routes --> LocalSTT
  Routes --> FreeTTS
  Notify --> Telegram
  Telegram --> Notify
```

- **`packages/shared`**: Pure domain logic (`creditScore`, `computeShares`, `haversine`, FIFO `allocateWithInterest`, `zod` schemas).
- **`apps/server`**:
  - `copilot/`: Unified orchestrator (`index.ts`), full merchant toolset (`tools.ts`), and `SessionMemoryStore` (`memory.ts`) handling billing drafts & confirmation, customer CRUD, stock CRUD, Telegram payment claims, reminder workflows, pooled orders, shop settings, notification jobs, and read-only analytics Q&A.
  - `agent/` & `assistant/`: Draft-only `/api/agent/bill` loop ([ADR 0002](docs/adr/0002-agent-only-builds-drafts.md)) and read-only Q&A tools ([ADR 0004](docs/adr/0004-assistant-reads-only-and-refuses-outside-the-shop.md)).
  - `services/`: `analytics`, `exports` (Excel/PDF/CSV), `customers`, `ledger`, `inventory`, `pools`, `claims`, `reminders` (`prepare -> edit -> approve/reject`).
  - `integrations/`: `groq` (LLM failover), `localStt` + `scripts/local_stt.py` (offline-first cached `faster-whisper` warmed up at server boot), `voice` (Edge Neural TTS + Google Translate TTS fallback), `telegram` (long polling).
  - `notify/` & `jobs/`: `notify()` → `notifications` table + Telegram, scheduled jobs in `Asia/Kolkata` (10:00 dues, Mon 09:00 weekly, 1st 09:00 monthly, every 5 min close due pools).
- **`apps/web`**: Vite + React 19, TanStack Query, React Router, Leaflet; merged Copilot + Billing workspace in `pages/merchant/Copilot.tsx` mounted on `/m/bill`, `/m/ask`, and `/m/copilot`.
- Money is stored as integer paise everywhere.
- **Credit score:** starts at 650. On-time repayment ratio ±150. Days overdue up to −200. Credit use −80 to +20. Tenure up to +60. Recent missed due dates up to −100. Clamped to 300–900.
