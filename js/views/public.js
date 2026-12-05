// The page a customer sees when they open the estimate link the shop texted them.
// No login: the long random token in the link is what grants access, and the server
// only ever sends this one estimate (without the shop's part costs).
import { html, useState, useEffect } from 'htm/preact';
import { Field, Badge } from '../ui.js';
import { money, roTotals, jobTotals } from '../util.js';
import { SignaturePad, LineItem } from './approval.js';

const DEFAULTS = { taxRate: 0, taxLabor: false, shopSuppliesPct: 0, shopSuppliesMax: 0 };

export function PublicApproval({ backend, token }) {
  const [state, setState] = useState({ loading: true });
  const [decisions, setDecisions] = useState({});
  const [name, setName] = useState('');
  const [sig, setSig] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);

  async function load() {
    try {
      const d = await backend.rpc('public_estimate', { p_token: token });
      setState({ loading: false, data: d });
      if (d?.customer) setName([d.customer.firstName, d.customer.lastName].filter(Boolean).join(' '));
    } catch (e) { setState({ loading: false, error: e.message }); }
  }
  useEffect(() => { load(); }, []);

  if (state.loading) return html`<div class="boot">Loading your estimate…</div>`;
  const d = state.data;
  if (state.error || !d) return html`<div class="public"><div class="doc"><h1>Estimate not found</h1><p>This link is no longer valid. Please call the shop for an updated estimate.</p></div></div>`;
  if (d.expired) return html`<div class="public"><div class="doc"><h1>This link has expired</h1><p>Please call the shop and they'll send you a new one.</p></div></div>`;

  const s = { ...DEFAULTS, ...d.settings };
  const ro = d.ro;
  const pending = ro.jobs.filter(j => j.approval === 'pending');
  const decided = ro.jobs.filter(j => j.approval !== 'pending');
  const approvedNow = ro.jobs.filter(j => j.approval === 'approved' || decisions[j.id] === 'approved');
  const total = roTotals({ ...ro, jobs: approvedNow.map(j => ({ ...j, approval: 'approved' })) }, s).total;
  const undecided = pending.filter(j => !decisions[j.id]).length;
  const vehicle = [d.vehicle?.year, d.vehicle?.make, d.vehicle?.model, d.vehicle?.trim].filter(Boolean).join(' ');

  async function submit() {
    setError('');
    if (undecided) return setError('Please choose Approve or Decline for every item (' + undecided + ' left).');
    if (!name.trim()) return setError('Please enter your name.');
    const anyApproved = pending.some(j => decisions[j.id] === 'approved');
    if (anyApproved && !sig) return setError('Please sign to authorize the approved work.');
    setBusy(true);
    try {
      const r = await backend.rpc('public_approve', { p_token: token, p_decisions: decisions, p_name: name.trim(), p_signature: sig || '', p_total: total });
      setDone({ ...r, total });
    } catch (e) { setError(e.message); }
    setBusy(false);
  }

  if (done) return html`<div class="public"><div class="doc" style="text-align:center">
    <h1>Thank you!</h1>
    <p>${s.shopName} received your decision: <strong>${done.approved}</strong> approved, ${done.declined} declined.</p>
    ${done.approved > 0 && html`<p>Approved total: <strong>${money(done.total)}</strong></p>`}
    <p class="muted">We'll only do the work you approved, and we'll contact you before doing anything else.${s.phone ? ' Questions? Call ' + s.phone + '.' : ''}</p>
  </div></div>`;

  return html`<div class="public"><div class="doc approve-doc">
    <div class="doc-head">
      <div><h1>${s.shopName}</h1><div class="small">${[s.phone, s.address].filter(Boolean).join(' · ')}</div></div>
      <div class="right"><h1>Estimate #${ro.number}</h1><div class="small">${vehicle}</div></div>
    </div>
    ${pending.length ? html`
      <p>Please review each item and choose <strong>Approve</strong> or <strong>Decline</strong>. We will only do the work you approve.</p>
      ${pending.map(j => html`<${LineItem} key=${j.id} job=${j} decision=${decisions[j.id]} onDecide=${v => setDecisions({ ...decisions, [j.id]: v })} />`)}`
      : html`<div class="alert alert-green">Everything on this estimate has already been decided. Thank you!</div>`}
    ${decided.length > 0 && html`<h3 style="margin-top:16px">Already decided</h3>
      ${decided.map(j => html`<div class="row between small" style="padding:6px 0;border-bottom:1px solid var(--line)"><span>${j.name}</span>
        <span>${money(jobTotals(j).total)} <${Badge} color=${j.approval === 'approved' ? 'green' : 'gray'}>${j.approval === 'approved' ? 'Approved' : 'Declined'}<//></span></div>`)}`}
    ${pending.length > 0 && html`
      <div class="approve-total"><span>Approved total (incl. supplies & tax)</span><strong>${money(total)}</strong></div>
      <div class="stack" style="margin-top:12px">
        <${Field} label="Your name"><input value=${name} autoComplete="name" onInput=${e => setName(e.target.value)} /><//>
        <${SignaturePad} onChange=${setSig} />
        <p class="small muted" style="margin:0">By signing, I authorize ${s.shopName} to perform the approved work above. Additional work will not be performed without my approval.</p>
        ${error && html`<div class="note">${error}</div>`}
        <button class="btn btn-primary" style="min-height:52px;font-size:17px" disabled=${busy} onClick=${submit}>${busy ? 'Sending…' : 'Submit my decisions'}</button>
      </div>`}
  </div></div>`;
}
