// Finances: money in, money owed, sales tax, and QuickBooks Online export.
import { html, useState } from 'htm/preact';
import { useDB, all, get, update, settings } from '../db.js';
import { PageHead, Tabs, Icon, Badge, Empty } from '../ui.js';
import { money, num, round2, roTotals, jobTotals, customerName, vehicleLabel, fmtDate, download } from '../util.js';
import { RANGES, inRange } from './reports.js';

const DONE = ['invoiced', 'paid'];
const invoiceDate = r => r.invoicedAt || r.createdAt;
const daysOld = d => Math.max(0, Math.floor((Date.now() - new Date(d)) / 86400000));
const digits = p => (p || '').replace(/[^\d+]/g, '');

// Every invoice, with its totals worked out once.
function invoices() {
  return all('ros').filter(r => DONE.includes(r.status) && !r.internal).map(r => ({ r, t: roTotals(r), c: get('customers', r.customerId), v: get('vehicles', r.vehicleId) }))
    .sort((a, b) => invoiceDate(b.r).localeCompare(invoiceDate(a.r)));
}
// Every payment taken on any repair order.
function payments() {
  return all('ros').filter(r => !r.internal).flatMap(r => (r.payments || []).map(p => ({ ...p, r, c: get('customers', r.customerId) })))
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
}
// The part of an invoice that sales tax applies to (same rules as the invoice itself).
function taxable(r, t, s) {
  if (r.taxExempt) return 0;
  return round2(Math.max(0, t.parts + t.supplies + (s.taxLabor ? t.labor : 0) - t.discount));
}

const Kpi = ({ label, value, sub, tone }) => html`<div class=${'kpi' + (tone ? ' kpi-' + tone : '')}><div class="kpi-label">${label}</div><div class="kpi-value">${value}</div>${sub && html`<div class="kpi-sub">${sub}</div>`}</div>`;

function reminderLink({ r, t, c }) {
  const phone = digits(c?.phone);
  if (!phone) return null;
  const s = settings();
  const body = `Hi ${c.firstName || ''}, this is ${s.shopName}. Invoice #${r.number} has a balance of ${money(t.balance)}. ${s.phone ? 'Questions? Call ' + s.phone + '. ' : ''}Thank you!`;
  return 'sms:' + phone + '?&body=' + encodeURIComponent(body);
}

function OwedRow({ it }) {
  const age = daysOld(invoiceDate(it.r));
  const sms = reminderLink(it);
  return html`<div class="list-item fin-row">
    <a class="list-main" href=${'#/orders/' + it.r.id}>
      <div class="list-title">${customerName(it.c)} <span class="muted">· #${it.r.number}</span></div>
      <div class="list-sub">${vehicleLabel(it.v)} · invoiced ${fmtDate(invoiceDate(it.r))}</div>
    </a>
    <div class="fin-amt"><strong>${money(it.t.balance)}</strong><${Badge} color=${age > 30 ? 'red' : age > 14 ? 'amber' : 'slate'}>${age} day${age === 1 ? '' : 's'}<//></div>
    ${sms && html`<a class="btn btn-sm" href=${sms}><${Icon} name="message" size=${14} /> Remind</a>`}
  </div>`;
}

function Overview({ range }) {
  const s = settings();
  const inv = invoices();
  const mine = inv.filter(x => inRange(invoiceDate(x.r), range));
  const sum = (list, k) => round2(list.reduce((a, x) => a + x.t[k], 0));
  const pays = payments().filter(p => inRange(p.date, range));
  const collected = round2(pays.reduce((a, p) => a + num(p.amount), 0));
  const owed = inv.filter(x => x.t.balance > 0.005).sort((a, b) => invoiceDate(a.r).localeCompare(invoiceDate(b.r)));
  const owedTotal = round2(owed.reduce((a, x) => a + x.t.balance, 0));
  const late = owed.filter(x => daysOld(invoiceDate(x.r)) > 30);
  // Last 6 months: sales vs. collected.
  const months = [...Array(6)].map((_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - (5 - i)); return { y: d.getFullYear(), m: d.getMonth(), label: d.toLocaleDateString('en-US', { month: 'short' }) }; });
  const inMonth = (d, mo) => { const x = new Date(d); return x.getFullYear() === mo.y && x.getMonth() === mo.m; };
  for (const mo of months) {
    mo.sales = round2(inv.filter(x => inMonth(invoiceDate(x.r), mo)).reduce((a, x) => a + x.t.total, 0));
    mo.paid = round2(payments().filter(p => inMonth(p.date, mo)).reduce((a, p) => a + num(p.amount), 0));
  }
  const top = Math.max(1, ...months.map(m => Math.max(m.sales, m.paid)));
  return html`
    <div class="kpis">
      <${Kpi} label="Sales" value=${money(sum(mine, 'total'))} sub=${mine.length + ' invoice' + (mine.length === 1 ? '' : 's')} />
      <${Kpi} label="Money collected" value=${money(collected)} sub=${pays.length + ' payment' + (pays.length === 1 ? '' : 's')} tone="good" />
      <${Kpi} label="Owed to you" value=${money(owedTotal)} sub=${owed.length + ' unpaid' + (late.length ? ' · ' + late.length + ' over 30 days' : '')} tone=${owedTotal > 0 ? 'warn' : ''} />
      <${Kpi} label="Gross profit" value=${money(sum(mine, 'grossProfit'))} sub=${'Parts margin ' + (sum(mine, 'parts') ? Math.round((sum(mine, 'parts') - sum(mine, 'partsCost')) / sum(mine, 'parts') * 100) : 0) + '%'} />
      <${Kpi} label="Sales tax collected" value=${money(sum(mine, 'tax'))} sub=${num(s.taxRate) + '% rate'} />
      <${Kpi} label="Avg invoice" value=${money(mine.length ? sum(mine, 'total') / mine.length : 0)} />
    </div>
    <div class="grid grid-2">
      <div class="card">
        <div class="card-head"><h2>Owed to you</h2><a class="btn btn-sm btn-ghost" href="#/finances/invoices">All invoices</a></div>
        ${owed.length ? html`<div class="list fin-list">${owed.slice(0, 6).map(it => html`<${OwedRow} it=${it} />`)}</div>
          ${owed.length > 6 && html`<a class="small" href="#/finances/invoices">+ ${owed.length - 6} more</a>`}`
          : html`<p class="muted" style="margin:0">Nothing owed – every invoice is paid. 🎉</p>`}
      </div>
      <div class="card">
        <h2 style="margin-bottom:10px">Last 6 months</h2>
        <div class="fin-bars">${months.map(mo => html`<div class="fin-bar-col" title=${mo.label + ': sales ' + money(mo.sales) + ', collected ' + money(mo.paid)}>
          <div class="fin-bar-pair"><span class="fin-bar fin-bar-sales" style=${'height:' + Math.round(mo.sales / top * 100) + '%'}></span><span class="fin-bar fin-bar-paid" style=${'height:' + Math.round(mo.paid / top * 100) + '%'}></span></div>
          <div class="fin-bar-label">${mo.label}</div></div>`)}</div>
        <div class="fin-legend small"><span><i class="fin-dot fin-bar-sales"></i> Sales</span><span><i class="fin-dot fin-bar-paid"></i> Collected</span></div>
      </div>
    </div>`;
}

function InvoicesTab({ range }) {
  const [show, setShow] = useState('unpaid');
  const all_ = invoices();
  const list = all_.filter(x => show === 'unpaid' ? x.t.balance > 0.005 : inRange(invoiceDate(x.r), range) && (show === 'all' || x.t.balance <= 0.005));
  const total = round2(list.reduce((a, x) => a + (show === 'unpaid' ? x.t.balance : x.t.total), 0));
  return html`
    <div class="row between" style="margin-bottom:10px">
      <${Tabs} value=${show} onChange=${setShow} tabs=${[{ id: 'unpaid', label: 'Unpaid', count: all_.filter(x => x.t.balance > 0.005).length }, { id: 'paid', label: 'Paid' }, { id: 'all', label: 'All' }]} />
      <strong>${show === 'unpaid' ? 'Owed: ' : 'Total: '}${money(total)}</strong>
    </div>
    ${show !== 'unpaid' && html`<p class="small muted" style="margin:-4px 0 8px">Showing ${RANGES.find(x => x.id === range).label.toLowerCase()}.</p>`}
    ${list.length ? html`<div class="list fin-list">${list.map(it => it.t.balance > 0.005 ? html`<${OwedRow} it=${it} />` : html`
      <a class="list-item fin-row" href=${'#/orders/' + it.r.id}>
        <div class="list-main"><div class="list-title">${customerName(it.c)} <span class="muted">· #${it.r.number}</span></div>
          <div class="list-sub">${vehicleLabel(it.v)} · ${fmtDate(invoiceDate(it.r))}</div></div>
        <div class="fin-amt"><strong>${money(it.t.total)}</strong><${Badge} color="green">Paid<//></div>
      </a>`)}</div>`
      : html`<${Empty}>${show === 'unpaid' ? 'Nothing owed. Every invoice is paid.' : 'No invoices in this period.'}<//>`}`;
}

function PaymentsTab({ range }) {
  const list = payments().filter(p => inRange(p.date, range));
  const byMethod = {};
  for (const p of list) byMethod[p.method || 'Other'] = round2((byMethod[p.method || 'Other'] || 0) + num(p.amount));
  const days = {};
  for (const p of list) (days[(p.date || '').slice(0, 10)] ||= []).push(p);
  const total = round2(list.reduce((a, p) => a + num(p.amount), 0));
  return html`
    <div class="kpis">
      <${Kpi} label="Collected" value=${money(total)} sub=${list.length + ' payment' + (list.length === 1 ? '' : 's')} tone="good" />
      ${Object.entries(byMethod).sort((a, b) => b[1] - a[1]).map(([m, v]) => html`<${Kpi} label=${m} value=${money(v)} />`)}
    </div>
    ${list.length ? Object.entries(days).map(([d, ps]) => html`<div class="card fin-day">
      <div class="card-head"><h2>${fmtDate(d + 'T12:00')}</h2><strong>${money(ps.reduce((a, p) => a + num(p.amount), 0))}</strong></div>
      <div class="list fin-list">${ps.map(p => html`<a class="list-item fin-row" href=${'#/orders/' + p.r.id}>
        <div class="list-main"><div class="list-title">${customerName(p.c)} <span class="muted">· #${p.r.number}</span></div>
          <div class="list-sub">${p.method || 'Payment'}${p.note ? ' · ' + p.note : ''} · ${new Date(p.date).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</div></div>
        <div class="fin-amt"><strong>${money(p.amount)}</strong></div></a>`)}</div></div>`)
      : html`<${Empty}>No payments in this period.<//>`}`;
}

function TaxTab() {
  const s = settings();
  const inv = invoices();
  const months = [...Array(12)].map((_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i); return { y: d.getFullYear(), m: d.getMonth(), label: d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) }; });
  for (const mo of months) {
    const these = inv.filter(x => { const d = new Date(invoiceDate(x.r)); return d.getFullYear() === mo.y && d.getMonth() === mo.m; });
    mo.count = these.length;
    mo.sales = round2(these.reduce((a, x) => a + x.t.total - x.t.tax, 0));
    mo.taxable = round2(these.reduce((a, x) => a + taxable(x.r, x.t, s), 0));
    mo.exempt = round2(mo.sales - mo.taxable);
    mo.tax = round2(these.reduce((a, x) => a + x.t.tax, 0));
  }
  const csv = () => download('sales-tax-' + new Date().toISOString().slice(0, 10) + '.csv', toCsv([['Month', 'Invoices', 'Sales (before tax)', 'Taxable sales', 'Non-taxable sales', 'Tax collected'], ...months.map(m => [m.label, m.count, m.sales, m.taxable, m.exempt, m.tax])]), 'text/csv');
  return html`<div class="card">
    <div class="card-head"><div><h2>Sales tax by month</h2><div class="small muted">${num(s.taxRate)}% · ${s.taxLabor ? 'labor is taxed' : 'labor is not taxed'} (change in Settings → Pricing)</div></div>
      <button class="btn btn-sm" onClick=${csv}><${Icon} name="download" size=${14} /> Download CSV</button></div>
    <div class="table-wrap"><table><thead><tr><th>Month</th><th class="right">Invoices</th><th class="right">Sales</th><th class="right">Taxable</th><th class="right">Non-taxable</th><th class="right">Tax collected</th></tr></thead>
      <tbody>${months.map(m => html`<tr><td>${m.label}</td><td class="right">${m.count}</td><td class="right">${money(m.sales)}</td><td class="right">${money(m.taxable)}</td><td class="right">${money(m.exempt)}</td><td class="right"><strong>${money(m.tax)}</strong></td></tr>`)}</tbody></table></div>
    <p class="small muted" style="margin-bottom:0">Based on invoice dates. Sales are before tax; taxable sales follow the same rules as your invoices (parts, shop supplies${s.taxLabor ? ', labor' : ''}, minus discounts).</p>
  </div>`;
}

// ---- QuickBooks Online export ----
const csvCell = v => { const s = v == null ? '' : String(v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
export const toCsv = rows => '﻿' + rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
const usDate = d => { const x = new Date(d); return (x.getMonth() + 1) + '/' + x.getDate() + '/' + x.getFullYear(); };
const qbName = c => customerName(c).trim();

// One invoice becomes several lines in QuickBooks' invoice import: labor, each part, shop supplies, fees, discount.
export function invoiceLines(r, s = settings()) {
  const c = get('customers', r.customerId), v = get('vehicles', r.vehicleId);
  const t = roTotals(r, s);
  const yes = taxed => r.taxExempt ? 'N' : taxed ? 'Y' : 'N';
  const d = usDate(invoiceDate(r));
  const head = [r.number, qbName(c), d, d, 'Due on receipt', [vehicleLabel(v), v?.vin && 'VIN ' + v.vin, r.mileageIn && 'Miles ' + r.mileageIn].filter(Boolean).join(' · ')];
  const rows = [];
  const line = (item, desc, qty, rate, amount, taxed) => rows.push([...head, item, desc, qty, round2(rate), round2(amount), yes(taxed), d]);
  for (const j of (r.jobs || []).filter(j => j.approval !== 'declined')) {
    const jt = jobTotals(j);
    if (jt.labor) line('Labor', j.name + ' – labor', num(j.hours), num(j.rate), jt.labor, s.taxLabor);
    for (const p of j.parts || []) {
      const qty = num(p.qty) || 1;
      if (num(p.price)) line('Parts', [j.name + ':', p.brand, p.name, p.partNumber && '#' + p.partNumber].filter(Boolean).join(' '), qty, num(p.price), num(p.price) * qty, true);
    }
  }
  if (t.supplies) line('Shop Supplies', 'Shop supplies', 1, t.supplies, t.supplies, true);
  for (const f of r.fees || []) if (num(f.amount)) line('Fees', f.name, 1, num(f.amount), num(f.amount), false);
  if (t.discount) line('Discount', 'Discount', 1, -t.discount, -t.discount, true);
  return rows;
}
const INVOICE_HEAD = ['InvoiceNo', 'Customer', 'InvoiceDate', 'DueDate', 'Terms', 'Memo', 'Item(Product/Service)', 'ItemDescription', 'ItemQuantity', 'ItemRate', 'ItemAmount', 'Taxable', 'ServiceDate'];

function QuickBooksTab() {
  const s = settings();
  const thisMonth = new Date(); thisMonth.setDate(1);
  const [from, setFrom] = useState(thisMonth.toISOString().slice(0, 10));
  const [to, setTo] = useState(new Date().toISOString().slice(0, 10));
  const [onlyNew, setOnlyNew] = useState(true);
  const [done, setDone] = useState('');
  const within = d => { const x = (d || '').slice(0, 10); return x >= from && x <= to; };
  const picked = invoices().filter(x => within(invoiceDate(x.r)) && (!onlyNew || !x.r.qbExportedAt));
  const pays = payments().filter(p => within(p.date));
  const stamp = from + '_to_' + to;
  const lastExport = all('ros').map(r => r.qbExportedAt).filter(Boolean).sort().pop();

  const exportCustomers = () => {
    const ids = [...new Set(picked.map(x => x.r.customerId))];
    const rows = ids.map(id => get('customers', id)).filter(Boolean).map(c => [qbName(c), c.company || '', c.firstName || '', c.lastName || '', c.email || '', c.phone || '', c.address || '', c.notes || '']);
    download('quickbooks-customers-' + stamp + '.csv', toCsv([['Name', 'Company', 'First Name', 'Last Name', 'Email', 'Phone', 'Billing Address', 'Notes'], ...rows]), 'text/csv');
    setDone('Customers file downloaded (' + rows.length + ').');
  };
  const exportInvoices = () => {
    const rows = picked.flatMap(x => invoiceLines(x.r, s));
    download('quickbooks-invoices-' + stamp + '.csv', toCsv([INVOICE_HEAD, ...rows]), 'text/csv');
    if (picked.length && confirm('Mark these ' + picked.length + ' invoices as sent to QuickBooks, so next time "only new" skips them?')) {
      const now = new Date().toISOString();
      for (const x of picked) update('ros', x.r.id, { qbExportedAt: now });
    }
    setDone('Invoices file downloaded (' + picked.length + ' invoices, ' + rows.length + ' lines).');
  };
  const exportPayments = () => {
    const rows = pays.map(p => [usDate(p.date), p.r.number, qbName(p.c), p.method || '', round2(num(p.amount)), p.note || '']);
    download('quickbooks-payments-' + stamp + '.csv', toCsv([['Date', 'InvoiceNo', 'Customer', 'Method', 'Amount', 'Note'], ...rows]), 'text/csv');
    setDone('Payments list downloaded (' + rows.length + ').');
  };

  return html`
    <div class="card">
      <div class="card-head"><div><h2>Send to QuickBooks Online</h2><div class="small muted">${lastExport ? 'Last export ' + fmtDate(lastExport) : 'No exports yet'}</div></div><${Badge} color="slate">File export<//></div>
      <div class="qb-range">
        <label><span>From</span><input type="date" value=${from} onInput=${e => setFrom(e.target.value)} /></label>
        <label><span>To</span><input type="date" value=${to} onInput=${e => setTo(e.target.value)} /></label>
        <label class="row small" style="gap:6px;align-self:end;min-height:44px"><input type="checkbox" checked=${onlyNew} onChange=${e => setOnlyNew(e.target.checked)} /> Only invoices not sent yet</label>
      </div>
      <div class="qb-steps">
        <div class="qb-step"><span class="qb-n">1</span><div><strong>Customers</strong><div class="small muted">Do this first so invoices find their customer. QuickBooks skips names it already has.</div></div>
          <button class="btn" onClick=${exportCustomers} disabled=${!picked.length}><${Icon} name="download" size=${16} /> Customers</button></div>
        <div class="qb-step"><span class="qb-n">2</span><div><strong>Invoices</strong><div class="small muted">${picked.length} invoice${picked.length === 1 ? '' : 's'} · ${money(picked.reduce((a, x) => a + x.t.total, 0))}</div></div>
          <button class="btn btn-primary" onClick=${exportInvoices} disabled=${!picked.length}><${Icon} name="download" size=${16} /> Invoices</button></div>
        <div class="qb-step"><span class="qb-n">3</span><div><strong>Payments list</strong><div class="small muted">${pays.length} payment${pays.length === 1 ? '' : 's'} · ${money(pays.reduce((a, p) => a + num(p.amount), 0))}. QuickBooks can't import payments from a file – use this to mark invoices paid.</div></div>
          <button class="btn" onClick=${exportPayments} disabled=${!pays.length}><${Icon} name="download" size=${16} /> Payments</button></div>
      </div>
      ${done && html`<div class="alert" style="margin-top:10px">${done}</div>`}
    </div>
    <div class="card">
      <h2>How to import in QuickBooks Online</h2>
      <ol class="qb-howto">
        <li><strong>One time only:</strong> in QuickBooks, add these Products and Services (type <em>Service</em> or <em>Non-inventory</em>): <strong>Labor</strong>, <strong>Parts</strong>, <strong>Shop Supplies</strong>, <strong>Fees</strong>, <strong>Discount</strong>. Point each at the income account your bookkeeper uses.</li>
        <li>Click the <strong>⚙ gear</strong> → <strong>Import data</strong> → <strong>Customers</strong>, choose the customers file, and match the columns (Name → Display name).</li>
        <li><strong>⚙ gear</strong> → <strong>Import data</strong> → <strong>Invoices</strong>, choose the invoices file. Leave "Enter Sales Tax" off if QuickBooks calculates tax for you; the Taxable column marks which lines are taxed.</li>
        <li>Check the first few invoice totals against BayBoard. If tax rounds differently, set the QuickBooks sales tax rate to ${num(s.taxRate)}%.</li>
        <li>For paid invoices, use <strong>+ New → Receive payment</strong> with the payments list (or turn on live sync below).</li>
      </ol>
    </div>
    <div class="card qb-live">
      <div class="card-head"><h2>Live sync</h2><${Badge} color="amber">Not set up<//></div>
      <p style="margin-top:0">Live sync sends each invoice and payment to QuickBooks automatically, with no files. It needs:</p>
      <ol class="qb-howto">
        <li>A free <strong>Intuit Developer</strong> account and app (developer.intuit.com) – the shop owner creates it and shares the app's two keys.</li>
        <li>A small secure connector on your Supabase server, which keeps the keys out of the website (we set this up).</li>
        <li>A one-time "Connect to QuickBooks" sign-in by whoever owns the QuickBooks company.</li>
      </ol>
      <p class="small muted" style="margin-bottom:0">Until then, the file export above does the same job a few clicks at a time.</p>
    </div>`;
}

export function Finances({ tab = 'overview' }) {
  useDB();
  const [range, setRange] = useState('month');
  const titles = { overview: 'Finances', invoices: 'Invoices', payments: 'Payments', tax: 'Sales tax', quickbooks: 'QuickBooks' };
  const ranged = ['overview', 'invoices', 'payments'].includes(tab);
  return html`
    <${PageHead} title=${titles[tab] || 'Finances'} sub=${tab === 'overview' ? 'Sales, money collected and what customers owe' : ''} />
    ${ranged && html`<div class="range-tabs"><${Tabs} value=${range} onChange=${setRange} tabs=${RANGES} /></div>`}
    ${tab === 'overview' && html`<${Overview} range=${range} />`}
    ${tab === 'invoices' && html`<${InvoicesTab} range=${range} />`}
    ${tab === 'payments' && html`<${PaymentsTab} range=${range} />`}
    ${tab === 'tax' && html`<${TaxTab} />`}
    ${tab === 'quickbooks' && html`<${QuickBooksTab} />`}
    ${!titles[tab] && html`<${Empty}>Page not found. <a href="#/finances">Back to Finances</a><//>`}`;
}
