import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import type { Deps } from '../deps';
import type { Analytics } from './analytics';

/** Money in exports is plain rupees (numbers in Excel, "Rs 1,234.50" in PDF): PDF base fonts have no ₹ glyph. */
const rs = (paise: number) => Math.round(paise) / 100;
const rsText = (paise: number) => `Rs ${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
const MODE: Record<string, string> = { cash: 'Cash', upi: 'UPI', udhaar: 'Udhaar' };
const BAND: Record<string, string> = { good: 'Good', watch: 'Watch', risky: 'Risky' };

function transactions(deps: Deps, merchantId: string, a: Analytics) {
  const args = [merchantId, a.range.from, a.range.to];
  const bills = deps.db.all<{ createdAt: number; invoiceNo: number | null; customer: string | null; total: number; paymentMode: string }>(
    `SELECT b.createdAt, b.invoiceNo, c.name customer, b.total, b.paymentMode FROM bills b LEFT JOIN customers c ON c.id = b.customerId
     WHERE b.merchantId = ? AND b.createdAt >= ? AND b.createdAt < ?`, ...args);
  const pays = deps.db.all<{ createdAt: number; receiptNo: number | null; customer: string; amount: number; mode: string; interestPaid: number }>(
    `SELECT p.createdAt, p.receiptNo, c.name customer, p.amount, p.mode, p.interestPaid FROM payments p JOIN customers c ON c.id = p.customerId
     WHERE p.merchantId = ? AND p.createdAt >= ? AND p.createdAt < ?`, ...args);
  return [
    ...bills.map((b) => ({ at: b.createdAt, type: 'Bill', no: b.invoiceNo ? `INV-${b.invoiceNo}` : '', customer: b.customer ?? 'Walk-in', amount: b.total, mode: MODE[b.paymentMode] ?? b.paymentMode, interest: 0 })),
    ...pays.map((p) => ({ at: p.createdAt, type: 'Payment received', no: p.receiptNo ? `RCPT-${p.receiptNo}` : '', customer: p.customer, amount: p.amount, mode: MODE[p.mode] ?? p.mode, interest: p.interestPaid })),
  ].sort((x, y) => y.at - x.at);
}

const istDateTime = (t: number) => new Date(t + 19_800_000).toISOString().slice(0, 16).replace('T', ' ');

function summaryRows(a: Analytics): [string, string | number][] {
  const k = a.kpis;
  return [
    ['Sales (Rs)', rs(k.sales)], ['Bills', k.bills], ['Average bill (Rs)', rs(k.avgBill)],
    ['Sales in the period before (Rs)', rs(k.prevSales)], ['Change vs period before (%)', k.salesChangePct ?? '—'],
    ['Udhaar given (Rs)', rs(k.udhaarGiven)], ['Udhaar collected (Rs)', rs(k.collected)], ['Of which interest (Rs)', rs(k.interestCollected)],
    ['Collected vs given (%)', k.collectionRatePct ?? '—'],
    ['Udhaar outstanding now (Rs)', rs(k.outstanding)], ['Interest due now (Rs)', rs(k.interestDue)], ['Total owed to you now (Rs)', rs(k.totalDue)],
    ['Customers', k.customers], ['Customers who bought', k.activeCustomers], ['New customers', k.newCustomers],
    ['Stock value at selling price (Rs)', rs(k.stockValue)], ['Items running low', k.lowStockCount], ['Saved through pools (Rs)', rs(k.poolSavings)],
  ];
}

export async function toXlsx(deps: Deps, merchantId: string, shop: string, a: Analytics): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'KhataSync';
  const sheet = (name: string, columns: { header: string; key: string; width?: number; money?: boolean }[], rows: Record<string, unknown>[]) => {
    const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = columns.map((c) => ({ header: c.header, key: c.key, width: c.width ?? 16, style: c.money ? { numFmt: '#,##0.00' } : {} }));
    ws.getRow(1).font = { bold: true };
    ws.addRows(rows);
    return ws;
  };

  const summary = wb.addWorksheet('Summary');
  summary.columns = [{ width: 36 }, { width: 18 }];
  summary.addRow([shop]).font = { bold: true, size: 14 };
  summary.addRow([`${a.range.label}: ${istDateTime(a.range.from).slice(0, 10)} to ${istDateTime(a.range.to - 1).slice(0, 10)}`]);
  summary.addRow([]);
  for (const r of summaryRows(a)) summary.addRow(r);

  sheet('Daily sales', [
    { header: 'Date', key: 'day', width: 12 }, { header: 'Cash (Rs)', key: 'cash', money: true }, { header: 'UPI (Rs)', key: 'upi', money: true },
    { header: 'Udhaar (Rs)', key: 'udhaar', money: true }, { header: 'Total (Rs)', key: 'total', money: true }, { header: 'Bills', key: 'bills', width: 8 },
    { header: 'Udhaar collected (Rs)', key: 'collected', money: true, width: 20 },
  ], a.daily.map((d) => ({ day: d.day, cash: rs(d.cash), upi: rs(d.upi), udhaar: rs(d.udhaar), total: rs(d.cash + d.upi + d.udhaar), bills: d.bills, collected: rs(d.collected) })));
  sheet('Top products', [{ header: 'Product', key: 'name', width: 28 }, { header: 'Quantity', key: 'qty', width: 10 }, { header: 'Sales (Rs)', key: 'amount', money: true }],
    a.topProducts.map((p) => ({ name: p.name, qty: p.qty, amount: rs(p.amount) })));
  sheet('Categories', [{ header: 'Category', key: 'category', width: 20 }, { header: 'Sales (Rs)', key: 'amount', money: true }],
    a.categories.map((c) => ({ category: c.category, amount: rs(c.amount) })));
  sheet('Customers', [
    { header: 'Name', key: 'name', width: 22 }, { header: 'Mobile', key: 'phone', width: 13 }, { header: 'Address', key: 'address', width: 24 },
    { header: 'Credit score', key: 'score', width: 12 }, { header: 'Band', key: 'band', width: 8 }, { header: 'Udhaar (Rs)', key: 'outstanding', money: true },
    { header: 'Interest due (Rs)', key: 'interestDue', money: true }, { header: 'Total owed (Rs)', key: 'totalDue', money: true },
    { header: 'Interest %/month', key: 'rate', width: 15 }, { header: 'Credit limit (Rs)', key: 'creditLimit', money: true },
  ], a.customers.map((c) => ({ ...c, band: BAND[c.band], outstanding: rs(c.outstanding), interestDue: rs(c.interestDue), totalDue: rs(c.totalDue), rate: c.interestRateBps / 100, creditLimit: rs(c.creditLimit), phone: c.phone ?? '', address: c.address ?? '' })));
  sheet('Udhaar ageing', [{ header: 'How late', key: 'bucket', width: 20 }, { header: 'Entries', key: 'entries', width: 9 }, { header: 'Amount (Rs)', key: 'amount', money: true }],
    a.ageing.map((b) => ({ ...b, amount: rs(b.amount) })));
  sheet('Transactions', [
    { header: 'Date and time (IST)', key: 'at', width: 18 }, { header: 'Type', key: 'type', width: 17 }, { header: 'Number', key: 'no', width: 12 },
    { header: 'Customer', key: 'customer', width: 22 }, { header: 'Mode', key: 'mode', width: 9 }, { header: 'Amount (Rs)', key: 'amount', money: true },
    { header: 'Interest part (Rs)', key: 'interest', money: true },
  ], transactions(deps, merchantId, a).map((t) => ({ ...t, at: istDateTime(t.at), amount: rs(t.amount), interest: rs(t.interest) })));
  sheet('Low stock', [{ header: 'Item', key: 'name', width: 26 }, { header: 'In stock', key: 'stockQty', width: 10 }, { header: 'Unit', key: 'unit', width: 9 }, { header: 'Reorder at', key: 'reorderLevel', width: 11 }],
    a.lowStock);

  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function toCsv(a: Analytics): string {
  const rows = [['Date', 'Cash (Rs)', 'UPI (Rs)', 'Udhaar (Rs)', 'Total (Rs)', 'Bills'].join(',')];
  for (const d of a.daily) rows.push([d.day, rs(d.cash), rs(d.upi), rs(d.udhaar), rs(d.cash + d.upi + d.udhaar), d.bills].join(','));
  return rows.join('\n') + '\n';
}

export function toPdf(shop: string, a: Analytics): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 44, info: { Title: `${shop} — ${a.range.label}`, Author: 'KhataSync' } });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const W = doc.page.width - 88;
    const ink = '#1c1a17'; const muted = '#5e5a52'; const rule = '#d6dbd3';

    const heading = (t: string) => { doc.moveDown(0.8).font('Helvetica-Bold').fontSize(13).fillColor(ink).text(t); doc.moveDown(0.3); };
    const table = (cols: { h: string; w: number; right?: boolean }[], rows: (string | number)[][]) => {
      const draw = (cells: (string | number)[], bold: boolean) => {
        if (doc.y > doc.page.height - 70) doc.addPage();
        const y = doc.y; let x = 44;
        doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9.5).fillColor(bold ? ink : '#2b2925');
        cells.forEach((c, i) => { doc.text(String(c), x + 2, y, { width: cols[i].w * W - 4, align: cols[i].right ? 'right' : 'left', lineBreak: false, ellipsis: true }); x += cols[i].w * W; });
        doc.moveTo(44, y + 14).lineTo(44 + W, y + 14).lineWidth(0.5).strokeColor(rule).stroke();
        doc.y = y + 18;
      };
      draw(cols.map((c) => c.h), true);
      rows.forEach((r) => draw(r, false));
    };

    doc.font('Helvetica-Bold').fontSize(20).fillColor(ink).text(shop);
    doc.font('Helvetica').fontSize(11).fillColor(muted)
      .text(`Business report · ${a.range.label} (${istDateTime(a.range.from).slice(0, 10)} to ${istDateTime(a.range.to - 1).slice(0, 10)}) · made ${istDateTime(a.range.generatedAt)} IST`);

    heading('Summary');
    const k = a.kpis;
    table([{ h: 'Measure', w: 0.62 }, { h: 'Value', w: 0.38, right: true }], [
      ['Sales', rsText(k.sales)], ['Bills', k.bills], ['Average bill', rsText(k.avgBill)],
      ['Change vs the period before', k.salesChangePct === null ? '—' : `${k.salesChangePct > 0 ? '+' : ''}${k.salesChangePct}%`],
      ['Udhaar given', rsText(k.udhaarGiven)], ['Udhaar collected', rsText(k.collected)],
      ['Total owed to you now (incl. interest)', rsText(k.totalDue)], ['Items running low', k.lowStockCount], ['Saved through pools', rsText(k.poolSavings)],
    ]);

    heading('Top products');
    table([{ h: 'Product', w: 0.55 }, { h: 'Quantity', w: 0.2, right: true }, { h: 'Sales', w: 0.25, right: true }],
      a.topProducts.map((p) => [p.name, p.qty, rsText(p.amount)]));

    heading('Udhaar ageing');
    table([{ h: 'How late', w: 0.5 }, { h: 'Entries', w: 0.2, right: true }, { h: 'Amount', w: 0.3, right: true }], a.ageing.map((b) => [b.bucket, b.entries, rsText(b.amount)]));

    heading('Who owes you the most');
    table([{ h: 'Customer', w: 0.34 }, { h: 'Mobile', w: 0.2 }, { h: 'Score', w: 0.12, right: true }, { h: 'Days late', w: 0.14, right: true }, { h: 'Owes', w: 0.2, right: true }],
      a.topDebtors.map((d) => [d.name, d.phone ?? '—', d.score, d.oldestLateDays || '—', rsText(d.totalDue)]));

    heading('Daily sales');
    table([{ h: 'Date', w: 0.2 }, { h: 'Cash', w: 0.18, right: true }, { h: 'UPI', w: 0.18, right: true }, { h: 'Udhaar', w: 0.18, right: true }, { h: 'Total', w: 0.18, right: true }, { h: 'Bills', w: 0.08, right: true }],
      a.daily.map((d) => [d.day, rsText(d.cash), rsText(d.upi), rsText(d.udhaar), rsText(d.cash + d.upi + d.udhaar), d.bills]));

    doc.end();
  });
}
