// Мелкие утилиты без привязки к состоянию приложения.

export const clamp = (n, min, max) => Math.min(max, Math.max(min, n));

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Уникальный id: время + случайный хвост, чтобы два устройства не столкнулись. */
export function uid(prefix) {
  return `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function debounce(fn, ms) {
  let timer = null;
  const wrapped = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => { timer = null; fn(...args); }, ms);
  };
  wrapped.flush = (...args) => {
    if (timer) { clearTimeout(timer); timer = null; fn(...args); }
  };
  wrapped.cancel = () => { clearTimeout(timer); timer = null; };
  return wrapped;
}

export function formatTime(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay
    ? d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

// ---------- HTML ответов: очистка, преобразование, текст для озвучки ----------

const ALLOWED_TAGS = new Set(['p', 'br', 'strong', 'em', 'ul', 'ol', 'li', 'code', 'pre', 'span', 'a', 'blockquote']);
const RENAMED_TAGS = { b: 'strong', i: 'em', div: 'p', h1: 'p', h2: 'p', h3: 'p', h4: 'p', h5: 'p', h6: 'p' };
const DROPPED_TAGS = new Set([
  'script', 'style', 'iframe', 'object', 'embed', 'link', 'meta', 'template', 'noscript',
  'svg', 'math', 'form', 'input', 'button', 'textarea', 'select', 'img', 'video', 'audio', 'canvas',
]);
const SAFE_CLASS = /^[A-Za-z0-9_:/.[\]%-]+$/;
const SAFE_HREF = /^(https?:|mailto:)/i;

/**
 * Белый список тегов и атрибутов. Используется при сохранении ответа из редактора,
 * при импорте файла и при получении данных из облака.
 */
export function sanitizeHtml(html) {
  const doc = new DOMParser().parseFromString(`<body>${String(html ?? '')}</body>`, 'text/html');
  cleanChildren(doc, doc.body);
  // Пустые абзацы, пункты и списки остаются после правок в contenteditable — убираем их.
  doc.body.querySelectorAll('p, li').forEach((el) => {
    if (!el.textContent.trim() && !el.querySelector('code, pre')) el.remove();
  });
  doc.body.querySelectorAll('ul, ol').forEach((el) => {
    if (!el.querySelector('li')) el.remove();
  });
  return doc.body.innerHTML.replace(/\u00a0/g, ' ').trim();
}

function cleanChildren(doc, parent) {
  for (const node of [...parent.childNodes]) {
    if (node.nodeType === 3) continue;
    if (node.nodeType !== 1) { node.remove(); continue; }

    const tag = node.localName;
    if (DROPPED_TAGS.has(tag)) { node.remove(); continue; }

    cleanChildren(doc, node);

    const target = RENAMED_TAGS[tag] || (ALLOWED_TAGS.has(tag) ? tag : null);
    if (!target) { node.replaceWith(...node.childNodes); continue; }

    let el = node;
    if (target !== tag) {
      el = doc.createElement(target);
      el.append(...node.childNodes);
      node.replaceWith(el);
    }
    scrubAttributes(el);
  }
}

function scrubAttributes(el) {
  const keepClass = (el.getAttribute('class') || '').split(/\s+/).filter((c) => c && SAFE_CLASS.test(c)).join(' ');
  const keepHref = el.localName === 'a' ? (el.getAttribute('href') || '') : '';
  for (const attr of [...el.attributes]) el.removeAttribute(attr.name);
  if (keepClass) el.setAttribute('class', keepClass);
  if (keepHref && SAFE_HREF.test(keepHref)) {
    el.setAttribute('href', keepHref);
    el.setAttribute('target', '_blank');
    el.setAttribute('rel', 'noopener noreferrer');
  }
}

export const looksLikeHtml = (str) => /<[a-z][\s\S]*>/i.test(String(str || ''));

/**
 * Мини-разметка → HTML (для вставки текста из чатов/заметок):
 * «**жирный**», «*курсив*», «`код`», строки «- пункт» / «1. пункт», пустая строка — новый абзац.
 */
export const inlineMarkdownToHtml = (s) => escapeHtml(s)
  .replace(/`([^`\n]+)`/g, '<code>$1</code>')
  .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
  .replace(/(?<![\w*])\*(?!\s)([^*\n]+?)(?<!\s)\*(?![\w*])/g, '<em>$1</em>');

export function markdownLiteToHtml(text) {
  const inline = inlineMarkdownToHtml;

  const blocks = String(text || '').replace(/\r\n?/g, '\n').trim().split(/\n{2,}/);
  return blocks.map((block) => {
    const lines = block.split('\n');
    const isBullets = lines.every((l) => /^\s*(?:[-*•]\s+)/.test(l));
    const isNumbered = lines.every((l) => /^\s*\d+[.)]\s+/.test(l));
    if (isBullets) {
      return `<ul>${lines.map((l) => `<li>${inline(l.replace(/^\s*[-*•]\s+/, ''))}</li>`).join('')}</ul>`;
    }
    if (isNumbered) {
      return `<ol>${lines.map((l) => `<li>${inline(l.replace(/^\s*\d+[.)]\s+/, ''))}</li>`).join('')}</ol>`;
    }
    return `<p>${lines.map(inline).join('<br>')}</p>`;
  }).join('');
}

/** Текст для озвучки из HTML ответа: между абзацами и пунктами списков ставятся паузы. */
export function stripHtmlToPlainText(htmlOrText) {
  const doc = new DOMParser().parseFromString(`<body>${String(htmlOrText ?? '')}</body>`, 'text/html');
  doc.body.querySelectorAll('li').forEach((li) => {
    const endsWithPunct = /[.!?;:…]\s*$/.test(li.textContent);
    li.append(endsWithPunct ? ' ' : '. ');
  });
  doc.body.querySelectorAll('p, br, ul, ol, blockquote, pre').forEach((el) => el.append(' '));
  return (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
}
