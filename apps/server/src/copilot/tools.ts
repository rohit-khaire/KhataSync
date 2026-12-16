import {
  billConfirmSchema,
  createPoolSchema,
  customerPatchSchema,
  customerSchema,
  DEFAULT_CREDIT_LIMIT,
  emptyDraft,
  formatRate,
  joinPoolSchema,
  merchantSettingsSchema,
  notificationJobs,
  paymentConfirmSchema,
  productPatchSchema,
  productSchema,
  rupees,
  type NotificationJob,
  type VoiceLang,
} from '@khatasync/shared';
import type { Deps } from '../deps';
import { newId, newToken } from '../db/client';
import type { CustomerRow, MerchantRow, NotificationRow, ProductRow, SupplierProductRow } from '../db/types';
import type { ToolDef } from '../integrations/groq';
import { searchProducts } from '../agent/tools';
import { env } from '../env';
import { confirmClaim, listClaims, rejectClaim } from '../services/claims';
import { lockInterest, merchantOf } from '../services/customers';
import { toProduct } from '../services/inventory';
import { confirmBill, recordPayment } from '../services/ledger';
import {
  closeDuePools,
  closePoolAsMerchant,
  createPool,
  joinPool,
  listPoolsForMerchant,
  nearbyMerchants,
} from '../services/pools';
import {
  approveReminder,
  approveRemindersBatch,
  listReminders,
  prepareReminders,
  rejectReminder,
  updateReminder,
} from '../services/reminders';
import { runDuesReminders, runLowStockCheck, runSummary } from '../notify/jobs';
import type { CopilotSession } from './memory';

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: 'object',
  properties,
  required,
});

const fn = (name: string, description: string, parameters: Record<string, unknown>): ToolDef => ({
  type: 'function',
  function: { name, description, parameters },
});

export const COPILOT_EXTRA_TOOLS: ToolDef[] = [
  // Draft confirmation
  fn(
    'confirm_draft',
    'Confirm and save the current draft bill or repayment to the database',
    obj({
      paymentMode: { type: 'string', enum: ['cash', 'upi', 'udhaar'] },
      customerId: { type: 'string' },
      customerQuery: { type: 'string' },
    }),
  ),

  // Customer management
  fn(
    'create_customer',
    'Create a new customer in the udhaar ledger',
    obj(
      {
        name: { type: 'string' },
        phone: { type: 'string', description: 'Optional 10-digit Indian mobile number' },
        address: { type: 'string' },
        creditLimitRupees: { type: 'number' },
        interestRatePct: { type: 'number', description: 'Monthly interest % (0 to 5)' },
      },
      ['name'],
    ),
  ),
  fn(
    'update_customer',
    'Update customer name, mobile, address, credit limit, or monthly interest %',
    obj({
      customerId: { type: 'string' },
      customerQuery: { type: 'string' },
      name: { type: 'string' },
      phone: { type: 'string', description: '10-digit mobile or empty string to clear' },
      address: { type: 'string' },
      creditLimitRupees: { type: 'number' },
      interestRatePct: { type: 'number', description: 'Monthly interest % (0 to 5)' },
    }),
  ),

  // Stock / inventory CRUD
  fn(
    'add_product',
    'Add a new product to shop inventory',
    obj(
      {
        name: { type: 'string' },
        category: { type: 'string' },
        unit: { type: 'string' },
        priceRupees: { type: 'number' },
        stockQty: { type: 'number' },
        reorderLevel: { type: 'number' },
        aliases: { type: 'array', items: { type: 'string' } },
      },
      ['name', 'category', 'unit', 'priceRupees', 'stockQty'],
    ),
  ),
  fn(
    'update_product',
    'Update stock quantity (exact or delta), price, reorder level, or details of a product',
    obj({
      productId: { type: 'string' },
      query: { type: 'string', description: 'Product name/alias if productId unknown' },
      name: { type: 'string' },
      category: { type: 'string' },
      unit: { type: 'string' },
      priceRupees: { type: 'number' },
      stockQty: { type: 'number', description: 'Set exact stock quantity' },
      stockDelta: { type: 'number', description: 'Add or subtract from current stock (e.g. +20 or -5)' },
      reorderLevel: { type: 'number' },
      aliases: { type: 'array', items: { type: 'string' } },
    }),
  ),
  fn(
    'delete_product',
    'Delete a product from shop inventory',
    obj({ productId: { type: 'string' }, query: { type: 'string' } }),
  ),

  // Payment claims (Telegram "I paid")
  fn('get_pending_claims', 'List pending Telegram UPI payment claims awaiting confirmation', obj({})),
  fn(
    'confirm_payment_claim',
    'Confirm a pending customer UPI payment claim and record the payment',
    obj({ claimId: { type: 'string' }, customerQuery: { type: 'string' } }),
  ),
  fn(
    'reject_payment_claim',
    'Reject a pending customer UPI payment claim and notify the customer',
    obj({ claimId: { type: 'string' }, customerQuery: { type: 'string' } }),
  ),

  // Payment reminders (prepare, edit, approve, reject)
  fn(
    'get_pending_reminders',
    'List pending prepared payment reminder drafts awaiting approval',
    obj({}),
  ),
  fn(
    'prepare_payment_reminder',
    'Prepare payment reminder draft for one customer (never sends directly)',
    obj({
      customerId: { type: 'string' },
      customerQuery: { type: 'string' },
      lang: { type: 'string', enum: ['en', 'hi', 'mr', 'hinglish'] },
      customNote: { type: 'string' },
    }),
  ),
  fn(
    'prepare_bulk_reminders',
    'Prepare payment reminder drafts for due, overdue, or all owing customers',
    obj(
      {
        filter: { type: 'string', enum: ['due', 'overdue', 'all_owing'] },
        lang: { type: 'string', enum: ['en', 'hi', 'mr', 'hinglish'] },
        customNote: { type: 'string' },
      },
      ['filter'],
    ),
  ),
  fn(
    'edit_payment_reminder',
    'Update message text of a pending payment reminder draft',
    obj({ reminderId: { type: 'string' }, message: { type: 'string' } }, ['reminderId', 'message']),
  ),
  fn(
    'approve_payment_reminder',
    'Approve and send one or all pending payment reminder drafts on Telegram',
    obj({
      reminderId: { type: 'string' },
      customerQuery: { type: 'string' },
      approveAll: { type: 'boolean' },
    }),
  ),
  fn(
    'reject_payment_reminder',
    'Dismiss or reject a pending payment reminder draft without sending',
    obj({ reminderId: { type: 'string' }, customerQuery: { type: 'string' } }),
  ),

  // Pooled orders & nearby shops
  fn(
    'get_supplier_catalogue',
    'Browse or search wholesale supplier products available for pooled orders',
    obj({ query: { type: 'string' } }),
  ),
  fn('get_nearby_merchants', 'List kirana shops within 5 km, their categories, phone, and open pools', obj({})),
  fn(
    'create_pool',
    'Start a new pooled wholesale order with nearby shops',
    obj(
      {
        supplierProductId: { type: 'string' },
        productQuery: { type: 'string' },
        qty: { type: 'number' },
        closesInHours: { type: 'number' },
      },
      ['qty'],
    ),
  ),
  fn(
    'join_pool',
    'Join an open nearby pool or update your quantity in it',
    obj({ poolId: { type: 'string' }, productQuery: { type: 'string' }, qty: { type: 'number' } }, ['qty']),
  ),
  fn(
    'close_pool',
    'Close an open pool that you created and send it to the supplier',
    obj({ poolId: { type: 'string' }, productQuery: { type: 'string' } }),
  ),

  // Shop settings & notification jobs
  fn('get_shop_settings', 'Get shop UPI ID, risk threshold, contact phone, Telegram link, and recent alerts', obj({})),
  fn(
    'update_shop_settings',
    'Update shop UPI ID, risky credit score threshold (300-900), or contact phone',
    obj({
      upiId: { type: 'string' },
      scoreThreshold: { type: 'number' },
      contactPhone: { type: 'string' },
    }),
  ),
  fn(
    'run_notification_job',
    'Run a shop notification or summary job now: dues, lowstock, weekly, monthly, or closepools',
    obj(
      {
        job: { type: 'string', enum: [...notificationJobs] },
        customerId: { type: 'string' },
        customerQuery: { type: 'string' },
      },
      ['job'],
    ),
  ),
];

export const MUTATING_COPILOT_TOOLS = new Set([
  'confirm_draft',
  'create_customer',
  'update_customer',
  'add_product',
  'update_product',
  'delete_product',
  'confirm_payment_claim',
  'reject_payment_claim',
  'prepare_payment_reminder',
  'prepare_bulk_reminders',
  'edit_payment_reminder',
  'approve_payment_reminder',
  'reject_payment_reminder',
  'create_pool',
  'join_pool',
  'close_pool',
  'update_shop_settings',
  'run_notification_job',
]);

export function resolveCustomer(
  deps: Deps,
  merchantId: string,
  session: CopilotSession,
  args: Record<string, unknown>,
  fallbackToActive = true,
): CustomerRow | { error: string } {
  const id = typeof args.customerId === 'string' && args.customerId.trim() ? args.customerId.trim() : undefined;
  const query = typeof args.customerQuery === 'string' && args.customerQuery.trim() ? args.customerQuery.trim().toLowerCase() : undefined;

  if (id) {
    const c = deps.db.get<CustomerRow>('SELECT * FROM customers WHERE id = ? AND merchantId = ?', id, merchantId);
    if (!c) return { error: `Customer ${id} not found at this shop` };
    return c;
  }
  if (query) {
    const rows = deps.db
      .all<CustomerRow>('SELECT * FROM customers WHERE merchantId = ?', merchantId)
      .filter((c) => c.name.toLowerCase().includes(query) || (c.phone ?? '').includes(query.replace(/\s/g, '')));
    if (!rows.length) return { error: `No customer matching "${args.customerQuery}"` };
    const exact = rows.find((c) => c.name.toLowerCase() === query);
    if (rows.length > 1 && !exact) {
      return {
        error: `Multiple customers match "${args.customerQuery}": ${rows.slice(0, 5).map((r) => r.name).join(', ')}. Ask which one.`,
      };
    }
    return exact ?? rows[0];
  }
  if (fallbackToActive && session.activeCustomerId) {
    const c = deps.db.get<CustomerRow>('SELECT * FROM customers WHERE id = ? AND merchantId = ?', session.activeCustomerId, merchantId);
    if (c) return c;
  }
  return { error: 'Specify which customer.' };
}

function resolveProduct(deps: Deps, merchantId: string, args: Record<string, unknown>): ProductRow | { error: string } {
  const pid = typeof args.productId === 'string' && args.productId.trim() ? args.productId.trim() : undefined;
  if (pid) {
    const p = deps.db.get<ProductRow>('SELECT * FROM products WHERE id = ? AND merchantId = ?', pid, merchantId);
    if (!p) return { error: `Product ${pid} not found in this shop` };
    return p;
  }
  const query = typeof args.query === 'string' ? args.query.trim() : '';
  if (!query) return { error: 'Provide productId or product name query.' };
  const all = deps.db.all<ProductRow>('SELECT * FROM products WHERE merchantId = ?', merchantId);
  const hits = searchProducts(all, query);
  if (!hits.length) return { error: `No product matching "${query}" in stock.` };
  return hits[0];
}

function firstZodIssue(err: { issues?: { path?: readonly PropertyKey[]; message?: string }[] }): string {
  const issue = err.issues?.[0];
  return issue ? `${issue.path?.length ? `${issue.path.map(String).join('.')}: ` : ''}${issue.message}` : 'Invalid input';
}

export async function runExtraCopilotTool(
  ctx: { deps: Deps; merchantId: string; session: CopilotSession; lang: VoiceLang },
  name: string,
  args: Record<string, unknown>,
): Promise<{ result: unknown; mutated: boolean }> {
  const { deps, merchantId, session, lang } = ctx;
  const { db } = deps;

  switch (name) {
    case 'confirm_draft': {
      const d = session.draft;
      if (d.kind === 'payment') {
        let customerId = d.customerId;
        let customerName = d.customerName;
        if (args.customerId || args.customerQuery) {
          const c = resolveCustomer(deps, merchantId, session, args, false);
          if ('error' in c) return { result: c, mutated: false };
          customerId = c.id;
          customerName = c.name;
        }
        if (!customerId) return { result: { error: 'Payment draft needs a customer.' }, mutated: false };
        if (!(d.amount && d.amount > 0)) return { result: { error: 'Payment amount must be greater than zero.' }, mutated: false };
        const mode = args.paymentMode === 'upi' || d.paymentMode === 'upi' ? 'upi' : 'cash';
        const parsed = paymentConfirmSchema.safeParse({ customerId, amount: d.amount, mode });
        if (!parsed.success) return { result: { error: firstZodIssue(parsed.error) }, mutated: false };
        const out = recordPayment(deps, merchantId, parsed.data);
        session.draft = emptyDraft();
        return {
          mutated: true,
          result: {
            ok: true,
            kind: 'payment',
            receiptNo: out.payment.receiptNo,
            customerName,
            amount: rupees(out.payment.amount),
            mode: out.payment.mode,
            totalDueAfter: rupees(out.credit.totalDue),
          },
        };
      }

      if (!d.lines.length) {
        return { result: { error: 'Draft bill is empty. Add items first before confirming.' }, mutated: false };
      }
      const mode =
        args.paymentMode === 'cash' || args.paymentMode === 'upi' || args.paymentMode === 'udhaar'
          ? args.paymentMode
          : d.paymentMode;
      let customerId = d.customerId;
      let customerName = d.customerName;
      if (args.customerId || args.customerQuery) {
        const c = resolveCustomer(deps, merchantId, session, args, false);
        if ('error' in c) return { result: c, mutated: false };
        customerId = c.id;
        customerName = c.name;
      }
      if (mode === 'udhaar' && !customerId) {
        return { result: { error: 'Udhaar bill needs a customer. Ask which customer it is for.' }, mutated: false };
      }
      const parsed = billConfirmSchema.safeParse({
        customerId,
        paymentMode: mode,
        lines: d.lines.map((l) => ({ productId: l.productId, qty: l.qty })),
      });
      if (!parsed.success) return { result: { error: firstZodIssue(parsed.error) }, mutated: false };
      const out = confirmBill(deps, merchantId, parsed.data);
      session.draft = emptyDraft();
      return {
        mutated: true,
        result: {
          ok: true,
          kind: 'bill',
          invoiceNo: out.bill.invoiceNo,
          total: rupees(out.bill.total),
          paymentMode: out.bill.paymentMode,
          customerName: customerName ?? 'Walk-in',
          warning: out.warning
            ? { score: out.warning.score, band: out.warning.band, reason: out.warning.reasons[0] }
            : undefined,
        },
      };
    }

    case 'create_customer': {
      const payload = {
        name: typeof args.name === 'string' ? args.name.trim() : '',
        phone: typeof args.phone === 'string' && args.phone.trim() ? args.phone.trim() : undefined,
        address: typeof args.address === 'string' && args.address.trim() ? args.address.trim() : undefined,
        creditLimit: args.creditLimitRupees !== undefined ? Math.round(Number(args.creditLimitRupees) * 100) : undefined,
        interestRateBps: args.interestRatePct !== undefined ? Math.round(Number(args.interestRatePct) * 100) : undefined,
      };
      const parsed = customerSchema.safeParse(payload);
      if (!parsed.success) return { result: { error: firstZodIssue(parsed.error) }, mutated: false };
      const id = newId('c');
      db.insert('customers', {
        id,
        merchantId,
        name: parsed.data.name,
        phone: parsed.data.phone ?? null,
        address: parsed.data.address || null,
        creditLimit: parsed.data.creditLimit ?? DEFAULT_CREDIT_LIMIT,
        interestRateBps: parsed.data.interestRateBps ?? 0,
        telegramLinkToken: newToken(),
        createdAt: deps.now().getTime(),
      });
      session.activeCustomerId = id;
      session.activeCustomerName = parsed.data.name;
      return {
        mutated: true,
        result: {
          ok: true,
          customerId: id,
          name: parsed.data.name,
          phone: parsed.data.phone ?? null,
          creditLimit: rupees(parsed.data.creditLimit ?? DEFAULT_CREDIT_LIMIT),
          interestRate: formatRate(parsed.data.interestRateBps ?? 0),
        },
      };
    }

    case 'update_customer': {
      const c = resolveCustomer(deps, merchantId, session, args);
      if ('error' in c) return { result: c, mutated: false };
      const patchRaw: Record<string, unknown> = {};
      if (typeof args.name === 'string' && args.name.trim()) patchRaw.name = args.name.trim();
      if (args.phone !== undefined) patchRaw.phone = args.phone === null ? null : String(args.phone).trim();
      if (args.address !== undefined) patchRaw.address = args.address === null ? null : String(args.address).trim();
      if (args.creditLimitRupees !== undefined) patchRaw.creditLimit = Math.round(Number(args.creditLimitRupees) * 100);
      if (args.interestRatePct !== undefined) patchRaw.interestRateBps = Math.round(Number(args.interestRatePct) * 100);
      const parsed = customerPatchSchema.safeParse(patchRaw);
      if (!parsed.success) return { result: { error: firstZodIssue(parsed.error) }, mutated: false };
      const body = parsed.data;
      const orClear = (v: string | null | undefined, old: string | null) => (v === undefined ? old : v || null);
      db.tx(() => {
        if (body.interestRateBps !== undefined && body.interestRateBps !== c.interestRateBps) {
          lockInterest(db, c, deps.now());
        }
        db.run(
          'UPDATE customers SET name=?, phone=?, address=?, creditLimit=?, interestRateBps=? WHERE id=?',
          body.name ?? c.name,
          orClear(body.phone, c.phone),
          orClear(body.address, c.address),
          body.creditLimit ?? c.creditLimit,
          body.interestRateBps ?? c.interestRateBps,
          c.id,
        );
      });
      const updated = db.get<CustomerRow>('SELECT * FROM customers WHERE id = ?', c.id)!;
      session.activeCustomerId = updated.id;
      session.activeCustomerName = updated.name;
      return {
        mutated: true,
        result: {
          ok: true,
          customerId: updated.id,
          name: updated.name,
          phone: updated.phone,
          address: updated.address,
          creditLimit: rupees(updated.creditLimit),
          interestRate: formatRate(updated.interestRateBps),
        },
      };
    }

    case 'add_product': {
      const payload = {
        name: typeof args.name === 'string' ? args.name.trim() : '',
        category: typeof args.category === 'string' && args.category.trim() ? args.category.trim() : 'General',
        unit: typeof args.unit === 'string' && args.unit.trim() ? args.unit.trim() : 'pack',
        price: Math.round(Number(args.priceRupees) * 100),
        stockQty: Number(args.stockQty),
        reorderLevel: args.reorderLevel !== undefined ? Number(args.reorderLevel) : 10,
        aliases: Array.isArray(args.aliases) ? args.aliases.map(String).filter(Boolean) : [],
      };
      const parsed = productSchema.safeParse(payload);
      if (!parsed.success) return { result: { error: firstZodIssue(parsed.error) }, mutated: false };
      const id = newId('p');
      db.insert('products', {
        id,
        merchantId,
        ...parsed.data,
        aliases: JSON.stringify(parsed.data.aliases),
      });
      const created = toProduct(db.get<ProductRow>('SELECT * FROM products WHERE id = ?', id)!);
      return {
        mutated: true,
        result: {
          ok: true,
          productId: created.id,
          name: created.name,
          price: rupees(created.price),
          stock: `${created.stockQty} ${created.unit}`,
          reorderLevel: created.reorderLevel,
        },
      };
    }

    case 'update_product': {
      const existing = resolveProduct(deps, merchantId, args);
      if ('error' in existing) return { result: existing, mutated: false };
      const patchRaw: Record<string, unknown> = {};
      if (typeof args.name === 'string' && args.name.trim()) patchRaw.name = args.name.trim();
      if (typeof args.category === 'string' && args.category.trim()) patchRaw.category = args.category.trim();
      if (typeof args.unit === 'string' && args.unit.trim()) patchRaw.unit = args.unit.trim();
      if (args.priceRupees !== undefined) patchRaw.price = Math.round(Number(args.priceRupees) * 100);
      if (args.stockQty !== undefined) patchRaw.stockQty = Number(args.stockQty);
      else if (args.stockDelta !== undefined) patchRaw.stockQty = Math.max(0, existing.stockQty + Number(args.stockDelta));
      if (args.reorderLevel !== undefined) patchRaw.reorderLevel = Number(args.reorderLevel);
      if (Array.isArray(args.aliases)) patchRaw.aliases = args.aliases.map(String).filter(Boolean);
      const parsed = productPatchSchema.safeParse(patchRaw);
      if (!parsed.success) return { result: { error: firstZodIssue(parsed.error) }, mutated: false };
      const patch = parsed.data;
      const next = { ...existing, ...patch, aliases: patch.aliases ? JSON.stringify(patch.aliases) : existing.aliases };
      db.run(
        'UPDATE products SET name=?, aliases=?, category=?, unit=?, price=?, stockQty=?, reorderLevel=? WHERE id=?',
        next.name,
        next.aliases,
        next.category,
        next.unit,
        next.price,
        next.stockQty,
        next.reorderLevel,
        existing.id,
      );
      if (patch.stockQty !== undefined) deps.events.emit('stock.changed', merchantId, [existing.id]);
      const updated = toProduct(db.get<ProductRow>('SELECT * FROM products WHERE id = ?', existing.id)!);
      return {
        mutated: true,
        result: {
          ok: true,
          productId: updated.id,
          name: updated.name,
          price: rupees(updated.price),
          stock: `${updated.stockQty} ${updated.unit}`,
          reorderLevel: updated.reorderLevel,
          low: updated.low,
        },
      };
    }

    case 'delete_product': {
      const existing = resolveProduct(deps, merchantId, args);
      if ('error' in existing) return { result: existing, mutated: false };
      db.run('DELETE FROM products WHERE id = ? AND merchantId = ?', existing.id, merchantId);
      return {
        mutated: true,
        result: { ok: true, deletedProduct: existing.name },
      };
    }

    case 'get_pending_claims': {
      const claims = listClaims(deps, merchantId);
      return {
        mutated: false,
        result: {
          count: claims.length,
          claims: claims.map((c) => ({
            claimId: c.id,
            customerId: c.customerId,
            customerName: c.customerName,
            amount: rupees(c.amount),
            createdAt: c.createdAt,
          })),
        },
      };
    }

    case 'confirm_payment_claim':
    case 'reject_payment_claim': {
      const claims = listClaims(deps, merchantId);
      if (!claims.length) return { result: { error: 'No pending UPI payment claims right now.' }, mutated: false };
      let claim = typeof args.claimId === 'string' && args.claimId.trim()
        ? claims.find((c) => c.id === args.claimId)
        : undefined;
      if (!claim && (args.customerQuery || session.activeCustomerId)) {
        const q = typeof args.customerQuery === 'string' ? args.customerQuery.trim().toLowerCase() : '';
        const matches = q
          ? claims.filter((c) => c.customerName.toLowerCase().includes(q))
          : claims.filter((c) => c.customerId === session.activeCustomerId);
        if (matches.length === 1) claim = matches[0];
        else if (matches.length > 1) {
          return {
            result: { error: `Multiple pending claims match: ${matches.map((m) => `${m.customerName} (${rupees(m.amount)}, id ${m.id})`).join(', ')}` },
            mutated: false,
          };
        }
      }
      if (!claim && claims.length === 1 && !args.claimId && !args.customerQuery) claim = claims[0];
      if (!claim) {
        return {
          result: {
            error: `Specify which claim to ${name === 'confirm_payment_claim' ? 'confirm' : 'reject'}. Pending: ${claims.map((c) => `${c.customerName} ${rupees(c.amount)}`).join(', ')}`,
          },
          mutated: false,
        };
      }
      if (name === 'confirm_payment_claim') {
        const out = confirmClaim(deps, merchantId, claim.id);
        return {
          mutated: true,
          result: {
            ok: true,
            customerName: claim.customerName,
            amount: rupees(claim.amount),
            receiptNo: out.payment.receiptNo,
            totalDueAfter: rupees(out.credit.totalDue),
          },
        };
      }
      await rejectClaim(deps, merchantId, claim.id);
      return {
        mutated: true,
        result: { ok: true, rejected: true, customerName: claim.customerName, amount: rupees(claim.amount) },
      };
    }

    case 'get_pending_reminders': {
      const pending = listReminders(deps, merchantId, 'pending');
      return {
        mutated: false,
        result: {
          count: pending.length,
          reminders: pending.map((r) => ({
            reminderId: r.id,
            customerName: r.customerName,
            totalDue: rupees(r.totalDue),
            lang: r.lang,
            telegramLinked: r.telegramLinked,
          })),
        },
      };
    }

    case 'prepare_payment_reminder': {
      const resolved = resolveCustomer(deps, merchantId, session, args);
      if ('error' in resolved) return { result: resolved, mutated: false };
      session.activeCustomerId = resolved.id;
      session.activeCustomerName = resolved.name;
      const remLang = (args.lang as VoiceLang | undefined) ?? lang;
      const customNote = typeof args.customNote === 'string' ? args.customNote : undefined;
      const prepared = prepareReminders(deps, merchantId, {
        customerId: resolved.id,
        lang: remLang,
        customNote,
        sessionId: session.sessionId,
      });
      return {
        mutated: true,
        result: {
          ok: true,
          note: 'Reminder draft prepared. Merchant must review and tap Approve & Send.',
          reminders: prepared.map((r) => ({
            id: r.id,
            customerName: r.customerName,
            totalDue: rupees(r.totalDue),
            overdueDays: r.oldestLateDays,
            lang: r.lang,
            message: r.message,
          })),
        },
      };
    }

    case 'prepare_bulk_reminders': {
      const filter = args.filter === 'overdue' || args.filter === 'all_owing' ? args.filter : 'due';
      const remLang = (args.lang as VoiceLang | undefined) ?? lang;
      const customNote = typeof args.customNote === 'string' ? args.customNote : undefined;
      const prepared = prepareReminders(deps, merchantId, {
        filter,
        lang: remLang,
        customNote,
        sessionId: session.sessionId,
      });
      return {
        mutated: prepared.length > 0,
        result: prepared.length
          ? {
              ok: true,
              count: prepared.length,
              note: 'Reminder drafts prepared. Merchant must review and tap Approve & Send.',
              reminders: prepared.map((r) => ({
                id: r.id,
                customerName: r.customerName,
                totalDue: rupees(r.totalDue),
                overdueDays: r.oldestLateDays,
              })),
            }
          : { ok: true, count: 0, note: 'No customers match that filter right now.' },
      };
    }

    case 'edit_payment_reminder': {
      const updated = updateReminder(deps, merchantId, String(args.reminderId ?? ''), String(args.message ?? ''));
      return {
        mutated: true,
        result: { ok: true, id: updated.id, customerName: updated.customerName, message: updated.message },
      };
    }

    case 'approve_payment_reminder': {
      const pending = listReminders(deps, merchantId, 'pending');
      if (!pending.length) return { result: { error: 'No pending reminder drafts to approve.' }, mutated: false };
      if (args.approveAll === true) {
        const out = await approveRemindersBatch(deps, merchantId, pending.map((p) => p.id));
        return { mutated: out.approvedCount > 0, result: { ok: true, approvedCount: out.approvedCount, results: out.results } };
      }
      let target = typeof args.reminderId === 'string' && args.reminderId.trim()
        ? pending.find((p) => p.id === args.reminderId)
        : undefined;
      if (!target && typeof args.customerQuery === 'string' && args.customerQuery.trim()) {
        const q = args.customerQuery.trim().toLowerCase();
        target = pending.find((p) => p.customerName.toLowerCase().includes(q));
      }
      if (!target && session.activeCustomerId) {
        target = pending.find((p) => p.customerId === session.activeCustomerId);
      }
      if (!target && pending.length === 1) target = pending[0];
      if (!target) {
        return {
          result: { error: `Specify which reminder to approve (${pending.map((p) => p.customerName).join(', ')}), or set approveAll=true.` },
          mutated: false,
        };
      }
      const { reminder, notification } = await approveReminder(deps, merchantId, target.id);
      return {
        mutated: true,
        result: {
          ok: true,
          customerName: reminder.customerName,
          delivery: notification?.status ?? 'logged',
          telegramLinked: reminder.telegramLinked,
        },
      };
    }

    case 'reject_payment_reminder': {
      const pending = listReminders(deps, merchantId, 'pending');
      if (!pending.length) return { result: { error: 'No pending reminder drafts to reject.' }, mutated: false };
      let target = typeof args.reminderId === 'string' && args.reminderId.trim()
        ? pending.find((p) => p.id === args.reminderId)
        : undefined;
      if (!target && typeof args.customerQuery === 'string' && args.customerQuery.trim()) {
        const q = args.customerQuery.trim().toLowerCase();
        target = pending.find((p) => p.customerName.toLowerCase().includes(q));
      }
      if (!target && pending.length === 1) target = pending[0];
      if (!target) return { result: { error: 'Specify which pending reminder draft to dismiss.' }, mutated: false };
      const out = rejectReminder(deps, merchantId, target.id);
      return { mutated: true, result: { ok: true, rejected: true, customerName: out.customerName } };
    }

    case 'get_supplier_catalogue': {
      const q = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
      const rows = db
        .all<SupplierProductRow & { supplierName: string }>(
          'SELECT sp.*, s.name AS supplierName FROM supplierProducts sp JOIN suppliers s ON s.id = sp.supplierId ORDER BY sp.category, sp.name',
        )
        .filter((sp) => !q || sp.name.toLowerCase().includes(q) || sp.category.toLowerCase().includes(q) || sp.supplierName.toLowerCase().includes(q));
      return {
        mutated: false,
        result: {
          count: rows.length,
          products: rows.slice(0, 20).map((sp) => ({
            supplierProductId: sp.id,
            name: sp.name,
            supplierName: sp.supplierName,
            category: sp.category,
            unit: sp.unit,
            listPrice: rupees(sp.listPrice),
            tiers: JSON.parse(sp.tiers),
            deliveryFee: rupees(sp.deliveryFee),
            stockQty: sp.stockQty,
          })),
        },
      };
    }

    case 'get_nearby_merchants': {
      const shops = nearbyMerchants(deps, merchantId);
      return {
        mutated: false,
        result: {
          count: shops.length,
          shops: shops.map((s) => ({
            name: s.name,
            ownerName: s.ownerName,
            address: s.address,
            phone: s.phone,
            distanceKm: s.distanceKm,
            categories: s.categories,
            openPools: s.openPools.map((p) => ({ poolId: p.id, product: p.name })),
          })),
        },
      };
    }

    case 'create_pool': {
      let spId = typeof args.supplierProductId === 'string' && args.supplierProductId.trim() ? args.supplierProductId.trim() : undefined;
      if (!spId && typeof args.productQuery === 'string' && args.productQuery.trim()) {
        const q = args.productQuery.trim().toLowerCase();
        const matches = db
          .all<SupplierProductRow>('SELECT * FROM supplierProducts')
          .filter((sp) => sp.name.toLowerCase().includes(q) || sp.category.toLowerCase().includes(q));
        if (!matches.length) return { result: { error: `No supplier product matching "${args.productQuery}"` }, mutated: false };
        if (matches.length > 1) {
          return {
            result: { error: `Multiple supplier products match: ${matches.map((m) => m.name).join(', ')}. Specify which one.` },
            mutated: false,
          };
        }
        spId = matches[0].id;
      }
      if (!spId) return { result: { error: 'Specify supplierProductId or productQuery to start a pool.' }, mutated: false };
      const parsed = createPoolSchema.safeParse({
        supplierProductId: spId,
        qty: Math.round(Number(args.qty)),
        closesInHours: args.closesInHours !== undefined ? Number(args.closesInHours) : undefined,
      });
      if (!parsed.success) return { result: { error: firstZodIssue(parsed.error) }, mutated: false };
      const pool = createPool(deps, merchantId, parsed.data);
      return {
        mutated: true,
        result: {
          ok: true,
          poolId: pool.id,
          product: pool.product.name,
          qty: pool.myShare?.qty,
          discountPct: pool.currentTier.discountPct,
          projectedTotal: pool.myShare ? rupees(pool.myShare.total) : undefined,
        },
      };
    }

    case 'join_pool': {
      let poolId = typeof args.poolId === 'string' && args.poolId.trim() ? args.poolId.trim() : undefined;
      if (!poolId && typeof args.productQuery === 'string' && args.productQuery.trim()) {
        const q = args.productQuery.trim().toLowerCase();
        const open = listPoolsForMerchant(deps, merchantId).filter(
          (p) => p.status === 'open' && (p.product.name.toLowerCase().includes(q) || p.product.category.toLowerCase().includes(q)),
        );
        if (!open.length) return { result: { error: `No open pool matching "${args.productQuery}" nearby.` }, mutated: false };
        if (open.length > 1) {
          return {
            result: { error: `Multiple open pools match: ${open.map((p) => `${p.product.name} (${p.creator.name})`).join(', ')}` },
            mutated: false,
          };
        }
        poolId = open[0].id;
      }
      if (!poolId) return { result: { error: 'Specify poolId or productQuery to join a pool.' }, mutated: false };
      const parsed = joinPoolSchema.safeParse({ qty: Math.round(Number(args.qty)) });
      if (!parsed.success) return { result: { error: firstZodIssue(parsed.error) }, mutated: false };
      const pool = joinPool(deps, merchantId, poolId, parsed.data.qty);
      return {
        mutated: true,
        result: {
          ok: true,
          poolId: pool.id,
          product: pool.product.name,
          myQty: pool.myShare?.qty,
          totalPoolQty: pool.totalQty,
          discountPct: pool.currentTier.discountPct,
          projectedTotal: pool.myShare ? rupees(pool.myShare.total) : undefined,
          savedVsAlone: pool.myShare ? rupees(pool.myShare.savedVsAlone) : undefined,
        },
      };
    }

    case 'close_pool': {
      let poolId = typeof args.poolId === 'string' && args.poolId.trim() ? args.poolId.trim() : undefined;
      if (!poolId && typeof args.productQuery === 'string' && args.productQuery.trim()) {
        const q = args.productQuery.trim().toLowerCase();
        const mine = listPoolsForMerchant(deps, merchantId).filter(
          (p) => p.status === 'open' && p.isCreator && p.product.name.toLowerCase().includes(q),
        );
        if (!mine.length) return { result: { error: `No open pool created by you matching "${args.productQuery}".` }, mutated: false };
        poolId = mine[0].id;
      }
      if (!poolId) return { result: { error: 'Specify poolId or productQuery to close.' }, mutated: false };
      const pool = closePoolAsMerchant(deps, merchantId, poolId);
      return {
        mutated: true,
        result: {
          ok: true,
          poolId: pool.id,
          product: pool.product.name,
          status: pool.status,
          totalQty: pool.totalQty,
          discountPct: pool.currentTier.discountPct,
        },
      };
    }

    case 'get_shop_settings': {
      const m = merchantOf(db, merchantId);
      const recent = db.all<NotificationRow & { customerName: string | null }>(
        `SELECT n.*, c.name AS customerName FROM notifications n LEFT JOIN customers c ON c.id = n.customerId
         WHERE n.merchantId = ? ORDER BY n.createdAt DESC LIMIT 10`,
        merchantId,
      );
      return {
        mutated: false,
        result: {
          name: m.name,
          ownerName: m.ownerName,
          address: m.address,
          upiId: m.upiId,
          scoreThreshold: m.scoreThreshold,
          contactPhone: m.contactPhone,
          telegramLinked: !!m.telegramChatId,
          telegramLink: `https://t.me/${env.merchantBotUsername}?start=m_${m.telegramLinkToken}`,
          recentNotifications: recent.map((n) => ({
            kind: n.kind,
            audience: n.audience,
            customerName: n.customerName,
            status: n.status,
          })),
        },
      };
    }

    case 'update_shop_settings': {
      const patchRaw: Record<string, unknown> = {};
      if (typeof args.upiId === 'string' && args.upiId.trim()) patchRaw.upiId = args.upiId.trim();
      if (args.scoreThreshold !== undefined) patchRaw.scoreThreshold = Math.round(Number(args.scoreThreshold));
      if (typeof args.contactPhone === 'string' && args.contactPhone.trim()) patchRaw.contactPhone = args.contactPhone.trim();
      if (!Object.keys(patchRaw).length) return { result: { error: 'Provide at least one setting to update.' }, mutated: false };
      const parsed = merchantSettingsSchema.safeParse(patchRaw);
      if (!parsed.success) return { result: { error: firstZodIssue(parsed.error) }, mutated: false };
      const m = merchantOf(db, merchantId);
      const body = parsed.data;
      db.run(
        'UPDATE merchants SET upiId = ?, scoreThreshold = ?, contactPhone = ? WHERE id = ?',
        body.upiId ?? m.upiId,
        body.scoreThreshold ?? m.scoreThreshold,
        body.contactPhone ?? m.contactPhone,
        m.id,
      );
      const updated = merchantOf(db, merchantId);
      return {
        mutated: true,
        result: {
          ok: true,
          upiId: updated.upiId,
          scoreThreshold: updated.scoreThreshold,
          contactPhone: updated.contactPhone,
        },
      };
    }

    case 'run_notification_job': {
      const job = String(args.job ?? '') as NotificationJob;
      if (!(notificationJobs as readonly string[]).includes(job)) {
        return { result: { error: `Unknown job "${job}". Use one of: ${notificationJobs.join(', ')}` }, mutated: false };
      }
      let targetCustomerId: string | undefined;
      if (job === 'dues' && (args.customerId || args.customerQuery)) {
        const c = resolveCustomer(deps, merchantId, session, args, false);
        if ('error' in c) return { result: c, mutated: false };
        targetCustomerId = c.id;
      }
      const count =
        job === 'dues'
          ? await runDuesReminders(deps, merchantId, targetCustomerId)
          : job === 'lowstock'
          ? await runLowStockCheck(deps, merchantId)
          : job === 'weekly'
          ? await runSummary(deps, 'weekly', merchantId)
          : job === 'monthly'
          ? await runSummary(deps, 'monthly', merchantId)
          : closeDuePools(deps);
      return { mutated: true, result: { ok: true, job, count } };
    }

    default:
      return { result: { error: `Unknown tool ${name}` }, mutated: false };
  }
}
