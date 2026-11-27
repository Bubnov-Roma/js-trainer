// DOM-помощники и делегирование событий.
// В разметке нет инлайновых onclick: элементы помечены data-action / data-change / data-input /
// data-submit, а модули регистрируют обработчики через registerActions().

export const $ = (id) => document.getElementById(id);

const handlers = { action: new Map(), change: new Map(), input: new Map(), submit: new Map() };

/** registerActions({ click: {...}, change: {...}, input: {...}, submit: {...} }) */
export function registerActions(groups) {
  for (const [kind, map] of Object.entries(groups)) {
    const key = kind === 'click' ? 'action' : kind;
    for (const [name, fn] of Object.entries(map)) handlers[key].set(name, fn);
  }
}

export function initEventDelegation() {
  const dispatch = (kind, attr, e, preventDefault = false) => {
    const el = e.target.closest(`[data-${attr}]`);
    if (!el) return;
    const fn = handlers[kind].get(el.dataset[attr]);
    if (!fn) return;
    if (preventDefault) e.preventDefault();
    fn(el, e);
  };
  document.addEventListener('click', (e) => dispatch('action', 'action', e));
  document.addEventListener('change', (e) => dispatch('change', 'change', e));
  document.addEventListener('input', (e) => dispatch('input', 'input', e));
  document.addEventListener('submit', (e) => dispatch('submit', 'submit', e, true));
}

export function show(el) { el.classList.remove('hidden'); el.classList.add('flex'); }
export function hide(el) { el.classList.add('hidden'); el.classList.remove('flex'); }

export function fillSelect(select, options, value) {
  select.innerHTML = '';
  options.forEach(({ value: v, label }) => {
    const opt = document.createElement('option');
    opt.value = v;
    opt.textContent = label;
    select.appendChild(opt);
  });
  if (value !== undefined) select.value = value;
}

// ---------- уведомление над плеером ----------

let alertTimer = null;

/** opts: { sticky, actionLabel, onAction } — по умолчанию исчезает само через 7 секунд. */
export function showAlert(message, opts = {}) {
  const box = $('alertBox');
  const text = $('alertText');
  text.textContent = message;
  if (opts.actionLabel && opts.onAction) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = opts.actionLabel;
    btn.className = 'ml-2 underline font-semibold text-amber-100 hover:text-white';
    btn.addEventListener('click', () => { hideAlert(); opts.onAction(); });
    text.appendChild(btn);
  }
  box.classList.remove('hidden');
  clearTimeout(alertTimer);
  if (!opts.sticky) alertTimer = setTimeout(hideAlert, opts.actionLabel ? 12000 : 7000);
}

export function hideAlert() {
  clearTimeout(alertTimer);
  $('alertBox').classList.add('hidden');
}
