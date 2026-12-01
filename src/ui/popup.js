// The popover of a button.
import { app, ui } from './app.js';
import { $ } from './dom.js';

const pop = $('pop');
const inside = () => [...pop.querySelectorAll('button, input, select, a[href], [tabindex]')];

function closePop() {
  if (!app.pop) return;
  const { btn } = app.pop, focused = !!pop.querySelector(':focus-visible');
  app.pop = null;
  btn.classList.remove('on');
  btn.setAttribute('aria-expanded', 'false');
  pop.style.display = 'none';
  if (focused) btn.focus();
}
export function openPop(btn, fill) {
  const same = app.pop && app.pop.btn === btn;
  closePop();
  if (same) return;
  app.pop = { btn, fill };
  btn.classList.add('on');
  btn.setAttribute('aria-expanded', 'true');
  fillPop();
}
// Filled again whenever the document changes; the focus and what is being typed stay.
export function fillPop() {
  const top = pop.scrollTop, at = document.activeElement, i = inside().indexOf(at);
  const typed = i >= 0 && at.matches('input:not([type=file])') ? [at.value, at.selectionStart, at.selectionEnd] : null;
  pop.replaceChildren();
  app.pop.fill(pop);
  pop.setAttribute('aria-label', app.pop.btn.title);
  pop.style.display = 'block';
  place();
  pop.scrollTop = top;
  const now = i >= 0 ? inside()[i] : null;
  if (!now) return;
  now.focus();
  if (typed && now.matches('input')) { now.value = typed[0]; now.setSelectionRange(typed[1], typed[2]); }
}
function place() {
  const r = app.pop.btn.getBoundingClientRect();
  pop.style.left = Math.max(8, Math.min(innerWidth - pop.offsetWidth - 8, r.left)) + 'px';
  if (r.top > innerHeight / 2) {
    pop.style.top = 'auto';
    pop.style.bottom = innerHeight - r.top + 8 + 'px';
  } else { pop.style.bottom = 'auto'; pop.style.top = r.bottom + 8 + 'px'; }
}
window.addEventListener('resize', () => { if (app.pop) place(); });
document.addEventListener('pointerdown', e => {
  app.closed = false;
  if (app.pop && !e.target.closest('#pop') && !e.target.closest('button')) { closePop(); app.closed = true; }
  $('toast').style.display = 'none';
}, true);
const refill = () => { if (app.pop) fillPop(); };
Object.assign(ui, { closePop, refill });
