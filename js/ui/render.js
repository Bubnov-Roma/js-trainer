// Сборка интерфейса: полная перерисовка и реакция на изменение данных.

import * as db from '../core/db.js';
import { state, hooks } from '../state.js';
import { reconcileOrder, rebuildOrder, focusQuestion, getCurrentSlice } from '../queue.js';
import { registerActions } from './dom.js';
import { populateSliceSelectors, populateTopicControls, renderSidebar, updateProgressUI, selectSlice, syncFilterUI } from './sidebar.js';
import { renderCurrentCard } from './card.js';

export function renderAll() {
  populateSliceSelectors();
  populateTopicControls();
  syncFilterUI();
  renderSidebar();
  renderCurrentCard();
  updateProgressUI();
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
  getCurrentSlice();                 // если текущий срез удалили — переключит на первый
  populateTopicControls();           // тема могла исчезнуть
  reconcileOrder();
  if (focusId) focusQuestion(focusId);
  renderAll();
}

registerActions({
  change: { changeSlice: (el) => switchSlice(el.value) },
});
