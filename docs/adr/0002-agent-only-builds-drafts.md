# The billing agent only edits a draft; saving is a separate merchant action

The Groq agent's tools mutate an in-memory draft bill/payment that the client round-trips on each turn; no tool writes to the database. A bill or payment is persisted only when the merchant taps Confirm. This keeps a mis-heard voice command ("paanch" vs "pachaas") from ever changing the ledger or stock, at the cost of one extra tap.
