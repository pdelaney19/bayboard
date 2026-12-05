// Sign in / create account / create or join a shop.
import { html, useState } from 'htm/preact';
import { Field } from '../ui.js';

function Shell({ title, sub, children }) {
  return html`<div class="auth-wrap"><div class="auth-card">
    <div class="brand auth-brand"><img src="icon.svg" alt="" width="40" height="40" /><div><strong>BayBoard</strong><small>Shop manager</small></div></div>
    <h1>${title}</h1>${sub && html`<p class="muted" style="margin-top:4px">${sub}</p>`}
    ${children}
  </div></div>`;
}

const errText = e => {
  const m = e?.message || String(e);
  if (/invalid login/i.test(m)) return 'Wrong email or password.';
  if (/email not confirmed/i.test(m)) return 'Please confirm your email first (check your inbox), then sign in.';
  if (/already registered/i.test(m)) return 'That email already has an account. Sign in instead.';
  return m;
};

export function AuthScreen({ backend, onDone }) {
  const [mode, setMode] = useState('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setMsg('');
    try {
      if (mode === 'signin') { await backend.signIn(email.trim(), password); onDone(); }
      else if (mode === 'signup') {
        const r = await backend.signUp(email.trim(), password);
        if (r.needsConfirm) { setMode('signin'); setMsg('Account created. Check your email for a confirmation link, then sign in.'); }
        else onDone();
      } else {
        await backend.resetPassword(email.trim());
        setMsg('If that email has an account, a reset link is on its way.');
      }
    } catch (err) { setMsg(errText(err)); }
    setBusy(false);
  }

  const titles = { signin: 'Sign in', signup: 'Create your login', reset: 'Reset password' };
  return html`<${Shell} title=${titles[mode]} sub=${mode === 'signup' ? 'Each person in the shop gets their own login.' : ''}>
    <form class="stack" onSubmit=${submit}>
      <${Field} label="Email"><input type="email" autoComplete="email" required value=${email} onInput=${e => setEmail(e.target.value)} /><//>
      ${mode !== 'reset' && html`<${Field} label="Password" hint=${mode === 'signup' ? 'At least 8 characters' : ''}>
        <input type="password" autoComplete=${mode === 'signup' ? 'new-password' : 'current-password'} required minLength=${mode === 'signup' ? 8 : 1} value=${password} onInput=${e => setPassword(e.target.value)} /><//>`}
      ${msg && html`<div class="note">${msg}</div>`}
      <button class="btn btn-primary" type="submit" disabled=${busy}>${busy ? 'Please wait…' : mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create login' : 'Send reset link'}</button>
    </form>
    <div class="row between small" style="margin-top:14px">
      ${mode === 'signin' ? html`<button class="btn btn-ghost btn-sm" onClick=${() => { setMode('signup'); setMsg(''); }}>New here? Create a login</button>
        <button class="btn btn-ghost btn-sm" onClick=${() => { setMode('reset'); setMsg(''); }}>Forgot password?</button>`
        : html`<button class="btn btn-ghost btn-sm" onClick=${() => { setMode('signin'); setMsg(''); }}>Back to sign in</button>`}
    </div>
  <//>`;
}

export function NewPassword({ backend, onDone }) {
  const [pw, setPw] = useState('');
  const [msg, setMsg] = useState('');
  const save = async e => {
    e.preventDefault();
    try { await backend.setPassword(pw); onDone(); } catch (err) { setMsg(errText(err)); }
  };
  return html`<${Shell} title="Choose a new password">
    <form class="stack" onSubmit=${save}>
      <${Field} label="New password"><input type="password" autoComplete="new-password" minLength="8" required value=${pw} onInput=${e => setPw(e.target.value)} /><//>
      ${msg && html`<div class="note">${msg}</div>`}
      <button class="btn btn-primary" type="submit">Save password</button>
    </form>
  <//>`;
}

export function ShopSetup({ backend, user, onDone }) {
  const [mode, setMode] = useState('join');
  const [name, setName] = useState('');
  const [shopName, setShopName] = useState('');
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    setBusy(true); setMsg('');
    try {
      if (mode === 'create') await backend.rpc('create_shop', { p_shop_name: shopName, p_your_name: name });
      else await backend.rpc('join_shop', { p_code: code, p_your_name: name });
      onDone();
    } catch (err) { setMsg(errText(err)); }
    setBusy(false);
  }
  return html`<${Shell} title="Connect to your shop" sub=${'Signed in as ' + user.email}>
    <div class="tabs" style="margin-top:12px">
      <button class=${'tab' + (mode === 'join' ? ' active' : '')} onClick=${() => setMode('join')}>Join my shop</button>
      <button class=${'tab' + (mode === 'create' ? ' active' : '')} onClick=${() => setMode('create')}>Set up a new shop</button>
    </div>
    <form class="stack" onSubmit=${submit}>
      <${Field} label="Your name"><input required value=${name} placeholder="e.g. Mike" onInput=${e => setName(e.target.value)} /><//>
      ${mode === 'join'
        ? html`<${Field} label="Shop code" hint="Ask the shop manager. It's in Settings → Cloud on their device."><input required value=${code} style="text-transform:uppercase;letter-spacing:2px" onInput=${e => setCode(e.target.value)} /><//>`
        : html`<${Field} label="Shop name" hint="You'll be the manager. Your techs then join with the shop code."><input required value=${shopName} onInput=${e => setShopName(e.target.value)} /><//>`}
      ${msg && html`<div class="note">${msg}</div>`}
      <button class="btn btn-primary" type="submit" disabled=${busy}>${busy ? 'Please wait…' : mode === 'join' ? 'Join shop' : 'Create shop'}</button>
    </form>
    <button class="btn btn-ghost btn-sm" style="margin-top:12px" onClick=${async () => { await backend.signOut(); location.reload(); }}>Sign out</button>
  <//>`;
}

export function FirstSync({ localSummary, onChoose }) {
  return html`<${Shell} title="Your shop's cloud is empty" sub="This is the first device connecting.">
    ${localSummary ? html`<p>This device already has data from before the cloud: <strong>${localSummary}</strong>.</p>
      <div class="stack">
        <button class="btn btn-primary" onClick=${() => onChoose('upload')}>Upload this device's data to the shop cloud</button>
        <button class="btn" onClick=${() => onChoose('fresh')}>Start the shop fresh (leave it on this device only)</button>
      </div>` : html`<p>Your shop starts empty with the standard labor guide and settings.</p>
      <button class="btn btn-primary" onClick=${() => onChoose('fresh')}>Continue</button>`}
  <//>`;
}

export const Loading = ({ text }) => html`<div class="auth-wrap"><div class="boot">${text}</div></div>`;
