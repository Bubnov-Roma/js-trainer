// Боковая панель: выбор среза, фильтры, поиск, список вопросов, прогресс.

import * as db from '../core/db.js';
import { escapeHtml } from '../core/utils.js';
import { KEYS, setItem } from '../core/storage.js';
import { state, hooks } from '../state.js';
import { getCurrentSlice, getSliceQuestions, getNumbers, rebuildOrder } from '../queue.js';
import { $, fillSelect, registerActions } from './dom.js';
import { renderCurrentCard } from './card.js';

// ---------- срезы и темы ----------

export function populateSliceSelectors() {
  const options = db.getSlices().map((s) => ({ value: s.id, label: `${s.title} (${db.getQuestions(s.id).length})` }));
  const current = getCurrentSlice();
  ['headerSliceSelect', 'sidebarSliceSelect'].forEach((id) => fillSelect($(id), options, current?.id));
  $('sidebarTitle').textContent = current ? `${current.title} · Аудио-студия` : 'Аудио-студия';
}

export function populateTopicControls() {
  const questions = getSliceQuestions();
  const topics = [...new Set(questions.map((q) => q.category).filter(Boolean))];
  if (state.topicFilter !== 'all' && !topics.includes(state.topicFilter)) state.topicFilter = 'all';

  const count = (t) => questions.filter((q) => q.category === t).length;
  const options = [{ value: 'all', label: `Все темы (${questions.length})` }, ...topics.map((t) => ({ value: t, label: `${t} (${count(t)})` }))];
  ['topicFilter', 'quickTopicSelect'].forEach((id) => fillSelect($(id), options, state.topicFilter));

  const wrap = $('topicPillsContainer');
  wrap.innerHTML = '';
  const pill = (value, label) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.action = 'topicPill';
    btn.dataset.arg = value;
    btn.textContent = label;
    btn.className = state.topicFilter === value
      ? 'px-2.5 py-1 rounded-full text-[11px] font-semibold bg-indigo-600 text-white whitespace-nowrap shrink-0 transition'
      : 'px-2.5 py-1 rounded-full text-[11px] font-medium bg-slate-800 text-slate-300 hover:bg-slate-700 whitespace-nowrap shrink-0 transition';
    wrap.appendChild(btn);
  };
  pill('all', `Все темы (${questions.length})`);
  topics.forEach((t) => pill(t, `${t} · ${count(t)}`));
}

// ---------- список вопросов ----------

export function renderSidebar() {
  const listEl = $('questionList');
  const numbers = getNumbers();
  listEl.innerHTML = '';
  let activeRow = null;

  state.order.forEach((id, orderPos) => {
    const item = db.getQuestion(id);
    if (!item) return;
    const isActive = orderPos === state.currentIndex;
    const learned = db.isLearned(id);
    const hard = db.isHard(id);

    const row = document.createElement('div');
    row.className = `group flex items-start rounded-xl border transition ${
      isActive ? 'bg-indigo-600/15 border-indigo-500/40 text-white' : 'border-transparent hover:bg-slate-800/70 text-slate-300'}`;
    row.innerHTML = `
      <button type="button" data-action="selectQuestion" data-index="${orderPos}" class="flex-1 min-w-0 text-left p-2.5 flex items-start gap-2.5">
        <span class="mt-0.5 inline-flex items-center justify-center w-6 h-6 rounded-lg text-[11px] font-bold shrink-0 ${
          learned ? 'bg-emerald-500/20 text-emerald-400' : isActive ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-slate-400'}">${learned ? '✓' : numbers.get(id)}</span>
        <div class="min-w-0 flex-1">
          <div class="flex items-center justify-between gap-1">
            <span class="text-[10px] font-medium text-slate-500 truncate">${escapeHtml(item.category)}</span>
            ${hard ? '<span class="text-amber-400 text-xs leading-none">★</span>' : ''}
          </div>
          <p class="text-xs font-medium line-clamp-2 leading-snug mt-0.5">${escapeHtml(item.question)}</p>
        </div>
      </button>
      <div class="touch-visible flex flex-col gap-0.5 py-1.5 pr-1.5 shrink-0">
        <button type="button" class="icon-btn" data-action="editQuestionById" data-id="${id}" title="Редактировать" aria-label="Редактировать вопрос ${numbers.get(id)}">✎</button>
        <button type="button" class="icon-btn" data-action="addAfterQuestion" data-id="${id}" title="Добавить вопрос после этого" aria-label="Добавить вопрос после ${numbers.get(id)}">＋</button>
      </div>`;
    listEl.appendChild(row);
    if (isActive) activeRow = row;
  });

  if (activeRow) {   // держим текущий вопрос в видимой части длинного списка
    const top = activeRow.offsetTop;
    if (top < listEl.scrollTop || top + activeRow.offsetHeight > listEl.scrollTop + listEl.clientHeight) {
      listEl.scrollTop = Math.max(0, top - listEl.clientHeight / 2);
    }
  }
}

export function updateProgressUI() {
  const slice = getCurrentSlice();
  const total = slice ? db.getQuestions(slice.id).length : 0;
  const count = slice ? db.countLearned(slice.id) : 0;
  const pct = total ? Math.round((count / total) * 100) : 0;
  $('progressText').textContent = `Выучено в срезе: ${count} из ${total} (${pct}%)`;
  $('progressBar').style.width = `${pct}%`;
}

// ---------- фильтры ----------

function refreshQueue() {
  hooks.stopAudio();
  rebuildOrder();
  renderSidebar();
  renderCurrentCard();
}

function applyFilters() {
  state.searchQuery = $('searchInput').value;
  $('clearSearchBtn').classList.toggle('hidden', !state.searchQuery);
  refreshQueue();
}

function setTopic(value) {
  state.topicFilter = value;
  populateTopicControls();
  refreshQueue();
}

const FILTER_BUTTONS = { all: 'filterAllBtn', hard: 'filterHardBtn', unlearned: 'filterUnlearnedBtn' };

/** Подсветка кнопок статуса и содержимое поиска — по текущему state. */
export function syncFilterUI() {
  $('searchInput').value = state.searchQuery;
  $('clearSearchBtn').classList.toggle('hidden', !state.searchQuery);
  Object.entries(FILTER_BUTTONS).forEach(([key, id]) => {
    $(id).className = state.statusFilter === key
      ? 'flex-1 py-1.5 px-2 text-xs font-medium rounded-lg bg-indigo-600 text-white transition'
      : 'flex-1 py-1.5 px-2 text-xs font-medium rounded-lg bg-slate-800 text-slate-300 hover:bg-slate-700 transition';
  });
}

function setStatusFilter(status) {
  state.statusFilter = status;
  syncFilterUI();
  refreshQueue();
}

export function toggleSidebar(open) {
  const sidebar = $('sidebar');
  const overlay = $('mobileSidebarOverlay');
  sidebar.classList.toggle('-translate-x-full', !open);
  overlay.classList.toggle('hidden', !open);
}

export function selectSlice(id) {
  setItem(KEYS.activeSlice, id);
}

registerActions({
  click: {
    openSidebar: () => toggleSidebar(true),
    closeSidebar: () => toggleSidebar(false),
    clearSearch: () => { $('searchInput').value = ''; applyFilters(); },
    setStatusFilter: (el) => setStatusFilter(el.dataset.arg),
    topicPill: (el) => setTopic(el.dataset.arg),
    selectQuestion: (el) => {
      hooks.stopAudio();
      state.currentIndex = Number(el.dataset.index);
      renderSidebar();
      renderCurrentCard();
      toggleSidebar(false);
    },
  },
  input: { search: applyFilters },
  change: { changeTopic: (el) => setTopic(el.value) },
});
