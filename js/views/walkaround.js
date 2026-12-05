// Check-in walk-around photos: documents the car's condition when it arrives.
import { html, useState, useRef } from 'htm/preact';
import { update, savePhoto, currentUserId } from '../db.js';
import { Modal, Photo, Icon } from '../ui.js';
import { resizeImage, staffName, fmtDateTime } from '../util.js';

export const WALK_SHOTS = [
  { id: 'front', label: 'Front', tip: 'Stand back so the whole front bumper, grille and both headlights are in the picture.' },
  { id: 'driver', label: 'Driver side', tip: 'Whole driver side, front bumper to rear bumper. Get the wheels in.' },
  { id: 'rear', label: 'Rear', tip: 'Whole rear bumper, trunk/tailgate and both taillights.' },
  { id: 'passenger', label: 'Passenger side', tip: 'Whole passenger side, front bumper to rear bumper.' },
  { id: 'plate', label: 'License plate', tip: 'Close enough that the plate number is readable.' },
  { id: 'dash', label: 'Dash & mileage', tip: 'Odometer and any warning lights, with the key on.', optional: true },
];
const REQUIRED = WALK_SHOTS.filter(s => !s.optional);

export const walkaroundCount = ro => REQUIRED.filter(s => ro.walkaround?.shots?.[s.id]).length;
export const walkaroundDone = ro => walkaroundCount(ro) === REQUIRED.length;

export function WalkaroundModal({ ro, onClose }) {
  const shots = ro.walkaround?.shots || {};
  const firstMissing = WALK_SHOTS.findIndex(s => !shots[s.id]);
  const [i, setI] = useState(firstMissing < 0 ? 0 : firstMissing);
  const [busy, setBusy] = useState(false);
  const input = useRef();
  const extraInput = useRef();
  const shot = WALK_SHOTS[i];

  const save = patch => update('ros', ro.id, cur => {
    const w = cur.walkaround || {};
    const next = { ...w, ...patch, shots: { ...(w.shots || {}), ...(patch.shots || {}) } };
    if (REQUIRED.every(s => next.shots[s.id]) && !next.doneAt) { next.doneAt = new Date().toISOString(); next.by = currentUserId(); }
    return { walkaround: next };
  });

  async function onPhoto(e) {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    setBusy(true);
    try {
      const id = await savePhoto(await resizeImage(f));
      save({ shots: { [shot.id]: id } });
      // Jump to the next shot still missing.
      const after = WALK_SHOTS.findIndex((s, k) => k > i && !shots[s.id]);
      if (after >= 0) setI(after);
    } catch (err) { alert('Could not save photo: ' + err.message); }
    setBusy(false);
  }
  async function onExtra(e) {
    const files = [...e.target.files];
    e.target.value = '';
    if (!files.length) return;
    setBusy(true);
    const ids = [];
    for (const f of files) ids.push(await savePhoto(await resizeImage(f)));
    save({ extra: [...(ro.walkaround?.extra || []), ...ids] });
    setBusy(false);
  }

  const count = walkaroundCount(ro);
  return html`<${Modal} title="Check-in photos" onClose=${onClose} footer=${html`
    <span class="small muted" style="margin-right:auto">${count} of ${REQUIRED.length} required</span>
    <button class=${'btn ' + (count === REQUIRED.length ? 'btn-primary' : '')} onClick=${onClose}>${count === REQUIRED.length ? 'Done' : 'Finish later'}</button>`}>
    <div class="walk-steps">${WALK_SHOTS.map((s, k) => html`
      <button class=${'walk-step' + (k === i ? ' on' : '') + (shots[s.id] ? ' got' : '')} onClick=${() => setI(k)}>
        ${shots[s.id] ? html`<${Icon} name="check" size=${14} />` : k + 1} ${s.label}</button>`)}</div>
    <div class="walk-shot">
      <div class="walk-title">${i + 1}. ${shot.label}${shot.optional ? html` <span class="small muted">(optional)</span>` : ''}</div>
      <p class="small muted" style="margin:2px 0 10px">${shot.tip}</p>
      ${shots[shot.id] ? html`<div class="walk-preview"><${Photo} id=${shots[shot.id]} /></div>` : html`<div class=${'walk-diagram walk-' + shot.id}><${Icon} name=${shot.id === 'plate' ? 'scan' : shot.id === 'dash' ? 'clock' : 'car'} size=${56} /></div>`}
      <input ref=${input} type="file" accept="image/*" capture="environment" hidden onChange=${onPhoto} />
      <button class="btn btn-primary btn-block btn-lg" style="margin-top:10px" disabled=${busy} onClick=${() => input.current.click()}>
        <${Icon} name="camera" /> ${busy ? 'Saving…' : shots[shot.id] ? 'Retake ' + shot.label.toLowerCase() : 'Take ' + shot.label.toLowerCase() + ' photo'}</button>
      <div class="row" style="margin-top:8px">
        ${i > 0 && html`<button class="btn btn-sm btn-ghost" onClick=${() => setI(i - 1)}>← Back</button>`}
        <span class="spacer"></span>
        ${i < WALK_SHOTS.length - 1 && html`<button class="btn btn-sm btn-ghost" onClick=${() => setI(i + 1)}>${shots[shot.id] ? 'Next →' : 'Skip →'}</button>`}
      </div>
    </div>
    <div style="margin-top:12px;border-top:1px solid var(--line);padding-top:10px">
      <div class="row between"><strong class="small">Existing damage close-ups</strong>
        <input ref=${extraInput} type="file" accept="image/*" capture="environment" multiple hidden onChange=${onExtra} />
        <button class="btn btn-sm" disabled=${busy} onClick=${() => extraInput.current.click()}><${Icon} name="camera" size=${16} /> Add damage photo</button></div>
      ${(ro.walkaround?.extra || []).length > 0 && html`<div class="thumbs">${ro.walkaround.extra.map(id => html`<${Photo} key=${id} id=${id}
        onRemove=${() => save({ extra: ro.walkaround.extra.filter(x => x !== id) })} />`)}</div>`}
    </div>
  <//>`;
}

// Shown on the repair order: a clear prompt until the photos are taken, then the photos.
export function WalkaroundCard({ ro, onOpen }) {
  const w = ro.walkaround || {};
  const count = walkaroundCount(ro);
  const done = count === REQUIRED.length;
  const photos = [...WALK_SHOTS.map(s => w.shots?.[s.id]).filter(Boolean), ...(w.extra || [])];
  if (!done && !w.skipped) return html`<div class="walk-prompt">
    <div class="walk-prompt-main">
      <${Icon} name="camera" size=${26} />
      <div><strong>Take check-in photos</strong><div class="small">${count ? count + ' of ' + REQUIRED.length + ' done. ' : ''}Front, both sides, rear and license plate, before the car goes in a bay.</div></div>
    </div>
    <div class="row">
      <button class="btn btn-primary" onClick=${onOpen}>${count ? 'Continue' : 'Start photos'}</button>
      <button class="btn btn-ghost btn-sm" onClick=${() => confirm('Skip check-in photos for this visit?') && update('ros', ro.id, { walkaround: { ...w, skipped: true, skippedBy: currentUserId(), skippedAt: new Date().toISOString() } })}>Skip</button>
    </div>
  </div>`;
  return html`<div class="card">
    <div class="card-head"><h2>Check-in photos</h2><button class="btn btn-sm btn-ghost" onClick=${onOpen}>${done ? 'View / add' : 'Take photos'}</button></div>
    ${photos.length ? html`<div class="thumbs" style="margin-top:0">${photos.map(id => html`<${Photo} key=${id} id=${id} />`)}</div>` : html`<p class="small muted" style="margin:0">Skipped${w.skippedBy ? ' by ' + staffName(w.skippedBy) : ''}.</p>`}
    ${w.doneAt && html`<div class="small muted" style="margin-top:6px">Taken ${fmtDateTime(w.doneAt)}${w.by ? ' by ' + staffName(w.by) : ''}</div>`}
  </div>`;
}
