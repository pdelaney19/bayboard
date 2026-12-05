import { html, useState, useEffect } from 'htm/preact';
import { useDB, all, get, put, update, remove, find, uid, settings, nextNumber, currentUserId, isManager } from '../db.js';
import { Icon, PageHead, SearchBox, Empty, Badge, Modal, Field, Tabs, Menu } from '../ui.js';
import { CustomerForm, VehicleForm } from '../forms.js';
import {
  money, num, round2, fmtDate, fmtDateTime, customerName, vehicleLabel, staffName, go, phoneLink,
  RO_STATUSES, statusInfo, OPEN_STATUSES, roTotals, jobTotals, partPrice, clockedHours,
  activeWarrantiesForVehicle, warrantyStatus, warrantyText,
} from '../util.js';
import { LaborPicker, saveVehicleTime } from './labor.js';
import { AddPartModal } from './parts.js';
import { createInspection } from './inspections.js';
import { recordAuthorization, RecordApprovalModal, AuthorizationLog, METHODS, SendLinkModal } from './approval.js';
import { cloud } from '../cloud.js';
import { ScanImportModal, ScanList } from './scans.js';
import { rememberPrice, supplierOptions, partsFromLastTime, ReceivePartModal, StoreCall } from './parts.js';
import { ScanModal } from '../scanner.js';
import { WalkaroundCard, WalkaroundModal, walkaroundCount } from './walkaround.js';
import { claimJob, bayOptions, bayCar } from '../bays.js';
import { Avatar, staffPerson } from '../branding.js';
import { FluidCard, JobFluids } from './fluids.js';

export function createOrder(customerId, vehicleId, extra = {}) {
  const v = get('vehicles', vehicleId);
  const ro = put('ros', {
    number: nextNumber('ro', 1001), customerId, vehicleId, status: 'estimate', jobs: [], fees: [], payments: [],
    discount: 0, mileageIn: v?.mileage || '', concern: '', bay: '', techId: '', promisedAt: '', ...extra,
  });
  // Opening it next starts the check-in photo walk-around.
  try { sessionStorage.setItem('bayboard.walkaround', ro.id); } catch {}
  return ro;
}

export function newJob({ name, laborOpId = '', hours = 1 }) {
  const s = settings();
  const w = (s.warrantyPlans || [])[0];
  const warranty = w ? { warrantyPlan: w.id, warrantyName: w.name, warrantyMonths: w.months, warrantyMiles: w.miles, warrantyCoverage: w.coverage || 'Parts & labor' }
    : { warrantyMonths: s.warrantyMonths, warrantyMiles: s.warrantyMiles };
  return { id: uid(), name, laborOpId, hours, rate: s.laborRate, techId: '', approval: 'pending', parts: [], quotes: [], notes: '', timeLogs: [], ...warranty };
}

// Invoicing locks in the sale. Warranties start later, once the invoice is paid.
export function invoiceOrder(ro) {
  const now = new Date().toISOString();
  const v = get('vehicles', ro.vehicleId);
  // Only approved work is billed; anything still pending was not done.
  const jobs = ro.jobs.map(j => j.approval !== 'pending' ? j : { ...j, approval: 'declined', notApprovedAtInvoice: true });
  if (v && num(ro.mileageOut || ro.mileageIn) > num(v.mileage)) update('vehicles', v.id, { mileage: num(ro.mileageOut || ro.mileageIn) });
  update('ros', ro.id, { status: 'invoiced', invoicedAt: now, jobs });
}

// Work done and invoice paid: close the RO and save a shop warranty for each job onto the
// customer's profile. Safe to call twice – a job never gets two warranties.
export function markPaid(roId) {
  const ro = get('ros', roId);
  if (!ro) return;
  const now = new Date().toISOString();
  for (const j of ro.internal ? [] : (ro.jobs || []).filter(j => j.approval === 'approved' && num(j.warrantyMonths) > 0)) {
    if (all('warranties').some(w => w.roId === ro.id && w.jobId === j.id)) continue;
    put('warranties', {
      customerId: ro.customerId, vehicleId: ro.vehicleId, roId: ro.id, jobId: j.id, jobName: j.name, provider: 'shop',
      coverage: j.warrantyCoverage || 'Parts & labor', notes: j.warrantyName ? j.warrantyName + ' warranty' : '', partInfo: (j.parts || []).map(p => [p.brand, p.partNumber].filter(Boolean).join(' ')).filter(Boolean).join(', '),
      startDate: now, startMileage: num(ro.mileageOut || ro.mileageIn), months: num(j.warrantyMonths), miles: num(j.warrantyMiles), claims: [],
    });
  }
  if (ro.status !== 'paid') update('ros', ro.id, { status: 'paid', paidAt: ro.paidAt || now });
}

function RoCardRow({ r }) {
  const c = get('customers', r.customerId), v = get('vehicles', r.vehicleId), st = statusInfo(r.status);
  return html`<a class="list-item" href=${'#/orders/' + r.id}>
    <div class="list-main">
      <div class="list-title">#${r.number} · ${vehicleLabel(v)}${r.internal ? html` <span class="badge badge-amber">Lot car</span>` : ''}</div>
      <div class="list-sub">${customerName(c)}${r.techId ? ' · ' + staffName(r.techId) : ''}${r.bay ? ' · Bay ' + r.bay : ''} · ${fmtDate(r.createdAt)}</div>
    </div>
    <div class="right"><${Badge} color=${st.color}>${st.label}<//><div class="small" style="margin-top:4px">${money(roTotals(r).total)}</div></div>
  </a>`;
}

export function OrdersList() {
  useDB();
  const [tab, setTab] = useState('open');
  const [q, setQ] = useState('');
  const ql = q.toLowerCase();
  const ros = all('ros');
  const rows = ros
    .filter(r => tab === 'open' ? OPEN_STATUSES.includes(r.status) : tab === 'all' ? true : r.status === tab)
    .filter(r => !ql || [r.number, customerName(get('customers', r.customerId)), vehicleLabel(get('vehicles', r.vehicleId)), get('vehicles', r.vehicleId)?.plate, r.concern].join(' ').toLowerCase().includes(ql))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return html`
    <${PageHead} title="Repair orders">
      <a class="btn btn-primary" href="#/orders/new"><${Icon} name="plus" /> New repair order</a>
    <//>
    <${Tabs} value=${tab} onChange=${setTab} tabs=${[
      { id: 'open', label: 'Open', count: ros.filter(r => OPEN_STATUSES.includes(r.status)).length },
      { id: 'estimate', label: 'Estimates', count: ros.filter(r => r.status === 'estimate').length },
      { id: 'invoiced', label: 'Invoiced', count: ros.filter(r => r.status === 'invoiced').length },
      { id: 'paid', label: 'Paid', count: ros.filter(r => r.status === 'paid').length },
      { id: 'all', label: 'All', count: ros.length },
    ]} />
    <div class="row" style="margin-bottom:12px"><${SearchBox} value=${q} onInput=${setQ} placeholder="RO #, customer, vehicle, plate…" /></div>
    ${rows.length ? html`<div class="list">${rows.map(r => html`<${RoCardRow} r=${r} />`)}</div>` : html`<${Empty}>No repair orders here.<//>`}`;
}

export function NewOrder() {
  useDB();
  const [q, setQ] = useState('');
  const [customerId, setCustomerId] = useState(new URLSearchParams(location.hash.split('?')[1] || '').get('customer') || '');
  const [modal, setModal] = useState(null);
  const ql = q.toLowerCase();
  const vehicles = all('vehicles');
  const customers = all('customers').filter(c => !ql || [customerName(c), c.company, c.phone, vehicles.filter(v => v.customerId === c.id).map(v => vehicleLabel(v) + ' ' + v.plate).join(' ')].join(' ').toLowerCase().includes(ql))
    .sort((a, b) => customerName(a).localeCompare(customerName(b))).slice(0, 30);
  const c = customerId && get('customers', customerId);
  const [vin, setVin] = useState('');
  const start = (vehicleId, cid = customerId) => {
    const ro = createOrder(cid, vehicleId);
    go('/orders/' + ro.id);
  };
  // Scanning the VIN finds a returning car instantly, or starts a new customer with the VIN filled in.
  const onVin = scanned => {
    setModal(null);
    const known = vehicles.find(x => (x.vin || '').toUpperCase() === scanned);
    if (known && get('customers', known.customerId)) {
      if (confirm(`Start an RO for ${vehicleLabel(known)} (${customerName(get('customers', known.customerId))})?`)) start(known.id, known.customerId);
      else setCustomerId(known.customerId);
      return;
    }
    setVin(scanned);
    setModal(customerId ? 'vehicle' : 'customer');
  };
  return html`
    <${PageHead} title="New repair order" sub=${c ? 'Step 2 of 2 · pick the vehicle' : 'Step 1 of 2 · pick the customer'} back="#/orders" />
    ${!c ? html`
      <div class="intake-actions">
        <button class="btn btn-primary" onClick=${() => setModal('scan')}><${Icon} name="scan" /> Scan VIN</button>
        <button class="btn" onClick=${() => setModal('customer')}><${Icon} name="plus" /> New customer</button>
      </div>
      <div class="row" style="margin-bottom:12px">
        <${SearchBox} value=${q} onInput=${setQ} placeholder="Returning? Search name, phone, vehicle, plate…" />
      </div>
      ${customers.length ? html`<div class="list">${customers.map(x => html`
        <button class="list-item" onClick=${() => setCustomerId(x.id)}>
          <div class="list-main"><div class="list-title">${customerName(x)}</div><div class="list-sub">${x.phone} · ${vehicles.filter(v => v.customerId === x.id).map(vehicleLabel).join(', ') || 'No vehicles'}</div></div>
        </button>`)}</div>` : html`<${Empty}>No match. Add a new customer.<//>`}
    ` : html`
      <div class="card">
        <div class="card-head"><div><h2>${customerName(c)}</h2><div class="muted small">${c.phone}</div></div><button class="btn btn-sm" onClick=${() => setCustomerId('')}>Change customer</button></div>
        <div class="list" style="box-shadow:none;border:1px solid var(--line)">
          ${vehicles.filter(v => v.customerId === c.id).map(v => html`
            <button class="list-item" onClick=${() => start(v.id)}><${Icon} name="car" />
              <div class="list-main"><div class="list-title">${vehicleLabel(v)}</div><div class="list-sub">${[v.plate, v.mileage && Number(v.mileage).toLocaleString() + ' mi'].filter(Boolean).join(' · ')}</div></div>
              <span class="btn btn-sm btn-primary">Start RO</span></button>`)}
        </div>
        <button class="btn" style="margin-top:12px" onClick=${() => setModal('vehicle')}><${Icon} name="plus" /> Add a vehicle</button>
      </div>`}
    ${modal === 'scan' && html`<${ScanModal} kind="vin" onClose=${() => setModal(null)} onResult=${onVin} />`}
    ${modal === 'customer' && html`<${CustomerForm} onClose=${() => setModal(m => m === 'customer' ? null : m)} onSaved=${x => { setCustomerId(x.id); setModal('vehicle'); }} />`}
    ${modal === 'vehicle' && html`<${VehicleForm} customerId=${customerId} initialVin=${vin} onClose=${() => { setModal(null); setVin(''); }} onSaved=${v => start(v.id, v.customerId)} />`}`;
}

function ApprovalSeg({ value, onChange }) {
  return html`<div class="seg seg-sm">${[['pending', 'Pending'], ['approved', 'Approved'], ['declined', 'Declined']].map(([k, l]) => html`
    <button class=${value === k ? 'on-' + k : ''} onClick=${() => onChange(k)}>${l}</button>`)}</div>`;
}

// One part line. Picking a store fills in that store's part number and your cost
// (from the price book / what you used last time); the dropdown shows each store's price.
// One part on a job: a plain card with one big button that walks it forward
// (Pick a store → Order it → Check it in → ✓ Here). Everything else is under Details.
function PartCard({ p, job, vehicle, roId, setPart, removePart, onPrice }) {
  const s = settings();
  const [open, setOpen] = useState(false);
  const [receiving, setReceiving] = useState(false);
  const qty = num(p.qty) || 1;
  const status = p.status || 'quoted';
  const opts = status === 'quoted' ? supplierOptions(p, job, vehicle || {}, roId) : [];
  const cheaper = p.supplier && opts.find(o => o.supplier !== p.supplier && o.cost > 0 && o.cost < num(p.cost) - 0.5);
  const switchTo = o => setPart({ supplier: o.supplier, partNumber: o.partNumber, brand: o.brand || p.brand, cost: o.cost, price: partPrice(o.cost) });
  const setPn = pn => {
    const hit = p.supplier && all('priceBook').find(x => x.supplier === p.supplier && x.partNumber.replace(/[^a-z0-9]/gi, '').toUpperCase() === pn.replace(/[^a-z0-9]/gi, '').toUpperCase());
    setPart(hit ? { partNumber: pn, cost: hit.cost, price: partPrice(hit.cost), brand: hit.brand || p.brand } : { partNumber: pn });
  };
  const stage = status === 'received' ? 'here' : status === 'ordered' ? 'ordered' : p.supplier ? 'ready' : 'nostore';
  return html`<div class=${'pcard pcard-' + stage}>
    ${receiving && html`<${ReceivePartModal} item=${{ r: get('ros', roId), j: job, p }} onClose=${() => setReceiving(false)} />`}
    <div class="pcard-top">
      <div class="pcard-main">
        <div class="pcard-name">${qty > 1 ? qty + ' × ' : ''}${p.brand} ${p.name || 'Part'}</div>
        <div class="small muted">${[p.partNumber && '#' + p.partNumber, p.supplier || 'No store picked'].filter(Boolean).join(' · ')}</div>
      </div>
      <div class="pcard-price">${money(num(p.price) * qty)}</div>
    </div>

    <div class="pcard-act">
      ${stage === 'nostore' && html`<button class="btn btn-primary pcard-go" onClick=${onPrice}><${Icon} name="search" size=${16} /> Find a store & price</button>`}
      ${stage === 'ready' && html`<button class="btn btn-primary pcard-go" onClick=${() => setPart({ status: 'ordered' })}><${Icon} name="box" size=${16} /> I ordered it</button>`}
      ${stage === 'ordered' && html`
        <span class="pcard-state">Ordered</span>
        <label class="pcard-eta">Arrives <input type="datetime-local" value=${p.eta || ''} onInput=${e => setPart({ eta: e.target.value })} /></label>
        <button class="btn btn-green pcard-go" onClick=${() => setReceiving(true)}><${Icon} name="check" size=${16} /> It's here – check it in</button>`}
      ${stage === 'here' && html`<span class=${'pcard-state ' + (p.mismatch ? 'warn-text' : 'good-text')}>${p.mismatch ? '⚠ Here – but box says #' + p.receivedPn : p.verified ? '✓ Here · part # matches' : '✓ Here'}</span>`}
      ${(stage === 'ready' || stage === 'ordered') && p.supplier && html`<${StoreCall} name=${p.supplier} compact part=${p} vehicle=${vehicle} />`}
    </div>
    ${cheaper && html`<button class="btn btn-ghost btn-sm pcard-cheaper" onClick=${() => switchTo(cheaper)}>💡 ${cheaper.supplier} has it for ${money(cheaper.cost)} (you pay ${money(p.cost)} at ${p.supplier}) – switch</button>`}

    <button class="btn btn-ghost btn-sm link-btn pcard-more" aria-expanded=${open} onClick=${() => setOpen(!open)}>${open ? 'Hide details' : 'Details'}</button>
    ${open && html`<div class="pcard-details grid grid-2">
      <${Field} label="Part name" span="3"><input value=${p.name} onInput=${e => setPart({ name: e.target.value })} /><//>
      <${Field} label="Brand"><input value=${p.brand || ''} onInput=${e => setPart({ brand: e.target.value })} /><//>
      <${Field} label="Part #"><input value=${p.partNumber} onInput=${e => setPn(e.target.value)} /><//>
      <${Field} label="Store"><select value=${p.supplier} onChange=${e => setPart({ supplier: e.target.value })}><option value="">—</option>
        ${s.suppliers.filter(x => x.enabled || x.name === p.supplier).map(x => html`<option value=${x.name}>${x.name}</option>`)}</select><//>
      <${Field} label="How many"><input type="number" inputMode="numeric" value=${p.qty} onInput=${e => setPart({ qty: e.target.value })} /><//>
      <${Field} label="You pay (each)"><input type="number" step="0.01" inputMode="decimal" value=${p.cost} onInput=${e => setPart({ cost: e.target.value, price: partPrice(e.target.value) })} onChange=${() => rememberPrice({ ...p })} /><//>
      <${Field} label="Customer pays (each)"><input type="number" step="0.01" inputMode="decimal" value=${p.price} onInput=${e => setPart({ price: e.target.value })} /><//>
      <${Field} label="Where it's at"><select value=${status} onChange=${e => e.target.value === 'received' ? (setReceiving(true), e.target.value = status) : setPart({ status: e.target.value })}>
        <option value="quoted">Not ordered yet</option><option value="ordered">Ordered</option><option value="received">Here</option></select><//>
      <div style="align-self:end;display:flex;gap:6px;justify-content:flex-end;flex-wrap:wrap">
        <button class="btn btn-sm" onClick=${onPrice}>Check other stores</button>
        <button class="btn btn-sm btn-danger" onClick=${() => confirm('Remove ' + (p.name || 'this part') + '?') && removePart()}><${Icon} name="trash" size=${14} /> Remove</button>
      </div>
    </div>`}
  </div>`;
}

function JobCard({ ro, job, vehicle, setJob, removeJob, openAddPart, startOpen }) {
  const [open, setOpen] = useState(!!startOpen);
  const t = jobTotals(job);
  const me = currentUserId();
  const s = settings();
  const running = (job.timeLogs || []).find(l => !l.end);
  const meIsTech = s.staff.find(p => p.id === me)?.role === 'tech';
  const toggleClock = () => {
    const logs = job.timeLogs || [];
    // A tech starting an unassigned job claims it (and gets a bay).
    if (!running && !job.techId && meIsTech) claimJob(ro.id, job.id, me);
    setJob(running ? { timeLogs: logs.map(l => l === running ? { ...l, end: new Date().toISOString() } : l) }
      : { timeLogs: [...logs, { techId: job.techId || me, start: new Date().toISOString() }] });
  };
  const plans = s.warrantyPlans || [];
  const planId = job.warrantyPlan || (plans.find(w => Number(w.months) === Number(job.warrantyMonths) && Number(w.miles) === Number(job.warrantyMiles))?.id) || 'custom';
  const pickPlan = id => {
    const w = plans.find(x => x.id === id);
    setJob(w ? { warrantyPlan: id, warrantyName: w.name, warrantyMonths: w.months, warrantyMiles: w.miles, warrantyCoverage: w.coverage || 'Parts & labor' } : { warrantyPlan: 'custom', warrantyName: '' });
  };
  const approved = job.approval === 'approved';
  const setApproval = a => {
    if (a === 'pending') return setJob({ approval: 'pending' });
    recordAuthorization(ro.id, { method: 'advisor', name: staffName(me) || 'Advisor', decisions: { [job.id]: a } });
  };
  const setPart = (pid, patch) => {
    if (patch.status === 'ordered') patch = { orderedAt: new Date().toISOString(), ...patch };
    if (patch.status === 'received') patch = { receivedAt: new Date().toISOString(), ...patch };
    setJob({ parts: job.parts.map(p => p.id === pid ? { ...p, ...patch } : p) });
  };
  const parts = job.parts || [];
  const tech = staffName(job.techId);
  return html`<div class=${'job' + (job.approval === 'declined' ? ' declined' : '') + (open ? ' open' : '')}>
    <div class="job-top">
      <label class="job-title" title="Tap to rename">
        <${Icon} name="pencil" size=${16} />
        <input value=${job.name} placeholder="Job name" aria-label="Job name" onInput=${e => setJob({ name: e.target.value })} />
      </label>
      <div class="job-total">${money(t.total)}</div>
      <button class=${'icon-btn chev' + (open ? ' up' : '')} data-tip=${open ? 'Hide this job’s details' : 'Show hours, tech, parts, notes and warranty for this job'} aria-label=${open ? 'Hide details' : 'Show details'} aria-expanded=${open} onClick=${() => setOpen(!open)}><${Icon} name="chevron" /></button>
    </div>
    <div class="job-meta">
      ${job.approval === 'pending' && html`
        <span class="state state-wait">Waiting for customer OK</span>
        <span class="spacer"></span>
        <button class="btn btn-sm btn-ok" onClick=${() => setApproval('approved')}>✓ Customer approved</button>
        <button class="btn btn-sm btn-no" onClick=${() => setApproval('declined')}>✕ Declined</button>`}
      ${job.approval === 'approved' && html`
        <span class="state state-ok">${job.done ? '✓ Done' : '✓ Approved'}</span>
        ${job.techId && staffPerson(job.techId) && html`<${Avatar} person=${staffPerson(job.techId)} size=${24} />`}
        <span class="small muted">${num(job.hours)} hr${tech ? ' · ' + tech : ''}${clockedHours(job) ? ' · ' + clockedHours(job) + ' hr clocked' : ''}</span>
        <span class="spacer"></span>
        ${!job.done && !job.techId && meIsTech && html`<button class="btn btn-sm" onClick=${() => claimJob(ro.id, job.id, me)}>Claim job</button>`}
        ${ro.bay && html`<span class="badge badge-slate">Bay ${ro.bay}</span>`}
        ${!job.done && html`<button class=${'btn btn-sm' + (running ? ' btn-green' : '')} onClick=${toggleClock}><${Icon} name=${running ? 'stop' : 'play'} size=${14} /> ${running ? 'Stop clock' : 'Start'}</button>
          <button class="btn btn-sm" onClick=${() => setJob({ done: true, doneAt: new Date().toISOString(), timeLogs: (job.timeLogs || []).map(l => l.end ? l : { ...l, end: new Date().toISOString() }) })}>✓ Done</button>`}`}
      ${job.approval === 'declined' && html`<span class="state state-no">Declined – don't do this job</span>`}
    </div>
    ${job.approval !== 'declined' && html`<${JobFluids} vehicle=${vehicle} jobName=${job.name} />`}
    ${job.approvalAt && job.approval !== 'pending' && html`<div class="small muted" style="margin-top:4px">${job.approval === 'approved' ? 'Approved' : 'Declined'} by ${job.approvalBy} · ${METHODS[job.approvalMethod] || job.approvalMethod} · ${fmtDateTime(job.approvalAt)}
      <button class="btn btn-ghost btn-sm link-btn" style="margin-left:6px" onClick=${() => confirm('Change this back to waiting for the customer?') && setJob({ approval: 'pending', done: false })}>Undo</button></div>`}
    ${open && html`<div class="job-body">
      <div class="grid grid-4">
        <${Field} label="Labor hours"><input type="number" step="0.1" inputMode="decimal" value=${job.hours} onInput=${e => setJob({ hours: e.target.value })} /><//>
        <${Field} label="Rate"><input type="number" inputMode="decimal" value=${job.rate} onInput=${e => setJob({ rate: e.target.value })} /><//>
        <${Field} label="Tech"><select value=${job.techId} onChange=${e => e.target.value ? claimJob(ro.id, job.id, e.target.value) : setJob({ techId: '' })}><option value="">—</option>${s.staff.map(p => html`<option value=${p.id}>${p.name}</option>`)}</select><//>
        <${Field} label="Labor"><div style="padding:10px 0;font-weight:700">${money(t.labor)}</div><//>
      </div>
      ${job.laborOpId && vehicle && html`<button class="btn btn-ghost btn-sm link-btn" onClick=${() => { saveVehicleTime(job.laborOpId, vehicle, job.hours); alert('Saved ' + job.hours + ' hr for ' + job.name + ' on every ' + vehicle.make + ' ' + vehicle.model + '.'); }}>
        Remember ${job.hours} hr for every ${vehicle.make} ${vehicle.model}</button>`}
      <div class="row between" style="margin:12px 0 6px"><strong>Parts</strong>
        <button class="btn btn-primary" onClick=${() => openAddPart()}><${Icon} name="plus" size=${16} /> Add part</button></div>
      ${parts.map(p => html`<${PartCard} key=${p.id} p=${p} job=${job} vehicle=${vehicle} roId=${ro.id} setPart=${patch => setPart(p.id, patch)}
        removePart=${() => setJob({ parts: parts.filter(x => x.id !== p.id) })} onPrice=${() => openAddPart(p)} />`)}
      ${!parts.length && html`<button class="empty empty-btn" onClick=${() => openAddPart()}>No parts yet – tap to add one</button>`}
      <div class="grid grid-3" style="margin-top:12px">
        <${Field} label="Notes (shown to customer)" span="3"><textarea rows="2" value=${job.notes} onInput=${e => setJob({ notes: e.target.value })} /><//>
        <${Field} label="Warranty" span="3">
          <select value=${planId} onChange=${e => pickPlan(e.target.value)}>
            ${plans.map(w => html`<option value=${w.id}>${w.name} – ${warrantyText(w)}</option>`)}
            <option value="custom">Custom…</option>
          </select><//>
        ${planId === 'custom' && html`
          <${Field} label="Warranty months"><input type="number" value=${job.warrantyMonths} onInput=${e => setJob({ warrantyMonths: e.target.value })} /><//>
          <${Field} label="Warranty miles"><input type="number" value=${job.warrantyMiles} onInput=${e => setJob({ warrantyMiles: e.target.value })} /><//>`}
        <div style="align-self:end;text-align:right" class=${planId === 'custom' ? '' : 'span-3'}><button class="btn btn-sm btn-danger" onClick=${() => confirm('Remove ' + job.name + '?') && removeJob()}>Remove job</button></div>
      </div>
    </div>`}
  </div>`;
}

function PaymentModal({ ro, onClose }) {
  const t = roTotals(ro);
  const [p, setP] = useState({ amount: Math.max(0, t.balance).toFixed(2), method: 'Card', note: '' });
  const save = () => {
    const amount = num(p.amount);
    if (!amount) return;
    const payments = [...(ro.payments || []), { id: uid(), amount, method: p.method, note: p.note, date: new Date().toISOString() }];
    const paidUp = round2(t.paid + amount) >= t.total;
    update('ros', ro.id, { payments });
    if (paidUp && ['invoiced', 'paid'].includes(ro.status)) markPaid(ro.id);
    onClose();
  };
  return html`<${Modal} title="Record payment" onClose=${onClose} footer=${html`<button class="btn" onClick=${onClose}>Cancel</button><button class="btn btn-green" onClick=${save}>Record ${money(p.amount)}</button>`}>
    <div class="grid grid-2">
      <${Field} label="Amount"><input type="number" step="0.01" inputMode="decimal" value=${p.amount} onInput=${e => setP({ ...p, amount: e.target.value })} /><//>
      <${Field} label="Method"><select value=${p.method} onChange=${e => setP({ ...p, method: e.target.value })}>${['Card', 'Cash', 'Check', 'Financing', 'Fleet account', 'Warranty company'].map(m => html`<option value=${m}>${m}</option>`)}</select><//>
      <${Field} label="Note (check #, last 4, etc.)" span="3"><input value=${p.note} onInput=${e => setP({ ...p, note: e.target.value })} /><//>
    </div>
    <p class="muted small">Balance due: ${money(t.balance)}. Card processing (tap-to-pay) connects through Stripe in a later phase. For now, run the card on your existing terminal and record it here.</p>
  <//>`;
}

const STEPS = [
  { id: 'estimate', label: 'Estimate', match: ['estimate', 'waiting_approval'] },
  { id: 'approved', label: 'Approved', match: ['approved'] },
  { id: 'in_progress', label: 'In progress', match: ['in_progress', 'waiting_parts'] },
  { id: 'ready', label: 'Ready', match: ['ready'] },
  { id: 'invoiced', label: 'Invoiced', match: ['invoiced'] },
  { id: 'paid', label: 'Paid', match: ['paid'] },
];

function Stepper({ ro, onPick }) {
  const cur = STEPS.findIndex(s => s.match.includes(ro.status));
  const sub = { waiting_approval: 'Waiting on customer', waiting_parts: 'Waiting on parts' }[ro.status];
  return html`<div class="stepper" role="list">${STEPS.map((s, i) => html`
    <button role="listitem" data-tip=${['Estimate – building the quote','Approved – customer said yes','In progress – being worked on','Ready – customer can pick up','Invoiced – bill created','Paid – closed out'][i] + '. Tap to move the repair order here.'} class=${'step' + (i < cur ? ' done' : i === cur ? ' current' : '')} onClick=${() => onPick(s.id)} aria-current=${i === cur ? 'step' : null}>
      <span class="step-dot">${i < cur ? '✓' : i + 1}</span><span class="step-label">${s.label}${i === cur && sub ? html`<small>${sub}</small>` : ''}</span>
    </button>`)}</div>`;
}

export function OrderDetail({ id }) {
  useDB();
  const ro = get('ros', id);
  // A brand-new RO opens straight into the check-in photo walk-around.
  const [modal, setModal] = useState(() => {
    try { if (sessionStorage.getItem('bayboard.walkaround') === id) { sessionStorage.removeItem('bayboard.walkaround'); return 'walk'; } } catch {}
    return null;
  });
  const [lastAdded, setLastAdded] = useState(null);
  const [showInfo, setShowInfo] = useState(false);
  if (!ro) return html`<${Empty}>Repair order not found. <a href="#/orders">Back</a><//>`;
  const c = get('customers', ro.customerId), v = get('vehicles', ro.vehicleId);
  const s = settings();
  const t = roTotals(ro);
  const set = patch => update('ros', id, patch);
  const setJob = (jid, patch) => update('ros', id, cur => ({ jobs: cur.jobs.map(j => j.id === jid ? { ...j, ...patch } : j) }));
  const warranties = v ? activeWarrantiesForVehicle(v.id) : [];
  const inspections = find('inspections', i => i.roId === id);
  const locked = ['invoiced', 'paid'].includes(ro.status);
  const pendingCount = ro.jobs.filter(j => j.approval === 'pending').length;
  const approvedCount = ro.jobs.filter(j => j.approval === 'approved').length;

  const addJob = info => {
    const j = newJob(info);
    if (ro.internal) j.approval = 'approved'; // lot car: no customer to approve
    j.techId = ro.techId || '';
    j.parts = partsFromLastTime(j, v, id);
    update('ros', id, cur => ({ jobs: [...cur.jobs, j], status: cur.status === 'estimate' && cur.jobs.length === 0 ? 'estimate' : cur.status }));
    setLastAdded(j.id);
    setModal(null);
  };
  const startInspection = type => { const i = createInspection(ro, type); go('/inspections/' + i.id); };
  const doInvoice = () => {
    if (!ro.jobs.length) { alert('Add at least one job first.'); return false; }
    if (!approvedCount) { alert('Nothing on this RO has been approved by the customer, so there is nothing to invoice.'); return false; }
    if (pendingCount && !confirm(pendingCount + ' job(s) are still pending approval and will be left off the invoice as declined. Continue?')) return false;
    invoiceOrder(get('ros', id));
    return true;
  };
  const setStatus = st => {
    if (['approved', 'in_progress', 'waiting_parts', 'ready'].includes(st) && !approvedCount) return alert('The customer has not approved any work on this RO yet. Get approval first.');
    if (st === 'invoiced' || st === 'paid') {
      if (!locked && !doInvoice()) return;
      if (st === 'paid') { if (roTotals(get('ros', id)).balance > 0.005) setModal('pay'); else markPaid(id); }
      return;
    }
    if (locked && !confirm('Re-open this invoiced RO?')) return;
    set({ status: st });
  };
  const del = () => { if (confirm('Delete RO #' + ro.number + '? This cannot be undone.')) { remove('ros', id); go('/orders'); } };

  // The one thing to do next.
  const approvalItems = [
    cloud() && { label: 'Text the customer a link', onClick: () => setModal('link') },
    { label: 'Customer signs on this iPad', href: '#/approve/' + id },
    { label: 'Customer said OK by phone', onClick: () => setModal('approve') },
  ];
  let next = null;
  if (!ro.jobs.length) next = { label: 'Add a job', onClick: () => setModal('labor') };
  else if (pendingCount) next = { label: 'Get approval (' + pendingCount + ')', items: approvalItems };
  else if (!approvedCount && !locked) next = null;
  else if (['estimate', 'waiting_approval', 'approved'].includes(ro.status)) next = { label: 'Start work', onClick: () => set({ status: 'in_progress' }) };
  else if (['in_progress', 'waiting_parts'].includes(ro.status)) next = { label: 'Ready for pickup', onClick: () => set({ status: 'ready' }) };
  else if (ro.status === 'ready') next = { label: 'Invoice & take payment', onClick: () => { if (doInvoice()) setModal('pay'); } };
  else if (t.balance > 0) next = { label: 'Take payment ' + money(t.balance), onClick: () => setModal('pay'), green: true };
  else next = { label: 'Print invoice', href: '#/print/' + id };

  const more = [
    { label: locked ? 'Print invoice' : 'Print estimate', href: '#/print/' + id },
    { label: 'Vehicle inspection', onClick: () => startInspection('inspection') },
    { label: 'Diagnostic report', onClick: () => startInspection('diagnostic') },
    { label: 'Import scan report', onClick: () => setModal('scan') },
    pendingCount && next?.items == null && { label: 'Get customer approval', onClick: () => setModal('approve') },
    ro.status === 'in_progress' && { label: 'Waiting on parts', onClick: () => set({ status: 'waiting_parts' }) },
    !locked && approvedCount && next?.label !== 'Invoice & take payment' && { label: 'Invoice now', onClick: doInvoice },
    t.balance > 0 && locked && !next?.green && { label: 'Take payment', onClick: () => setModal('pay') },
    { label: 'Delete RO', onClick: del, danger: true },
  ];

  return html`
    <div class="ro-head">
      <a class="back" href="#/orders" aria-label="Back"><${Icon} name="back" /></a>
      <div class="ro-title">
        <h1>RO #${ro.number} <span class="muted ro-total">${money(t.total)}</span></h1>
        <div class="sub">${vehicleLabel(v)} · <a href=${'#/customers/' + ro.customerId}>${customerName(c)}</a>${c?.phone ? html` · <a href=${phoneLink(c.phone)}>${c.phone}</a>` : ''}</div>
      </div>
      <div class="ro-actions">
        ${next && (next.items ? html`<${Menu} label=${next.label} primary items=${next.items} />`
          : next.href ? html`<a class="btn btn-primary" href=${next.href}>${next.label}</a>`
          : html`<button class=${'btn ' + (next.green ? 'btn-green' : 'btn-primary')} onClick=${next.onClick}>${next.label}</button>`)}
        <${Menu} label="More" items=${more} />
      </div>
    </div>
    <${Stepper} ro=${ro} onPick=${setStatus} />

    ${warranties.length > 0 && html`<div class="alert alert-green" style="margin-bottom:12px">
      <strong>Under warranty:</strong>
      ${warranties.map(w => html` <span class="nowrap">${w.jobName} (until ${fmtDate(warrantyStatus(w).expires)})</span>`)}
      <span class="small"> – check before charging for a related repair.</span>
    </div>`}

    <div class="layout-2">
      <div>
        ${ro.internal && html`<a class="alert lot-banner" href=${isManager() ? "#/inventory/" + ro.inventoryId : null}><${Icon} name="car" size=${18} /><span><strong>Lot car – recon${get("inventory", ro.inventoryId) ? " · stock #" + get("inventory", ro.inventoryId).stockNo : ""}.</strong> Parts at cost and labor go on this car's cost in Used cars, not shop sales. No customer approval needed.</span></a>`}
        ${(!locked || walkaroundCount(ro) > 0) && html`<${WalkaroundCard} ro=${ro} onOpen=${() => setModal('walk')} />`}
        <div class="card">
          <div class="row" style="flex-wrap:nowrap">
            <input class="concern" value=${ro.concern} placeholder="Customer concern – what's wrong?" aria-label="Customer concern" onInput=${e => set({ concern: e.target.value })} />
          </div>
          ${!locked && !ro.internal && html`<div class="ro-flags">
            <button class=${'flag-toggle flag-waiting' + (ro.waiting ? ' on' : '')} aria-pressed=${!!ro.waiting} onClick=${() => set({ waiting: !ro.waiting })}>
              <${Icon} name="users" size=${20} /><span><strong>${ro.waiting ? 'Customer is waiting' : 'Customer waiting?'}</strong><small>${ro.waiting ? 'In the lobby – tap to turn off' : 'Tap if they are waiting at the shop'}</small></span></button>
            <button class=${'flag-toggle flag-rush' + (ro.rush ? ' on' : '')} aria-pressed=${!!ro.rush} onClick=${() => set({ rush: !ro.rush })}>
              <${Icon} name="flag" size=${20} /><span><strong>${ro.rush ? 'Rush job' : 'Rush?'}</strong><small>${ro.rush ? 'Top of the queue – tap to turn off' : 'Moves it to the top of the queue'}</small></span></button>
          </div>`}
          ${locked && (ro.waiting || ro.rush) && html`<div class="ro-flags-static">${ro.waiting && html`<${Badge} color="red">Customer waiting<//>`} ${ro.rush && html`<${Badge} color="amber">Rush<//>`}</div>`}
          <div class="info-strip">
            <label><span>Bay</span><select value=${ro.bay} onChange=${e => set({ bay: e.target.value })}><option value="">—</option>${bayOptions().map(b => {
              const other = bayCar(b.id) && bayCar(b.id).id !== ro.id;
              return html`<option value=${b.id} disabled=${b.down && ro.bay !== b.id}>${b.id}${b.down ? ' (down)' : other ? ' (in use)' : ''}</option>`;
            })}</select></label>
            <label><span>Tech</span><select value=${ro.techId} onChange=${e => set({ techId: e.target.value })}><option value="">—</option>${s.staff.map(p => html`<option value=${p.id}>${p.name}</option>`)}</select></label>
            <label><span>Miles in</span><input type="number" inputMode="numeric" value=${ro.mileageIn} onInput=${e => set({ mileageIn: e.target.value })} /></label>
            <button class="btn btn-sm btn-ghost" onClick=${() => setShowInfo(!showInfo)}>${showInfo ? 'Less' : 'More info'}</button>
          </div>
          ${showInfo && html`<div class="info-strip">
            <label><span>Promised</span><input type="datetime-local" value=${(ro.promisedAt || '').slice(0, 16)} onInput=${e => set({ promisedAt: e.target.value })} /></label>
            <label><span>Miles out</span><input type="number" inputMode="numeric" value=${ro.mileageOut || ''} onInput=${e => set({ mileageOut: e.target.value })} /></label>
          </div>`}
        </div>

        <${FluidCard} vehicle=${v} compact />

        <div class="card">
          <div class="card-head">
            <h2>Jobs</h2>
            <div class="row">
              ${inspections.map(i => html`<a class="btn btn-sm btn-ghost" href=${'#/inspections/' + i.id}><${Icon} name="clipboard" size=${16} /> ${i.type === 'diagnostic' ? 'Diagnosis' : 'Inspection'}</a>`)}
              <button class="btn btn-sm btn-primary" onClick=${() => setModal('labor')}><${Icon} name="plus" size=${16} /> Add job</button>
            </div>
          </div>
          ${ro.jobs.length ? ro.jobs.map(j => html`<${JobCard} key=${j.id} ro=${ro} job=${j} vehicle=${v} startOpen=${j.id === lastAdded}
              setJob=${patch => setJob(j.id, patch)}
              removeJob=${() => update('ros', id, cur => ({ jobs: cur.jobs.filter(x => x.id !== j.id) }))}
              openAddPart=${part => setModal({ type: 'addpart', jobId: j.id, part })} />`)
            : html`<button class="empty empty-btn" onClick=${() => setModal('labor')}>+ Add the first job</button>`}
        </div>
      </div>

      <div>
        <div class="card">
          <table class="totals"><tbody>
            <tr><td>Labor (${t.hours} hr)</td><td class="right">${money(t.labor)}</td></tr>
            <tr><td>Parts</td><td class="right">${money(t.parts)}</td></tr>
            ${t.supplies > 0 && html`<tr><td>Shop supplies</td><td class="right">${money(t.supplies)}</td></tr>`}
            ${(ro.fees || []).map(f => html`<tr><td>${f.name}</td><td class="right">${money(f.amount)}</td></tr>`)}
            ${t.discount > 0 && html`<tr><td>Discount</td><td class="right">−${money(t.discount)}</td></tr>`}
            <tr><td>Tax</td><td class="right">${money(t.tax)}</td></tr>
            <tr class="grand"><td>Total</td><td class="right">${money(t.total)}</td></tr>
            ${t.paid > 0 && html`<tr><td>Paid</td><td class="right">${money(t.paid)}</td></tr><tr><td><strong>Balance</strong></td><td class="right"><strong>${money(t.balance)}</strong></td></tr>`}
          </tbody></table>
          ${pendingCount > 0 && html`<div class="small muted" style="margin-top:6px">Includes ${pendingCount} job(s) waiting on approval.</div>`}
          <details style="margin-top:10px"><summary class="small muted" style="cursor:pointer">Discount, fees, tax · profit ${money(t.grossProfit)}</summary>
            <div class="stack" style="margin-top:8px">
              <${Field} label="Discount ($)"><input type="number" value=${ro.discount} onInput=${e => set({ discount: e.target.value })} /><//>
              <label class="row small"><input type="checkbox" checked=${ro.noSupplies} onChange=${e => set({ noSupplies: e.target.checked })} /> No shop supplies charge</label>
              <label class="row small"><input type="checkbox" checked=${ro.taxExempt} onChange=${e => set({ taxExempt: e.target.checked })} /> Tax exempt</label>
              ${(ro.fees || []).map(f => html`<div class="row" style="flex-wrap:nowrap">
                <input value=${f.name} onInput=${e => set({ fees: ro.fees.map(x => x.id === f.id ? { ...x, name: e.target.value } : x) })} />
                <input type="number" style="width:100px" value=${f.amount} onInput=${e => set({ fees: ro.fees.map(x => x.id === f.id ? { ...x, amount: e.target.value } : x) })} />
                <button class="icon-btn" aria-label="Remove this fee" onClick=${() => set({ fees: ro.fees.filter(x => x.id !== f.id) })}><${Icon} name="trash" size=${16} /></button></div>`)}
              <button class="btn btn-sm" onClick=${() => set({ fees: [...(ro.fees || []), { id: uid(), name: 'Hazmat / disposal fee', amount: 5 }] })}>Add fee</button>
            </div>
          </details>
        </div>
        <${AuthorizationLog} ro=${ro} />
        <${ScanList} vehicleId=${ro.vehicleId} roId=${id} />
        ${(ro.payments || []).length > 0 && html`<div class="card"><h2 style="margin-bottom:8px">Payments</h2>
          ${ro.payments.map(p => html`<div class="row between small" style="padding:4px 0"><span>${fmtDateTime(p.date)} · ${p.method}${p.note ? ' · ' + p.note : ''}</span><strong>${money(p.amount)}</strong></div>`)}</div>`}
      </div>
    </div>

    ${modal === 'walk' && html`<${WalkaroundModal} ro=${ro} onClose=${() => setModal(null)} />`}
    ${modal === 'labor' && html`<${LaborPicker} vehicle=${v} onClose=${() => setModal(null)} onPick=${addJob} />`}
    ${modal === 'pay' && html`<${PaymentModal} ro=${get('ros', id)} onClose=${() => setModal(null)} />`}
    ${modal === 'approve' && html`<${RecordApprovalModal} ro=${ro} onClose=${() => setModal(null)} />`}
    ${modal === 'link' && html`<${SendLinkModal} ro=${ro} onClose=${() => setModal(null)} />`}
    ${modal === 'scan' && html`<${ScanImportModal} ro=${ro} onClose=${() => setModal(null)} />`}
    ${modal?.type === 'addpart' && html`<${AddPartModal} job=${ro.jobs.find(j => j.id === modal.jobId)} vehicle=${v} roId=${id} part=${modal.part}
        onClose=${() => setModal(null)}
        onAdd=${np => update('ros', id, cur => ({ jobs: cur.jobs.map(j => j.id !== modal.jobId ? j : { ...j,
          parts: modal.part ? (j.parts || []).map(x => x.id === modal.part.id ? { ...x, ...np, id: x.id } : x) : [...(j.parts || []), { ...np, id: uid() }] }) }))} />`}`;
}

export function PrintOrder({ id }) {
  useDB();
  const ro = get('ros', id);
  if (!ro) return html`<${Empty}>Not found<//>`;
  const s = settings(), c = get('customers', ro.customerId), v = get('vehicles', ro.vehicleId), t = roTotals(ro);
  const isInvoice = ['invoiced', 'paid'].includes(ro.status);
  const jobs = ro.jobs.filter(j => j.approval !== 'declined');
  const declined = ro.jobs.filter(j => j.approval === 'declined');
  return html`
    <div class="row no-print" style="margin-bottom:12px;max-width:860px;margin-inline:auto">
      <a class="btn" href=${'#/orders/' + id}><${Icon} name="back" /> Back</a><span class="spacer"></span>
      <button class="btn btn-primary" onClick=${() => window.print()}><${Icon} name="print" /> Print / save PDF</button>
    </div>
    <div class="doc">
      <div class="doc-head">
        <div>${s.logo && html`<img class="print-logo" src=${s.logo} alt="" />`}<h1>${s.shopName}</h1><div class="small">${s.address}</div><div class="small">${[s.phone, s.email].filter(Boolean).join(' · ')}</div></div>
        <div class="right"><h1>${isInvoice ? 'Invoice' : 'Estimate'} #${ro.number}</h1><div class="small">${fmtDate(ro.invoicedAt || ro.createdAt)}</div></div>
      </div>
      <div class="grid grid-2 small" style="margin-bottom:16px">
        <div><strong>${customerName(c)}</strong><div>${c?.phone}</div><div>${c?.email}</div><div>${c?.address}</div></div>
        <div><strong>${vehicleLabel(v)}</strong><div>${v?.engine}</div><div>VIN ${v?.vin || '—'} · Plate ${v?.plate || '—'}</div><div>Mileage in ${Number(ro.mileageIn || 0).toLocaleString()}${ro.mileageOut ? ' · out ' + Number(ro.mileageOut).toLocaleString() : ''}</div></div>
      </div>
      ${ro.concern && html`<p class="small"><strong>Customer concern:</strong> ${ro.concern}</p>`}
      <table>
        <thead><tr><th>Description</th><th class="right">Qty/Hrs</th><th class="right">Price</th><th class="right">Amount</th></tr></thead>
        <tbody>${jobs.map(j => html`
          <tr><td colspan="4" style="background:#f8fafc"><strong>${j.name}</strong>${!isInvoice && j.approval === 'pending' ? html` <span class="small muted">(recommended)</span>` : ''}${j.notes ? html`<div class="small">${j.notes}</div>` : ''}</td></tr>
          <tr><td style="padding-left:20px">Labor</td><td class="right">${j.hours}</td><td class="right">${money(j.rate)}</td><td class="right">${money(jobTotals(j).labor)}</td></tr>
          ${(j.parts || []).map(p => html`<tr><td style="padding-left:20px">${[p.brand, p.name].filter(Boolean).join(' ')} <span class="small muted">${p.partNumber}</span></td><td class="right">${p.qty}</td><td class="right">${money(p.price)}</td><td class="right">${money(num(p.price) * num(p.qty))}</td></tr>`)}`)}
        </tbody>
      </table>
      <table class="totals" style="max-width:320px;margin:16px 0 0 auto"><tbody>
        <tr><td>Labor</td><td class="right">${money(t.labor)}</td></tr>
        <tr><td>Parts</td><td class="right">${money(t.parts)}</td></tr>
        ${t.supplies > 0 && html`<tr><td>Shop supplies</td><td class="right">${money(t.supplies)}</td></tr>`}
        ${(ro.fees || []).map(f => html`<tr><td>${f.name}</td><td class="right">${money(f.amount)}</td></tr>`)}
        ${t.discount > 0 && html`<tr><td>Discount</td><td class="right">−${money(t.discount)}</td></tr>`}
        <tr><td>Tax</td><td class="right">${money(t.tax)}</td></tr>
        <tr class="grand"><td>Total</td><td class="right">${money(t.total)}</td></tr>
        ${t.paid > 0 && html`<tr><td>Paid</td><td class="right">${money(t.paid)}</td></tr><tr><td><strong>Balance due</strong></td><td class="right"><strong>${money(t.balance)}</strong></td></tr>`}
      </tbody></table>
      ${declined.length > 0 && html`<p class="small" style="margin-top:16px"><strong>Declined recommendations:</strong> ${declined.map(j => j.name).join(', ')}</p>`}
      <p class="small" style="margin-top:16px"><strong>Warranty:</strong> ${[...new Set(jobs.map(j => num(j.warrantyMonths) ? (j.warrantyName ? j.warrantyName + ' – ' : '') + warrantyText({ months: j.warrantyMonths, miles: j.warrantyMiles }) + (j.warrantyCoverage && j.warrantyCoverage !== 'Parts & labor' ? ' (' + j.warrantyCoverage.toLowerCase() + ')' : '') : null).filter(Boolean))].join('; ') || 'None'}. Parts and labor unless noted.</p>
      ${!isInvoice && html`<p class="small">This estimate is valid for 30 days. Customer authorization: ______________________ Date: __________</p>`}
    </div>`;
}
