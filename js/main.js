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
import './ui/sidebar.js';
import './ui/player.js';
import './ui/data-io.js';

function init() {
  db.loadDb();

  const savedSlice = getItem(KEYS.activeSlice);
  state.currentSliceId = db.getSlice(savedSlice) ? savedSlice : db.getSlices()[0].id;
  const savedFont = parseInt(getItem(KEYS.fontSize), 10);
  if (Number.isFinite(savedFont)) state.answerFontSize = clamp(savedFont, 13, 24);

  initEventDelegation();
  initEditor();
  initSyncUi();
  restoreSettings();
  initSpeechVoices();
  applyAnswerFontSize();

  rebuildOrder();
  renderAll();

  // Изменения «со стороны» (облако, импорт, другая вкладка) сразу видны на экране.
  db.subscribe(({ origin }) => { if (origin === 'remote') afterDataChange(); });

  setupKeyboardShortcuts(() => {
    const q = getCurrentQuestion();
    if (q) openEditor({ questionId: q.id });
  });
  initSync();
  initPwa();
}

init();
