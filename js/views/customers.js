import { html, useState } from 'htm/preact';
import { useDB, all, get, remove, find } from '../db.js';
import { Icon, PageHead, SearchBox, Empty, Badge } from '../ui.js';
import { CustomerForm, VehicleForm, WarrantyForm } from '../forms.js';
import { customerName, vehicleLabel, money, fmtDate, roTotals, statusInfo, warrantyStatus, go, phoneLink } from '../util.js';
import { createOrder } from './orders.js';
import { WarrantyRow } from './warranties.js';
import { FluidEditor, specFor, filled } from './fluids.js';

export function CustomersList() {
  useDB();
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const vehicles = all('vehicles');
  const ql = q.toLowerCase();
  const rows = all('customers')
    .filter(c => {
      if (!ql) return true;
      const vs = vehicles.filter(v => v.customerId === c.id).map(v => [vehicleLabel(v), v.plate, v.vin].join(' ')).join(' ');
      return [customerName(c), c.company, c.phone, c.email, vs].join(' ').toLowerCase().includes(ql);
    })
    .sort((a, b) => customerName(a).localeCompare(customerName(b)));
  return html`
    <${PageHead} title="Customers" sub=${all('customers').length + ' customers'}>
      <button class="btn btn-primary" onClick=${() => setAdding(true)}><${Icon} name="plus" /> New customer</button>
    <//>
    <div class="row" style="margin-bottom:12px"><${SearchBox} value=${q} onInput=${setQ} placeholder="Name, phone, plate, VIN, vehicle…" /></div>
    ${rows.length ? html`<div class="list">${rows.map(c => {
      const vs = vehicles.filter(v => v.customerId === c.id);
      return html`<a class="list-item" href=${'#/customers/' + c.id}>
        <div class="list-main"><div class="list-title">${customerName(c)} ${c.company && c.firstName ? html`<span class="muted small">· ${c.company}</span>` : ''}</div>
          <div class="list-sub">${c.phone}${c.phone && vs.length ? ' · ' : ''}${vs.map(vehicleLabel).join(', ')}</div></div>
      </a>`;
    })}</div>` : html`<${Empty}>No customers found.<//>`}
    ${adding && html`<${CustomerForm} onClose=${() => setAdding(false)} onSaved=${c => go('/customers/' + c.id)} />`}`;
}

export function CustomerDetail({ id }) {
  useDB();
  const c = get('customers', id);
  const [modal, setModal] = useState(null);
  if (!c) return html`<${Empty}>Customer not found. <a href="#/customers">Back to customers</a><//>`;
  const vehicles = find('vehicles', v => v.customerId === id);
  const ros = find('ros', r => r.customerId === id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const warranties = find('warranties', w => w.customerId === id);
  const inspections = find('inspections', i => i.customerId === id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const lifetime = ros.filter(r => ['invoiced', 'paid'].includes(r.status)).reduce((s, r) => s + roTotals(r).total, 0);

  const del = () => {
    if (ros.length) return alert('This customer has repair orders and cannot be deleted.');
    if (!confirm('Delete ' + customerName(c) + '?')) return;
    vehicles.forEach(v => remove('vehicles', v.id));
    remove('customers', id);
    go('/customers');
  };

  return html`
    <${PageHead} title=${customerName(c)} sub=${c.company && c.firstName ? c.company : 'Customer since ' + fmtDate(c.createdAt)} back="#/customers">
      ${c.phone && html`<a class="btn" href=${phoneLink(c.phone)}><${Icon} name="phone" /> Call</a>`}
      <button class="btn" onClick=${() => setModal({ type: 'customer' })}>Edit</button>
    <//>
    <div class="layout-2">
      <div>
        <div class="card">
          <div class="card-head"><h2>Vehicles</h2><button class="btn btn-sm" onClick=${() => setModal({ type: 'vehicle' })}><${Icon} name="plus" size=${16} /> Add vehicle</button></div>
          ${vehicles.length ? html`<div class="list" style="box-shadow:none;border:1px solid var(--line)">${vehicles.map(v => {
            const active = warranties.filter(w => w.vehicleId === v.id && ['active', 'expiring'].includes(warrantyStatus(w).status));
            return html`<div class="list-item">
              <${Icon} name="car" />
              <div class="list-main"><div class="list-title">${vehicleLabel(v)}</div>
                <div class="list-sub">${[v.engine, v.plate && 'Plate ' + v.plate, v.mileage && Number(v.mileage).toLocaleString() + ' mi', v.vin].filter(Boolean).join(' · ')}</div>
                ${active.length > 0 && html`<div style="margin-top:4px"><${Badge} color="green">${active.length} active warrant${active.length > 1 ? 'ies' : 'y'}<//></div>`}
              </div>
              <button class="btn btn-sm" onClick=${() => setModal({ type: 'fluids', vehicle: v })}><${Icon} name="drop" size=${14} /> Fluids${filled(specFor(v)).length ? '' : ' +'}</button>
              <button class="btn btn-sm" onClick=${() => setModal({ type: 'vehicle', vehicle: v })}>Edit</button>
              <button class="btn btn-sm btn-primary" onClick=${() => { const ro = createOrder(c.id, v.id); go('/orders/' + ro.id); }}>New RO</button>
            </div>`;
          })}</div>` : html`<${Empty}>No vehicles yet.<//>`}
        </div>

        <div class="card">
          <div class="card-head"><h2>Repair history</h2></div>
          ${ros.length ? html`<div class="table-wrap"><table>
            <thead><tr><th>RO #</th><th>Date</th><th>Vehicle</th><th>Status</th><th class="right">Total</th></tr></thead>
            <tbody>${ros.map(r => html`<tr style="cursor:pointer" onClick=${() => go('/orders/' + r.id)}>
              <td><a href=${'#/orders/' + r.id}>${r.number}</a></td><td class="nowrap">${fmtDate(r.createdAt)}</td>
              <td>${vehicleLabel(get('vehicles', r.vehicleId))}<div class="small muted">${(r.jobs || []).filter(j => j.approval !== 'declined').map(j => j.name).join(', ')}</div></td>
              <td><${Badge} color=${statusInfo(r.status).color}>${statusInfo(r.status).label}<//></td>
              <td class="right">${money(roTotals(r).total)}</td></tr>`)}</tbody></table></div>` : html`<p class="muted">No repair orders yet.</p>`}
        </div>

        <div class="card">
          <div class="card-head"><h2>Warranties</h2><button class="btn btn-sm" onClick=${() => setModal({ type: 'warranty' })}><${Icon} name="plus" size=${16} /> Add warranty</button></div>
          ${warranties.length ? html`<div class="list" style="box-shadow:none;border:1px solid var(--line)">${warranties.map(w => html`<${WarrantyRow} w=${w} onEdit=${() => setModal({ type: 'warranty', warranty: w })} />`)}</div>`
            : html`<p class="muted">No warranties on file. Shop warranties are saved here automatically when a repair order is paid.</p>`}
        </div>

        ${inspections.length > 0 && html`<div class="card">
          <div class="card-head"><h2>Inspections & reports</h2></div>
          <div class="list" style="box-shadow:none;border:1px solid var(--line)">${inspections.map(i => html`
            <a class="list-item" href=${'#/inspections/' + i.id}><div class="list-main"><div class="list-title">${i.title}</div><div class="list-sub">${fmtDate(i.createdAt)} · ${vehicleLabel(get('vehicles', i.vehicleId))}</div></div></a>`)}</div>
        </div>`}
      </div>

      <div class="card">
        <h2 style="margin-bottom:10px">Contact</h2>
        <div class="stack small">
          <div><div class="muted">Phone</div>${c.phone ? html`<a href=${phoneLink(c.phone)}>${c.phone}</a>` : '—'} ${c.textOptIn ? html`<${Badge} color="green">OK to text<//>` : ''}</div>
          <div><div class="muted">Email</div>${c.email ? html`<a href=${'mailto:' + c.email}>${c.email}</a>` : '—'}</div>
          <div><div class="muted">Address</div>${c.address || '—'}</div>
          <div><div class="muted">Source</div>${c.source || '—'}</div>
          <div><div class="muted">Lifetime sales</div><strong>${money(lifetime)}</strong> over ${ros.length} visit${ros.length === 1 ? '' : 's'}</div>
          ${c.notes && html`<div><div class="muted">Notes</div>${c.notes}</div>`}
        </div>
        <hr style="border:0;border-top:1px solid var(--line);margin:16px 0" />
        <button class="btn btn-sm btn-danger" onClick=${del}><${Icon} name="trash" size=${16} /> Delete customer</button>
      </div>
    </div>

    ${modal?.type === 'customer' && html`<${CustomerForm} customer=${c} onClose=${() => setModal(null)} />`}
    ${modal?.type === 'vehicle' && html`<${VehicleForm} vehicle=${modal.vehicle} customerId=${id} onClose=${() => setModal(null)} />`}
    ${modal?.type === 'fluids' && html`<${FluidEditor} vehicle=${modal.vehicle} spec=${specFor(modal.vehicle)} onClose=${() => setModal(null)} />`}
    ${modal?.type === 'warranty' && html`<${WarrantyForm} warranty=${modal.warranty} customerId=${id} vehicleId=${vehicles[0]?.id} onClose=${() => setModal(null)} />`}`;
}
