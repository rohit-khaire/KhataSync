# The Q&A assistant reads only, and refuses anything outside the shop

The merchant's "Ask your shop" assistant answers through a fixed set of read-only tools (summaries, trends, products, categories, udhaar overview, one customer, customer lists, stock, recent transactions, pools, period comparison), each scoped to the logged-in merchant. It has no tool that writes. Questions outside the shop's business get one fixed sentence per language (English, Hindi, Marathi), and the server flags that reply as `outOfScope`.

**Why:** answers must be numbers the merchant can trust, so every figure comes from a tool and the tools hand money over already formatted as ₹ text (the model never converts paise). A separate read-only agent keeps the billing agent's draft-only rule (ADR 0002) simple and means a prompt-injected customer name cannot cause a write. A fixed refusal sentence is testable and reads the same every time, aloud or on screen.

**Considered:** letting the model write SQL (flexible, but unsafe and unscoped); one agent for billing and questions (shares tools that write drafts and blurs what "confirm" means); a keyword filter for off-topic questions (brittle across three languages; the prompt rule plus the fixed sentence did better in live checks).

**Consequence:** a new kind of question needs a new tool. The model still adds markdown now and then, so replies are stripped to plain text on the server before they are shown or spoken.
