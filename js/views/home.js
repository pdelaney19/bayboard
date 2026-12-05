import { html, useState } from 'htm/preact';
import { useDB, all, get, settings, currentUserId } from '../db.js';
import { Icon, SearchBox, Badge } from '../ui.js';
import { CustomerForm, VehicleForm } from '../forms.js';
import { customerName, vehicleLabel, staffName, statusInfo, OPEN_STATUSES, money, roTotals, localDate, go } from '../util.js';
import { AppointmentForm, ApptRow, PartRow } from './calendar.js';
import { partsArrivals } from './parts.js';
import { ScanImportModal } from './scans.js';
import { SyncBadge } from '../sync.js';

function Tile({ icon, title, sub, onClick, href, primary }) {
  const inner = html`<${Icon} name=${icon} size=${34} /><div><div class="tile-title">${title}</div><div class="tile-sub">${sub}</div></div>`;
  return href ? html`<a class=${'tile' + (primary ? ' tile-primary' : '')} href=${href}>${inner}</a>`
    : html`<button class=${'tile' + (primary ? ' tile-primary' : '')} onClick=${onClick}>${inner}</button>`;
}

function QuickSearch() {
  const [q, setQ] = useState('');
  const ql = q.trim().toLowerCase();
  let results = [];
  if (ql.length >= 2) {
    const ros = all('ros').filter(r => String(r.number) === ql.replace('#', '')).map(r => ({ href: '#/orders/' + r.id, title: 'RO #' + r.number, sub: vehicleLabel(get('vehicles', r.vehicleId)) + ' · ' + customerName(get('customers', r.customerId)) }));
    const vs = all('vehicles').filter(v => [vehicleLabel(v), v.plate, v.vin].join(' ').toLowerCase().includes(ql))
      .map(v => ({ href: '#/customers/' + v.customerId, title: vehicleLabel(v), sub: customerName(get('customers', v.customerId)) + (v.plate ? ' · ' + v.plate : '') }));
    const cs = all('customers').filter(c => [customerName(c), c.company, c.phone, c.email].join(' ').toLowerCase().includes(ql))
      .map(c => ({ href: '#/customers/' + c.id, title: customerName(c), sub: c.phone }));
    results = [...ros, ...cs, ...vs].slice(0, 8);
  }
  return html`<div class="home-search">
    <${SearchBox} value=${q} onInput=${setQ} placeholder="Find a customer, phone, vehicle, plate, VIN or RO #" />
    ${results.length > 0 && html`<div class="list" style="margin-top:6px">${results.map(r => html`<a class="list-item" href=${r.href}><div class="list-main"><div class="list-title">${r.title}</div><div class="list-sub">${r.sub}</div></div></a>`)}</div>`}
    ${ql.length >= 2 && !results.length && html`<div class="small muted" style="margin-top:6px">No matches.</div>`}
  </div>`;
}

export function Home() {
  useDB();
  const s = settings();
  const [modal, setModal] = useState(null);
  const me = s.staff.find(p => p.id === currentUserId());
  const t = localDate();
  const appts = all('appointments').filter(a => a.start.slice(0, 10) === t && a.status !== 'cancelled').sort((a, b) => a.start.localeCompare(b.start));
  const parts = partsArrivals().filter(x => x.p.eta && x.p.eta.slice(0, 10) <= t);
  const ros = all('ros');
  const waiting = ros.filter(r => r.status === 'waiting_approval' || (OPEN_STATUSES.includes(r.status) && (r.jobs || []).some(j => j.approval === 'pending')));
  const ready = ros.filter(r => r.status === 'ready');
  const leadsDue = all('leads').filter(l => !['won', 'lost'].includes(l.status) && l.followUp && l.followUp <= t);
  const hour = new Date().getHours();

  return html`
    <div class="home-hero">
      <div>
        <h1>Good ${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}${me ? ', ' + me.name.split(' ')[0] : ''}</h1>
        <div class="muted">${s.shopName} · ${new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</div>
        <div class="muted" style="margin-top:4px"><${SyncBadge} /></div>
      </div>
    </div>
    <div class="tiles">
      <${Tile} primary icon="wrench" title="New repair order" sub="Start a ticket for a customer's vehicle" href="#/orders/new" />
      <${Tile} primary icon="users" title="New customer / vehicle" sub="Add a customer and their vehicle" onClick=${() => setModal('customer')} />
      <${Tile} icon="clock" title="Schedule appointment" sub="Book a future visit" onClick=${() => setModal('appt')} />
      <${Tile} icon="search" title="Import scan report" sub="Pull check-engine codes from a scan tool file" onClick=${() => setModal('scan')} />
    </div>
    <${QuickSearch} />

    <div class="home-grid">
      <div class="card">
        <div class="card-head"><h2>Today's appointments</h2><a class="small" href="#/calendar">Calendar →</a></div>
        ${appts.length ? appts.map(a => html`<${ApptRow} key=${a.id} a=${a} onOpen=${x => setModal({ appt: x })} />`) : html`<p class="muted small">No appointments today.</p>`}
      </div>
      <div class="card">
        <div class="card-head"><h2>Parts arriving today</h2><a class="small" href="#/parts">All parts →</a></div>
        ${parts.length ? parts.map(x => html`<${PartRow} key=${x.p.id} ...${x} />`) : html`<p class="muted small">Nothing due today.</p>`}
      </div>
      <div class="card">
        <div class="card-head"><h2>Waiting on customer approval</h2></div>
        ${waiting.length ? waiting.map(r => html`<a class="list-item" style="padding:8px 0" href=${'#/orders/' + r.id}>
          <div class="list-main"><div class="list-title">#${r.number} · ${vehicleLabel(get('vehicles', r.vehicleId))}</div><div class="list-sub">${customerName(get('customers', r.customerId))} · ${(r.jobs || []).filter(j => j.approval === 'pending').length} line(s) pending</div></div>
          <strong class="small">${money(roTotals(r).total)}</strong></a>`) : html`<p class="muted small">Nothing waiting.</p>`}
      </div>
      <div class="card">
        <div class="card-head"><h2>Ready for pickup</h2></div>
        ${ready.length ? ready.map(r => html`<a class="list-item" style="padding:8px 0" href=${'#/orders/' + r.id}>
          <div class="list-main"><div class="list-title">${vehicleLabel(get('vehicles', r.vehicleId))}</div><div class="list-sub">${customerName(get('customers', r.customerId))} · ${get('customers', r.customerId)?.phone || ''}</div></div>
          <${Badge} color=${statusInfo(r.status).color}>${statusInfo(r.status).label}<//></a>`) : html`<p class="muted small">No cars ready yet.</p>`}
        ${leadsDue.length > 0 && html`<a class="alert" style="display:block;margin-top:8px" href="#/leads">${leadsDue.length} lead${leadsDue.length > 1 ? 's' : ''} to call back today →</a>`}
      </div>
    </div>

    ${modal === 'customer' && html`<${CustomerForm} onClose=${() => setModal(m => m === 'customer' ? null : m)} onSaved=${c => setModal({ vehicleFor: c.id })} />`}
    ${modal?.vehicleFor && html`<${VehicleForm} customerId=${modal.vehicleFor} onClose=${() => { const id = modal.vehicleFor; setModal(null); go('/customers/' + id); }} />`}
    ${modal === 'appt' && html`<${AppointmentForm} onClose=${() => setModal(null)} />`}
    ${modal?.appt && html`<${AppointmentForm} appt=${modal.appt} onClose=${() => setModal(null)} />`}
    ${modal === 'scan' && html`<${ScanImportModal} onClose=${() => setModal(null)} />`}`;
}
