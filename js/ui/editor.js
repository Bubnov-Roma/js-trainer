// Редактор: добавить / изменить вопрос (с выбором места в срезе), создать срез,
// переименовать срез и темы. Ответ редактируется визуально (жирный, списки, код) или как HTML.

import * as db from '../core/db.js';
import { POSITION_START } from '../core/db.js';
import {
  escapeHtml, sanitizeHtml, stripHtmlToPlainText, markdownLiteToHtml, inlineMarkdownToHtml, looksLikeHtml,
} from '../core/utils.js';
import { state, hooks } from '../state.js';
import { getCurrentQuestion, getCurrentSlice, getNumbers } from '../queue.js';
import { $, show, hide, fillSelect, registerActions, showAlert } from './dom.js';
import { afterDataChange, switchSlice } from './render.js';

const FIELD_KEYS = ['qfTopic', 'qfQuestion', 'qfTtsQuestion', 'qfTtsAnswer', 'qfFeedback', 'qfCode'];
const KEEP = '__keep__';
const END = '__end__';

let tab = 'question';
let editingId = null;          // null — добавляем новый вопрос
let originalAnswerText = '';   // текст ответа до правки — чтобы заметить «озвучка отстала от ответа»
let htmlMode = false;
let dirty = false;
let returnFocus = null;

const isOpen = () => !$('editorModal').classList.contains('hidden');
export const isEditorOpen = isOpen;

// ---------- открытие / закрытие ----------

/**
 * opts: { tab, questionId, sliceId, afterId, focus }
 *   questionId — редактировать этот вопрос; иначе создаём новый.
 *   afterId — после какого вопроса вставить новый (POSITION_START — в начало, null — в конец).
 *   focus — 'question' | 'answer' — куда поставить курсор.
 */
export function openEditor(opts = {}) {
  hooks.stopAudio();
  returnFocus = document.activeElement;
  const modal = $('editorModal');
  show(modal);
  document.body.classList.add('modal-open');
  setTab(opts.tab || 'question', opts);
}

function closeEditor(force = false) {
  if (!force && dirty && !window.confirm('Закрыть без сохранения? Несохранённые изменения пропадут.')) return;
  hide($('editorModal'));
  document.body.classList.remove('modal-open');
  dirty = false;
  if (returnFocus && typeof returnFocus.focus === 'function') returnFocus.focus();
}

function setTab(name, opts = {}) {
  tab = name;
  const forms = { question: $('questionForm'), slice: $('sliceForm'), manage: $('managePanel') };
  Object.entries(forms).forEach(([key, el]) => (key === name ? show(el) : hide(el)));
  const btns = { question: 'tabQuestionBtn', slice: 'tabSliceBtn', manage: 'tabManageBtn' };
  Object.entries(btns).forEach(([key, id]) => { $(id).className = key === name ? 'tab-on' : 'tab-off'; });

  if (name === 'question') loadQuestionForm(opts);
  else if (name === 'slice') { $('sfTitle').value = ''; $('sfSpoken').value = ''; setTimeout(() => $('sfTitle').focus(), 30); }
  else renderManagePanel();
}

// ---------- форма вопроса ----------

function topicsDatalist() {
  $('topicsDatalist').innerHTML = db.getAllTopics().map((t) => `<option value="${escapeHtml(t)}"></option>`).join('');
}

function loadQuestionForm({ questionId = null, sliceId = null, afterId, focus = 'question' } = {}) {
  const editing = questionId ? db.getQuestion(questionId) : null;
  editingId = editing ? editing.id : null;
  dirty = false;
  setHtmlMode(false);
  $('qfError').classList.add('hidden');
  topicsDatalist();

  const slices = db.getSlices();
  const targetSlice = editing?.sliceId || sliceId || getCurrentSlice()?.id;
  fillSelect($('qfSlice'), slices.map((s) => ({ value: s.id, label: s.title })), targetSlice);

  if (editing) {
    $('editorTitle').textContent = `Редактирование вопроса №${getNumbers().get(editing.id)}`;
    $('qfTopic').value = editing.category;
    $('qfQuestion').value = editing.question;
    $('qfTtsQuestion').value = editing.ttsQuestion;
    $('qfAnswer').innerHTML = sanitizeHtml(editing.answerHtml);
    $('qfTtsAnswer').value = editing.ttsAnswer;
    $('qfFeedback').value = editing.feedbackNote;
    $('qfCode').value = editing.code;
    originalAnswerText = stripHtmlToPlainText(editing.answerHtml);
  } else {
    $('editorTitle').textContent = 'Новый вопрос';
    const current = getCurrentQuestion();
    $('qfTopic').value = current && current.sliceId === targetSlice ? current.category : '';
    FIELD_KEYS.slice(1).forEach((id) => { $(id).value = ''; });
    $('qfAnswer').innerHTML = '';
    originalAnswerText = '';
  }

  $('qfDeleteBtn').classList.toggle('hidden', !editing);
  $('qfSaveAnotherBtn').classList.toggle('hidden', Boolean(editing));
  $('qfSaveBtn').textContent = editing ? 'Сохранить' : 'Добавить';
  fillPositions(targetSlice, editing, afterId);
  updateTtsHint();

  setTimeout(() => {
    const target = focus === 'answer' ? $('qfAnswer') : $('qfQuestion');
    target.focus();
    if (focus === 'answer') placeCaretAtEnd(target);
  }, 40);
}

function placeCaretAtEnd(el) {
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}

/** Список «Место в срезе»: в начало / после №N… / в конец. */
function fillPositions(sliceId, editing, preferAfter) {
  const all = db.getQuestions(sliceId);
  const numbers = new Map(all.map((q, i) => [q.id, i + 1]));
  const others = all.filter((q) => !editing || q.id !== editing.id);
  const short = (t) => (t.length > 60 ? `${t.slice(0, 57)}…` : t);

  const options = [];
  const sameSlice = editing && editing.sliceId === sliceId;
  if (sameSlice) options.push({ value: KEEP, label: `Оставить на месте (№${numbers.get(editing.id)})` });
  if (!others.length) {
    options.push({ value: END, label: 'Первый вопрос среза' });
  } else {
    options.push({ value: POSITION_START, label: 'В начало среза' });
    others.forEach((q, i) => {
      const last = i === others.length - 1;
      options.push({ value: q.id, label: `${last ? 'В конец — после' : 'После'} №${numbers.get(q.id)}: ${short(q.question)}` });
    });
  }

  let selected;
  if (sameSlice) selected = KEEP;
  else if (preferAfter === POSITION_START) selected = POSITION_START;
  else if (preferAfter && others.some((q) => q.id === preferAfter)) selected = preferAfter;
  else if (preferAfter === undefined && !editing) {
    const cur = getCurrentQuestion();
    selected = cur && cur.sliceId === sliceId && others.some((q) => q.id === cur.id) ? cur.id : (others.length ? others[others.length - 1].id : END);
  } else selected = others.length ? others[others.length - 1].id : END;

  fillSelect($('qfPosition'), options, selected);
}

function positionToAfterId(value) {
  if (value === END) return null;
  return value;   // POSITION_START или id вопроса
}

// ---------- редактор ответа ----------

function currentAnswerHtml() {
  if (htmlMode) {
    const raw = $('qfAnswerHtml').value;
    return sanitizeHtml(looksLikeHtml(raw) ? raw : markdownLiteToHtml(raw));
  }
  return sanitizeHtml($('qfAnswer').innerHTML);
}

function setHtmlMode(on) {
  if (on === htmlMode && $('qfAnswer')) {
    if (!on) { $('qfAnswer').classList.remove('hidden'); $('qfAnswerHtml').classList.add('hidden'); }
    return;
  }
  const rich = $('qfAnswer');
  const raw = $('qfAnswerHtml');
  if (on) {
    raw.value = sanitizeHtml(rich.innerHTML).replace(/<\/(p|li|ul|ol|blockquote)>/g, '</$1>\n').trim();
    rich.classList.add('hidden');
    raw.classList.remove('hidden');
    raw.focus();
  } else {
    rich.innerHTML = currentAnswerHtml();
    raw.classList.add('hidden');
    rich.classList.remove('hidden');
  }
  htmlMode = on;
  $('htmlModeBtn').classList.toggle('bg-slate-700', on);
  $('htmlModeBtn').classList.toggle('text-white', on);
  $('answerToolbar').querySelectorAll('[data-arg]:not([data-arg="html"])').forEach((b) => { b.disabled = on; b.classList.toggle('opacity-40', on); });
}

function format(command) {
  if (htmlMode) return;
  const rich = $('qfAnswer');
  rich.focus();
  switch (command) {
    case 'bold': document.execCommand('bold'); break;
    case 'italic': document.execCommand('italic'); break;
    case 'ul': document.execCommand('insertUnorderedList'); break;
    case 'ol': document.execCommand('insertOrderedList'); break;
    case 'clear': document.execCommand('removeFormat'); document.execCommand('unlink'); break;
    case 'code': {
      const text = window.getSelection().toString();
      if (text) document.execCommand('insertHTML', false, `<code>${escapeHtml(text)}</code>`);
      break;
    }
    default: break;
  }
  markDirty();
}

function onPasteAsText(e) {
  e.preventDefault();
  const text = (e.clipboardData || window.clipboardData).getData('text/plain');
  if (!text) return;
  const html = /\n/.test(text.trim()) ? markdownLiteToHtml(text) : inlineMarkdownToHtml(text.trim());
  document.execCommand('insertHTML', false, html);
  markDirty();
}

function updateTtsHint() {
  const tts = $('qfTtsAnswer').value.trim();
  const changed = editingId && stripHtmlToPlainText(currentAnswerHtml()) !== originalAnswerText;
  $('qfTtsHint').classList.toggle('hidden', !(tts && changed));
}

function markDirty() {
  dirty = true;
  updateTtsHint();
}

// ---------- сохранение ----------

function collect() {
  return {
    sliceId: $('qfSlice').value,
    fields: {
      category: $('qfTopic').value,
      question: $('qfQuestion').value,
      ttsQuestion: $('qfTtsQuestion').value,
      answerHtml: currentAnswerHtml(),
      ttsAnswer: $('qfTtsAnswer').value,
      feedbackNote: $('qfFeedback').value,
      code: $('qfCode').value,
    },
  };
}

function showError(message) {
  const el = $('qfError');
  el.textContent = message;
  el.classList.remove('hidden');
}

function saveQuestion({ another = false } = {}) {
  const { sliceId, fields } = collect();
  if (!fields.question.trim()) { showError('Введите текст вопроса.'); $('qfQuestion').focus(); return; }
  if (!stripHtmlToPlainText(fields.answerHtml)) { showError('Введите эталонный ответ.'); $('qfAnswer').focus(); return; }
  if (!fields.category.trim()) { showError('Укажите тему.'); $('qfTopic').focus(); return; }

  const positionValue = $('qfPosition').value;
  let saved;
  if (editingId) {
    const before = db.getQuestion(editingId);
    const moved = before.sliceId !== sliceId || positionValue !== KEEP;
    const placement = moved ? { sliceId, afterId: positionValue === KEEP ? null : positionToAfterId(positionValue) } : null;
    saved = db.updateQuestion(editingId, fields, placement);
  } else {
    saved = db.addQuestion(sliceId, fields, positionToAfterId(positionValue));
  }
  if (!saved) { showError('Не удалось сохранить: вопрос или срез уже удалены (возможно, на другом устройстве).'); return; }

  dirty = false;
  afterDataChange({ focusId: saved.id });
  const number = getNumbers().get(saved.id);

  if (another && !editingId) {
    loadQuestionForm({ sliceId, afterId: saved.id, focus: 'question' });
    $('qfTopic').value = fields.category;
    showAlert(`Вопрос №${number} добавлен. Можно вносить следующий — он встанет следом.`);
  } else {
    closeEditor(true);
    showAlert(editingId ? `Вопрос №${number} сохранён.` : `Вопрос добавлен под номером ${number}.`);
  }
}

function deleteQuestion() {
  const q = db.getQuestion(editingId);
  if (!q) return;
  if (!window.confirm(`Удалить вопрос №${getNumbers().get(q.id)}?\n«${q.question.slice(0, 120)}»`)) return;
  const snapshot = { ...q };
  db.deleteQuestion(q.id);
  closeEditor(true);
  afterDataChange();
  showAlert('Вопрос удалён.', {
    actionLabel: 'Вернуть',
    onAction: () => { db.restoreQuestion(snapshot); afterDataChange({ focusId: snapshot.id }); },
  });
}

// ---------- срезы и темы ----------

function saveSlice() {
  const title = $('sfTitle').value.trim();
  if (!title) return;
  const slice = db.addSlice({ title, spoken: $('sfSpoken').value });
  switchSlice(slice.id);
  setTab('question', { sliceId: slice.id, focus: 'question' });
  showAlert(`Срез «${slice.title}» создан. Добавьте в него первый вопрос.`);
}

function renderManagePanel() {
  const panel = $('managePanel');
  const slice = getCurrentSlice();
  if (!slice) return;
  const questions = db.getQuestions(slice.id);
  const topics = [...new Set(questions.map((q) => q.category))];
  const canDelete = db.getSlices().length > 1;

  panel.innerHTML = `
    <div class="overflow-y-auto p-4 sm:p-6 space-y-5 flex-1">
      <h2 class="text-sm font-bold text-white">Текущий срез</h2>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div class="flex flex-col gap-1">
          <label for="mgTitle" class="field-label">Название</label>
          <input id="mgTitle" type="text" class="field" value="${escapeHtml(slice.title)}" />
        </div>
        <div class="flex flex-col gap-1">
          <label for="mgSpoken" class="field-label">Как объявлять голосом</label>
          <input id="mgSpoken" type="text" class="field" placeholder="Срез третий" value="${escapeHtml(slice.spoken)}" />
        </div>
      </div>
      <button type="button" data-action="saveSliceMeta" class="btn-primary">Сохранить название</button>

      <div class="space-y-2">
        <h3 class="text-xs font-bold text-white">Темы в этом срезе (${topics.length})</h3>
        <p class="field-hint">Переименование меняет тему у всех вопросов, где она указана. Одинаковые названия объединяют темы.</p>
        ${topics.length ? topics.map((t, i) => `
          <div class="flex items-center gap-2">
            <input type="text" class="field flex-1" data-topic-input="${i}" value="${escapeHtml(t)}" aria-label="Тема" />
            <span class="text-[11px] text-slate-500 w-8 text-right">${questions.filter((q) => q.category === t).length}</span>
            <button type="button" data-action="renameTopic" data-index="${i}" class="btn-ghost">Переименовать</button>
          </div>`).join('') : '<p class="text-xs text-slate-500">Тем пока нет.</p>'}
      </div>

      <div class="pt-3 border-t border-slate-800 space-y-2">
        <h3 class="text-xs font-bold text-rose-300">Удаление</h3>
        <button type="button" data-action="deleteSlice" class="btn-danger" ${canDelete ? '' : 'disabled title="Последний срез удалить нельзя"'}>Удалить срез вместе с ${questions.length} вопросами</button>
      </div>
    </div>
    <div class="px-4 sm:px-6 pt-3 pb-safe border-t border-slate-800 flex justify-end">
      <button type="button" data-action="closeEditor" class="btn-ghost">Закрыть</button>
    </div>`;
  panel._topics = topics;
}

function saveSliceMeta() {
  const slice = getCurrentSlice();
  db.updateSlice(slice.id, { title: $('mgTitle').value, spoken: $('mgSpoken').value });
  afterDataChange();
  renderManagePanel();
  showAlert('Срез обновлён.');
}

function renameTopic(el) {
  const panel = $('managePanel');
  const from = panel._topics[Number(el.dataset.index)];
  const to = panel.querySelector(`[data-topic-input="${el.dataset.index}"]`).value;
  const n = db.renameTopic(getCurrentSlice().id, from, to);
  if (n) {
    if (state.topicFilter === from) state.topicFilter = to.trim();
    afterDataChange();
    renderManagePanel();
    showAlert(`Тема переименована у ${n} вопр.`);
  }
}

function deleteSlice() {
  const slice = getCurrentSlice();
  const count = db.getQuestions(slice.id).length;
  if (!window.confirm(`Удалить срез «${slice.title}» и все его вопросы (${count})?\nЭто нельзя отменить.`)) return;
  if (db.deleteSlice(slice.id)) {
    closeEditor(true);
    state.currentSliceId = db.getSlices()[0].id;
    switchSlice(state.currentSliceId);
    showAlert(`Срез «${slice.title}» удалён.`);
  }
}

// ---------- точки входа из интерфейса ----------

const openEditCurrent = (focus) => {
  const q = getCurrentQuestion();
  if (q) openEditor({ questionId: q.id, focus });
};

export function openAddAfterCurrent() {
  const q = getCurrentQuestion();
  openEditor({ sliceId: getCurrentSlice()?.id, afterId: q ? q.id : null });
}

// ---------- инициализация ----------

export function initEditor() {
  const modal = $('editorModal');

  // Изменения в любом поле формы → «есть несохранённое».
  $('questionForm').addEventListener('input', markDirty);
  $('answerToolbar').addEventListener('mousedown', (e) => e.preventDefault());   // не терять выделение в ответе
  $('qfAnswer').addEventListener('paste', onPasteAsText);
  try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch { /* не критично */ }

  // Клик по затемнению закрывает окно (но не выделение мышью, начатое внутри формы).
  let pressedOnBackdrop = false;
  modal.addEventListener('mousedown', (e) => { pressedOnBackdrop = e.target === modal; });
  modal.addEventListener('click', (e) => { if (e.target === modal && pressedOnBackdrop) closeEditor(); });

  modal.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); closeEditor(); }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && tab === 'question') { e.preventDefault(); saveQuestion(); }
  });
}

registerActions({
  click: {
    openAddQuestion: openAddAfterCurrent,
    addAfterCurrent: openAddAfterCurrent,
    addAfterQuestion: (el) => openEditor({ sliceId: db.getQuestion(el.dataset.id)?.sliceId, afterId: el.dataset.id }),
    editQuestion: () => openEditCurrent('question'),
    editQuestionText: () => openEditCurrent('question'),
    editAnswer: () => openEditCurrent('answer'),
    editQuestionById: (el) => openEditor({ questionId: el.dataset.id, focus: 'question' }),
    openSliceManager: () => openEditor({ tab: 'manage' }),
    closeEditor: () => closeEditor(),
    editorTab: (el) => {
      if (dirty && tab === 'question' && !window.confirm('Перейти на другую вкладку? Несохранённые изменения пропадут.')) return;
      setTab(el.dataset.arg, { sliceId: getCurrentSlice()?.id });
    },
    fmt: (el) => (el.dataset.arg === 'html' ? setHtmlMode(!htmlMode) : format(el.dataset.arg)),
    ttsQuestionFromText: () => { $('qfTtsQuestion').value = ''; markDirty(); },
    ttsAnswerFromAnswer: () => { $('qfTtsAnswer').value = ''; markDirty(); },
    deleteQuestion,
    saveAndAnother: () => saveQuestion({ another: true }),
    saveSliceMeta,
    renameTopic,
    deleteSlice,
  },
  change: {
    editorSliceChanged: () => {
      const sliceId = $('qfSlice').value;
      fillPositions(sliceId, editingId ? db.getQuestion(editingId) : null, undefined);
      markDirty();
    },
  },
  submit: {
    saveQuestion: () => saveQuestion(),
    saveSlice,
  },
});
