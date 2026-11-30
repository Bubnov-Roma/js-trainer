import * as db from '../core/db.js';
import { state } from '../state.js';
import { rebuildOrder } from '../queue.js';
import { renderAll } from './render.js';

let openDropdown = null; // 'slice' | 'topic' | null

function getCurrentSliceObj() {
  return db.getSlice(state.currentSliceId) || db.getSlices()[0] || null;
}

export function getSliceTopics(slice = getCurrentSliceObj()) {
  if (!slice) return [];
  const questions = db.getQuestions(slice.id);
  const seen = new Set();
  for (const q of questions) {
    const topic = String(q?.category || '').trim();
    if (topic) seen.add(topic);
  }
  return Array.from(seen);
}

function getSelectedTopicsArray() {
  if (!Array.isArray(state.selectedTopics)) {
    state.selectedTopics = [];
  }
  return state.selectedTopics;
}

export function matchesSelectedTopics(question) {
  const allTopics = getSliceTopics();
  const selected = getSelectedTopicsArray();
  if (!allTopics.length || selected.length === 0 || selected.length === allTopics.length) {
    return true;
  }
  return selected.includes(String(question?.category || '').trim());
}

function formatSelectedTopicsLabel(selectedTopics, allTopics) {
  if (!allTopics.length) return 'Темы';
  if (!selectedTopics.length || selectedTopics.length === allTopics.length) {
    return 'Все темы';
  }
  const first = selectedTopics[0];
  const extra = selectedTopics.length - 1;
  return extra > 0 ? `${first} +${extra}` : first;
}

export function closeAllDropdowns() {
  openDropdown = null;
  const sliceBtn = document.getElementById('sliceDropdownBtn');
  const sliceMenu = document.getElementById('sliceDropdownMenu');
  const mobileTopicBtn = document.getElementById('mobileTopicDropdownBtn');
  const topicMenu = document.getElementById('topicDropdownMenu');

  sliceMenu?.classList.add('hidden');
  topicMenu?.classList.add('hidden');
  sliceBtn?.setAttribute('aria-expanded', 'false');
  mobileTopicBtn?.setAttribute('aria-expanded', 'false');
}

function renderSliceDropdown() {
  const sliceMenu = document.getElementById('sliceDropdownMenu');
  if (!sliceMenu) return;

  const slices = db.getSlices();
  const activeId = state.currentSliceId;

  sliceMenu.innerHTML = slices.map((slice) => {
    const isActive = slice.id === activeId;
    const count = db.getQuestions(slice.id).length;
    return `
      <button
        type="button"
        role="option"
        aria-selected="${isActive}"
        data-dropdown-slice="${escapeAttr(slice.id)}"
        class="w-full text-left px-3 py-2 rounded-xl text-xs flex items-center justify-between gap-2 transition ${
          isActive
            ? 'bg-indigo-600 text-white font-semibold'
            : 'text-slate-200 hover:bg-slate-800'
        }"
      >
        <span class="truncate">${escapeHtml(slice.title || slice.id)}</span>
        <span class="font-mono text-[11px] ${isActive ? 'text-indigo-100' : 'text-slate-400'} shrink-0">${count}</span>
      </button>
    `;
  }).join('');
}

export function renderTopicControls() {
  const allTopics = getSliceTopics();
  const selected = getSelectedTopicsArray();
  const isAllMode = selected.length === 0 || selected.length === allTopics.length;

  const mobileTopicBtnLabel = document.getElementById('mobileTopicBtnLabel');
  const desktopStrip = document.getElementById('desktopTopicStrip');
  const mobileStrip = document.getElementById('mobileTopicStrip');
  const desktopAllBtn = document.getElementById('desktopAllTopicsBtn');
  const mobileAllBtn = document.getElementById('mobileAllTopicsBtn');
  const sidebarChecklist = document.getElementById('sidebarTopicChecklist');

  if (mobileTopicBtnLabel) {
    mobileTopicBtnLabel.textContent = formatSelectedTopicsLabel(selected, allTopics);
  }

  [desktopAllBtn, mobileAllBtn].forEach((btn) => {
    if (!btn) return;
    btn.classList.toggle('bg-indigo-600', isAllMode);
    btn.classList.toggle('text-white', isAllMode);
    btn.classList.toggle('border-indigo-500', isAllMode);
    btn.classList.toggle('bg-slate-800', !isAllMode);
    btn.classList.toggle('text-slate-300', !isAllMode);
    btn.classList.toggle('border-slate-700', !isAllMode);
  });

  const pillHtml = allTopics.map((topic) => {
    const isSelected = !isAllMode && selected.includes(topic);
    return `
      <button
        type="button"
        data-topic-toggle="${escapeAttr(topic)}"
        aria-pressed="${isSelected}"
        class="px-2.5 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap shrink-0 border transition ${
          isSelected
            ? 'bg-indigo-600 text-white border-indigo-500 shadow-sm'
            : 'bg-slate-800/90 text-slate-300 border-slate-700/80 hover:bg-slate-700 hover:text-white'
        }"
      >
        ${escapeHtml(topic)}
      </button>
    `;
  }).join('');

  if (desktopStrip) desktopStrip.innerHTML = pillHtml;
  if (mobileStrip) mobileStrip.innerHTML = pillHtml;

  if (sidebarChecklist) {
    sidebarChecklist.innerHTML = allTopics.map((topic) => {
      const isSelected = !isAllMode && selected.includes(topic);
      return `
        <button
          type="button"
          data-topic-toggle="${escapeAttr(topic)}"
          aria-pressed="${isSelected}"
          class="w-full text-left px-2.5 py-1.5 rounded-lg text-xs flex items-center justify-between gap-2 transition ${
            isSelected
              ? 'bg-indigo-600/25 text-indigo-200 border border-indigo-500/50 font-medium'
              : 'text-slate-300 hover:bg-slate-700/60 border border-transparent'
          }"
        >
          <span class="truncate">${escapeHtml(topic)}</span>
          <span class="text-[11px] font-mono shrink-0">${isSelected ? '✓' : '+'}</span>
        </button>
      `;
    }).join('');
  }

  if (openDropdown === 'topic') {
    renderTopicDropdown();
  }
}

function renderTopicDropdown() {
  const topicMenu = document.getElementById('topicDropdownMenu');
  if (!topicMenu) return;

  const allTopics = getSliceTopics();
  const selected = getSelectedTopicsArray();
  const isAllMode = selected.length === 0 || selected.length === allTopics.length;

  const headerRow = `
    <div class="flex items-center justify-between px-2 py-1.5 mb-1 border-b border-slate-800">
      <span class="text-[11px] font-semibold text-slate-400">Темы среза</span>
      <button type="button" data-action="toggleAllTopics" class="text-[11px] font-semibold text-indigo-300 hover:text-indigo-200">
        ${isAllMode ? 'Снять выбор' : 'Все темы'}
      </button>
    </div>
  `;

  const itemsHtml = allTopics.map((topic) => {
    const isSelected = !isAllMode && selected.includes(topic);
    return `
      <button
        type="button"
        role="option"
        aria-selected="${isSelected}"
        data-topic-toggle="${escapeAttr(topic)}"
        class="w-full text-left px-3 py-2 rounded-xl text-xs flex items-center justify-between gap-2 transition ${
          isSelected
            ? 'bg-indigo-600 text-white font-semibold'
            : 'text-slate-200 hover:bg-slate-800'
        }"
      >
        <span class="truncate">${escapeHtml(topic)}</span>
        <span class="text-xs font-bold shrink-0">${isSelected ? '✓' : ''}</span>
      </button>
    `;
  }).join('');

  topicMenu.innerHTML = headerRow + (itemsHtml || '<div class="px-3 py-2 text-xs text-slate-400">Темы не найдены</div>');
}

export function toggleSliceDropdown(event) {
  event?.stopPropagation();
  const sliceBtn = document.getElementById('sliceDropdownBtn');
  const sliceMenu = document.getElementById('sliceDropdownMenu');
  if (!sliceMenu) return;

  if (openDropdown === 'slice') {
    closeAllDropdowns();
    return;
  }
  closeAllDropdowns();
  renderSliceDropdown();
  sliceMenu.classList.remove('hidden');
  sliceBtn?.setAttribute('aria-expanded', 'true');
  openDropdown = 'slice';
}

export function toggleTopicDropdown(event) {
  event?.stopPropagation();
  const mobileTopicBtn = document.getElementById('mobileTopicDropdownBtn');
  const topicMenu = document.getElementById('topicDropdownMenu');
  if (!topicMenu) return;

  if (openDropdown === 'topic') {
    closeAllDropdowns();
    return;
  }
  closeAllDropdowns();
  renderTopicDropdown();
  topicMenu.classList.remove('hidden');
  mobileTopicBtn?.setAttribute('aria-expanded', 'true');
  openDropdown = 'topic';
}

export function toggleTopic(topic) {
  const allTopics = getSliceTopics();
  const current = [...getSelectedTopicsArray()];
  const isAllMode = current.length === 0 || current.length === allTopics.length;

  if (isAllMode) {
    state.selectedTopics = [topic];
  } else if (current.includes(topic)) {
    state.selectedTopics = current.filter((t) => t !== topic);
  } else {
    state.selectedTopics = [...current, topic];
  }

  renderTopicControls();
  rebuildOrder();
  renderAll();
}

export function toggleAllTopics() {
  const allTopics = getSliceTopics();
  const current = getSelectedTopicsArray();
  const isAllMode = current.length === 0 || current.length === allTopics.length;

  state.selectedTopics = isAllMode ? [] : [...allTopics];
  renderTopicControls();
  rebuildOrder();
  renderAll();
}

export function initHeaderFilters() {
  if (!Array.isArray(state.selectedTopics)) {
    state.selectedTopics = [];
  }

  document.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const sliceOption = target.closest('[data-dropdown-slice]');
    if (sliceOption) {
      const sliceId = sliceOption.getAttribute('data-dropdown-slice');
      closeAllDropdowns();
      if (sliceId && db.getSlice(sliceId)) {
        state.currentSliceId = sliceId;
        state.selectedTopics = [];
        rebuildOrder();
        renderAll();
        renderTopicControls();
      }
      return;
    }

    const topicBtn = target.closest('[data-topic-toggle]');
    if (topicBtn) {
      const topic = topicBtn.getAttribute('data-topic-toggle');
      if (topic) toggleTopic(topic);
      return;
    }

    if (
      openDropdown &&
      !target.closest('#sliceDropdownMenu') &&
      !target.closest('#sliceDropdownBtn') &&
      !target.closest('#topicDropdownMenu') &&
      !target.closest('#mobileTopicDropdownBtn')
    ) {
      closeAllDropdowns();
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && openDropdown) {
      closeAllDropdowns();
    }
  });

  renderTopicControls();
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeAttr(value) {
  return escapeHtml(value).replace(/'/g, '&#39;');
}
