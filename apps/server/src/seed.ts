import { DEFAULT_CREDIT_LIMIT, DEFAULT_DUE_DAYS } from '@khatasync/shared';
import { Db, newToken } from './db/client';

/** Fixed clock for tests; the CLI seeds relative to the real now. */
export const SEED_NOW = new Date('2026-11-29T12:00:00+05:30');

const DAY = 86_400_000;

function rng(seed: number) {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Indiranagar, Bengaluru. Patel Stores sits in Whitefield, deliberately outside the 5 km radius.
const MERCHANTS = [
  { id: 'm_sharma', name: 'Sharma Kirana Store', ownerName: 'Rajesh Sharma', phone: '9000000001', address: '12th Main, HAL 2nd Stage, Indiranagar', lat: 12.9719, lng: 77.6412, upiId: 'sharmakirana@demo' },
  { id: 'm_gupta', name: 'Gupta General Store', ownerName: 'Sunita Gupta', phone: '9000000002', address: '100 Feet Road, Indiranagar', lat: 12.9784, lng: 77.6408, upiId: 'guptastore@demo' },
  { id: 'm_lakshmi', name: 'Lakshmi Provisions', ownerName: 'Lakshmi Narayan', phone: '9000000003', address: 'CMH Road, Indiranagar', lat: 12.9785, lng: 77.6366, upiId: 'lakshmiprov@demo' },
  { id: 'm_ravi', name: 'Ravi Super Mart', ownerName: 'Ravi Kumar', phone: '9000000004', address: 'Domlur Layout', lat: 12.9609, lng: 77.6387, upiId: 'ravimart@demo' },
  { id: 'm_bharat', name: 'New Bharat Stores', ownerName: 'Imran Khan', phone: '9000000005', address: 'Jeevan Bhima Nagar', lat: 12.9667, lng: 77.6579, upiId: 'newbharat@demo' },
  { id: 'm_fatima', name: 'Fatima Daily Needs', ownerName: 'Fatima Begum', phone: '9000000006', address: 'HAL 3rd Stage, New Thippasandra', lat: 12.9737, lng: 77.6533, upiId: 'fatimadaily@demo' },
  { id: 'm_hegde', name: 'Hegde Fresh Mart', ownerName: 'Prakash Hegde', phone: '9000000007', address: 'Old Airport Road, Kodihalli', lat: 12.9606, lng: 77.6469, upiId: 'hegdefresh@demo' },
  { id: 'm_sairam', name: 'Sai Ram Traders', ownerName: 'Venkatesh Rao', phone: '9000000008', address: 'Binnamangala, Indiranagar 1st Stage', lat: 12.9862, lng: 77.6455, upiId: 'sairamtraders@demo' },
  { id: 'm_patel', name: 'Patel Stores', ownerName: 'Hitesh Patel', phone: '9000000009', address: 'ITPL Main Road, Whitefield', lat: 12.9698, lng: 77.7500, upiId: 'patelstores@demo' },
];

const SUPPLIERS = [
  { id: 's_balaji', name: 'Shree Balaji Distributors', phone: '9100000001', address: 'KR Market, Bengaluru', lat: 12.9634, lng: 77.5776 },
  { id: 's_annapurna', name: 'Annapurna Agro Traders', phone: '9100000002', address: 'Yeshwanthpur APMC, Bengaluru', lat: 13.0285, lng: 77.5410 },
];

// price in rupees; converted to paise on insert
const CATALOGUE = [
  { key: 'rice', name: 'Sona Masoori Rice', aliases: ['चावल', 'तांदूळ', 'chawal', 'tandul', 'rice', 'sona masoori', 'akki'], category: 'Staples', unit: 'kg', price: 62 },
  { key: 'atta', name: 'Wheat Atta 5kg', aliases: ['आटा', 'पीठ', 'atta', 'aata', 'peeth', 'gehun', 'wheat flour'], category: 'Staples', unit: 'pack', price: 270 },
  { key: 'sugar', name: 'Sugar', aliases: ['चीनी', 'साखर', 'cheeni', 'chini', 'shakkar', 'sakhar', 'sakkare'], category: 'Staples', unit: 'kg', price: 46 },
  { key: 'salt', name: 'Tata Salt 1kg', aliases: ['नमक', 'मीठ', 'namak', 'meeth', 'salt', 'uppu'], category: 'Staples', unit: 'pack', price: 28 },
  { key: 'poha', name: 'Poha 500g', aliases: ['पोहा', 'poha', 'avalakki', 'chivda'], category: 'Staples', unit: 'pack', price: 40 },
  { key: 'dal', name: 'Toor Dal', aliases: ['दाल','अरहर', 'dal', 'daal', 'arhar', 'toor', 'tuvar', 'togari bele'], category: 'Pulses', unit: 'kg', price: 150 },
  { key: 'besan', name: 'Besan', aliases: ['बेसन', 'besan', 'chana flour', 'gram flour'], category: 'Pulses', unit: 'kg', price: 95 },
  { key: 'oil', name: 'Sunflower Oil 1L', aliases: ['तेल', 'tel', 'oil', 'refined', 'sunflower', 'enne'], category: 'Oil & Ghee', unit: 'pouch', price: 155 },
  { key: 'ghee', name: 'Ghee 500ml', aliases: ['घी', 'ghee', 'ghi', 'tuppa'], category: 'Oil & Ghee', unit: 'jar', price: 330 },
  { key: 'parle', name: 'Parle-G 100g', aliases: ['पारले','बिस्कुट', 'parle', 'parle g', 'parleji', 'biscuit', 'biskut'], category: 'Snacks', unit: 'pack', price: 10 },
  { key: 'maggi', name: 'Maggi Noodles 70g', aliases: ['मैगी', 'maggi', 'noodles', 'meggi'], category: 'Snacks', unit: 'pack', price: 14 },
  { key: 'milk', name: 'Nandini Milk 500ml', aliases: ['दूध', 'doodh', 'milk', 'haalu', 'nandini'], category: 'Dairy', unit: 'packet', price: 27 },
  { key: 'curd', name: 'Curd 500g', aliases: ['दही', 'dahi', 'curd', 'mosaru'], category: 'Dairy', unit: 'cup', price: 35 },
  { key: 'tea', name: 'Tea Powder 250g', aliases: ['चाय', 'चहा', 'chai', 'chai patti', 'tea', 'chaha'], category: 'Beverages', unit: 'pack', price: 140 },
  { key: 'soap', name: 'Bathing Soap', aliases: ['साबुन', 'sabun', 'soap', 'saabun'], category: 'Personal Care', unit: 'bar', price: 38 },
  { key: 'detergent', name: 'Detergent Powder 1kg', aliases: ['सर्फ', 'surf', 'detergent', 'washing powder', 'nirma'], category: 'Household', unit: 'pack', price: 120 },
  { key: 'onion', name: 'Onion', aliases: ['प्याज', 'कांदा', 'pyaaz', 'pyaz', 'kanda', 'onion', 'eerulli'], category: 'Vegetables', unit: 'kg', price: 40 },
  { key: 'potato', name: 'Potato', aliases: ['आलू', 'बटाटा', 'aloo', 'aalu', 'potato', 'batata'], category: 'Vegetables', unit: 'kg', price: 35 },
  { key: 'haldi', name: 'Turmeric Powder 100g', aliases: ['हल्दी', 'haldi', 'turmeric', 'arishina'], category: 'Spices', unit: 'pack', price: 30 },
  { key: 'mirchi', name: 'Chilli Powder 100g', aliases: ['मिर्च', 'mirchi', 'lal mirch', 'chilli powder', 'khara'], category: 'Spices', unit: 'pack', price: 45 },
] as const;

type Key = (typeof CATALOGUE)[number]['key'];

/** Which catalogue items each merchant stocks (others carry a subset → different map categories). */
const STOCKS: Record<string, Key[] | 'all'> = {
  m_sharma: 'all',
  m_gupta: ['rice', 'atta', 'sugar', 'salt', 'dal', 'oil', 'parle', 'maggi', 'tea', 'soap', 'detergent'],
  m_lakshmi: ['rice', 'atta', 'sugar', 'dal', 'besan', 'oil', 'ghee', 'haldi', 'mirchi', 'parle', 'poha'],
  m_ravi: ['rice', 'atta', 'sugar', 'salt', 'dal', 'oil', 'parle', 'maggi', 'milk', 'curd', 'soap', 'detergent', 'tea'],
  m_bharat: ['rice', 'sugar', 'dal', 'oil', 'onion', 'potato', 'parle', 'milk'],
  m_fatima: ['milk', 'curd', 'parle', 'maggi', 'tea', 'soap', 'detergent', 'sugar'],
  m_hegde: ['onion', 'potato', 'milk', 'curd', 'rice', 'dal'],
  m_sairam: ['rice', 'atta', 'dal', 'besan', 'oil', 'ghee', 'haldi', 'mirchi', 'sugar', 'salt'],
  m_patel: ['rice', 'atta', 'dal', 'oil', 'sugar', 'parle'],
};

/** Sharma Kirana's demo inventory: a few items deliberately at or below reorder level. */
const SHARMA_STOCK: Partial<Record<Key, [stock: number, reorder: number]>> = {
  parle: [18, 40], dal: [6, 15], oil: [4, 10], rice: [55, 25], atta: [9, 6], sugar: [30, 15],
};

type Profile = 'reliable' | 'slipping' | 'bad' | 'new';

const SHARMA_CUSTOMERS: [name: string, profile: Profile, phone: string][] = [
  ['Ramesh Yadav', 'bad', '9811000001'],
  ['Anita Desai', 'reliable', '9811000002'],
  ['Mohammed Irfan', 'slipping', '9811000003'],
  ['Priya Nair', 'reliable', '9811000004'],
  ['Suresh Gowda', 'bad', '9811000005'],
  ['Kavita Joshi', 'reliable', '9811000006'],
  ['Arjun Reddy', 'slipping', '9811000007'],
  ['Meena Kumari', 'reliable', '9811000008'],
  ['Deepak Verma', 'reliable', '9811000009'],
  ['Shabana Sheikh', 'slipping', '9811000010'],
  ['Gopal Krishna', 'reliable', '9811000011'],
  ['Nikhil Rao', 'new', '9811000012'],
  ['Pooja Hegde', 'reliable', '9811000013'],
  ['Lalitha Devi', 'slipping', '9811000014'],
];

const STREETS = ['HAL 2nd Stage', '13th Cross, Indiranagar', 'Doopanahalli', 'Appareddy Palya', 'Jogupalya', 'New Thippasandra', 'Domlur 2nd Stage', 'Kodihalli'];

/** Units each supplier has on hand. */
const SUPPLIER_STOCK: Partial<Record<Key, number>> = { parle: 2000, maggi: 1200, oil: 400, dal: 300, rice: 800, sugar: 600 };

const OTHER_CUSTOMERS = ['Vikram Singh', 'Asha Rani', 'Ravi Teja', 'Farhan Ali', 'Sneha Kulkarni', 'Manoj Pillai', 'Rekha Bai', 'Sanjay Mehta'];

export function seed(db: Db, now: Date = new Date()) {
  const rand = rng(20261129);
  const T = now.getTime();
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)];
  let seq = 0;
  const id = (p: string) => `${p}_${(++seq).toString(36).padStart(5, '0')}`;

  db.wipe();
  db.tx(() => {
    // Sharma (the demo shop) has not added a contact number yet, so the app's prompt to add one shows in the demo.
    for (const m of MERCHANTS) db.insert('merchants', { ...m, scoreThreshold: 600, telegramLinkToken: newToken(), contactPhone: m.id === 'm_sharma' ? null : m.phone });
    for (const s of SUPPLIERS) db.insert('suppliers', s);

    // Products
    const productsByMerchant = new Map<string, { id: string; key: Key; price: number }[]>();
    for (const m of MERCHANTS) {
      const keys = STOCKS[m.id] === 'all' ? CATALOGUE.map((c) => c.key) : (STOCKS[m.id] as Key[]);
      const list: { id: string; key: Key; price: number }[] = [];
      for (const key of keys) {
        const c = CATALOGUE.find((x) => x.key === key)!;
        const [stock, reorder] = m.id === 'm_sharma' && SHARMA_STOCK[key]
          ? SHARMA_STOCK[key]!
          : [Math.round(20 + rand() * 60), Math.round(8 + rand() * 12)];
        const pid = `p_${m.id.slice(2)}_${key}`;
        db.insert('products', {
          id: pid, merchantId: m.id, name: c.name, aliases: JSON.stringify(c.aliases), category: c.category,
          unit: c.unit, price: c.price * 100, stockQty: stock, reorderLevel: reorder,
        });
        list.push({ id: pid, key, price: c.price * 100 });
      }
      productsByMerchant.set(m.id, list);
    }

    // Customers + history
    const addBill = (merchantId: string, customerId: string | null, at: number, mode: string) => {
      const prods = productsByMerchant.get(merchantId)!;
      const n = 1 + Math.floor(rand() * 4);
      const lines = Array.from({ length: n }, () => {
        const p = pick(prods);
        return { p, qty: 1 + Math.floor(rand() * 3) };
      });
      const total = lines.reduce((s, l) => s + l.p.price * l.qty, 0);
      const billId = id('b');
      db.insert('bills', { id: billId, merchantId, customerId, total, paymentMode: mode, createdAt: at });
      for (const l of lines) {
        const c = CATALOGUE.find((x) => x.key === l.p.key)!;
        db.insert('billLines', { id: id('bl'), billId, productId: l.p.id, name: c.name, qty: l.qty, unitPrice: l.p.price });
      }
      return { billId, total };
    };

    const addCustomer = (merchantId: string, name: string, profile: Profile, phone: string | null, interestRateBps = 0) => {
      const cid = id('c');
      const tenureDays = profile === 'new' ? 10 : 70 + Math.floor(rand() * 50);
      db.insert('customers', {
        id: cid, merchantId, name, phone, creditLimit: DEFAULT_CREDIT_LIMIT,
        telegramLinkToken: newToken(), createdAt: T - tenureDays * DAY,
        address: phone ? STREETS[name.length % STREETS.length] : null, interestRateBps, // no rand(): keeps the seeded history unchanged
      });
      // Udhaar purchases every ~6-12 days over the tenure.
      let day = tenureDays;
      while (day > 1) {
        const takenAt = T - day * DAY + Math.floor(rand() * 8) * 3_600_000;
        const { billId, total } = addBill(merchantId, cid, takenAt, 'udhaar');
        const dueAt = takenAt + DEFAULT_DUE_DAYS * DAY;
        // When does this customer pay, in days after taking?
        const payAfter =
          profile === 'reliable' ? 5 + rand() * 20 :
          profile === 'slipping' ? 14 + rand() * 22 :
          profile === 'bad' ? (rand() < 0.25 ? 35 + rand() * 20 : Infinity) :
          8 + rand() * 10;
        const paidAt = takenAt + payAfter * DAY;
        const settled = paidAt < T;
        db.insert('udhaarEntries', {
          id: id('u'), merchantId, customerId: cid, billId, amount: total, remaining: settled ? 0 : total,
          takenAt, dueAt, settledAt: settled ? Math.round(paidAt) : null,
        });
        if (settled) {
          db.insert('payments', { id: id('pay'), merchantId, customerId: cid, amount: total, mode: rand() < 0.6 ? 'upi' : 'cash', createdAt: Math.round(paidAt) });
        }
        day -= profile === 'bad' ? 5 + Math.floor(rand() * 4) : profile === 'slipping' ? 9 + Math.floor(rand() * 6) : 6 + Math.floor(rand() * 7);
      }
      // Some cash/UPI purchases too.
      for (let i = 0; i < 4; i++) addBill(merchantId, cid, T - Math.floor(rand() * tenureDays) * DAY, rand() < 0.5 ? 'cash' : 'upi');
      return cid;
    };

    // Everyone starts at 0% interest; Suresh already has 2% a month set, to show interest building up.
    for (const [name, profile, phone] of SHARMA_CUSTOMERS) addCustomer('m_sharma', name, profile, phone, name === 'Suresh Gowda' ? 200 : 0);
    OTHER_CUSTOMERS.forEach((name, i) => {
      const m = MERCHANTS[1 + (i % 7)];
      addCustomer(m.id, name, pick(['reliable', 'reliable', 'slipping', 'bad'] as Profile[]), null);
    });

    // Walk-in cash/UPI sales for every merchant over 60 days (gives the weekly summary something to say).
    for (const m of MERCHANTS) {
      const perDay = m.id === 'm_sharma' ? 6 : 3;
      for (let d = 60; d >= 0; d--) {
        for (let i = 0; i < perDay; i++) {
          const at = T - d * DAY - Math.floor(rand() * 10) * 3_600_000;
          if (at > T) continue;
          addBill(m.id, null, at, rand() < 0.55 ? 'upi' : 'cash');
        }
      }
    }

    // Supplier catalogue (prices in paise). Names match merchant product names so delivered stock lands in inventory.
    const sp = (supplierId: string, key: Key, listPrice: number, tiers: [number, number][], deliveryFee: number) => {
      const c = CATALOGUE.find((x) => x.key === key)!;
      const spid = `sp_${supplierId.slice(2)}_${key}`;
      db.insert('supplierProducts', {
        id: spid, supplierId, name: c.name, category: c.category, unit: c.unit, listPrice,
        tiers: JSON.stringify(tiers.map(([minQty, discountPct]) => ({ minQty, discountPct }))),
        deliveryFee, radiusKm: 15, stockQty: SUPPLIER_STOCK[key] ?? 300,
      });
      return spid;
    };
    const spParle = sp('s_balaji', 'parle', 800, [[0, 0], [200, 5], [500, 10]], 30000);
    sp('s_balaji', 'maggi', 1150, [[0, 0], [200, 4], [400, 8]], 30000);
    sp('s_balaji', 'soap', 3000, [[0, 0], [100, 5], [250, 9]], 30000);
    sp('s_balaji', 'detergent', 9800, [[0, 0], [50, 5], [120, 10]], 40000);
    sp('s_balaji', 'tea', 11500, [[0, 0], [50, 6], [100, 10]], 30000);
    const spOil = sp('s_balaji', 'oil', 13200, [[0, 0], [60, 5], [150, 9]], 50000);
    sp('s_annapurna', 'rice', 5200, [[0, 0], [100, 6], [250, 10]], 60000);
    const spDal = sp('s_annapurna', 'dal', 12800, [[0, 0], [50, 5], [150, 9]], 50000);
    sp('s_annapurna', 'sugar', 4000, [[0, 0], [100, 4], [250, 8]], 50000);
    sp('s_annapurna', 'atta', 23500, [[0, 0], [40, 5], [100, 9]], 60000);
    sp('s_annapurna', 'besan', 8000, [[0, 0], [40, 5], [100, 8]], 40000);

    // Pools: two open (Sharma is low on both → copilot nudge), one awaiting supplier, one delivered.
    const pool = (pid: string, spid: string, creator: string, status: string, closesAt: number, shares: [string, number][]) => {
      db.insert('pools', { id: pid, supplierProductId: spid, creatorMerchantId: creator, status, closesAt, createdAt: T - 20 * 3_600_000, updatedAt: T - 3_600_000 });
      for (const [merchantId, qty] of shares) db.insert('poolShares', { id: id('ps'), poolId: pid, merchantId, qty });
    };
    pool('pool_parle', spParle, 'm_gupta', 'open', T + 30 * 3_600_000, [['m_gupta', 150], ['m_lakshmi', 100], ['m_fatima', 120]]);
    pool('pool_dal', spDal, 'm_ravi', 'open', T + 20 * 3_600_000, [['m_ravi', 40], ['m_bharat', 25]]);
    pool('pool_oil', spOil, 'm_lakshmi', 'open', T - 3_600_000, [['m_lakshmi', 60], ['m_sairam', 50], ['m_gupta', 40]]);
  });

  // Number invoices and receipts per shop, oldest first.
  for (const [table, col] of [['bills', 'invoiceNo'], ['payments', 'receiptNo']] as const) {
    db.run(`WITH x AS (SELECT id, ROW_NUMBER() OVER (PARTITION BY merchantId ORDER BY createdAt, id) AS rn FROM ${table})
            UPDATE ${table} SET ${col} = x.rn FROM x WHERE x.id = ${table}.id`);
  }

  // Close the oil pool through the normal path so its Shares are priced (done by caller once pool service exists).
  return { merchants: MERCHANTS.length, suppliers: SUPPLIERS.length };
}
