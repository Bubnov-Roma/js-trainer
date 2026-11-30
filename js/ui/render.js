// Сборка интерфейса: полная перерисовка и реакция на изменение данных.

import * as db from '../core/db.js';
import { getItem, setItem } from '../core/storage.js';
import { state, hooks } from '../state.js';
import { reconcileOrder, rebuildOrder, focusQuestion, getCurrentSlice, getCurrentQuestion } from '../queue.js';
import { $, registerActions } from './dom.js';
import { populateSliceSelectors, populateTopicControls, renderSidebar, updateProgressUI, selectSlice, syncFilterUI } from './sidebar.js';
import { renderCurrentCard } from './card.js';

const THEME_KEY = 'js_trainer_theme_v1';

export function applyTheme(theme) {
  const isDark = theme !== 'light';
  document.documentElement.classList.toggle('dark', isDark);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute('content', isDark ? '#0f172a' : '#ffffff');
}

export function initTheme() {
  const saved = getItem(THEME_KEY);
  applyTheme(saved || (document.documentElement.classList.contains('dark') ? 'dark' : 'light'));
}

export function toggleTheme() {
  const next = document.documentElement.classList.contains('dark') ? 'light' : 'dark';
  setItem(THEME_KEY, next);
  applyTheme(next);
}

function renderHeaderBadge() {
  const sliceEl = $('headerSliceLabel');
  const counterEl = $('headerCounter');
  const slice = getCurrentSlice();
  if (sliceEl && slice) sliceEl.textContent = slice.title;
  if (counterEl) {
    const total = state.order.length;
    const pos = total ? Math.min(state.currentIndex + 1, total) : 0;
    counterEl.textContent = `${pos} / ${total}`;
  }

  const q = getCurrentQuestion();
  const hardBtn = $('markHardBtn');
  const learnedBtn = $('markLearnedBtn');
  const hardIcon = $('markHardIcon');
  const learnedIcon = $('markLearnedIcon');
  const hard = q ? db.isHard(q.id) : false;
  const learned = q ? db.isLearned(q.id) : false;
  if (hardBtn) hardBtn.classList.toggle('is-active', Boolean(hard));
  if (hardIcon) hardIcon.textContent = hard ? '★' : '☆';
  if (learnedBtn) learnedBtn.classList.toggle('is-active', Boolean(learned));
  if (learnedIcon) learnedIcon.textContent = learned ? '●' : '○';

  const hideBtn = $('toggleAnswerVisibilityBtn');
  if (hideBtn) hideBtn.classList.toggle('is-active', Boolean(state.isAnswerBlurred));
}

export function renderAll() {
  populateSliceSelectors();
  populateTopicControls();
  syncFilterUI();
  renderSidebar();
  renderCurrentCard();
  updateProgressUI();
  renderHeaderBadge();
}

export function switchSlice(sliceId) {
  if (!db.getSlice(sliceId)) return;
  hooks.stopAudio();
  state.currentSliceId = sliceId;
  state.topicFilter = 'all';
  selectSlice(sliceId);
  rebuildOrder();
  renderAll();
}

/** Вызывается после любой правки данных (в том числе пришедшей из облака или другой вкладки). */
export function afterDataChange({ focusId = null } = {}) {
  getCurrentSlice();
  populateTopicControls();
  reconcileOrder();
  if (focusId) focusQuestion(focusId);
  renderAll();
}

registerActions({
  change: { changeSlice: (el) => switchSlice(el.value) },
  click: { toggleTheme },
});
