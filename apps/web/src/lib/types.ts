import type { Draft, VoiceLang } from '@khatasync/shared';
export type { Draft, VoiceLang };

export type Band = 'good' | 'watch' | 'risky';
export interface Credit { score: number; band: Band; reasons: string[] }

export interface Me {
  role: 'merchant' | 'supplier'; id: string; name: string; ownerName?: string; address: string;
  upiId?: string; scoreThreshold?: number; lat?: number; lng?: number; telegramLinked?: boolean;
  phone?: string; contactPhone?: string | null;
}
export interface DemoAccount { role: 'merchant' | 'supplier'; phone: string; name: string; subtitle: string }

export interface Product {
  id: string; name: string; aliases: string[]; category: string; unit: string; price: number;
  stockQty: number; reorderLevel: number; low: boolean;
}
export interface Nudge { poolId: string; productName: string; shopName: string; qty: number; savings: number; text: string }

export interface CustomerSummary {
  id: string; name: string; phone: string | null; address: string | null; creditLimit: number; telegramLinked: boolean;
  /** Unpaid udhaar principal. */
  outstanding: number;
  interestDue: number;
  /** outstanding + interestDue */
  totalDue: number;
  interestRateBps: number; lastActivityAt: number | null; credit: Credit;
}
export interface UdhaarEntry {
  id: string; amount: number; remaining: number; takenAt: number; dueAt: number; settledAt: number | null; billId: string | null; interestDue: number;
}
export interface Payment { id: string; amount: number; mode: string; createdAt: number; receiptNo: number | null; interestPaid: number }
export interface Claim { id: string; customerId: string; customerName: string; amount: number; createdAt: number }
export interface ReminderDraft {
  id: string;
  merchantId: string;
  customerId: string;
  customerName: string;
  phone: string | null;
  telegramLinked: boolean;
  sessionId: string | null;
  lang: VoiceLang;
  totalDue: number;
  interestDue: number;
  overdueAmount: number;
  oldestLateDays: number;
  message: string;
  upiLink: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: number;
}
export interface CustomerDetail extends Omit<CustomerSummary, 'interestDue' | 'interestRateBps' | 'lastActivityAt'> {
  createdAt: number; telegramLink: string; entries: UdhaarEntry[]; payments: Payment[];
  bills: { id: string; total: number; paymentMode: string; createdAt: number; invoiceNo: number | null }[];
  interest: { rateBps: number; due: number; suggestion: { rateBps: number; reason: string } };
  stats: { lifetimeSpend: number; billCount: number; udhaarTaken: number; repaid: number; lastBillAt: number | null; lastPaymentAt: number | null };
  claims: Claim[];
}
export type Transaction =
  | { type: 'bill'; id: string; at: number; amount: number; customerId: string; customerName: string; invoiceNo: number | null; mode: string;
      lines: { name: string; qty: number; unitPrice: number }[] }
  | { type: 'payment'; id: string; at: number; amount: number; customerId: string; customerName: string; receiptNo: number | null; mode: string; interestPaid: number };

export interface Home {
  today: { sales: number; bills: number; udhaarGiven: number; collected: number };
  week: { sales: number; previousSales: number; topItems: { name: string; qty: number; amount: number }[]; poolSavings: number };
  daily: { day: string; sales: number }[];
  totalOutstanding: number;
  lowStock: (Product & { nudge: Nudge | null })[];
  riskyCustomers: CustomerSummary[];
  pendingClaims: Claim[];
  pendingReminders?: ReminderDraft[];
}

export interface Tier { minQty: number; discountPct: number }
export interface Pool {
  id: string; status: PoolStatus; closesAt: number; createdAt: number;
  product: { id: string; name: string; category: string; unit: string; listPrice: number; tiers: Tier[]; deliveryFee: number };
  supplier: { id: string; name: string }; creator: { id: string; name: string }; isCreator: boolean; distanceKm: number;
  totalQty: number; currentTier: Tier; nextTier: (Tier & { unitsAway: number }) | null;
  participants: { shopName: string; qty: number; phone: string | null; isMe: boolean }[];
  myShare: { qty: number; goods: number; delivery: number; total: number; savedVsAlone: number; projected: boolean } | null;
}
export type PoolStatus = 'open' | 'closed' | 'accepted' | 'dispatched' | 'delivered' | 'cancelled';
export interface SupplierProduct {
  id: string; supplierId: string; supplierName?: string; name: string; category: string; unit: string;
  listPrice: number; tiers: Tier[]; deliveryFee: number; radiusKm: number; stockQty: number;
}
export interface NearbyMerchant {
  id: string; name: string; ownerName: string; address: string; phone: string | null; lat: number; lng: number; distanceKm: number; categories: string[];
  openPools: { id: string; name: string; closesAt: number }[];
}
export interface Notification {
  id: string; audience: 'merchant' | 'customer'; kind: string; text: string; status: 'sent' | 'logged' | 'failed';
  createdAt: number; customerName: string | null;
}
export interface SupplierOrder {
  id: string; status: PoolStatus; closesAt: number; updatedAt: number;
  product: { name: string; unit: string; listPrice: number };
  totalQty: number; discountPct: number; gross: number; deliveryFee: number;
  drops: { shopName: string; address: string; phone: string | null; qty: number }[];
  nextStatuses: PoolStatus[];
}
