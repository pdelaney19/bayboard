// Customer authorization: the customer approves or declines each estimate line.
// The shop only works on approved lines (techs can't clock in on anything else).
import { html, useState, useRef, useEffect } from 'htm/preact';
import { useDB, get, update, settings, savePhoto, uid, currentUserId } from '../db.js';
import { Icon, Modal, Field, Empty, Photo, Badge } from '../ui.js';
import { money, num, jobTotals, roTotals, customerName, vehicleLabel, fmtDateTime, staffName, go } from '../util.js';
import { randomToken, approvalUrl, cloud } from '../cloud.js';

export const METHODS = { in_person: 'In person (signed)', online: 'Customer approved from text link (signed)', phone: 'Phone call', text: 'Text message', email: 'Email', advisor: 'Marked by advisor' };

// Text the customer a link to approve/decline each line from their own phone.
// Opens Messages on the iPhone/iPad with the text filled in (sent from the shop
// device's own number), or copies / shares the link.
export function SendLinkModal({ ro, onClose }) {
  const c = get('customers', ro.customerId), v = get('vehicles', ro.vehicleId), s = settings();
  const [token] = useState(() => {
    const valid = ro.publicToken && (!ro.publicTokenExpires || new Date(ro.publicTokenExpires) > new Date());
    if (valid) return ro.publicToken;
    const t = randomToken();
    update('ros', ro.id, cur => ({ publicToken: t, publicTokenExpires: new Date(Date.now() + 14 * 86400000).toISOString(), status: cur.status === 'estimate' ? 'waiting_approval' : cur.status }));
    return t;
  });
  const [copied, setCopied] = useState(false);
  const url = approvalUrl(token);
  const pendingTotal = roTotals({ ...ro, jobs: ro.jobs.filter(j => j.approval !== 'declined') }).total;
  const msg = `Hi ${c?.firstName || ''}, this is ${s.shopName}. Your estimate for the ${[v?.year, v?.make, v?.model].filter(Boolean).join(' ')} is ready (${money(pendingTotal)}). Please review and approve or decline each item here: ${url}`;
  const phone = (c?.phone || '').replace(/[^\d+]/g, '');
  const ios = /iPad|iPhone|iPod|Macintosh/.test(navigator.userAgent);
  const smsHref = `sms:${phone}${ios ? '&' : '?'}body=${encodeURIComponent(msg)}`;
  const local = /^(localhost|127\.|\[::1\])/.test(location.hostname);
  const copy = async () => { try { await navigator.clipboard.writeText(msg); setCopied(true); } catch { prompt('Copy this message:', msg); } };
  const logSent = () => update('ros', ro.id, cur => ({ linkSentAt: new Date().toISOString(), linkSentBy: staffName(currentUserId()) }));
  return html`<${Modal} title="Send estimate for approval" onClose=${onClose}>
    <div class="stack">
      ${local && html`<div class="note">You're running BayBoard on this computer only (localhost), so customers can't open this link yet. It works once the app is published online.</div>`}
      <div><div class="field-label">Message</div><div class="card" style="box-shadow:none;border:1px solid var(--line);font-size:14px">${msg}</div></div>
      ${!c?.textOptIn && html`<div class="note">This customer isn't marked "OK to text". Check before texting.</div>`}
      <div class="grid grid-2">
        <a class="btn btn-primary" href=${smsHref} onClick=${logSent}>Text ${c?.phone || 'customer'}</a>
        <button class="btn" onClick=${() => { copy(); logSent(); }}>${copied ? 'Copied!' : 'Copy message'}</button>
        ${navigator.share && html`<button class="btn" onClick=${() => { navigator.share({ text: msg }).then(logSent).catch(() => {}); }}>Share…</button>`}
        ${c?.email && html`<a class="btn" href=${'mailto:' + c.email + '?subject=' + encodeURIComponent('Your estimate from ' + s.shopName) + '&body=' + encodeURIComponent(msg)} onClick=${logSent}>Email</a>`}
      </div>
      <p class="small muted" style="margin:0">The link works for 14 days. The customer sees prices but never your part costs. Their decisions and signature appear on this RO automatically.</p>
    </div>
  <//>`;
}

export function recordAuthorization(roId, { method, name, decisions, signatureId = '', notes = '' }) {
  const ro = get('ros', roId);
  const now = new Date().toISOString();
  const jobs = ro.jobs.map(j => decisions[j.id] ? { ...j, approval: decisions[j.id], approvalAt: now, approvalMethod: method, approvalBy: name } : j);
  const tmp = { ...ro, jobs };
  const approvedIds = jobs.filter(j => decisions[j.id] === 'approved').map(j => j.id);
  const declinedIds = jobs.filter(j => decisions[j.id] === 'declined').map(j => j.id);
  const entry = {
    id: uid(), date: now, method, name, notes, signatureId, approvedIds, declinedIds,
    approvedTotal: roTotals({ ...tmp, jobs: jobs.filter(j => j.approval === 'approved') }).total,
    recordedBy: currentUserId(),
  };
  const anyApproved = jobs.some(j => j.approval === 'approved');
  const anyPending = jobs.some(j => j.approval === 'pending');
  let status = ro.status;
  if (['estimate', 'waiting_approval'].includes(ro.status)) status = anyPending ? 'waiting_approval' : anyApproved ? 'approved' : ro.status;
  update('ros', roId, { jobs, status, authorizations: [...(ro.authorizations || []), entry] });
  return entry;
}

export function SignaturePad({ onChange }) {
  const ref = useRef();
  const drawing = useRef(false);
  const dirty = useRef(false);
  useEffect(() => {
    const c = ref.current;
    const ratio = window.devicePixelRatio || 1;
    c.width = c.offsetWidth * ratio; c.height = c.offsetHeight * ratio;
    const ctx = c.getContext('2d');
    ctx.scale(ratio, ratio); ctx.lineWidth = 2.5; ctx.lineCap = 'round'; ctx.strokeStyle = '#0f172a';
  }, []);
  const pos = e => { const r = ref.current.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const down = e => { e.preventDefault(); ref.current.setPointerCapture(e.pointerId); drawing.current = true; const ctx = ref.current.getContext('2d'); ctx.beginPath(); ctx.moveTo(...pos(e)); };
  const move = e => { if (!drawing.current) return; const ctx = ref.current.getContext('2d'); ctx.lineTo(...pos(e)); ctx.stroke(); dirty.current = true; };
  const up = () => { if (!drawing.current) return; drawing.current = false; onChange(dirty.current ? ref.current.toDataURL('image/png') : null); };
  const clear = () => { const c = ref.current; c.getContext('2d').clearRect(0, 0, c.width, c.height); dirty.current = false; onChange(null); };
  return html`<div>
    <canvas ref=${ref} class="sigpad" onPointerDown=${down} onPointerMove=${move} onPointerUp=${up} onPointerLeave=${up}></canvas>
    <div class="row between small"><span class="muted">Sign above with your finger</span><button class="btn btn-sm btn-ghost" onClick=${clear}>Clear</button></div>
  </div>`;
}

export function LineItem({ job, decision, onDecide }) {
  const t = jobTotals(job);
  return html`<div class=${'approve-line ' + (decision || 'undecided')}>
    <div class="row between" style="align-items:flex-start">
      <div style="flex:1;min-width:180px">
        <div class="job-name">${job.name}</div>
        ${job.priority === 'urgent' && html`<${Badge} color="red">Safety – recommended now<//>`}
        ${job.priority === 'attention' && html`<${Badge} color="amber">Recommended soon<//>`}
        ${job.notes && html`<div class="small" style="margin-top:4px">${job.notes}</div>`}
        <div class="small muted" style="margin-top:4px">Labor ${money(t.labor)}${(job.parts || []).length ? ' · Parts ' + money(t.parts) + ' (' + job.parts.map(p => p.name).filter(Boolean).join(', ') + ')' : ''}</div>
      </div>
      <div class="right"><div style="font-size:20px;font-weight:700">${money(t.total)}</div></div>
    </div>
    <div class="approve-buttons">
      <button class=${'btn' + (decision === 'approved' ? ' btn-green' : '')} onClick=${() => onDecide('approved')}>✓ Approve</button>
      <button class=${'btn' + (decision === 'declined' ? ' btn-danger on' : '')} onClick=${() => onDecide('declined')}>✕ Decline</button>
    </div>
  </div>`;
}

// Full-screen page to hand the iPad to the customer.
export function CustomerApproval({ id }) {
  useDB();
  const ro = get('ros', id);
  const [decisions, setDecisions] = useState(() => Object.fromEntries((ro?.jobs || []).filter(j => j.approval !== 'pending').map(j => [j.id, j.approval])));
  const [name, setName] = useState(() => customerName(get('customers', ro?.customerId)));
  const [sig, setSig] = useState(null);
  const [done, setDone] = useState(null);
  if (!ro) return html`<${Empty}>Not found<//>`;
  const s = settings(), c = get('customers', ro.customerId), v = get('vehicles', ro.vehicleId);
  const jobs = ro.jobs;
  const approvedJobs = jobs.filter(j => decisions[j.id] === 'approved');
  const approvedTotal = roTotals({ ...ro, jobs: approvedJobs.map(j => ({ ...j, approval: 'approved' })) }).total;
  const undecided = jobs.filter(j => !decisions[j.id]).length;

  async function submit() {
    if (undecided) return alert('Please approve or decline every line (' + undecided + ' left).');
    if (approvedJobs.length && !sig) return alert('Please sign to authorize the approved work.');
    const signatureId = sig ? await savePhoto(sig) : '';
    setDone(recordAuthorization(id, { method: 'in_person', name, decisions, signatureId }));
  }

  if (done) return html`<div class="doc" style="text-align:center">
    <h1>Thank you${name ? ', ' + name.split(' ')[0] : ''}!</h1>
    <p>You approved <strong>${done.approvedIds.length}</strong> item(s) totaling <strong>${money(done.approvedTotal)}</strong> and declined ${done.declinedIds.length}.</p>
    <p class="muted">We will only perform the work you approved. We'll contact you before doing anything else.</p>
    <a class="btn btn-primary no-print" href=${'#/orders/' + id}>Return to shop view</a>
  </div>`;

  return html`<div class="doc approve-doc">
    <div class="doc-head">
      <div>${s.logo && html`<img class="print-logo" src=${s.logo} alt="" />`}<h1>${s.shopName}</h1><div class="small">${s.phone}</div></div>
      <div class="right"><h1>Estimate #${ro.number}</h1><div class="small">${vehicleLabel(v)}</div><div class="small">${customerName(c)}</div></div>
    </div>
    <p>Please review each recommended repair and choose <strong>Approve</strong> or <strong>Decline</strong>. We will only do the work you approve.</p>
    <div class="row no-print" style="margin-bottom:10px">
      <button class="btn btn-sm" onClick=${() => setDecisions(Object.fromEntries(jobs.map(j => [j.id, 'approved'])))}>Approve all</button>
      <button class="btn btn-sm" onClick=${() => setDecisions(Object.fromEntries(jobs.map(j => [j.id, 'declined'])))}>Decline all</button>
    </div>
    ${jobs.map(j => html`<${LineItem} key=${j.id} job=${j} decision=${decisions[j.id]} onDecide=${d => setDecisions({ ...decisions, [j.id]: d })} />`)}
    <div class="approve-total">
      <span>Approved total (incl. supplies & tax)</span><strong>${money(approvedTotal)}</strong>
    </div>
    <div class="grid grid-2" style="margin-top:16px">
      <${Field} label="Your name"><input value=${name} onInput=${e => setName(e.target.value)} /><//>
      <div></div>
      <div class="span-3"><${SignaturePad} onChange=${setSig} /></div>
    </div>
    <p class="small muted">By signing, I authorize ${s.shopName} to perform the approved work above. Additional work will not be performed without my approval.</p>
    <div class="row no-print">
      <a class="btn" href=${'#/orders/' + id}>Cancel</a><span class="spacer"></span>
      <button class="btn btn-primary" style="min-width:200px" onClick=${submit}>Submit decisions</button>
    </div>
  </div>`;
}

// For approvals taken by phone/text: advisor records exactly what was approved.
export function RecordApprovalModal({ ro, onClose }) {
  const c = get('customers', ro.customerId);
  const [method, setMethod] = useState('phone');
  const [name, setName] = useState(customerName(c));
  const [notes, setNotes] = useState('');
  const [decisions, setDecisions] = useState(Object.fromEntries(ro.jobs.filter(j => j.approval === 'pending').map(j => [j.id, ''])));
  const pending = ro.jobs.filter(j => j.approval === 'pending');
  const save = () => {
    const d = Object.fromEntries(Object.entries(decisions).filter(([, v]) => v));
    if (!Object.keys(d).length) return alert('Mark at least one line approved or declined.');
    recordAuthorization(ro.id, { method, name, decisions: d, notes: notes + (notes ? ' · ' : '') + 'Recorded by ' + staffName(currentUserId()) });
    onClose();
  };
  return html`<${Modal} title="Record customer approval" onClose=${onClose} footer=${html`<button class="btn" onClick=${onClose}>Cancel</button><button class="btn btn-primary" onClick=${save}>Save approval</button>`}>
    <div class="stack">
      <div class="grid grid-2">
        <${Field} label="How did they approve?"><select value=${method} onChange=${e => setMethod(e.target.value)}>${Object.entries(METHODS).filter(([k]) => !['in_person', 'advisor'].includes(k)).map(([k, l]) => html`<option value=${k}>${l}</option>`)}</select><//>
        <${Field} label="Who approved"><input value=${name} onInput=${e => setName(e.target.value)} /><//>
      </div>
      ${pending.length ? pending.map(j => html`<div class="row between" style="border-bottom:1px solid var(--line);padding:6px 0">
        <div><strong>${j.name}</strong><div class="small muted">${money(jobTotals(j).total)}</div></div>
        <div class="seg">
          <button class=${decisions[j.id] === 'approved' ? 'on-approved' : ''} onClick=${() => setDecisions({ ...decisions, [j.id]: 'approved' })}>Approved</button>
          <button class=${decisions[j.id] === 'declined' ? 'on-declined' : ''} onClick=${() => setDecisions({ ...decisions, [j.id]: 'declined' })}>Declined</button>
        </div></div>`) : html`<p class="muted">No lines are waiting for approval.</p>`}
      <${Field} label="Notes (time of call, what was discussed)"><input value=${notes} onInput=${e => setNotes(e.target.value)} /><//>
    </div>
  <//>`;
}

export function AuthorizationLog({ ro }) {
  const log = ro.authorizations || [];
  if (!log.length) return null;
  const jobName = id => (ro.jobs.find(j => j.id === id) || {}).name || 'removed line';
  return html`<div class="card"><h2 style="margin-bottom:8px">Customer authorizations</h2>
    ${log.slice().reverse().map(a => html`<div style="border-bottom:1px solid var(--line);padding:8px 0" class="small">
      <div class="row between"><strong>${METHODS[a.method] || a.method}</strong><span class="muted">${fmtDateTime(a.date)}</span></div>
      <div>${a.name}${a.approvedIds.length ? html` approved <strong>${a.approvedIds.map(jobName).join(', ')}</strong>` : ''}${a.declinedIds.length ? html`; declined ${a.declinedIds.map(jobName).join(', ')}` : ''}</div>
      ${a.approvedIds.length > 0 && html`<div class="muted">Approved total ${money(a.approvedTotal)}</div>`}
      ${a.notes && html`<div class="muted">${a.notes}</div>`}
      ${a.signatureId && html`<div class="sig-thumb"><${Photo} id=${a.signatureId} /></div>`}
      ${a.signatureData && html`<div class="sig-thumb"><div class="thumb"><img src=${a.signatureData} alt="Customer signature" /></div></div>`}
    </div>`)}
  </div>`;
}
