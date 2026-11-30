// «Очередь» вопросов текущего среза: фильтры, порядок, текущий вопрос.
// Порядок хранится как список id, поэтому правки/вставки не сбивают его.

import * as db from './core/db.js';
import { state } from './state.js';
import { matchesSelectedTopics } from './ui/headerFilters.js';

export function getCurrentSlice() {
  let slice = db.getSlice(state.currentSliceId);
  if (!slice) {
    slice = db.getSlices()[0] || null;
    state.currentSliceId = slice ? slice.id : null;
  }
  return slice;
}

export function getSliceQuestions() {
  const slice = getCurrentSlice();
  return slice ? db.getQuestions(slice.id) : [];
}

/** Номера вопросов среза: id → 1, 2, 3… */
export function getNumbers() {
  return new Map(getSliceQuestions().map((q, i) => [q.id, i + 1]));
}

const stripTags = (html) => String(html || '').replace(/<[^>]+>/g, ' ');

export function getFilteredIds() {
  const query = state.searchQuery.trim().toLowerCase();
  return getSliceQuestions()
    .map((q, i) => ({ q, number: i + 1 }))
    .filter(({ q, number }) => {
      if (!matchesSelectedTopics(q)) return false;
      if (state.statusFilter === 'hard' && !db.isHard(q.id)) return false;
      if (state.statusFilter === 'unlearned' && db.isLearned(q.id)) return false;
      if (query) {
        const hay = `${number} ${q.category} ${q.question} ${stripTags(q.answerHtml)} ${q.ttsAnswer} ${q.feedbackNote}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    })
    .map(({ q }) => q.id);
}

function idsOrAll() {
  const ids = getFilteredIds();
  return ids.length ? ids : getSliceQuestions().map((q) => q.id);
}

export function currentId() {
  return state.order[state.currentIndex] || null;
}

export function rebuildOrder(keepId = null) {
  const ids = idsOrAll();
  if (state.isShuffled) {
    for (let i = ids.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
  }
  state.order = ids;
  const pos = keepId ? ids.indexOf(keepId) : -1;
  state.currentIndex = pos >= 0 ? pos : 0;
}

/**
 * Согласует очередь с изменившимися данными, не ломая текущий порядок.
 * В обычном режиме порядок = порядок среза. При перемешивании уцелевшие вопросы остаются
 * на своих местах, а новые встают сразу после текущего — «встраиваются в очередность».
 */
export function reconcileOrder() {
  const curId = currentId();
  const fresh = idsOrAll();
  if (!state.isShuffled) {
    state.order = fresh;
  } else {
    const freshSet = new Set(fresh);
    const kept = state.order.filter((id) => freshSet.has(id));
    const keptSet = new Set(kept);
    const added = fresh.filter((id) => !keptSet.has(id));
    kept.splice(Math.max(0, kept.indexOf(curId) + 1), 0, ...added);
    state.order = kept;
  }
  const pos = state.order.indexOf(curId);
  state.currentIndex = pos >= 0 ? pos : Math.min(state.currentIndex, Math.max(0, state.order.length - 1));
}

export function getCurrentQuestion() {
  const q = db.getQuestion(currentId());
  return q || (state.order.length ? null : getSliceQuestions()[0] || null);
}

/** Делает вопрос текущим; если фильтры его скрывают — сбрасывает их. */
export function focusQuestion(id) {
  const q = db.getQuestion(id);
  if (!q) return;
  if (q.sliceId !== state.currentSliceId) {
    state.currentSliceId = q.sliceId;
    state.topicFilter = 'all';
  }
  if (!state.order.includes(id) || !getFilteredIds().includes(id)) {
    state.topicFilter = 'all';
    state.statusFilter = 'all';
    state.searchQuery = '';
    const search = document.getElementById('searchInput');
    if (search) search.value = '';
    reconcileOrder();
  }
  const pos = state.order.indexOf(id);
  if (pos >= 0) state.currentIndex = pos;
}
