// Job board: one prioritized work queue built from approved jobs, so nothing gets lost.
import { html, useState } from 'htm/preact';
import { useDB, all, get, update, settings, currentUserId } from '../db.js';
import { Icon, PageHead, Badge, Tabs, Modal, Field } from '../ui.js';
import { bayIds, bayInfo, bayCar, isDown, setBayDown, claimJob, bayOptions } from '../bays.js';
import { Avatar, staffPerson } from '../branding.js';
import { money, customerName, vehicleLabel, staffName, statusInfo, roTotals, OPEN_STATUSES, RO_STATUSES, fmtDateTime, fmtTime, sameDay, localDate } from '../util.js';

const ACTIVE = ['approved', 'in_progress', 'waiting_parts', 'estimate', 'waiting_approval'];

const ago = iso => {
  if (!iso) return '';
  const m = Math.round((Date.now() - new Date(iso)) / 60000);
  return m < 60 ? m + ' min' : m < 1440 ? Math.round(m / 60) + ' hr' : Math.round(m / 1440) + ' days';
};
const dueText = iso => sameDay(iso, new Date()) ? 'Due ' + fmtTime(iso) : 'Due ' + fmtDateTime(iso);

// Lower score = do it sooner: rush, customer waiting, promised time, safety items, then
// whoever has been waiting longest since approving.
function score(ro, job) {
  const now = Date.now();
  let s = ro.promisedAt ? new Date(ro.promisedAt).getTime() - now : 2 * 86400000;
  if (ro.rush) s -= 1e12;
  if (ro.waiting) s -= 4 * 3600000;
  if (job.priority === 'urgent') s -= 2 * 3600000;
  if (job.approvalAt) s -= (now - new Date(job.approvalAt).getTime()) * 0.5;
  return s;
}

function partsState(job) {
  const parts = job.parts || [];
  if (parts.some(p => (p.status || 'quoted') === 'quoted')) return { waiting: true, label: 'Order parts', color: 'red' };
  const ordered = parts.filter(p => p.status === 'ordered');
  if (ordered.length) {
    const eta = ordered.map(p => p.eta).filter(Boolean).sort().pop();
    return { waiting: true, label: eta ? 'Parts ' + (sameDay(eta, new Date()) ? fmtTime(eta) : fmtDateTime(eta)) : 'Parts ordered', color: 'orange' };
  }
  return parts.length ? { waiting: false, label: 'Parts here', color: 'green' } : null;
}

// Every approved, unfinished job on an open RO, sorted into stages.
export function workQueue(filterTech) {
  const items = [];
  for (const ro of all('ros')) {
    if (!ACTIVE.includes(ro.status)) continue;
    for (const job of ro.jobs || []) {
      if (job.approval !== 'approved' || job.done) continue;
      const techId = job.techId || ro.techId;
      if (filterTech && techId !== filterTech) continue;
      const running = (job.timeLogs || []).some(l => !l.end);
      const started = running || (job.timeLogs || []).length > 0;
      const parts = partsState(job);
      const stage = running || started ? 'doing' : parts?.waiting ? 'parts' : 'next';
      items.push({ ro, job, techId, running, parts, stage, score: score(ro, job) });
    }
  }
  return items.sort((a, b) => a.score - b.score);
}

function setJob(ro, jobId, patch) {
  update('ros', ro.id, cur => ({ jobs: cur.jobs.map(j => j.id === jobId ? { ...j, ...patch } : j) }));
}

function QueueRow({ it, rank }) {
  const { ro, job, running, parts } = it;
  const s = settings();
  const me = currentUserId();
  const v = get('vehicles', ro.vehicleId), c = get('customers', ro.customerId);
  const late = ro.promisedAt && new Date(ro.promisedAt) < new Date();
  const meIsTech = s.staff.find(p => p.id === me)?.role === 'tech';
  const clock = () => {
    const logs = job.timeLogs || [];
    const open = logs.find(l => !l.end);
    if (!open && !it.techId && meIsTech) claimJob(ro.id, job.id, me);
    setJob(ro, job.id, open ? { timeLogs: logs.map(l => l === open ? { ...l, end: new Date().toISOString() } : l) }
      : { timeLogs: [...logs, { techId: it.techId || me, start: new Date().toISOString() }] });
    if (!open && ['approved', 'estimate', 'waiting_approval'].includes(ro.status)) update('ros', ro.id, { status: 'in_progress' });
  };
  const done = () => {
    const logs = (job.timeLogs || []).map(l => l.end ? l : { ...l, end: new Date().toISOString() });
    setJob(ro, job.id, { done: true, doneAt: new Date().toISOString(), timeLogs: logs });
  };
  return html`<div class=${'q-row' + (running ? ' q-running' : '') + (ro.rush ? ' q-rush' : '')}>
    <div class="q-rank">${rank}</div>
    <a class="q-main" href=${'#/orders/' + ro.id}>
      <div class="q-title">${job.name}</div>
      <div class="q-sub">${vehicleLabel(v)} · ${customerName(c)} · RO #${ro.number}</div>
      <div class="q-chips">
        ${ro.rush && html`<${Badge} color="red">Rush<//>`}
        ${ro.waiting && html`<${Badge} color="red">Customer waiting<//>`}
        ${ro.promisedAt && html`<${Badge} color=${late ? 'red' : 'blue'}>${late ? 'Late – ' : ''}${dueText(ro.promisedAt)}<//>`}
        ${job.priority === 'urgent' && html`<${Badge} color="amber">Safety<//>`}
        ${parts && html`<${Badge} color=${parts.color}>${parts.label}<//>`}
        ${job.approvalAt && html`<span class="small muted">approved ${ago(job.approvalAt)} ago</span>`}
      </div>
    </a>
    <div class="q-actions">
      ${it.techId && staffPerson(it.techId) && html`<${Avatar} person=${staffPerson(it.techId)} size=${34} />`}
      ${!it.techId && meIsTech ? html`<button class="btn btn-sm btn-primary q-claim" onClick=${() => claimJob(ro.id, job.id, me)}>Claim</button>`
        : html`<select class="q-tech" value=${it.techId || ''} aria-label="Tech" onChange=${e => e.target.value ? claimJob(ro.id, job.id, e.target.value) : setJob(ro, job.id, { techId: '' })}>
          <option value="">Assign tech</option>${s.staff.map(p => html`<option value=${p.id}>${p.name}</option>`)}
        </select>`}
      <select class="q-bay" value=${ro.bay || ''} aria-label="Bay" onChange=${e => update('ros', ro.id, { bay: e.target.value })}>
        <option value="">No bay</option>${bayOptions().map(b => html`<option value=${b.id} disabled=${b.down && ro.bay !== b.id}>Bay ${b.id}${b.down ? ' (down)' : bayCar(b.id) && bayCar(b.id).id !== ro.id ? ' (in use)' : ''}</option>`)}
      </select>
      <button class=${'btn btn-sm' + (running ? ' btn-green' : '')} data-tip=${running ? 'Pause the clock on this job (it keeps the time so far).' : 'Start the clock on this job – tracks your time for tech efficiency.'} onClick=${clock}><${Icon} name=${running ? 'stop' : 'play'} size=${14} /> ${running ? 'Stop' : 'Start'}</button>
      <button class="btn btn-sm" data-tip="Job finished – stops the clock and moves it off the queue." onClick=${done}>✓ Done</button>
      <button class=${'icon-btn' + (ro.rush ? ' rush-on' : '')} data-tip=${ro.rush ? 'RUSH is on – this car is at the top of the queue. Tap to turn it off.' : 'Rush – tap to move this car to the top of the queue.'} data-tip-tap aria-label=${ro.rush ? 'Turn off rush' : 'Mark as rush'} onClick=${() => update('ros', ro.id, { rush: !ro.rush })}><${Icon} name="flag" size=${18} /></button>
    </div>
  </div>`;
}

function Group({ title, hint, items, start }) {
  if (!items.length) return null;
  return html`<section class="q-group">
    <div class="q-group-head"><h2>${title} <span class="muted">${items.length}</span></h2>${hint && html`<span class="small muted">${hint}</span>`}</div>
    ${items.map((it, i) => html`<${QueueRow} key=${it.job.id} it=${it} rank=${start + i + 1} />`)}
  </section>`;
}

function RoLine({ ro, action }) {
  const v = get('vehicles', ro.vehicleId), c = get('customers', ro.customerId);
  return html`<div class="q-row q-simple">
    <a class="q-main" href=${'#/orders/' + ro.id}>
      <div class="q-title">${vehicleLabel(v)}</div>
      <div class="q-sub">${customerName(c)}${c?.phone ? ' · ' + c.phone : ''} · RO #${ro.number} · ${money(roTotals(ro).total)}</div>
    </a>
    <div class="q-actions">${action}</div>
  </div>`;
}

function OldColumns({ open }) {
  return html`<div class="columns">${RO_STATUSES.filter(st => OPEN_STATUSES.includes(st.id)).map(st => {
    const list = open.filter(r => r.status === st.id).sort((a, b) => (a.promisedAt || 'z').localeCompare(b.promisedAt || 'z'));
    return html`<div class="column">
      <div class="column-head"><span>${st.label}</span><span class="muted">${list.length}</span></div>
      ${list.map(r => html`<a class="ro-card" href=${'#/orders/' + r.id}>
        <div class="row between"><span class="small muted">#${r.number}${r.bay ? ' · Bay ' + r.bay : ''}</span><strong class="small">${money(roTotals(r).total)}</strong></div>
        <div class="veh">${vehicleLabel(get('vehicles', r.vehicleId))}</div>
        <div class="meta">${customerName(get('customers', r.customerId))}</div></a>`)}
    </div>`;
  })}</div>`;
}

// Tap a bay: see the car in it, move a car in or out, or mark the bay down.
function BayModal({ bay, onClose }) {
  useDB();
  const r = bayCar(bay), down = isDown(bay), info = bayInfo(bay);
  const [note, setNote] = useState('');
  const waiting = all('ros').filter(x => ACTIVE.includes(x.status) && !x.bay)
    .sort((a, b) => (b.rush ? 1 : 0) - (a.rush ? 1 : 0) || (a.promisedAt || 'z').localeCompare(b.promisedAt || 'z'));
  return html`<${Modal} title=${'Bay ' + bay} onClose=${onClose}>
    ${down ? html`<div class="alert alert-red"><strong>This bay is down.</strong>${info.note ? ' ' + info.note : ''}
        <div class="small">Since ${fmtDateTime(info.since)}. No jobs are assigned here until it's back up.</div></div>
      <button class="btn btn-green btn-block" style="margin-top:12px" onClick=${() => { setBayDown(bay, false); onClose(); }}>Bay is fixed – open it back up</button>`
    : html`
      ${r ? html`<div class="card" style="box-shadow:none;border:1px solid var(--line)">
          <div class="small muted">In this bay</div>
          <div class="q-title">${vehicleLabel(get('vehicles', r.vehicleId))}</div>
          <div class="small">${customerName(get('customers', r.customerId))} · RO #${r.number} · ${staffName(r.techId) || 'No tech'}</div>
          <div class="row" style="margin-top:8px"><a class="btn btn-sm btn-primary" href=${'#/orders/' + r.id} onClick=${onClose}>Open RO</a>
            <button class="btn btn-sm" onClick=${() => update('ros', r.id, { bay: '' })}>Move car out of bay</button></div>
        </div>`
      : html`<div class="field-label" style="margin-bottom:6px">Put a car in this bay</div>
        ${waiting.length ? html`<div class="list" style="box-shadow:none;border:1px solid var(--line)">${waiting.slice(0, 8).map(x => html`
          <button class="list-item" onClick=${() => { update('ros', x.id, { bay }); onClose(); }}>
            <div class="list-main"><div class="list-title">${vehicleLabel(get('vehicles', x.vehicleId))}</div>
            <div class="list-sub">RO #${x.number} · ${customerName(get('customers', x.customerId))}${x.rush ? ' · RUSH' : ''}</div></div>
            <span class="btn btn-sm">Put in bay ${bay}</span></button>`)}</div>`
          : html`<p class="small muted">No open ROs waiting for a bay.</p>`}`}
      <div style="margin-top:16px;border-top:1px solid var(--line);padding-top:12px">
        <div class="field-label">Bay down? (lift broken, being serviced)</div>
        <div class="row" style="margin-top:6px;flex-wrap:nowrap">
          <input value=${note} placeholder="What's wrong (optional)" onInput=${e => setNote(e.target.value)} />
          <button class="btn btn-danger" onClick=${() => {
            if (r && !confirm('A car is in this bay. Mark it down anyway? The car stays on its RO but leaves the bay.')) return;
            if (r) update('ros', r.id, { bay: '' });
            setBayDown(bay, true, note.trim()); onClose();
          }}><${Icon} name="lock" size=${16} /> Mark down</button>
        </div>
      </div>`}
  <//>`;
}

export function Board() {
  useDB();
  const s = settings();
  const me = currentUserId();
  const meStaff = s.staff.find(p => p.id === me);
  const [mine, setMine] = useState(meStaff?.role === 'tech');
  const [view, setView] = useState('queue');
  const [bayModal, setBayModal] = useState(null);
  const q = workQueue(mine ? me : null);
  const doing = q.filter(i => i.stage === 'doing'), next = q.filter(i => i.stage === 'next'), parts = q.filter(i => i.stage === 'parts');
  const ros = all('ros');
  const open = ros.filter(r => OPEN_STATUSES.includes(r.status));
  // ROs where every approved job is done but the car isn't marked ready yet.
  const finished = open.filter(r => ACTIVE.includes(r.status) && (r.jobs || []).some(j => j.approval === 'approved') && (r.jobs || []).filter(j => j.approval === 'approved').every(j => j.done) && !(r.jobs || []).some(j => j.approval === 'pending'));
  const ready = ros.filter(r => r.status === 'ready');
  const awaiting = open.filter(r => (r.jobs || []).some(j => j.approval === 'pending'));

  return html`
    <${PageHead} title="Job board" sub=${new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}>
      <label class="row small"><input type="checkbox" checked=${mine} onChange=${e => setMine(e.target.checked)} /> Only my work</label>
      <a class="btn btn-primary" href="#/orders/new"><${Icon} name="plus" /> New RO</a>
    <//>
    <div class="bay-strip">${bayIds().map(bay => {
      const r = bayCar(bay), down = isDown(bay);
      return html`<button class=${'bay-chip' + (down ? ' down' : r ? ' busy' : '')} onClick=${() => setBayModal(bay)}>
        <strong>Bay ${bay}</strong>${down ? html`<${Icon} name="lock" size=${14} />` : ''}
        <span>${down ? 'Down' + (bayInfo(bay).note ? ' – ' + bayInfo(bay).note : '') : r ? vehicleLabel(get('vehicles', r.vehicleId)).split(' ').slice(1, 3).join(' ') + ' · ' + (staffName(r.techId) || 'No tech') : 'Open'}</span>
      </button>`;
    })}</div>
    <div class="board-tabs" role="tablist">${[
      { id: 'queue', label: 'Work queue', count: q.length },
      { id: 'approval', label: 'Needs customer OK', count: awaiting.length },
      { id: 'pickup', label: 'Ready for pickup', count: ready.length + finished.length },
      { id: 'status', label: 'All by status', count: open.length },
    ].map(t => html`<button role="tab" aria-selected=${view === t.id} class=${'board-tab' + (view === t.id ? ' active' : '')} onClick=${() => setView(t.id)}>
      <span class="bt-count">${t.count}</span><span class="bt-label">${t.label}</span></button>`)}</div>
    ${bayModal && html`<${BayModal} bay=${bayModal} onClose=${() => setBayModal(null)} />`}

    ${view === 'queue' && html`
      ${!q.length && html`<div class="empty">No approved work waiting${mine ? ' for you' : ''}. Approved jobs show up here in priority order.</div>`}
      <${Group} title="In progress" items=${doing} start=${0} />
      <${Group} title="Up next" hint="Highest priority first: rush, customer waiting, due time, then longest waiting" items=${next} start=${doing.length} />
      <${Group} title="Waiting on parts" items=${parts} start=${doing.length + next.length} />`}

    ${view === 'approval' && (awaiting.length ? html`<section class="q-group">${awaiting.map(r => html`<${RoLine} key=${r.id} ro=${r}
        action=${html`<span class="badge badge-amber">${r.jobs.filter(j => j.approval === 'pending').length} to approve</span><a class="btn btn-sm" href=${'#/orders/' + r.id}>Open</a>`} />`)}</section>`
      : html`<div class="empty">Nothing waiting on customers.</div>`)}

    ${view === 'pickup' && (finished.length || ready.length ? html`
      ${finished.length > 0 && html`<section class="q-group"><div class="q-group-head"><h2>Work finished <span class="muted">${finished.length}</span></h2></div>
        ${finished.map(r => html`<${RoLine} key=${r.id} ro=${r} action=${html`<button class="btn btn-sm btn-primary" onClick=${() => update('ros', r.id, { status: 'ready' })}>Mark ready for pickup</button>`} />`)}</section>`}
      ${ready.length > 0 && html`<section class="q-group"><div class="q-group-head"><h2>Ready for pickup <span class="muted">${ready.length}</span></h2></div>
        ${ready.map(r => html`<${RoLine} key=${r.id} ro=${r} action=${html`<a class="btn btn-sm btn-green" href=${'#/orders/' + r.id}>Invoice & pay</a>`} />`)}</section>`}`
      : html`<div class="empty">No cars ready yet.</div>`)}

    ${view === 'status' && html`<${OldColumns} open=${open} />`}`;
}
