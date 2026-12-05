// Small pop-up tips that explain what a button does.
//  - Computer: hover for a moment.
//  - Phone / iPad: press and hold. Buttons marked data-tip-tap also show it briefly after a tap,
//    so people learn what an icon did (e.g. the rush flag).
// Text comes from data-tip, or falls back to an icon button's title / aria-label.
const SELECTOR = 'button[data-tip], a[data-tip], .icon-btn[aria-label], .icon-btn[title]';
let bubble, hideTimer, showTimer, pressTimer, suppressClick = false;

const textFor = el => el.getAttribute('data-tip') || el.getAttribute('title') || el.getAttribute('aria-label') || '';

function place(el, text) {
  if (!text) return;
  if (!bubble) {
    bubble = document.createElement('div');
    bubble.className = 'tip-bubble';
    bubble.setAttribute('role', 'tooltip');
    document.body.appendChild(bubble);
  }
  bubble.textContent = text;
  bubble.classList.add('show');
  const r = el.getBoundingClientRect(), b = bubble.getBoundingClientRect();
  let left = r.left + r.width / 2 - b.width / 2;
  left = Math.max(8, Math.min(left, innerWidth - b.width - 8));
  let top = r.top - b.height - 8;
  bubble.classList.toggle('below', top < 8);
  if (top < 8) top = r.bottom + 8;
  bubble.style.left = left + 'px';
  bubble.style.top = top + 'px';
}
function hide() { clearTimeout(showTimer); clearTimeout(hideTimer); if (bubble) bubble.classList.remove('show'); }
function showFor(el, ms) { place(el, textFor(el)); clearTimeout(hideTimer); hideTimer = setTimeout(hide, ms); }

export function installTips() {
  // Native title tooltips would double up with ours on a computer.
  const stripTitle = el => { if (el.hasAttribute('title') && !el.hasAttribute('data-tip')) { el.setAttribute('data-tip', el.getAttribute('title')); el.removeAttribute('title'); } };

  document.addEventListener('pointerover', e => {
    if (e.pointerType !== 'mouse') return;
    const el = e.target.closest?.(SELECTOR);
    if (!el) return;
    stripTitle(el);
    clearTimeout(showTimer);
    showTimer = setTimeout(() => place(el, textFor(el)), 350);
  });
  document.addEventListener('pointerout', e => {
    if (e.pointerType !== 'mouse') return;
    const el = e.target.closest?.(SELECTOR);
    if (el && !el.contains(e.relatedTarget)) hide();
  });

  // Touch: press and hold shows the tip (and doesn't press the button).
  document.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse') { hide(); return; }
    const el = e.target.closest?.(SELECTOR);
    if (!el) return;
    stripTitle(el);
    clearTimeout(pressTimer);
    pressTimer = setTimeout(() => { suppressClick = true; setTimeout(() => { suppressClick = false; }, 800); showFor(el, 2600); if (navigator.vibrate) navigator.vibrate(10); }, 450);
  });
  const cancel = () => clearTimeout(pressTimer);
  document.addEventListener('pointerup', cancel);
  document.addEventListener('pointercancel', cancel);
  document.addEventListener('contextmenu', e => { if (e.target.closest?.(SELECTOR)) e.preventDefault(); });
  document.addEventListener('click', e => {
    if (suppressClick) { suppressClick = false; e.preventDefault(); e.stopPropagation(); return; }
    const el = e.target.closest?.('[data-tip-tap]');
    // After a tap, let the screen update, then say what happened.
    if (el && matchMedia('(hover: none)').matches) setTimeout(() => { if (el.isConnected) showFor(el, 1800); }, 60);
  }, true);
  addEventListener('scroll', hide, true);
  addEventListener('hashchange', hide);
}
