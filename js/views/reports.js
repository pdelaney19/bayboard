import { html, useState } from 'htm/preact';
import { useDB, all, settings } from '../db.js';
import { PageHead, Tabs } from '../ui.js';
import { money, roTotals, clockedHours, num, round2 } from '../util.js';

export const RANGES = [
  { id: 'month', label: 'This month' }, { id: 'last', label: 'Last month' }, { id: 'ytd', label: 'Year to date' }, { id: 'all', label: 'All time' },
];

export function inRange(d, range) {
  const now = new Date(), x = new Date(d);
  if (range === 'all') return true;
  if (range === 'ytd') return x.getFullYear() === now.getFullYear();
  const m = range === 'month' ? now.getMonth() : (now.getMonth() + 11) % 12;
  const y = range === 'last' && now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
  return x.getMonth() === m && x.getFullYear() === y;
}

export function Reports() {
  useDB();
  const [range, setRange] = useState('month');
  const s = settings();
  const ros = all('ros').filter(r => !r.internal && ['invoiced', 'paid'].includes(r.status) && inRange(r.invoicedAt || r.createdAt, range));
  const t = ros.map(roTotals);
  const sum = k => round2(t.reduce((a, x) => a + x[k], 0));
  const sales = sum('total'), labor = sum('labor'), parts = sum('parts'), partsCost = sum('partsCost'), hours = sum('hours');

  // Tech productivity: billed hours vs clocked hours on approved jobs.
  const techs = s.staff.filter(p => p.role === 'tech').map(p => {
    let billed = 0, clocked = 0, jobs = 0;
    for (const r of ros) for (const j of r.jobs || []) if (j.approval === 'approved' && (j.techId || r.techId) === p.id) { billed += num(j.hours); clocked += clockedHours(j); jobs++; }
    return { ...p, billed: round2(billed), clocked: round2(clocked), jobs };
  });

  const leads = all('leads').filter(l => inRange(l.createdAt, range));
  const bySource = {};
  for (const l of leads) { bySource[l.source] ||= { total: 0, won: 0 }; bySource[l.source].total++; if (l.status === 'won') bySource[l.source].won++; }

  const allRos = all('ros').filter(r => !r.internal && inRange(r.createdAt, range));
  const recJobs = allRos.flatMap(r => r.jobs || []).filter(j => j.approval !== 'pending');
  const approvedPct = recJobs.length ? Math.round(recJobs.filter(j => j.approval === 'approved').length / recJobs.length * 100) : 0;

  return html`
    <${PageHead} title="Shop reports" sub="Car count, productivity and leads" />
    <${Tabs} value=${range} onChange=${setRange} tabs=${RANGES} />
    <div class="kpis">
      <div class="kpi"><div class="kpi-label">Sales</div><div class="kpi-value">${money(sales)}</div></div>
      <div class="kpi"><div class="kpi-label">Car count</div><div class="kpi-value">${ros.length}</div></div>
      <div class="kpi"><div class="kpi-label">Avg repair order</div><div class="kpi-value">${money(ros.length ? sales / ros.length : 0)}</div></div>
      <div class="kpi"><div class="kpi-label">Gross profit</div><div class="kpi-value">${money(labor + parts - partsCost)}</div></div>
      <div class="kpi"><div class="kpi-label">Parts margin</div><div class="kpi-value">${parts ? Math.round((parts - partsCost) / parts * 100) : 0}%</div></div>
      <div class="kpi"><div class="kpi-label">Effective labor rate</div><div class="kpi-value">${money(hours ? labor / hours : 0)}</div></div>
      <div class="kpi"><div class="kpi-label">Jobs approved</div><div class="kpi-value">${approvedPct}%</div></div>
      <div class="kpi"><div class="kpi-label">Hours billed</div><div class="kpi-value">${hours}</div></div>
    </div>
    <div class="grid grid-2">
      <div class="card"><h2 style="margin-bottom:8px">Sales breakdown</h2>
        <table class="totals"><tbody>
          <tr><td>Labor</td><td class="right">${money(labor)}</td></tr>
          <tr><td>Parts (sold)</td><td class="right">${money(parts)}</td></tr>
          <tr><td>Parts (cost)</td><td class="right">${money(partsCost)}</td></tr>
          <tr><td>Shop supplies & fees</td><td class="right">${money(sum('supplies') + sum('fees'))}</td></tr>
          <tr><td>Discounts</td><td class="right">−${money(sum('discount'))}</td></tr>
          <tr><td>Sales tax collected</td><td class="right">${money(sum('tax'))}</td></tr>
          <tr class="grand"><td>Total</td><td class="right">${money(sales)}</td></tr>
          <tr><td>Unpaid balances</td><td class="right">${money(sum('balance'))}</td></tr>
        </tbody></table>
      </div>
      <div class="card"><h2 style="margin-bottom:8px">Technician productivity</h2>
        <table><thead><tr><th>Tech</th><th class="right">Jobs</th><th class="right">Billed hrs</th><th class="right">Clocked hrs</th><th class="right">Efficiency</th></tr></thead>
          <tbody>${techs.map(p => html`<tr><td>${p.name}</td><td class="right">${p.jobs}</td><td class="right">${p.billed}</td><td class="right">${p.clocked}</td>
            <td class="right">${p.clocked ? Math.round(p.billed / p.clocked * 100) + '%' : '—'}</td></tr>`)}</tbody></table>
        <p class="small muted">Efficiency = billed hours ÷ hours clocked on the job. Over 100% means beating book time.</p>
      </div>
      <div class="card"><h2 style="margin-bottom:8px">Leads by source</h2>
        ${Object.keys(bySource).length ? html`<table><thead><tr><th>Source</th><th class="right">Leads</th><th class="right">Won</th><th class="right">Close rate</th></tr></thead>
          <tbody>${Object.entries(bySource).sort((a, b) => b[1].total - a[1].total).map(([k, v]) => html`<tr><td>${k}</td><td class="right">${v.total}</td><td class="right">${v.won}</td><td class="right">${Math.round(v.won / v.total * 100)}%</td></tr>`)}</tbody></table>`
          : html`<p class="muted">No leads in this period.</p>`}
      </div>
    </div>`;
}
