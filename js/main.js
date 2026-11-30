// Точка входа: загрузка данных → восстановление настроек → первая отрисовка → подключение модулей.

import * as db from './core/db.js';
import { KEYS, getItem } from './core/storage.js';
import { clamp } from './core/utils.js';
import { state } from './state.js';
import { rebuildOrder, getCurrentQuestion } from './queue.js';
import { initEventDelegation } from './ui/dom.js';
import { applyAnswerFontSize } from './ui/card.js';
import { restoreSettings, initSpeechVoices } from './ui/settings.js';
import { afterDataChange, renderAll } from './ui/render.js';
import { initEditor, openEditor } from './ui/editor.js';
import { initSyncUi } from './ui/sync-ui.js';
import { setupKeyboardShortcuts } from './ui/shortcuts.js';
import { initSync } from './sync/manager.js';
import { initPwa } from './pwa.js';
import {
  initHeaderFilters,
  renderTopicControls,
  toggleSliceDropdown,
  toggleTopicDropdown,
  toggleAllTopics,
} from './ui/headerFilters.js';
import './ui/sidebar.js';
import './ui/player.js';
import './ui/data-io.js';

function bindHeaderActions() {
  document.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target.closest('[data-action]') : null;
    if (!target) return;
    const action = target.getAttribute('data-action');
    if (action === 'toggleSliceDropdown') toggleSliceDropdown(event);
    else if (action === 'toggleTopicDropdown') toggleTopicDropdown(event);
    else if (action === 'toggleAllTopics') toggleAllTopics();
  });
}

function init() {
  db.loadDb();

  const savedSlice = getItem(KEYS.activeSlice);
  state.currentSliceId = db.getSlice(savedSlice) ? savedSlice : db.getSlices()[0].id;
  const savedFont = parseInt(getItem(KEYS.fontSize), 10);
  if (Number.isFinite(savedFont)) state.answerFontSize = clamp(savedFont, 13, 24);

  initEventDelegation();
  bindHeaderActions();
  initEditor();
  initSyncUi();
  restoreSettings();
  initSpeechVoices();
  applyAnswerFontSize();

  rebuildOrder();
  renderAll();
  initHeaderFilters();
  renderTopicControls();

  // Изменения «со стороны» (облако, импорт, другая вкладка) сразу видны на экране.
  db.subscribe(({ origin }) => {
    if (origin === 'remote') {
      afterDataChange();
      renderTopicControls();
    }
  });

  setupKeyboardShortcuts(() => {
    const q = getCurrentQuestion();
    if (q) openEditor({ questionId: q.id });
  });
  initSync();
  initPwa();
}

init();
