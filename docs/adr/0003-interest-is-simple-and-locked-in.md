# Interest is simple, after the due date, and locked in on every change

Merchants can charge a monthly interest rate per customer (default 0%). Interest is simple interest on the unpaid udhaar of each entry, counted in whole days and only after that entry's due date. Each entry stores the interest it has earned so far (`interestAccrued`) and when that figure was last brought up to date (`interestFrom`). On every payment and every rate change we "lock in" the interest earned up to that moment, then carry on from there. A payment settles an entry's interest before its udhaar, oldest entry first.

**Why:** a kirana customer and merchant must be able to check the number by hand ("₹1,000 at 2% for 15 days is ₹10"), so compounding and daily-rate tables were out. Locking in means a part payment never changes interest already earned, and a new rate never reaches back into the past, which is what a merchant would promise a customer out loud.

**Considered:** computing interest on the fly from the current balance and the original due date (cheapest, but a part payment would shrink interest already earned, and a rate change would re-price months of history); posting interest as separate ledger entries each month (exact, but needs a job, and it would feed into the credit score and credit limit as if it were new udhaar).

**Consequence:** the credit score and credit limit use only the udhaar principal; interest is shown separately and as part of the Total Due.
