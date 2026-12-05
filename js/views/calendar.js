import { html, useState } from 'htm/preact';
import { useDB, all, get, put, update, remove, settings } from '../db.js';
import { Icon, PageHead, Modal, Field, Badge, Tabs } from '../ui.js';
import { CustomerForm, VehicleForm } from '../forms.js';
import { customerName, vehicleLabel, staffName, fmtTime, localDate, localIso, go, phoneLink } from '../util.js';
import { createOrder } from './orders.js';
import { partsArrivals, setPartStatus, ReceivePartModal } from './parts.js';

export const APPT_STATUS = {
  scheduled: { label: 'Scheduled', color: 'slate' },
  confirmed: { label: 'Confirmed', color: 'blue' },
  arrived: { label: 'Checked in', color: 'green' },
  no_show: { label: 'No-show', color: 'red' },
  cancelled: { label: 'Cancelled', color: 'gray' },
};

export function checkIn(a) {
  const ro = createOrder(a.customerId, a.vehicleId, { concern: a.reason, techId: a.techId || '', appointmentId: a.id, waiting: !!a.waiting });
  update('appointments', a.id, { status: 'arrived', roId: ro.id });
  go('/orders/' + ro.id);
}

export function AppointmentForm({ appt, start, customerId, onClose }) {
  useDB();
  const s = settings();
  const [a, setA] = useState(appt || { customerId: customerId || '', vehicleId: '', start: start || localIso(new Date(Date.now() + 86400000)).slice(0, 11) + '08:00', duration: 60, reason: '', techId: '', status: 'scheduled', notes: '', dropOff: false, waiting: false });
  const [q, setQ] = useState('');
  const [modal, setModal] = useState(null);
  const c = a.customerId && get('customers', a.customerId);
  const vehicles = all('vehicles').filter(v => v.customerId === a.customerId);
  const ql = q.toLowerCase();
  const matches = !c && q ? all('customers').filter(x => [customerName(x), x.phone, x.company].join(' ').toLowerCase().includes(ql)).slice(0, 8) : [];
  const save = () => {
    if (!a.customerId) return alert('Pick a customer');
    if (!a.start) return alert('Pick a date and time');
    put('appointments', { ...a, duration: Number(a.duration) || 60, vehicleId: a.vehicleId || vehicles[0]?.id || '' });
    onClose();
  };
  return html`<${Modal} title=${appt ? 'Appointment' : 'New appointment'} onClose=${onClose} footer=${html`
      ${appt && html`<button class="btn btn-danger" onClick=${() => { if (confirm('Delete this appointment?')) { remove('appointments', appt.id); onClose(); } }}>Delete</button>`}
      <span class="spacer"></span>
      ${appt && !appt.roId && a.status !== 'cancelled' && html`<button class="btn btn-green" onClick=${() => { onClose(); checkIn(appt); }}>Check in → RO</button>`}
      ${appt?.roId && html`<a class="btn" href=${'#/orders/' + appt.roId} onClick=${onClose}>Open RO</a>`}
      <button class="btn btn-primary" onClick=${save}>Save</button>`}>
    <div class="grid grid-2">
      <${Field} label="Customer" span="3">
        ${c ? html`<div class="row between"><div><strong>${customerName(c)}</strong> <span class="muted small">${c.phone}</span></div>
            ${!appt && html`<button class="btn btn-sm" onClick=${() => setA({ ...a, customerId: '', vehicleId: '' })}>Change</button>`}</div>`
          : html`<div class="row" style="flex-wrap:nowrap"><input placeholder="Search name or phone" value=${q} onInput=${e => setQ(e.target.value)} autoFocus />
              <button class="btn" onClick=${() => setModal('customer')}>New</button></div>
            ${matches.length > 0 && html`<div class="list" style="box-shadow:none;border:1px solid var(--line);margin-top:4px">${matches.map(x => html`
              <button class="list-item" onClick=${() => { setA({ ...a, customerId: x.id, vehicleId: all('vehicles').find(v => v.customerId === x.id)?.id || '' }); setQ(''); }}>
                <div class="list-main"><div class="list-title">${customerName(x)}</div><div class="list-sub">${x.phone}</div></div></button>`)}</div>`}`}
      <//>
      ${c && html`<${Field} label="Vehicle" span="3"><div class="row" style="flex-wrap:nowrap">
        <select value=${a.vehicleId} onChange=${e => setA({ ...a, vehicleId: e.target.value })}><option value="">Select…</option>${vehicles.map(v => html`<option value=${v.id}>${vehicleLabel(v)}</option>`)}</select>
        <button class="btn" onClick=${() => setModal('vehicle')}>Add</button></div><//>`}
      <${Field} label="Date & time"><input type="datetime-local" value=${a.start} onInput=${e => setA({ ...a, start: e.target.value })} /><//>
      <${Field} label="Length"><select value=${String(a.duration)} onChange=${e => setA({ ...a, duration: Number(e.target.value) })}>${[30, 60, 90, 120, 180, 240, 480].map(m => html`<option value=${String(m)}>${m < 60 ? m + ' min' : m / 60 + ' hr'}</option>`)}</select><//>
      <${Field} label="Reason for visit" span="3"><input value=${a.reason} placeholder="e.g. Brakes squeaking, oil change" onInput=${e => setA({ ...a, reason: e.target.value })} /><//>
      <${Field} label="Tech"><select value=${a.techId} onChange=${e => setA({ ...a, techId: e.target.value })}><option value="">Any</option>${s.staff.filter(p => p.role === 'tech').map(p => html`<option value=${p.id}>${p.name}</option>`)}</select><//>
      <${Field} label="Status"><select value=${a.status} onChange=${e => setA({ ...a, status: e.target.value })}>${Object.entries(APPT_STATUS).map(([k, v]) => html`<option value=${k}>${v.label}</option>`)}</select><//>
      <label class="row"><input type="checkbox" checked=${a.dropOff} onChange=${e => setA({ ...a, dropOff: e.target.checked, waiting: false })} /> Dropping off</label>
      <label class="row"><input type="checkbox" checked=${a.waiting} onChange=${e => setA({ ...a, waiting: e.target.checked, dropOff: false })} /> Waiting at shop</label>
      <${Field} label="Notes" span="3"><textarea value=${a.notes} onInput=${e => setA({ ...a, notes: e.target.value })} /><//>
    </div>
    ${modal === 'customer' && html`<${CustomerForm} onClose=${() => setModal(m => m === 'customer' ? null : m)} onSaved=${x => { setA({ ...a, customerId: x.id }); setModal('vehicle'); }} />`}
    ${modal === 'vehicle' && html`<${VehicleForm} customerId=${a.customerId} onClose=${() => setModal(null)} onSaved=${v => setA(cur => ({ ...cur, customerId: v.customerId, vehicleId: v.id }))} />`}
  <//>`;
}

function weekStart(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - x.getDay()); return x; }

export function ApptRow({ a, onOpen, compact }) {
  const c = get('customers', a.customerId), v = get('vehicles', a.vehicleId), st = APPT_STATUS[a.status] || APPT_STATUS.scheduled;
  return html`<button class=${'cal-event appt-' + a.status} onClick=${() => onOpen(a)}>
    <div class="row between"><strong>${fmtTime(a.start)}</strong>${!compact && html`<${Badge} color=${st.color}>${st.label}<//>`}</div>
    <div class="cal-title">${customerName(c)}</div>
    <div class="cal-sub">${vehicleLabel(v)}</div>
    <div class="cal-sub">${a.reason}${a.techId ? ' · ' + staffName(a.techId) : ''}${a.dropOff ? ' · drop-off' : a.waiting ? ' · waiting' : ''}</div>
  </button>`;
}

export function PartRow({ r, j, p }) {
  const late = p.eta && new Date(p.eta) < new Date();
  const [receiving, setReceiving] = useState(false);
  return html`<div class=${'cal-event cal-part' + (late ? ' late' : '')}>
    <div class="row between"><strong>${p.eta ? fmtTime(p.eta) : 'No ETA'}</strong><span class="small">${late ? 'Late' : 'Part'}</span></div>
    <div class="cal-title">${p.brand} ${p.name}</div>
    <div class="cal-sub">${p.supplier} · <a href=${'#/orders/' + r.id}>RO #${r.number}</a> · ${vehicleLabel(get('vehicles', r.vehicleId))}</div>
    <button class="btn btn-sm btn-green" style="margin-top:4px" onClick=${() => setReceiving(true)}>Check in</button>
    ${receiving && html`<${ReceivePartModal} item=${{ r, j, p }} onClose=${() => setReceiving(false)} />`}
  </div>`;
}

// Month at a glance: appointments per day (tap a day to open it) and parts due.
function MonthGrid({ anchor, appts, parts, onDay, onOpen }) {
  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const start = weekStart(first);
  const cells = Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(d.getDate() + i); return d; });
  const weeks = cells[35].getMonth() !== anchor.getMonth() ? 5 : 6;
  const todayStr = localDate();
  return html`<div class="month">
    ${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => html`<div class="month-dow">${d}</div>`)}
    ${cells.slice(0, weeks * 7).map(d => {
      const ds = localDate(d);
      const list = appts.filter(a => a.start.slice(0, 10) === ds).sort((a, b) => a.start.localeCompare(b.start));
      const due = parts.filter(x => x.p.eta && x.p.eta.slice(0, 10) === ds).length;
      return html`<div class=${'month-cell' + (d.getMonth() !== anchor.getMonth() ? ' other' : '') + (ds === todayStr ? ' today' : '')} onClick=${() => onDay(d)}>
        <div class="month-date">${d.getDate()}</div>
        ${list.slice(0, 3).map(a => html`<button class=${'month-ev appt-' + a.status} onClick=${e => { e.stopPropagation(); onOpen(a); }}>
          <strong>${fmtTime(a.start).replace(':00', '').replace(' ', '').toLowerCase()}</strong> ${customerName(get('customers', a.customerId)).split(' ')[0]}</button>`)}
        ${list.length > 3 && html`<div class="month-more">+${list.length - 3} more</div>`}
        ${due > 0 && html`<div class="month-parts">${due} part${due > 1 ? 's' : ''} due</div>`}
        ${list.length > 0 && html`<div class="month-count">${list.length}</div>`}
      </div>`;
    })}
  </div>`;
}

export function Calendar() {
  useDB();
  const [anchor, setAnchor] = useState(new Date());
  const [modal, setModal] = useState(null);
  const [view, setView] = useState(() => { try { return localStorage.getItem('bayboard.calview') || 'week'; } catch { return 'week'; } });
  const pickView = v => { setView(v); try { localStorage.setItem('bayboard.calview', v); } catch {} };
  const start = view === 'week' ? weekStart(anchor) : new Date(new Date(anchor).setHours(0, 0, 0, 0));
  const days = Array.from({ length: view === 'week' ? 7 : 1 }, (_, i) => { const d = new Date(start); d.setDate(d.getDate() + i); return d; });
  const appts = all('appointments').filter(a => a.status !== 'cancelled');
  const parts = partsArrivals();
  const todayStr = localDate();
  const shift = n => {
    const d = new Date(anchor);
    if (view === 'month') { d.setDate(1); d.setMonth(d.getMonth() + n); } else d.setDate(d.getDate() + n * (view === 'week' ? 7 : 1));
    setAnchor(d);
  };
  const noEta = parts.filter(x => !x.p.eta);
  const title = view === 'month' ? anchor.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
    : days[0].toLocaleDateString('en-US', { month: 'long', day: 'numeric' }) + (days.length > 1 ? ' – ' + days[6].toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : '');
  return html`
    <${PageHead} title="Calendar" sub=${title}>
      <button class="btn btn-primary" onClick=${() => setModal({ start: localDate(view === 'day' ? anchor : new Date()) + 'T08:00' })}><${Icon} name="plus" /> Appointment</button>
    <//>
    <div class="row" style="margin-bottom:12px">
      <button class="btn btn-sm" onClick=${() => shift(-1)} aria-label="Previous"><${Icon} name="back" size=${16} /></button>
      <button class="btn btn-sm" onClick=${() => setAnchor(new Date())}>Today</button>
      <button class="btn btn-sm" onClick=${() => shift(1)} aria-label="Next"><span style="display:inline-flex;transform:scaleX(-1)"><${Icon} name="back" size=${16} /></span></button>
      <input type="date" style="width:auto" value=${localDate(anchor)} onInput=${e => e.target.value && setAnchor(new Date(e.target.value + 'T12:00'))} />
      <span class="spacer"></span>
      <${Tabs} value=${view} onChange=${pickView} tabs=${[{ id: 'day', label: 'Day' }, { id: 'week', label: 'Week' }, { id: 'month', label: 'Month' }]} />
    </div>
    ${view === 'month' ? html`<${MonthGrid} anchor=${anchor} appts=${appts} parts=${parts} onDay=${d => { setAnchor(d); pickView('day'); }} onOpen=${a => setModal({ appt: a })} />`
    : html`<div class=${'cal-grid cal-' + view}>${days.map(d => {
      const ds = localDate(d);
      const dayAppts = appts.filter(a => a.start.slice(0, 10) === ds).sort((a, b) => a.start.localeCompare(b.start));
      const dayParts = parts.filter(x => x.p.eta && x.p.eta.slice(0, 10) === ds);
      const lateParts = ds === todayStr ? parts.filter(x => x.p.eta && x.p.eta.slice(0, 10) < ds) : [];
      return html`<div class=${'cal-day' + (ds === todayStr ? ' today' : '')}>
        <div class="cal-day-head">
          <span>${d.toLocaleDateString('en-US', { weekday: 'short' })} <strong>${d.getDate()}</strong></span>
          <button class="icon-btn" style="width:32px;height:32px" aria-label="Add an appointment on this day" onClick=${() => setModal({ start: ds + 'T08:00' })}><${Icon} name="plus" size=${16} /></button>
        </div>
        ${dayAppts.map(a => html`<${ApptRow} key=${a.id} a=${a} compact=${view === 'week'} onOpen=${x => setModal({ appt: x })} />`)}
        ${[...lateParts, ...dayParts].map(x => html`<${PartRow} key=${x.p.id} ...${x} />`)}
        ${!dayAppts.length && !dayParts.length && !lateParts.length && html`<div class="small muted" style="padding:4px">Open</div>`}
      </div>`;
    })}</div>`}
    ${noEta.length > 0 && html`<div class="card" style="margin-top:16px"><h2 style="margin-bottom:8px">Ordered parts with no arrival time</h2>
      ${noEta.map(x => html`<div class="row between small" style="padding:6px 0;border-bottom:1px solid var(--line)">
        <span>${x.p.brand} ${x.p.name} · ${x.p.supplier}</span><a href=${'#/orders/' + x.r.id}>RO #${x.r.number} – set ETA</a></div>`)}</div>`}
    ${modal && html`<${AppointmentForm} appt=${modal.appt} start=${modal.start} onClose=${() => setModal(null)} />`}`;
}
