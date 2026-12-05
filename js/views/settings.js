import { html, useState, useEffect } from 'htm/preact';
import { useDB, settings, saveSettings, uid, exportAll, importAll, wipeAll, currentUserId, setCurrentUser, put, isCloud, getSessionUser } from '../db.js';
import { Icon, PageHead, Field, Badge } from '../ui.js';
import { download, fmtDateTime } from '../util.js';
import { seedLaborGuide, seedDemo } from '../seed.js';
import { ScanSettings } from './scans.js';
import { cloud } from '../cloud.js';
import { cloudConfig, saveCloudConfig } from '../config.js';
import { useSyncStatus, SyncBadge, flush, pull } from '../sync.js';
import { bayIds, bayInfo, setBayDown } from '../bays.js';

// Everything not on the bottom bar, as a grid of big buttons.
export function MorePage({ nav }) {
  return html`<${PageHead} title="More">
      ${isCloud() && html`<span class="small muted more-who"><${SyncBadge} /> ${getSessionUser().name}</span>`}
    <//>
    <div class="more-grid">${nav.filter(n => !n.mobile).map(n => html`
      <a class="more-tile" href=${'#/' + n.path}><${Icon} name=${n.icon} size=${26} /><span>${n.short || n.label}</span></a>`)}</div>`;
}

function WarrantyPlans({ s }) {
  const plans = s.warrantyPlans || [];
  const set = list => saveSettings({ warrantyPlans: list });
  const edit = (id, patch) => set(plans.map(w => w.id === id ? { ...w, ...patch } : w));
  const makeDefault = id => set([plans.find(w => w.id === id), ...plans.filter(w => w.id !== id)]);
  return html`<div class="card">
    <div class="card-head"><div><h2>Warranty options</h2><div class="small muted">Picked per job on the RO. The first one is the default for new jobs. Miles 0 = unlimited; months 0 = no warranty.</div></div>
      <button class="btn btn-sm" onClick=${() => set([...plans, { id: uid(), name: 'New warranty', months: 12, miles: 12000 }])}><${Icon} name="plus" size=${16} /> Add option</button></div>
    <div class="wplans">${plans.map((w, i) => html`<div class="wplan">
      <input class="wp-name" value=${w.name} aria-label="Warranty name" onChange=${e => edit(w.id, { name: e.target.value })} />
      <label class="wp-num"><span>Months</span><input type="number" inputMode="numeric" value=${w.months} onChange=${e => edit(w.id, { months: Number(e.target.value) || 0 })} /></label>
      <label class="wp-num"><span>Miles</span><input type="number" inputMode="numeric" value=${w.miles} onChange=${e => edit(w.id, { miles: Number(e.target.value) || 0 })} /></label>
      <label class="wp-num"><span>Covers</span><select value=${w.coverage || 'Parts & labor'} onChange=${e => edit(w.id, { coverage: e.target.value })}>${['Parts & labor', 'Parts only', 'Labor only'].map(o => html`<option value=${o}>${o}</option>`)}</select></label>
      <div class="wp-actions">
        ${i === 0 ? html`<${Badge} color="green">Default<//>` : html`<button class="btn btn-sm btn-ghost" onClick=${() => makeDefault(w.id)}>Make default</button>`}
        ${plans.length > 1 && html`<button class="icon-btn" aria-label="Remove" onClick=${() => confirm('Remove "' + w.name + '"? Jobs that already use it keep their warranty.') && set(plans.filter(x => x.id !== w.id))}><${Icon} name="trash" size=${16} /></button>`}
      </div>
    </div>`)}</div>
  </div>`;
}

function BaysCard({ s }) {
  return html`<div class="card">
    <div class="card-head"><div><h2>Bays</h2><div class="small muted">Mark a bay down when a lift is broken. Nothing gets assigned to it until it's back up.</div></div></div>
    <div class="grid grid-3"><${Num} label="Number of bays" k="bays" s=${s} /></div>
    <div class="list" style="box-shadow:none;border:1px solid var(--line);margin-top:10px">${bayIds().map(id => {
      const info = bayInfo(id);
      return html`<div class="list-item">
        <div class="list-main"><div class="list-title">Bay ${id}</div><div class="list-sub">${info.down ? 'Down' + (info.note ? ' – ' + info.note : '') : 'Open for work'}${s.staff.filter(p => p.bay === id).map(p => ' · ' + p.name + "'s bay").join('')}</div></div>
        ${info.down ? html`<button class="btn btn-sm btn-green" onClick=${() => setBayDown(id, false)}>Open it back up</button>`
          : html`<button class="btn btn-sm" onClick=${() => { const n = prompt('Why is bay ' + id + ' down? (optional)'); if (n !== null) setBayDown(id, true, n.trim()); }}><${Icon} name="lock" size=${14} /> Mark down</button>`}
      </div>`;
    })}</div>
  </div>`;
}

// Connection + shop + logins (cloud mode), or how to connect (single-device mode).
function CloudCard() {
  const c = cloud();
  const st = useSyncStatus();
  const [members, setMembers] = useState(null);
  const [code, setCode] = useState(c?.membership.joinCode);
  const [form, setForm] = useState({ url: '', key: '' });
  const manager = c?.membership.role === 'manager';
  const loadMembers = () => c && c.backend.members().then(setMembers).catch(e => setMembers({ error: e.message }));
  useEffect(() => { loadMembers(); }, []);

  if (!c) return html`<div class="card">
    <h2 style="margin-bottom:6px">Cloud (share data across devices)</h2>
    <p class="small muted" style="margin-top:0">This device is in single-device mode. Connect it to your shop's Supabase project so every iPhone, iPad and computer shares the same live data. Setup steps are in SETUP.md.</p>
    <div class="grid grid-2">
      <${Field} label="Supabase Project URL"><input placeholder="https://xxxx.supabase.co" value=${form.url} onInput=${e => setForm({ ...form, url: e.target.value.trim() })} /><//>
      <${Field} label="Supabase anon public key"><input value=${form.key} onInput=${e => setForm({ ...form, key: e.target.value.trim() })} /><//>
    </div>
    <button class="btn btn-primary" style="margin-top:10px" disabled=${!form.url || (form.url !== 'fake' && !form.key)}
      onClick=${() => { saveCloudConfig(form); location.hash = '/home'; location.reload(); }}>Connect</button>
  </div>`;

  const changeRole = async (m, role) => {
    await c.backend.updateMember(m.user_id, { role });
    saveSettings({ staff: settings().staff.map(p => p.userId === m.user_id ? { ...p, role } : p) });
    loadMembers();
  };
  const removeLogin = async m => {
    if (!confirm(`Remove ${m.name || m.email}'s login from the shop? Their past work stays on the repair orders.`)) return;
    await c.backend.removeMember(m.user_id);
    loadMembers();
  };
  return html`<div class="card">
    <div class="card-head"><h2>Cloud</h2><${SyncBadge} /></div>
    <div class="grid grid-2 small">
      <div><div class="muted">Shop</div><strong>${c.membership.shopName}</strong></div>
      <div><div class="muted">Signed in as</div>${c.user.email} (${c.membership.role})</div>
      <div><div class="muted">Last synced</div>${st.lastSync ? fmtDateTime(st.lastSync) : '—'}</div>
      <div><div class="muted">Waiting to upload</div>${st.pending} change(s)${st.error ? html`<div style="color:var(--bad)">${st.error}</div>` : ''}</div>
    </div>
    ${manager && html`<div class="alert" style="margin-top:12px">
      <strong>Shop code: <span style="letter-spacing:2px;font-size:18px">${code}</span></strong>
      <div class="small">Each tech creates a login on their phone/iPad, then enters this code to join. Change the code if someone leaves.</div>
      <button class="btn btn-sm" style="margin-top:6px" onClick=${async () => setCode(await c.backend.rpc('new_join_code', {}))}>Make a new code</button>
    </div>`}
    <h3 style="margin-top:14px">Logins</h3>
    ${members?.error ? html`<p class="small" style="color:var(--bad)">${members.error}</p>` : !members ? html`<p class="small muted">Loading…</p>` : html`
      <div class="table-wrap fit"><table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th></th></tr></thead>
        <tbody>${members.map(m => html`<tr>
          <td>${m.name}</td><td class="small">${m.email}</td>
          <td>${manager && m.user_id !== c.user.id ? html`<select value=${m.role} onChange=${e => changeRole(m, e.target.value)}><option value="manager">Manager</option><option value="tech">Tech</option></select>` : html`<${Badge}>${m.role}<//>`}</td>
          <td>${manager && m.user_id !== c.user.id && html`<button class="icon-btn" aria-label="Remove login" onClick=${() => removeLogin(m)}><${Icon} name="trash" size=${16} /></button>`}</td>
        </tr>`)}</tbody></table></div>`}
    <div class="row" style="margin-top:12px">
      <button class="btn btn-sm" onClick=${() => { pull(); flush(); }}>Sync now</button>
      <span class="spacer"></span>
      <button class="btn btn-sm" onClick=${async () => { await c.backend.signOut(); location.reload(); }}>Sign out</button>
      ${cloudConfig() && localStorage.getItem('bayboard.cloud') && html`<button class="btn btn-sm btn-ghost" onClick=${() => { if (confirm('Disconnect this device from the cloud and go back to single-device mode?')) { saveCloudConfig(null); location.reload(); } }}>Disconnect device</button>`}
    </div>
  </div>`;
}

function Num({ label, k, s, step = '1', hint }) {
  return html`<${Field} label=${label} hint=${hint}><input type="number" step=${step} inputMode="decimal" value=${s[k]} onChange=${e => saveSettings({ [k]: Number(e.target.value) })} /><//>`;
}
function Text({ label, k, s, span }) {
  return html`<${Field} label=${label} span=${span}><input value=${s[k]} onChange=${e => saveSettings({ [k]: e.target.value })} /><//>`;
}

export function Settings() {
  useDB();
  const s = settings();
  const me = currentUserId();
  const [busy, setBusy] = useState(false);
  const [section, setSectionState] = useState(() => { try { return sessionStorage.getItem('bayboard.settings') || 'shop'; } catch { return 'shop'; } });
  const setSection = id => { setSectionState(id); try { sessionStorage.setItem('bayboard.settings', id); } catch {} };
  const setStaff =(id, patch) => saveSettings({ staff: s.staff.map(p => p.id === id ? { ...p, ...patch } : p) });

  async function backup() {
    setBusy(true);
    const data = await exportAll();
    download('bayboard-backup-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(data));
    setBusy(false);
  }
  async function restore(e) {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f || !confirm('Replace ALL data on this device with this backup?')) return;
    try { await importAll(JSON.parse(await f.text())); alert('Backup restored.'); } catch (err) { alert('Restore failed: ' + err.message); }
  }
  async function startFresh() {
    if (!confirm('Erase ALL customers, repair orders, inspections, leads and warranties on this device? This cannot be undone. Make a backup first if you need one.')) return;
    const keep = settings();
    await wipeAll();
    put('meta', { ...keep, id: 'settings' });
    put('meta', { id: 'seeded', value: true });
    seedLaborGuide();
  }

  const cloudMode = isCloud();
  const sections = [
    { id: 'shop', label: 'Shop info', icon: 'home' },
    { id: 'pricing', label: 'Pricing & warranty', icon: 'chart' },
    { id: 'team', label: 'Team & logins', icon: 'users' },
    { id: 'parts', label: 'Parts stores', icon: 'box' },
    { id: 'scanners', label: 'Scan tools', icon: 'search' },
    { id: 'data', label: cloudMode ? 'Backup' : 'Cloud & backup', icon: 'gear' },
  ];
  const sec = sections.some(x => x.id === section) ? section : 'shop';

  const body = {
    shop: html`<div class="card">
      <h2>Shop info</h2><p class="small muted">Shown on estimates, invoices and customer links.</p>
      <div class="grid grid-2">
        <${Text} label="Shop name" k="shopName" s=${s} />
        <${Text} label="Phone" k="phone" s=${s} />
        <${Text} label="Email" k="email" s=${s} />
        <${Text} label="Address" k="address" s=${s} />
      </div></div>
      <${BaysCard} s=${s} />`,
    pricing: html`<div class="card">
      <h2>Labor & parts</h2>
      <div class="grid grid-3" style="margin-top:10px">
        <${Num} label="Labor rate ($/hr)" k="laborRate" s=${s} />
        <${Num} label="Parts markup (%)" k="partsMarkup" s=${s} hint="50% = $100 cost sells for $150" />
        <${Num} label="Sales tax (%)" k="taxRate" s=${s} step="0.01" />
      </div>
      <h2 style="margin-top:18px">Shop supplies</h2>
      <div class="grid grid-3" style="margin-top:10px">
        <${Num} label="% of labor" k="shopSuppliesPct" s=${s} step="0.1" />
        <${Num} label="Maximum ($)" k="shopSuppliesMax" s=${s} />
        <label class="row" style="margin-top:22px"><input type="checkbox" checked=${s.taxLabor} onChange=${e => saveSettings({ taxLabor: e.target.checked })} /> Charge tax on labor</label>
      </div>
      </div>
      <${WarrantyPlans} s=${s} />`,
    team: html`<div class="card">
      <div class="card-head"><h2>Team</h2><button class="btn btn-sm" onClick=${() => saveSettings({ staff: [...s.staff, { id: uid(), name: 'New tech', role: 'tech' }] })}><${Icon} name="plus" size=${16} /> Add person</button></div>
      <div class="table-wrap fit"><table><thead><tr><th>Name</th><th>Role</th><th>Home bay</th><th>${cloudMode ? 'Login' : 'This device'}</th><th></th></tr></thead>
        <tbody>${s.staff.map(p => html`<tr>
          <td><input value=${p.name} onChange=${e => setStaff(p.id, { name: e.target.value })} /></td>
          <td><select value=${p.role} onChange=${e => setStaff(p.id, { role: e.target.value })}><option value="manager">Manager</option><option value="tech">Tech</option></select></td>
          <td><select value=${p.bay || ''} aria-label="Home bay" onChange=${e => setStaff(p.id, { bay: e.target.value })}><option value="">—</option>${bayIds().map(id => html`<option value=${id}>Bay ${id}</option>`)}</select></td>
          <td>${cloudMode ? (p.userId ? html`<${Badge} color="green">Linked<//>` : html`<span class="small muted">No login</span>`)
            : html`<input type="radio" name="me" checked=${me === p.id} onChange=${() => setCurrentUser(p.id)} />`}</td>
          <td>${s.staff.length > 1 && p.id !== me && html`<button class="icon-btn" aria-label="Remove" onClick=${() => confirm('Remove ' + p.name + '?') && saveSettings({ staff: s.staff.filter(x => x.id !== p.id) })}><${Icon} name="trash" size=${16} /></button>`}</td>
        </tr>`)}</tbody></table></div>
      <p class="small muted">${cloudMode ? 'People who join with the shop code are linked automatically.' : 'Pick who uses this iPhone/iPad.'} When a tech claims a job, the car goes to their home bay if it's open, otherwise the next open bay.</p>
    </div>
    ${cloudMode && html`<${CloudCard} />`}`,
    parts: html`<div class="card">
      <h2>Parts stores & price lists</h2>
      <p class="small muted">Your store accounts, their websites, and the account price lists that fill in part prices automatically.</p>
      <div class="list" style="box-shadow:none;border:1px solid var(--line);margin-bottom:10px">${s.suppliers.map(x => html`
        <div class="list-item"><div class="list-main"><div class="list-title">${x.name}</div><div class="list-sub">${[x.account ? 'Acct ' + x.account : 'No account # yet', x.rep && 'Rep: ' + x.rep + (x.repPhone ? ' ' + x.repPhone : '')].filter(Boolean).join(' · ')}</div></div>
        ${x.enabled ? html`<${Badge} color="green">On<//>` : html`<${Badge} color="gray">Off<//>`}</div>`)}</div>
      <a class="btn btn-primary" href="#/parts">Manage stores & import prices</a>
    </div>`,
    scanners: html`<${ScanSettings} />`,
    data: html`${!cloudMode && html`<${CloudCard} />`}
    <div class="card">
      <h2 style="margin-bottom:10px">Backup</h2>
      ${!cloudMode && html`<p class="small muted" style="margin-top:0">Data is on this device only. Back up regularly, or connect to the cloud.</p>`}
      <div class="row">
        <button class="btn" onClick=${backup} disabled=${busy}>Download backup</button>
        ${!cloudMode && html`<label class="btn">Restore backup<input type="file" accept="application/json,.json" hidden onChange=${restore} /></label>`}
      </div>
      ${!cloudMode && html`<details style="margin-top:14px"><summary class="small muted" style="cursor:pointer">Demo & reset</summary>
        <div class="row" style="margin-top:8px">
          <button class="btn btn-sm" onClick=${() => { seedDemo(); alert('Demo data added.'); }}>Add demo data</button>
          <button class="btn btn-sm btn-danger" onClick=${startFresh}>Erase all & start fresh</button>
        </div></details>`}
    </div>`,
  };

  return html`
    <${PageHead} title="Settings" />
    <div class="settings">
      <nav class="settings-nav">${sections.map(x => html`
        <button class=${'settings-link' + (x.id === sec ? ' active' : '')} onClick=${() => setSection(x.id)}><${Icon} name=${x.icon} size=${18} /> ${x.label}</button>`)}
      </nav>
      <div class="settings-body">${body[sec]}</div>
    </div>`;
}
