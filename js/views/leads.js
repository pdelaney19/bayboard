import { html, useState } from 'htm/preact';
import { useDB, all, get, put, update, remove } from '../db.js';
import { Icon, PageHead, SearchBox, Empty, Badge, Modal, Field, Tabs } from '../ui.js';
import { LEAD_SOURCES } from '../forms.js';
import { fmtDate, today, go, phoneLink, money } from '../util.js';
import { createOrder } from './orders.js';

export const LEAD_STAGES = [
  { id: 'new', label: 'New', color: 'blue' },
  { id: 'contacted', label: 'Contacted', color: 'indigo' },
  { id: 'quoted', label: 'Quoted', color: 'amber' },
  { id: 'booked', label: 'Appointment booked', color: 'teal' },
  { id: 'won', label: 'Won', color: 'green' },
  { id: 'lost', label: 'Lost', color: 'gray' },
];
const stage = id => LEAD_STAGES.find(s => s.id === id) || LEAD_STAGES[0];

function LeadForm({ lead, onClose }) {
  const [l, setL] = useState(lead || { name: '', phone: '', email: '', source: 'Google', vehicleDesc: '', interest: '', status: 'new', followUp: today(), appointment: '', estimate: '', notes: '', lostReason: '' });
  const save = () => {
    if (!l.name && !l.phone) return alert('Enter a name or phone number');
    put('leads', l);
    onClose();
  };
  // Convert: create customer (+ vehicle from the description) and an estimate.
  const convert = () => {
    const [first, ...rest] = (l.name || '').split(' ');
    const c = put('customers', { firstName: first, lastName: rest.join(' '), phone: l.phone, email: l.email, address: '', notes: l.notes, source: l.source, textOptIn: true });
    const m = (l.vehicleDesc || '').match(/^\s*(\d{4})\s+(\S+)\s*(.*)$/);
    const v = put('vehicles', m ? { customerId: c.id, year: m[1], make: m[2], model: m[3], trim: '', engine: '', vin: '', plate: '', mileage: '', color: '' }
      : { customerId: c.id, year: '', make: l.vehicleDesc || 'Unknown', model: '', trim: '', engine: '', vin: '', plate: '', mileage: '', color: '' });
    const ro = createOrder(c.id, v.id, { concern: l.interest });
    put('leads', { ...l, status: 'won', customerId: c.id, roId: ro.id });
    onClose();
    go('/orders/' + ro.id);
  };
  return html`<${Modal} title=${lead ? 'Lead' : 'New lead'} onClose=${onClose} footer=${html`
      ${lead && html`<button class="btn btn-danger" onClick=${() => { if (confirm('Delete lead?')) { remove('leads', lead.id); onClose(); } }}>Delete</button>`}
      <span class="spacer"></span>
      ${lead && !l.customerId && html`<button class="btn btn-green" onClick=${convert}>Convert to customer + estimate</button>`}
      ${l.customerId && html`<a class="btn" href=${'#/customers/' + l.customerId} onClick=${onClose}>View customer</a>`}
      <button class="btn btn-primary" onClick=${save}>Save</button>`}>
    <div class="grid grid-2">
      <${Field} label="Name"><input value=${l.name} onInput=${e => setL({ ...l, name: e.target.value })} autoFocus /><//>
      <${Field} label="Phone"><input type="tel" value=${l.phone} onInput=${e => setL({ ...l, phone: e.target.value })} /><//>
      <${Field} label="Email"><input type="email" value=${l.email} onInput=${e => setL({ ...l, email: e.target.value })} /><//>
      <${Field} label="Source"><select value=${l.source} onChange=${e => setL({ ...l, source: e.target.value })}>${LEAD_SOURCES.map(s => html`<option value=${s}>${s}</option>`)}</select><//>
      <${Field} label="Vehicle" hint="e.g. 2016 Chevrolet Malibu"><input value=${l.vehicleDesc} onInput=${e => setL({ ...l, vehicleDesc: e.target.value })} /><//>
      <${Field} label="Stage"><select value=${l.status} onChange=${e => setL({ ...l, status: e.target.value })}>${LEAD_STAGES.map(s => html`<option value=${s.id}>${s.label}</option>`)}</select><//>
      <${Field} label="What they need" span="3"><input value=${l.interest} onInput=${e => setL({ ...l, interest: e.target.value })} /><//>
      <${Field} label="Follow up on"><input type="date" value=${l.followUp} onInput=${e => setL({ ...l, followUp: e.target.value })} /><//>
      <${Field} label="Appointment"><input type="datetime-local" value=${l.appointment || ''} onInput=${e => setL({ ...l, appointment: e.target.value })} /><//>
      <${Field} label="Quoted amount ($)"><input type="number" value=${l.estimate} onInput=${e => setL({ ...l, estimate: e.target.value })} /><//>
      ${l.status === 'lost' && html`<${Field} label="Why lost?"><select value=${l.lostReason} onChange=${e => setL({ ...l, lostReason: e.target.value })}>${['', 'Price', 'Went elsewhere', 'No response', 'Fixed it themselves', 'Sold the car', 'Other'].map(r => html`<option value=${r}>${r}</option>`)}</select><//>`}
      <${Field} label="Notes" span="3"><textarea value=${l.notes} onInput=${e => setL({ ...l, notes: e.target.value })} /><//>
    </div>
  <//>`;
}

export function Leads() {
  useDB();
  const [tab, setTab] = useState('active');
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState(null);
  const leads = all('leads');
  const t = today();
  const ql = q.toLowerCase();
  const isActive = l => !['won', 'lost'].includes(l.status);
  const rows = leads
    .filter(l => tab === 'active' ? isActive(l) : tab === 'due' ? isActive(l) && l.followUp && l.followUp <= t : l.status === tab)
    .filter(l => !ql || [l.name, l.phone, l.vehicleDesc, l.interest, l.source].join(' ').toLowerCase().includes(ql))
    .sort((a, b) => (a.followUp || '9').localeCompare(b.followUp || '9'));
  const won = leads.filter(l => l.status === 'won').length, closed = won + leads.filter(l => l.status === 'lost').length;
  const pipeline = leads.filter(isActive).reduce((s, l) => s + (Number(l.estimate) || 0), 0);
  return html`
    <${PageHead} title="Leads" sub="Calls, web forms and walk-ins who aren't customers yet">
      <button class="btn btn-primary" onClick=${() => setEdit({})}><${Icon} name="plus" /> New lead</button>
    <//>
    <div class="kpis">
      <div class="kpi"><div class="kpi-label">Active leads</div><div class="kpi-value">${leads.filter(isActive).length}</div></div>
      <div class="kpi"><div class="kpi-label">Follow up today</div><div class="kpi-value" style="color:var(--bad)">${leads.filter(l => isActive(l) && l.followUp && l.followUp <= t).length}</div></div>
      <div class="kpi"><div class="kpi-label">Quoted pipeline</div><div class="kpi-value">${money(pipeline)}</div></div>
      <div class="kpi"><div class="kpi-label">Close rate</div><div class="kpi-value">${closed ? Math.round(won / closed * 100) : 0}%</div></div>
    </div>
    <${Tabs} value=${tab} onChange=${setTab} tabs=${[
      { id: 'active', label: 'Active', count: leads.filter(isActive).length },
      { id: 'due', label: 'Follow up due', count: leads.filter(l => isActive(l) && l.followUp && l.followUp <= t).length },
      ...LEAD_STAGES.map(s => ({ id: s.id, label: s.label, count: leads.filter(l => l.status === s.id).length })),
    ]} />
    <div class="row" style="margin-bottom:12px"><${SearchBox} value=${q} onInput=${setQ} placeholder="Search leads" /></div>
    ${rows.length ? html`<div class="list">${rows.map(l => {
      const overdue = isActive(l) && l.followUp && l.followUp < t;
      return html`<div class="list-item">
        <button class="list-main" style="border:0;background:none;text-align:left;font:inherit;cursor:pointer;padding:0" onClick=${() => setEdit(l)}>
          <div class="list-title">${l.name || l.phone} <span class="muted small">· ${l.source}</span></div>
          <div class="list-sub">${[l.vehicleDesc, l.interest].filter(Boolean).join(' · ')}</div>
          <div class="list-sub" style=${overdue ? 'color:var(--bad);font-weight:600' : ''}>${l.followUp ? 'Follow up ' + fmtDate(l.followUp + 'T12:00') : ''}${l.estimate ? ' · Quoted ' + money(l.estimate) : ''}</div>
        </button>
        ${l.phone && html`<a class="icon-btn" href=${phoneLink(l.phone)} aria-label="Call this lead"><${Icon} name="phone" /></a>`}
        <${Badge} color=${stage(l.status).color}>${stage(l.status).label}<//>
      </div>`;
    })}</div>` : html`<${Empty}>No leads here.<//>`}
    ${edit && html`<${LeadForm} lead=${edit.id ? get('leads', edit.id) : null} onClose=${() => setEdit(null)} />`}`;
}
