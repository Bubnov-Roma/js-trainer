// Экспорт / импорт файла и сброс к встроенным данным.

import * as db from '../core/db.js';
import { state } from '../state.js';
import { registerActions, showAlert } from './dom.js';
import { afterDataChange } from './render.js';
import { hooks } from '../state.js';

function exportJson() {
  const blob = new Blob([JSON.stringify(db.exportPayload(), null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `js-trainer-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function importJson(input) {
  const file = input.files && input.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    try {
      const result = db.importPayload(JSON.parse(ev.target.result));
      if (!result.ok) { showAlert(result.error, { sticky: true }); return; }
      afterDataChange();
      showAlert(result.changed
        ? 'Данные из файла добавлены к текущим. Ничего из имеющегося не удалено.'
        : 'В файле нет ничего нового — всё уже есть в приложении.');
    } catch {
      showAlert('Не удалось прочитать файл: это не JSON-экспорт тренажёра.', { sticky: true });
    }
  };
  reader.readAsText(file);
  input.value = '';
}

function resetData() {
  if (!window.confirm('Вернуть встроенные срезы №1 и №2 к исходному виду, удалить свои вопросы и срезы и обнулить прогресс?\n\nЕсли подключена синхронизация, сброс дойдёт и до других устройств. Сначала можно сделать экспорт.')) return;
  hooks.stopAudio();
  db.resetToSeed();
  state.topicFilter = 'all';
  state.statusFilter = 'all';
  state.searchQuery = '';
  state.currentSliceId = db.getSlices()[0].id;
  afterDataChange();
  showAlert('Данные сброшены к исходным.');
}

registerActions({
  click: { exportJson, resetData },
  change: { importJson: (el) => importJson(el) },
});

