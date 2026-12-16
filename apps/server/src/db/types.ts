export interface MerchantRow {
  id: string; name: string; ownerName: string; phone: string; address: string; lat: number; lng: number;
  upiId: string; scoreThreshold: number; telegramChatId: string | null; telegramLinkToken: string;
  contactPhone: string | null;
}
export interface SupplierRow { id: string; name: string; phone: string; address: string; lat: number; lng: number }
export interface CustomerRow {
  id: string; merchantId: string; name: string; phone: string | null; creditLimit: number;
  telegramChatId: string | null; telegramLinkToken: string; createdAt: number;
  address: string | null; interestRateBps: number;
}
export interface ProductRow {
  id: string; merchantId: string; name: string; aliases: string; category: string; unit: string;
  price: number; stockQty: number; reorderLevel: number;
}
export interface BillRow { id: string; merchantId: string; customerId: string | null; total: number; paymentMode: string; createdAt: number; invoiceNo: number | null }
export interface UdhaarRow {
  id: string; merchantId: string; customerId: string; billId: string | null; amount: number; remaining: number;
  takenAt: number; dueAt: number; settledAt: number | null;
  interestAccrued: number; interestPaid: number; interestFrom: number | null;
}
export interface PaymentRow { id: string; merchantId: string; customerId: string; amount: number; mode: string; createdAt: number; receiptNo: number | null; interestPaid: number }
export interface PaymentClaimRow {
  id: string; merchantId: string; customerId: string; amount: number; status: 'pending' | 'confirmed' | 'rejected';
  createdAt: number; resolvedAt: number | null; paymentId: string | null;
}
export interface SupplierProductRow {
  id: string; supplierId: string; name: string; category: string; unit: string; listPrice: number;
  tiers: string; deliveryFee: number; radiusKm: number; stockQty: number;
}
export interface PoolRow {
  id: string; supplierProductId: string; creatorMerchantId: string; status: string; closesAt: number;
  totalQty: number | null; discountPct: number | null; createdAt: number; updatedAt: number;
}
export interface PoolShareRow {
  id: string; poolId: string; merchantId: string; qty: number; goods: number | null; delivery: number | null;
  total: number | null; savedVsAlone: number | null;
}
export interface NotificationRow {
  id: string; audience: 'merchant' | 'customer'; merchantId: string; customerId: string | null; kind: string;
  text: string; status: 'sent' | 'logged' | 'failed'; dedupeKey: string | null; createdAt: number;
}
export interface ReminderDraftRow {
  id: string;
  merchantId: string;
  customerId: string;
  sessionId: string | null;
  lang: string;
  totalDue: number;
  interestDue: number;
  overdueAmount: number;
  oldestLateDays: number;
  message: string;
  upiLink: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: number;
  resolvedAt: number | null;
  notificationId: string | null;
}
