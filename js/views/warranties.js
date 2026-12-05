import { html, useState } from 'htm/preact';
import { useDB, all, get, update, remove, uid } from '../db.js';
import { Icon, PageHead, SearchBox, Empty, Badge, Tabs, Modal, Field } from '../ui.js';
import { WarrantyForm, WARRANTY_PROVIDERS } from '../forms.js';
import { customerName, vehicleLabel, fmtDate, warrantyStatus, today } from '../util.js';

const STATUS_BADGE = { active: ['green', 'Active'], expiring: ['amber', 'Expiring soon'], expired: ['gray', 'Expired'], void: ['red', 'Void'] };

export function WarrantyRow({ w, onEdit, showCustomer }) {
  const st = warrantyStatus(w);
  const [color, label] = STATUS_BADGE[st.status];
  return html`<button class="list-item" onClick=${onEdit}>
    <${Icon} name="shield" />
    <div class="list-main">
      <div class="list-title">${w.jobName} ${showCustomer ? html`<span class="muted small">· ${customerName(get('customers', w.customerId))}</span>` : ''}</div>
      <div class="list-sub">${vehicleLabel(get('vehicles', w.vehicleId))} · ${WARRANTY_PROVIDERS[w.provider] || w.provider}${w.providerName ? ' (' + w.providerName + ')' : ''} · ${w.coverage || ''}</div>
      <div class="list-sub">Expires ${fmtDate(st.expires)}${st.mileLimit ? ' or ' + st.mileLimit.toLocaleString() + ' mi' : ''}${(w.claims || []).length ? ' · ' + w.claims.length + ' claim(s)' : ''}</div>
    </div>
    <${Badge} color=${color}>${label}<//>
  </button>`;
}

function WarrantyDetail({ w, onClose, onEdit }) {
  const [claim, setClaim] = useState({ date: today(), notes: '', amount: '' });
  const st = warrantyStatus(w);
  const ro = w.roId && get('ros', w.roId);
  const addClaim = () => {
    if (!claim.notes) return;
    update('warranties', w.id, cur => ({ claims: [...(cur.claims || []), { ...claim, id: uid() }] }));
    setClaim({ date: today(), notes: '', amount: '' });
  };
  return html`<${Modal} title="Warranty" onClose=${onClose} footer=${html`
      <button class="btn btn-danger" onClick=${() => { if (confirm('Delete this warranty?')) { remove('warranties', w.id); onClose(); } }}>Delete</button>
      <button class="btn" onClick=${() => update('warranties', w.id, { voided: !w.voided })}>${w.voided ? 'Un-void' : 'Void'}</button>
      <span class="spacer"></span>
      <button class="btn btn-primary" onClick=${onEdit}>Edit</button>`}>
    <div class="stack">
      <div><h2>${w.jobName}</h2><div class="muted">${customerName(get('customers', w.customerId))} · ${vehicleLabel(get('vehicles', w.vehicleId))}</div></div>
      <div class="grid grid-2 small">
        <div><div class="muted">Status</div><${Badge} color=${STATUS_BADGE[st.status][0]}>${STATUS_BADGE[st.status][1]}<//></div>
        <div><div class="muted">Type</div>${WARRANTY_PROVIDERS[w.provider]}${w.providerName ? ' – ' + w.providerName : ''}</div>
        <div><div class="muted">Coverage</div>${w.coverage}</div>
        <div><div class="muted">Policy #</div>${w.policyNumber || '—'}</div>
        <div><div class="muted">Started</div>${fmtDate(w.startDate)} at ${Number(w.startMileage || 0).toLocaleString()} mi</div>
        <div><div class="muted">Expires</div>${fmtDate(st.expires)}${st.mileLimit ? ' or ' + st.mileLimit.toLocaleString() + ' mi' : ' (no mileage limit)'}</div>
        <div><div class="muted">Part</div>${w.partInfo || '—'}</div>
        <div><div class="muted">Repair order</div>${ro ? html`<a href=${'#/orders/' + ro.id} onClick=${onClose}>RO #${ro.number}</a>` : '—'}</div>
      </div>
      ${w.notes && html`<div class="note">${w.notes}</div>`}
      <div>
        <h3>Claims / comebacks</h3>
        ${(w.claims || []).length ? html`<div class="list" style="box-shadow:none;border:1px solid var(--line);margin-bottom:8px">${w.claims.map(c => html`
          <div class="list-item"><div class="list-main"><div class="list-title">${fmtDate(c.date)}${c.amount ? ' · $' + c.amount : ''}</div><div class="list-sub">${c.notes}</div></div></div>`)}</div>` : html`<p class="muted small">No claims yet.</p>`}
        <div class="grid grid-3">
          <${Field} label="Date"><input type="date" value=${claim.date} onInput=${e => setClaim({ ...claim, date: e.target.value })} /><//>
          <${Field} label="Cost to shop ($)"><input type="number" value=${claim.amount} onInput=${e => setClaim({ ...claim, amount: e.target.value })} /><//>
          <${Field} label="What happened"><input value=${claim.notes} onInput=${e => setClaim({ ...claim, notes: e.target.value })} /><//>
        </div>
        <button class="btn btn-sm" style="margin-top:8px" onClick=${addClaim}>Log claim</button>
      </div>
    </div>
  <//>`;
}

export function Warranties() {
  useDB();
  const [tab, setTab] = useState('active');
  const [q, setQ] = useState('');
  const [modal, setModal] = useState(null);
  const ws = all('warranties').map(w => ({ w, st: warrantyStatus(w) }));
  const counts = s => ws.filter(x => x.st.status === s).length;
  const ql = q.toLowerCase();
  const rows = ws
    .filter(x => tab === 'all' || x.st.status === tab || (tab === 'active' && x.st.status === 'expiring'))
    .filter(x => !ql || [x.w.jobName, customerName(get('customers', x.w.customerId)), vehicleLabel(get('vehicles', x.w.vehicleId)), x.w.policyNumber].join(' ').toLowerCase().includes(ql))
    .sort((a, b) => a.st.expires.localeCompare(b.st.expires));
  const current = modal?.id && get('warranties', modal.id);
  return html`
    <${PageHead} title="Warranties" sub="Shop, manufacturer and extended warranties tied to each customer's vehicles">
      <button class="btn btn-primary" onClick=${() => setModal({ type: 'form' })}><${Icon} name="plus" /> Add warranty</button>
    <//>
    <${Tabs} value=${tab} onChange=${setTab} tabs=${[
      { id: 'active', label: 'Active', count: counts('active') + counts('expiring') },
      { id: 'expiring', label: 'Expiring soon', count: counts('expiring') },
      { id: 'expired', label: 'Expired', count: counts('expired') },
      { id: 'all', label: 'All', count: ws.length },
    ]} />
    <div class="row" style="margin-bottom:12px"><${SearchBox} value=${q} onInput=${setQ} placeholder="Search customer, vehicle, repair, policy #" /></div>
    ${rows.length ? html`<div class="list">${rows.map(({ w }) => html`<${WarrantyRow} w=${w} showCustomer onEdit=${() => setModal({ type: 'detail', id: w.id })} />`)}</div>` : html`<${Empty}>No warranties here.<//>`}
    ${modal?.type === 'detail' && current && html`<${WarrantyDetail} w=${current} onClose=${() => setModal(null)} onEdit=${() => setModal({ type: 'form', warranty: current })} />`}
    ${modal?.type === 'form' && html`<${WarrantyForm} warranty=${modal.warranty} onClose=${() => setModal(null)} />`}`;
}
