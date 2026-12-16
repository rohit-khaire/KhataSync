# KhataSync

An AI business partner for small Paytm merchants: credit ledgers, voice/text billing, pooled stock buying with nearby shops, and Telegram nudges for merchants and their customers.

## People

**Merchant**:
A small shop owner (e.g. a kirana store) who sells to **Customers** and buys stock from **Suppliers**.
_Avoid_: Shopkeeper, seller, user

**Customer**:
A person who buys from a **Merchant**, sometimes on **Udhaar**. Belongs to one Merchant's ledger; the same person at two shops is two Customers.
_Avoid_: Buyer, client, borrower

**Supplier**:
A distributor or wholesaler that fulfils **Pooled Orders** for **Merchants**.
_Avoid_: Vendor, distributor, wholesaler

## Credit

**Udhaar**:
Goods a **Customer** takes now and pays for later, recorded against that Customer in the Merchant's ledger.
_Avoid_: Loan, credit, khata, BNPL

**Credit Score**:
The project's own repayment-behaviour score for a **Customer**, modelled on CIBIL but not CIBIL.
_Avoid_: CIBIL score, rating

**Interest Rate**:
A monthly percentage a **Merchant** sets per **Customer** on **Udhaar** left unpaid past its due date. Zero unless the Merchant chooses otherwise; the app only suggests a rate from the **Credit Score**.
_Avoid_: Penalty, late fee, APR

**Total Due**:
Everything a **Customer** owes a **Merchant**: unpaid **Udhaar** plus unpaid interest. The **Credit Score** and credit limit look only at the Udhaar part.
_Avoid_: Balance, outstanding (when interest is meant to be included)

**Payment Claim**:
A **Customer's** statement on Telegram that they paid an amount by UPI. It changes nothing until the **Merchant** confirms the money arrived; then it becomes a payment.
_Avoid_: Pending payment, payment request

**Invoice**:
The numbered record of one bill, sent to the **Customer** after every bill they are named on.
_Avoid_: Bill slip, chit

**Receipt**:
The numbered record of one payment, sent to the **Customer** after every payment.
_Avoid_: Acknowledgement

## Group buying

**Pooled Order**:
One bulk order to a **Supplier** formed by combining several **Merchants'** requests for the same product, earning a bulk discount and shared delivery.
_Avoid_: Bulk order, group order

**Share**:
One **Merchant's** portion of a **Pooled Order**: their quantity, their cost at the discounted price, and their slice of delivery cost. **Suppliers** see the whole Pooled Order; Merchants see Shares.
_Avoid_: Split, bifurcation, portion
