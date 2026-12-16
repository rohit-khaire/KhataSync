import { rupees } from '@khatasync/shared';
import type { Deps } from '../deps';
import { newId } from '../db/client';
import type { CustomerRow, PaymentClaimRow } from '../db/types';
import { bad, notFound } from '../http';
import { notify } from '../notify';
import { getCustomerCredit } from './customers';
import { recordPayment } from './ledger';

/**
 * A Payment Claim is the customer saying "I paid ₹X" from Telegram. UPI gives us no proof,
 * so nothing touches the ledger until the merchant confirms it.
 */
export async function createClaim(deps: Deps, customer: CustomerRow, amount: number) {
  const { db } = deps;
  const existing = db.get<PaymentClaimRow>("SELECT * FROM paymentClaims WHERE customerId = ? AND amount = ? AND status = 'pending'", customer.id, amount);
  if (existing) return { claim: existing, created: false };
  const id = newId('cl');
  db.insert('paymentClaims', { id, merchantId: customer.merchantId, customerId: customer.id, amount, status: 'pending', createdAt: deps.now().getTime() });
  await notify(deps, {
    audience: 'merchant', merchantId: customer.merchantId, customerId: customer.id, kind: 'payment_claim',
    text: `💰 ${customer.name} kehte hain unhone ${rupees(amount)} UPI se bhej diye.\nApne UPI app mein check karke batayein:`,
    buttons: [[{ text: '✅ Mil gaye', data: `cok:${id}` }, { text: '❌ Nahi mile', data: `cno:${id}` }]],
  });
  return { claim: db.get<PaymentClaimRow>('SELECT * FROM paymentClaims WHERE id = ?', id)!, created: true };
}

function pendingClaim(deps: Deps, merchantId: string, claimId: string) {
  const claim = deps.db.get<PaymentClaimRow>('SELECT * FROM paymentClaims WHERE id = ? AND merchantId = ?', claimId, merchantId);
  if (!claim) throw notFound('Payment claim not found');
  if (claim.status !== 'pending') throw bad(`This payment was already ${claim.status}`);
  return claim;
}

export function listClaims(deps: Deps, merchantId: string) {
  return deps.db.all<PaymentClaimRow & { customerName: string }>(
    `SELECT pc.*, c.name AS customerName FROM paymentClaims pc JOIN customers c ON c.id = pc.customerId
     WHERE pc.merchantId = ? AND pc.status = 'pending' ORDER BY pc.createdAt DESC`, merchantId);
}

/** Merchant confirms the money arrived: record it as a UPI payment (the receipt goes out via payment.received). */
export function confirmClaim(deps: Deps, merchantId: string, claimId: string) {
  const claim = pendingClaim(deps, merchantId, claimId);
  const result = recordPayment(deps, merchantId, { customerId: claim.customerId, amount: claim.amount, mode: 'upi' });
  deps.db.run("UPDATE paymentClaims SET status = 'confirmed', resolvedAt = ?, paymentId = ? WHERE id = ?", deps.now().getTime(), result.payment.id, claim.id);
  return { ...result, claim: { ...claim, status: 'confirmed' as const } };
}

export async function rejectClaim(deps: Deps, merchantId: string, claimId: string) {
  const claim = pendingClaim(deps, merchantId, claimId);
  deps.db.run("UPDATE paymentClaims SET status = 'rejected', resolvedAt = ? WHERE id = ?", deps.now().getTime(), claim.id);
  const shop = deps.db.get<{ name: string }>('SELECT name FROM merchants WHERE id = ?', merchantId)!.name;
  const cr = getCustomerCredit(deps.db, claim.customerId, deps.now())!;
  await notify(deps, {
    audience: 'customer', merchantId, customerId: claim.customerId, kind: 'payment_claim_rejected',
    text: `❌ ${shop} ko aapka ${rupees(claim.amount)} ka payment abhi tak nahi mila.\nKripya UPI app mein check karein ya dukaan se baat karein.\nKul baaki: ${rupees(cr.totalDue)}`,
  });
  return { claim: { ...claim, status: 'rejected' as const } };
}
