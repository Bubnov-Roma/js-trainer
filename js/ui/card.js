// Карточка текущего вопроса: вопрос, ответ, фидбэк, код, отметки, шрифт, «скрыть ответ».
// (sidebar.js и card.js импортируют друг друга: безопасно, т.к. функции вызываются уже после загрузки.)

import * as db from '../core/db.js';
import { KEYS, setItem } from '../core/storage.js';
import { clamp } from '../core/utils.js';
import { state } from '../state.js';
import { getCurrentQuestion, getNumbers } from '../queue.js';
import { $, registerActions } from './dom.js';
import { renderSidebar, updateProgressUI } from './sidebar.js';

const BTN_BASE = 'px-3 py-1.5 rounded-xl border text-xs flex items-center gap-1.5 transition';
const BTN_IDLE = `${BTN_BASE} border-slate-700 text-slate-300 font-medium hover:bg-slate-800`;
const BTN_HARD = `${BTN_BASE} border-amber-500/40 bg-amber-500/15 text-amber-300 font-semibold`;
const BTN_LEARNED = `${BTN_BASE} border-emerald-500/40 bg-emerald-500/15 text-emerald-300 font-semibold`;

export function renderCurrentCard() {
  const item = getCurrentQuestion();
  const empty = !item;
  $('emptyState').classList.toggle('hidden', !empty);
  $('questionCard').classList.toggle('hidden', empty);
  if (empty) {
    $('headerCounter').textContent = 'Нет вопросов';
    $('headerTopic').textContent = '';
    return;
  }

  const number = getNumbers().get(item.id);
  $('headerCounter').textContent = `Вопрос ${state.currentIndex + 1} / ${state.order.length}`;
  $('headerTopic').textContent = item.category;
  $('cardNumberBadge').textContent = `#${number}`;
  $('cardCategoryBadge').textContent = item.category;
  $('questionText').textContent = item.question;
  $('answerBody').innerHTML = item.answerHtml;

  const hasFeedback = Boolean(item.feedbackNote && item.feedbackNote.trim());
  $('feedbackBox').classList.toggle('hidden', !hasFeedback);
  if (hasFeedback) $('feedbackText').textContent = item.feedbackNote;

  const hasCode = Boolean(item.code && item.code.trim());
  $('codeBox').classList.toggle('hidden', !hasCode);
  if (hasCode) $('codeContent').textContent = item.code;

  const hard = db.isHard(item.id);
  $('markHardIcon').textContent = hard ? '★' : '☆';
  $('markHardBtn').className = hard ? BTN_HARD : BTN_IDLE;

  const learned = db.isLearned(item.id);
  $('markLearnedIcon').textContent = learned ? '✓' : '○';
  $('markLearnedBtn').className = learned ? BTN_LEARNED : BTN_IDLE;

  applyAnswerBlurState();
}

function toggleFlag(flag) {
  const item = getCurrentQuestion();
  if (!item) return;
  db.setProgress(item.id, { [flag]: !(flag === 'hard' ? db.isHard(item.id) : db.isLearned(item.id)) });
  renderCurrentCard();
  renderSidebar();
  updateProgressUI();
}

// ---------- ответ: скрытие и размер шрифта ----------

function applyAnswerBlurState() {
  const container = $('answerContainer');
  container.classList.toggle('blur-md', state.isAnswerBlurred);
  container.classList.toggle('select-none', state.isAnswerBlurred);
  container.classList.toggle('opacity-40', state.isAnswerBlurred);
  $('toggleAnswerVisibilityBtn').textContent = state.isAnswerBlurred ? 'Показать ответ' : 'Скрыть ответ';
}

export function applyAnswerFontSize() {
  const body = $('answerBody');
  body.style.fontSize = `${state.answerFontSize}px`;
  body.style.lineHeight = state.answerFontSize >= 19 ? '1.5' : '1.62';
  $('fontSizeIndicator').textContent = `${state.answerFontSize}px`;
}

function setAnswerFontSize(px) {
  state.answerFontSize = px;
  setItem(KEYS.fontSize, String(px));
  applyAnswerFontSize();
}

function copyCodeSnippet() {
  const code = $('codeContent').textContent;
  const done = () => {
    const btn = $('copyCodeBtn');
    btn.textContent = 'Скопировано!';
    setTimeout(() => { btn.textContent = 'Копировать'; }, 1500);
  };
  if (navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(code).then(done).catch(() => legacyCopy(code, done));
  } else {
    legacyCopy(code, done);
  }
}

function legacyCopy(text, done) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.cssText = 'position:fixed;opacity:0';
  document.body.appendChild(ta);
  ta.select();
  try { if (document.execCommand('copy')) done(); } catch { /* копирование недоступно */ }
  document.body.removeChild(ta);
}

registerActions({
  click: {
    toggleHardCurrent: () => toggleFlag('hard'),
    toggleLearnedCurrent: () => toggleFlag('learned'),
    toggleBlurAnswer: () => { state.isAnswerBlurred = !state.isAnswerBlurred; applyAnswerBlurState(); },
    fontSize: (el) => setAnswerFontSize(clamp(state.answerFontSize + Number(el.dataset.arg), 13, 24)),
    toggleLargeFont: () => setAnswerFontSize(state.answerFontSize >= 20 ? 15 : 20),
    copyCodeSnippet,
    hideAlert: () => $('alertBox').classList.add('hidden'),
  },
});
