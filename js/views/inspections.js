import { html, useState } from 'htm/preact';
import { useDB, all, get, put, update, remove, uid, settings, currentUserId, deletePhoto } from '../db.js';
import { Icon, PageHead, Empty, Badge, Photo, PhotoButton, Tabs, Field, SearchBox } from '../ui.js';
import { newInspectionItems } from '../seed.js';
import { recordAuthorization } from './approval.js';
import { customerName, vehicleLabel, fmtDate, fmtDateTime, staffName, money, jobTotals, go } from '../util.js';

export function createInspection(ro, type = 'inspection') {
  return put('inspections', {
    type, roId: ro.id, customerId: ro.customerId, vehicleId: ro.vehicleId, techId: ro.techId || currentUserId(),
    title: type === 'diagnostic' ? 'Diagnostic report' : 'Digital vehicle inspection',
    items: type === 'diagnostic' ? [] : newInspectionItems(),
    complaint: type === 'diagnostic' ? ro.concern || '' : '', cause: '', correction: '', codes: [], tests: [], photoIds: [],
    summary: '', status: 'in_progress',
  });
}

const STATUS = {
  good: { label: 'Good', color: 'green' },
  attention: { label: 'Needs attention soon', color: 'amber' },
  urgent: { label: 'Needs immediate attention', color: 'red' },
  na: { label: 'Not inspected', color: 'gray' },
};

function Light({ value, onChange }) {
  const b = (k, cls, label) => html`<button class=${cls + (value === k ? ' on' : '')} aria-label=${STATUS[k].label} aria-pressed=${value === k} onClick=${() => onChange(value === k ? '' : k)}>${label}</button>`;
  return html`<div class="light">${b('good', 'g', 'OK')}${b('attention', 'y', 'Soon')}${b('urgent', 'r', 'Now')}${b('na', 'na', 'N/A')}</div>`;
}

function ItemRow({ item, onChange, onRemove }) {
  const [open, setOpen] = useState(!!(item.notes || item.photoIds?.length));
  const showDetail = open || item.status === 'attention' || item.status === 'urgent';
  return html`<div class="insp-item">
    <div class="insp-row">
      <div class="insp-name">
        ${onRemove ? html`<input value=${item.name} placeholder="Finding (e.g. Leaking valve cover gasket)" onInput=${e => onChange({ name: e.target.value })} />` : item.name}
      </div>
      <${Light} value=${item.status} onChange=${s => onChange({ status: s })} />
      <button class="icon-btn" aria-label="Notes and photos" data-tip="Add a note or photos for this item (shows on the customer report)." onClick=${() => setOpen(!open)}><${Icon} name="camera" size=${18} /></button>
      ${onRemove && html`<button class="icon-btn" aria-label="Remove" onClick=${onRemove}><${Icon} name="trash" size=${18} /></button>`}
    </div>
    ${showDetail && html`<div style="margin-top:8px">
      <div class="grid grid-3">
        <${Field} label="Notes for customer" span="2"><input value=${item.notes} placeholder="What you found and why it matters" onInput=${e => onChange({ notes: e.target.value })} /><//>
        <${Field} label="Measurement"><input value=${item.measurement || ''} placeholder="e.g. 3mm, 4/32" onInput=${e => onChange({ measurement: e.target.value })} /><//>
      </div>
      <div class="thumbs">
        ${(item.photoIds || []).map(pid => html`<${Photo} key=${pid} id=${pid} onRemove=${() => { deletePhoto(pid); onChange({ photoIds: item.photoIds.filter(x => x !== pid) }); }} />`)}
        <${PhotoButton} onAdd=${ids => onChange({ photoIds: [...(item.photoIds || []), ...ids] })} />
      </div>
    </div>`}
  </div>`;
}

// Turn red/yellow findings into jobs on the repair order.
function addFindingsToRO(insp) {
  const ro = get('ros', insp.roId);
  if (!ro) return alert('This inspection is not linked to a repair order.');
  const s = settings();
  const ops = all('laborOps');
  const findings = insp.items.filter(i => (i.status === 'attention' || i.status === 'urgent') && !i.jobId && i.name);
  if (!findings.length) return alert('No new yellow or red items to add.');
  const jobs = [];
  const items = insp.items.map(i => {
    if (!findings.includes(i)) return i;
    const op = ops.find(o => o.name.toLowerCase().includes(i.name.toLowerCase().split(' ').slice(-1)[0]));
    const job = {
      id: uid(), name: 'Repair: ' + i.name, laborOpId: '', hours: op ? op.hours : 1, rate: s.laborRate,
      techId: ro.techId || '', approval: 'pending', parts: [], quotes: [], notes: i.notes, timeLogs: [],
      warrantyMonths: s.warrantyMonths, warrantyMiles: s.warrantyMiles, fromInspection: insp.id, priority: i.status,
    };
    jobs.push(job);
    return { ...i, jobId: job.id };
  });
  update('ros', ro.id, cur => ({ jobs: [...cur.jobs, ...jobs], status: cur.status === 'estimate' ? 'waiting_approval' : cur.status }));
  update('inspections', insp.id, { items });
  alert(jobs.length + ' recommended job(s) added to RO #' + ro.number + '. Price them out on the repair order.');
}

export function InspectionEdit({ id }) {
  useDB();
  const insp = get('inspections', id);
  const [section, setSection] = useState('All');
  if (!insp) return html`<${Empty}>Inspection not found. <a href="#/inspections">Back</a><//>`;
  const v = get('vehicles', insp.vehicleId), c = get('customers', insp.customerId), ro = get('ros', insp.roId);
  const set = patch => update('inspections', id, patch);
  const setItem = (iid, patch) => update('inspections', id, cur => ({ items: cur.items.map(i => i.id === iid ? { ...i, ...patch } : i) }));
  const isDiag = insp.type === 'diagnostic';
  const sections = ['All', ...new Set(insp.items.map(i => i.section))];
  const items = insp.items.filter(i => section === 'All' || i.section === section);
  const counts = k => insp.items.filter(i => i.status === k).length;
  const done = insp.items.filter(i => i.status).length;

  return html`
    <${PageHead} title=${insp.title} sub=${vehicleLabel(v) + ' · ' + customerName(c) + (ro ? ' · RO #' + ro.number : '')} back=${ro ? '#/orders/' + ro.id : '#/inspections'}>
      <a class="btn" href=${'#/report/' + id}><${Icon} name="print" /> Customer report</a>
      ${ro && html`<button class="btn btn-primary" onClick=${() => addFindingsToRO(get('inspections', id))}>Add findings to estimate</button>`}
    <//>
    <div class="kpis">
      <div class="kpi"><div class="kpi-label">Good</div><div class="kpi-value" style="color:var(--good)">${counts('good')}</div></div>
      <div class="kpi"><div class="kpi-label">Soon</div><div class="kpi-value" style="color:var(--warn)">${counts('attention')}</div></div>
      <div class="kpi"><div class="kpi-label">Now</div><div class="kpi-value" style="color:var(--bad)">${counts('urgent')}</div></div>
      ${!isDiag && html`<div class="kpi"><div class="kpi-label">Progress</div><div class="kpi-value">${done}/${insp.items.length}</div></div>`}
    </div>

    ${isDiag && html`<div class="card">
      <h2 style="margin-bottom:10px">Diagnosis</h2>
      <div class="grid grid-2">
        <${Field} label="Complaint (what the customer reported)" span="3"><textarea value=${insp.complaint} onInput=${e => set({ complaint: e.target.value })} /><//>
        <${Field} label="Cause (what you found)" span="3"><textarea value=${insp.cause} onInput=${e => set({ cause: e.target.value })} /><//>
        <${Field} label="Correction (what fixes it)" span="3"><textarea value=${insp.correction} onInput=${e => set({ correction: e.target.value })} /><//>
      </div>
      <h3 style="margin-top:14px">Trouble codes</h3>
      ${insp.codes.map(cd => html`<div class="row" style="flex-wrap:nowrap;margin-bottom:6px">
        <input style="width:110px;text-transform:uppercase" value=${cd.code} placeholder="P0301" onInput=${e => set({ codes: insp.codes.map(x => x.id === cd.id ? { ...x, code: e.target.value.toUpperCase() } : x) })} />
        <input value=${cd.desc} placeholder="Description" onInput=${e => set({ codes: insp.codes.map(x => x.id === cd.id ? { ...x, desc: e.target.value } : x) })} />
        <select style="width:130px" value=${cd.state || 'current'} onChange=${e => set({ codes: insp.codes.map(x => x.id === cd.id ? { ...x, state: e.target.value } : x) })}><option value="current">Current</option><option value="pending">Pending</option><option value="history">History</option></select>
        <button class="icon-btn" aria-label="Remove this code" onClick=${() => set({ codes: insp.codes.filter(x => x.id !== cd.id) })}><${Icon} name="trash" size=${16} /></button></div>`)}
      <button class="btn btn-sm" onClick=${() => set({ codes: [...insp.codes, { id: uid(), code: '', desc: '', state: 'current' }] })}><${Icon} name="plus" size=${16} /> Add code</button>
      <h3 style="margin-top:14px">Tests performed</h3>
      ${insp.tests.map(t => html`<div class="row" style="flex-wrap:nowrap;margin-bottom:6px">
        <input value=${t.name} placeholder="Test (e.g. Fuel pressure)" onInput=${e => set({ tests: insp.tests.map(x => x.id === t.id ? { ...x, name: e.target.value } : x) })} />
        <input value=${t.result} placeholder="Result (e.g. 38 psi, spec 55–62)" onInput=${e => set({ tests: insp.tests.map(x => x.id === t.id ? { ...x, result: e.target.value } : x) })} />
        <button class="icon-btn" aria-label="Remove this test" onClick=${() => set({ tests: insp.tests.filter(x => x.id !== t.id) })}><${Icon} name="trash" size=${16} /></button></div>`)}
      <button class="btn btn-sm" onClick=${() => set({ tests: [...insp.tests, { id: uid(), name: '', result: '' }] })}><${Icon} name="plus" size=${16} /> Add test</button>
      <h3 style="margin-top:14px">Photos</h3>
      <div class="thumbs">
        ${insp.photoIds.map(pid => html`<${Photo} key=${pid} id=${pid} onRemove=${() => { deletePhoto(pid); set({ photoIds: insp.photoIds.filter(x => x !== pid) }); }} />`)}
        <${PhotoButton} onAdd=${ids => set({ photoIds: [...insp.photoIds, ...ids] })} />
      </div>
    </div>`}

    <div class="card">
      <div class="card-head"><h2>${isDiag ? 'Findings & recommendations' : 'Checklist'}</h2>
        ${isDiag && html`<button class="btn btn-sm" onClick=${() => set({ items: [...insp.items, { id: uid(), section: 'Findings', name: '', status: 'urgent', notes: '', photoIds: [], measurement: '' }] })}><${Icon} name="plus" size=${16} /> Add finding</button>`}
      </div>
      ${!isDiag && html`<${Tabs} value=${section} onChange=${setSection} tabs=${sections.map(s => ({ id: s, label: s }))} />`}
      ${items.length ? items.map((it, idx) => html`
        ${!isDiag && section === 'All' && (idx === 0 || items[idx - 1].section !== it.section) && html`<h3 style="margin:14px 0 0">${it.section}</h3>`}
        <${ItemRow} key=${it.id} item=${it} onChange=${p => setItem(it.id, p)} onRemove=${isDiag ? () => set({ items: insp.items.filter(x => x.id !== it.id) }) : null} />`)
        : html`<p class="muted">No findings yet.</p>`}
      ${!isDiag && html`<button class="btn btn-sm" style="margin-top:10px" onClick=${() => {
        const name = prompt('Item to add'); if (name) set({ items: [...insp.items, { id: uid(), section: section === 'All' ? 'Other' : section, name, status: '', notes: '', photoIds: [], measurement: '' }] });
      }}><${Icon} name="plus" size=${16} /> Add item</button>`}
    </div>

    <div class="card">
      <${Field} label="Summary for the customer"><textarea value=${insp.summary} placeholder="Overall condition and what you recommend first" onInput=${e => set({ summary: e.target.value })} /><//>
      <div class="row" style="margin-top:10px">
        <${Field} label="Technician"><select value=${insp.techId} onChange=${e => set({ techId: e.target.value })}>${settings().staff.map(p => html`<option value=${p.id}>${p.name}</option>`)}</select><//>
        <span class="spacer"></span>
        <button class=${'btn ' + (insp.status === 'complete' ? '' : 'btn-green')} onClick=${() => set({ status: insp.status === 'complete' ? 'in_progress' : 'complete', completedAt: new Date().toISOString() })}>
          ${insp.status === 'complete' ? 'Reopen' : 'Mark complete'}</button>
        <button class="btn btn-danger" onClick=${() => { if (confirm('Delete this ' + (isDiag ? 'report' : 'inspection') + '?')) { remove('inspections', id); go(ro ? '/orders/' + ro.id : '/inspections'); } }}>Delete</button>
      </div>
    </div>`;
}

export function InspectionsList() {
  useDB();
  const [q, setQ] = useState('');
  const ql = q.toLowerCase();
  const rows = all('inspections')
    .filter(i => !ql || [i.title, customerName(get('customers', i.customerId)), vehicleLabel(get('vehicles', i.vehicleId))].join(' ').toLowerCase().includes(ql))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return html`
    <${PageHead} title="Inspections & diagnostic reports" sub="Start one from a repair order" />
    <div class="row" style="margin-bottom:12px"><${SearchBox} value=${q} onInput=${setQ} placeholder="Search customer or vehicle" /></div>
    ${rows.length ? html`<div class="list">${rows.map(i => {
      const red = i.items.filter(x => x.status === 'urgent').length, yel = i.items.filter(x => x.status === 'attention').length;
      return html`<a class="list-item" href=${'#/inspections/' + i.id}>
        <${Icon} name=${i.type === 'diagnostic' ? 'search' : 'clipboard'} />
        <div class="list-main"><div class="list-title">${i.title} · ${vehicleLabel(get('vehicles', i.vehicleId))}</div>
          <div class="list-sub">${customerName(get('customers', i.customerId))} · ${staffName(i.techId)} · ${fmtDate(i.createdAt)}</div></div>
        <div class="row">${red > 0 && html`<${Badge} color="red">${red} now<//>`}${yel > 0 && html`<${Badge} color="amber">${yel} soon<//>`}
          <${Badge} color=${i.status === 'complete' ? 'green' : 'slate'}>${i.status === 'complete' ? 'Complete' : 'In progress'}<//></div>
      </a>`;
    })}</div>` : html`<${Empty}>No inspections yet. Open a repair order and tap <strong>Inspection</strong> or <strong>Diagnostic report</strong>.<//>`}`;
}

// Customer-facing report: color-coded findings with photos. Approve/decline in person
// (or print / save as PDF to send).
export function InspectionReport({ id }) {
  useDB();
  const [lightbox, setLightbox] = useState(null);
  const insp = get('inspections', id);
  if (!insp) return html`<${Empty}>Not found<//>`;
  const s = settings(), v = get('vehicles', insp.vehicleId), c = get('customers', insp.customerId), ro = get('ros', insp.roId);
  const order = ['urgent', 'attention', 'good'];
  const shown = insp.items.filter(i => order.includes(i.status)).sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
  const setApproval = (jobId, approval) => recordAuthorization(ro.id, { method: 'in_person', name: customerName(c), decisions: { [jobId]: approval } });
  return html`
    <div class="row no-print" style="margin-bottom:12px;max-width:860px;margin-inline:auto">
      <a class="btn" href=${'#/inspections/' + id}><${Icon} name="back" /> Back</a><span class="spacer"></span>
      <button class="btn btn-primary" onClick=${() => window.print()}><${Icon} name="print" /> Print / save PDF</button>
    </div>
    <div class="doc">
      <div class="doc-head">
        <div>${s.logo && html`<img class="print-logo" src=${s.logo} alt="" />`}<h1>${s.shopName}</h1><div class="small">${[s.phone, s.address].filter(Boolean).join(' · ')}</div></div>
        <div class="right"><h1>${insp.title}</h1><div class="small">${fmtDateTime(insp.completedAt || insp.createdAt)} · ${staffName(insp.techId)}</div></div>
      </div>
      <div class="grid grid-2 small" style="margin-bottom:12px">
        <div><strong>${customerName(c)}</strong></div>
        <div><strong>${vehicleLabel(v)}</strong> ${v?.mileage ? '· ' + Number(v.mileage).toLocaleString() + ' mi' : ''}</div>
      </div>
      ${insp.summary && html`<div class="alert" style="margin-bottom:12px">${insp.summary}</div>`}
      ${insp.type === 'diagnostic' && html`<div class="stack" style="margin-bottom:12px">
        ${insp.complaint && html`<div><strong>Complaint:</strong> ${insp.complaint}</div>`}
        ${insp.cause && html`<div><strong>Cause:</strong> ${insp.cause}</div>`}
        ${insp.correction && html`<div><strong>Correction:</strong> ${insp.correction}</div>`}
        ${insp.codes.length > 0 && html`<div><strong>Trouble codes:</strong> ${insp.codes.map(cd => html`<div class="small">${cd.code} – ${cd.desc} (${cd.state})</div>`)}</div>`}
        ${insp.tests.length > 0 && html`<div><strong>Tests:</strong> ${insp.tests.map(t => html`<div class="small">${t.name}: ${t.result}</div>`)}</div>`}
        ${insp.photoIds.length > 0 && html`<div class="thumbs report-photos">${insp.photoIds.map(p => html`<${Photo} id=${p} onOpen=${setLightbox} />`)}</div>`}
      </div>`}
      ${shown.map(i => {
        const job = ro && i.jobId && ro.jobs.find(j => j.id === i.jobId);
        return html`<div class="insp-item">
          <div class="row between">
            <div class="row"><span class=${'dot dot-' + i.status}></span><strong>${i.name}</strong>${i.measurement ? html`<span class="muted small">(${i.measurement})</span>` : ''}</div>
            <${Badge} color=${STATUS[i.status].color}>${STATUS[i.status].label}<//>
          </div>
          ${i.notes && html`<div class="small" style="margin:4px 0 0 20px">${i.notes}</div>`}
          ${(i.photoIds || []).length > 0 && html`<div class="thumbs report-photos" style="margin-left:20px">${i.photoIds.map(p => html`<${Photo} id=${p} onOpen=${setLightbox} />`)}</div>`}
          ${job && html`<div class="row" style="margin:8px 0 0 20px">
            <span class="small">Estimate: <strong>${money(jobTotals(job).total)}</strong></span>
            <span class="spacer"></span>
            <span class="no-print row">
              <button class=${'btn btn-sm' + (job.approval === 'approved' ? ' btn-green' : '')} onClick=${() => setApproval(job.id, 'approved')}>Approve</button>
              <button class=${'btn btn-sm' + (job.approval === 'declined' ? ' btn-danger' : '')} onClick=${() => setApproval(job.id, 'declined')}>Decline</button>
            </span>
            <span class="small">${job.approval === 'approved' ? '✓ Approved' : job.approval === 'declined' ? 'Declined' : ''}</span>
          </div>`}
        </div>`;
      })}
      ${!shown.length && html`<p class="muted">No items recorded yet.</p>`}
    </div>
    ${lightbox && html`<div class="modal-backdrop" onClick=${() => setLightbox(null)}><img src=${lightbox} style="max-width:100%;max-height:90vh;border-radius:8px" alt="Photo" /></div>`}`;
}
