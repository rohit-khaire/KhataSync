/** Single source of truth for the SQLite schema. Timestamps are epoch ms; money is paise. */
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS merchants (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, ownerName TEXT NOT NULL, phone TEXT NOT NULL UNIQUE,
  address TEXT NOT NULL, lat REAL NOT NULL, lng REAL NOT NULL, upiId TEXT NOT NULL,
  scoreThreshold INTEGER NOT NULL DEFAULT 600, telegramChatId TEXT, telegramLinkToken TEXT NOT NULL UNIQUE,
  contactPhone TEXT
);
CREATE TABLE IF NOT EXISTS suppliers (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL UNIQUE, address TEXT NOT NULL,
  lat REAL NOT NULL, lng REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY, merchantId TEXT NOT NULL REFERENCES merchants(id), name TEXT NOT NULL, phone TEXT,
  creditLimit INTEGER NOT NULL, telegramChatId TEXT, telegramLinkToken TEXT NOT NULL UNIQUE, createdAt INTEGER NOT NULL,
  address TEXT, interestRateBps INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY, merchantId TEXT NOT NULL REFERENCES merchants(id), name TEXT NOT NULL,
  aliases TEXT NOT NULL DEFAULT '[]', category TEXT NOT NULL, unit TEXT NOT NULL, price INTEGER NOT NULL,
  stockQty REAL NOT NULL, reorderLevel REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS bills (
  id TEXT PRIMARY KEY, merchantId TEXT NOT NULL, customerId TEXT, total INTEGER NOT NULL,
  paymentMode TEXT NOT NULL, createdAt INTEGER NOT NULL, invoiceNo INTEGER
);
CREATE TABLE IF NOT EXISTS billLines (
  id TEXT PRIMARY KEY, billId TEXT NOT NULL REFERENCES bills(id), productId TEXT NOT NULL,
  name TEXT NOT NULL, qty REAL NOT NULL, unitPrice INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS udhaarEntries (
  id TEXT PRIMARY KEY, merchantId TEXT NOT NULL, customerId TEXT NOT NULL REFERENCES customers(id),
  billId TEXT, amount INTEGER NOT NULL, remaining INTEGER NOT NULL, takenAt INTEGER NOT NULL,
  dueAt INTEGER NOT NULL, settledAt INTEGER,
  interestAccrued INTEGER NOT NULL DEFAULT 0, interestPaid INTEGER NOT NULL DEFAULT 0, interestFrom INTEGER
);
CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY, merchantId TEXT NOT NULL, customerId TEXT NOT NULL, amount INTEGER NOT NULL,
  mode TEXT NOT NULL, createdAt INTEGER NOT NULL, receiptNo INTEGER, interestPaid INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS paymentClaims (
  id TEXT PRIMARY KEY, merchantId TEXT NOT NULL, customerId TEXT NOT NULL REFERENCES customers(id), amount INTEGER NOT NULL,
  status TEXT NOT NULL, createdAt INTEGER NOT NULL, resolvedAt INTEGER, paymentId TEXT
);
CREATE TABLE IF NOT EXISTS supplierProducts (
  id TEXT PRIMARY KEY, supplierId TEXT NOT NULL REFERENCES suppliers(id), name TEXT NOT NULL,
  category TEXT NOT NULL, unit TEXT NOT NULL, listPrice INTEGER NOT NULL, tiers TEXT NOT NULL,
  deliveryFee INTEGER NOT NULL, radiusKm REAL NOT NULL, stockQty INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS pools (
  id TEXT PRIMARY KEY, supplierProductId TEXT NOT NULL REFERENCES supplierProducts(id),
  creatorMerchantId TEXT NOT NULL, status TEXT NOT NULL, closesAt INTEGER NOT NULL,
  totalQty INTEGER, discountPct REAL, createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS poolShares (
  id TEXT PRIMARY KEY, poolId TEXT NOT NULL REFERENCES pools(id), merchantId TEXT NOT NULL,
  qty INTEGER NOT NULL, goods INTEGER, delivery INTEGER, total INTEGER, savedVsAlone INTEGER,
  UNIQUE(poolId, merchantId)
);
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY, audience TEXT NOT NULL, merchantId TEXT NOT NULL, customerId TEXT,
  kind TEXT NOT NULL, text TEXT NOT NULL, status TEXT NOT NULL, dedupeKey TEXT, createdAt INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS reminderDrafts (
  id TEXT PRIMARY KEY,
  merchantId TEXT NOT NULL REFERENCES merchants(id),
  customerId TEXT NOT NULL REFERENCES customers(id),
  sessionId TEXT,
  lang TEXT NOT NULL DEFAULT 'hinglish',
  totalDue INTEGER NOT NULL,
  interestDue INTEGER NOT NULL DEFAULT 0,
  overdueAmount INTEGER NOT NULL DEFAULT 0,
  oldestLateDays INTEGER NOT NULL DEFAULT 0,
  message TEXT NOT NULL,
  upiLink TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  createdAt INTEGER NOT NULL,
  resolvedAt INTEGER,
  notificationId TEXT
);
CREATE INDEX IF NOT EXISTS idx_udhaar_customer ON udhaarEntries(customerId);
CREATE INDEX IF NOT EXISTS idx_bills_merchant ON bills(merchantId, createdAt);
CREATE INDEX IF NOT EXISTS idx_reminder_drafts_merchant ON reminderDrafts(merchantId, status, createdAt);
CREATE UNIQUE INDEX IF NOT EXISTS idx_notif_dedupe ON notifications(dedupeKey) WHERE dedupeKey IS NOT NULL;
`;
