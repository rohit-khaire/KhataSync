# Product
<!-- impeccable:product-schema 1 -->

> Inferred from the approved design spec (`docs/superpowers/specs/2026-11-29-udhaar-copilot-design.md`) and the grilling round; the user asked to proceed without further questions. Treat items marked *(inferred)* as assumptions.

## Platform
web

## Stack
Vite + React + TypeScript, served next to an Express API (user decision: "typescript environment only like express js, vite with react").

## Users
- **Merchant** — owner of a small kirana / general store in an Indian city (seed: Indiranagar, Bengaluru). Uses the app on an Android phone at the counter, often mid-sale with a customer waiting, one hand free. Comfortable with Paytm/UPI apps; prefers speaking Hindi/Hinglish to typing. *(situation inferred)*
- **Supplier** — a distributor/wholesaler fulfilling pooled orders for many shops; uses it on phone or desktop at a godown/office.
- **Customer** — never uses the web app; reached only via Telegram.
- Evaluators: hackathon judges watching a live demo on a projector/laptop.

## Product Purpose
An AI business partner for small Paytm merchants: a digital udhaar (pay-later) ledger with a credit score that warns before giving more credit, billing by voice or text, group buying with nearby shops for bulk discounts, and Telegram nudges for merchants and their customers. Success: a merchant can bill a customer by voice, see the risk of extending udhaar, and save money by pooling stock orders — in a live demo, end to end.

## Positioning
Not another khata app: the copilot connects the ledger, the counter and the supply side — the same voice that rings up a bill warns you the customer is risky, and the low-stock alert tells you which neighbour's pool to join and how much you save.

## Operating Context
- Counter billing: quick, interrupted, noisy shop; voice in Hindi/Hinglish/English.
- Udhaar review: scanning who owes what and who is risky; sharing a Telegram link/QR with a customer at the counter.
- Stock: checking low items, joining or starting a pool with shops within 5 km.
- Supplier: viewing combined orders and moving them accepted → dispatched → delivered.
- Telegram bots: `@khatasync_merchant_bot`, `@khatasync_customer_bot`.

## Capabilities and Constraints
- Money in ₹ (Indian digit grouping: ₹1,23,456). Credit Score 300–900; bands good (≥700) / watch (≥ threshold, default 600) / risky.
- The AI only drafts; nothing is saved until the merchant taps Confirm.
- The map shows other shops' stock *categories* only, never quantities or prices.
- UI language English; voice multilingual.
- Vocabulary (from GLOSSARY.md): Merchant, Customer, Supplier, Udhaar, Credit Score, Pooled Order (UI: "pool"), Share.

## Brand Commitments
- Name: KhataSync. Bot names "KhataSync Merchant" / "KhataSync Customer".
- Must not imitate Paytm's brand identity (logo, wordmark, exact brand blue) — this is a hackathon entry, not a Paytm product. *(inferred)*

## Evidence on Hand
Seeded synthetic demo data only (9 merchants, 2 suppliers, ~22 customers, 4 months history). No real customers, testimonials or metrics — never fabricate any.

## Product Principles
1. The counter comes first: the fastest path is speak → check → confirm.
2. Warn, never block: risk is shown with its reason; the merchant decides.
3. Show the money: every suggestion states rupees saved or owed.
4. Privacy between neighbours: share categories, not business numbers.

## Accessibility & Inclusion
Large touch targets for one-handed counter use; works on low-end Android Chrome; readable in bright shop lighting; text ≥4.5:1 contrast. *(inferred)*
