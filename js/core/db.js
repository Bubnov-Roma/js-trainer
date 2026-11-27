// Локальная база тренажёра: срезы, вопросы и прогресс в localStorage.
//
// Схема (см. merge.js):
//   slices:    { [id]: { id, title, spoken, pos, updatedAt, deleted? } }
//   questions: { [id]: { id, sliceId, pos, category, question, ttsQuestion, answerHtml,
//                        ttsAnswer, feedbackNote, code, updatedAt, deleted? } }
//   progress:  { [questionId]: { learned, hard, updatedAt } }
//
// pos — дробная позиция: вставка «между A и B» = среднее pos, ничего не перенумеровывается.
// Номер вопроса в интерфейсе всегда вычисляется по месту в списке.

import { INITIAL_SLICES } from '../data/initial-slices.js';
import { KEYS, getJson, setJson } from './storage.js';
import { DB_VERSION, POS_STEP, COLLECTIONS, emptyDb, mergeDbs, fingerprint, normalizeDb } from './merge.js';
import { sanitizeHtml, stripHtmlToPlainText, debounce, uid } from './utils.js';

/** Значение «после какого вопроса» для вставки в самое начало среза. */
export const POSITION_START = '__start__';

let db = emptyDb();
let lastTs = 0;
let cache = new Map();
const listeners = new Set();

// ---------- служебное ----------

/** Монотонные метки времени: два изменения в одну миллисекунду всё равно различаются. */
const nextTs = () => (lastTs = Math.max(Date.now(), lastTs + 1));

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

const persist = debounce(() => {
  if (!setJson(KEYS.db, db)) {
    window.dispatchEvent(new CustomEvent('trainer:storage-error'));
  }
}, 300);

/** origin: 'local' — правка пользователя; 'remote' — слияние из облака/файла/другой вкладки. */
function commit(origin = 'local') {
  cache.clear();
  persist();
  listeners.forEach((fn) => fn({ origin }));
}

export function flushDb() {
  persist.flush();
}

function maxTimestamp(database) {
  let max = 0;
  for (const coll of COLLECTIONS) {
    for (const e of Object.values(database[coll])) max = Math.max(max, e.updatedAt || 0);
  }
  return max;
}

const byPos = (a, b) => a.pos - b.pos || (a.id < b.id ? -1 : 1);
const live = (coll) => Object.values(coll).filter((x) => !x.deleted);

function cached(key, compute) {
  if (!cache.has(key)) cache.set(key, compute());
  return cache.get(key);
}

// ---------- миграция и стартовые данные ----------

const SPOKEN_PREFIX = /^(?:(Срез\s+\S+),\s*)?[Вв]опрос\s+\d+\.\s*/;
const QUESTION_FIELDS = ['category', 'question', 'ttsQuestion', 'answerHtml', 'ttsAnswer', 'feedbackNote', 'code'];

function plainTextOld(html) {
  const doc = new DOMParser().parseFromString(`<body>${html || ''}</body>`, 'text/html');
  return (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
}

/** Старый формат: массив срезов с вложенными вопросами и жёстко записанными номерами. */
function buildFromLegacy(slices, learnedIds, hardIds, tsOf) {
  const out = emptyDb();
  (Array.isArray(slices) ? slices : []).forEach((s, si) => {
    if (!s || typeof s.id !== 'string' || !Array.isArray(s.questions)) return;

    const firstSpoken = s.questions.find((q) => q && q.ttsQuestion);
    const m = firstSpoken && String(firstSpoken.ttsQuestion).match(SPOKEN_PREFIX);
    const slice = { id: s.id, title: String(s.title || 'Без названия'), spoken: (m && m[1]) || '', pos: (si + 1) * POS_STEP, updatedAt: 0 };
    slice.updatedAt = tsOf('slice', slice);
    out.slices[slice.id] = slice;

    s.questions.forEach((q, qi) => {
      if (!q || typeof q.id !== 'string') return;
      const written = String(q.question || '').trim();
      const spokenRaw = String(q.ttsQuestion || '');
      const prefix = spokenRaw.match(SPOKEN_PREFIX);
      const spokenQ = (prefix ? spokenRaw.slice(prefix[0].length) : spokenRaw).trim();
      const answerHtml = String(q.answerHtml || '');
      const ttsAnswer = String(q.ttsAnswer || '');

      const nq = {
        id: q.id,
        sliceId: slice.id,
        pos: (qi + 1) * POS_STEP,
        category: String(q.category || 'Общая тема'),
        question: written,
        ttsQuestion: spokenQ === written ? '' : spokenQ,
        answerHtml,
        ttsAnswer: ttsAnswer === plainTextOld(answerHtml) ? '' : ttsAnswer,
        feedbackNote: String(q.feedbackNote || ''),
        code: String(q.code || ''),
        updatedAt: 0,
      };
      nq.updatedAt = tsOf('question', nq);
      out.questions[nq.id] = nq;
    });
  });

  const ts = nextTs();
  const mark = (ids, key) => (Array.isArray(ids) ? ids : []).forEach((id) => {
    if (typeof id !== 'string') return;
    out.progress[id] = { learned: false, hard: false, ...out.progress[id], [key]: true, updatedAt: ts };
  });
  mark(learnedIds, 'learned');
  mark(hardIds, 'hard');
  return out;
}

let seedCache = null;
/** Встроенные срезы. updatedAt = 0 → любая правка пользователя сильнее. */
function getSeed() {
  if (!seedCache) {
    seedCache = buildFromLegacy(INITIAL_SLICES, [], [], () => 0);
    seedCache.seeded = true;
  }
  return seedCache;
}

/** Для данных из старого формата: нетронутые встроенные вопросы получают 0, свои — «сейчас». */
function legacyTimestamp(kind, entity) {
  const seed = getSeed();
  const base = kind === 'slice' ? seed.slices[entity.id] : seed.questions[entity.id];
  if (!base) return nextTs();
  const same = kind === 'slice'
    ? base.title === entity.title && base.spoken === entity.spoken
    : QUESTION_FIELDS.every((f) => base[f] === entity[f]);
  return same ? 0 : nextTs();
}

function ensureSlice() {
  if (getSlices().length) return;
  const id = uid('slice');
  db.slices[id] = { id, title: 'Мой срез', spoken: '', pos: nextPosForSlice(), updatedAt: nextTs() };
  cache.clear();
}

export function loadDb() {
  const saved = getJson(KEYS.db, null);

  if (saved && saved.v === DB_VERSION) {
    db = normalizeDb(saved);
  } else {
    const legacySlices = getJson(KEYS.legacySlices, null);
    const learned = getJson(KEYS.legacyLearned, []);
    const hard = getJson(KEYS.legacyHard, []);
    if (Array.isArray(legacySlices) && legacySlices.length) {
      db = buildFromLegacy(legacySlices, learned, hard, legacyTimestamp);
    } else {
      db = structuredClone(getSeed());
      db = mergeDbs(db, buildFromLegacy([], learned, hard, () => 0));
    }
    db.seeded = true;
  }

  cache.clear();
  lastTs = maxTimestamp(db);
  ensureSlice();
  persist();
  listeners.forEach((fn) => fn({ origin: 'load' }));
}

// ---------- чтение ----------

export function getSlices() {
  return cached('slices', () => live(db.slices).sort(byPos));
}

export function getSlice(id) {
  const s = db.slices[id];
  return s && !s.deleted ? s : null;
}

export function getQuestions(sliceId) {
  return cached(`q:${sliceId}`, () =>
    live(db.questions).filter((q) => q.sliceId === sliceId).sort(byPos));
}

export function getQuestion(id) {
  const q = db.questions[id];
  return q && !q.deleted && getSlice(q.sliceId) ? q : null;
}

/** Номер вопроса = его место в срезе (1, 2, 3…). */
export function getQuestionNumber(q) {
  return getQuestions(q.sliceId).findIndex((x) => x.id === q.id) + 1;
}

export function getAllTopics() {
  return [...new Set(getSlices().flatMap((s) => getQuestions(s.id).map((q) => q.category)).filter(Boolean))];
}

export const isLearned = (qid) => Boolean(db.progress[qid]?.learned);
export const isHard = (qid) => Boolean(db.progress[qid]?.hard);

export function countLearned(sliceId) {
  return getQuestions(sliceId).filter((q) => isLearned(q.id)).length;
}

// ---------- позиция в срезе ----------

function nextPosForSlice() {
  const list = getSlices();
  return list.length ? list[list.length - 1].pos + POS_STEP : POS_STEP;
}

function renormalize(sliceId) {
  getQuestions(sliceId).forEach((q, i) => {
    const pos = (i + 1) * POS_STEP;
    if (q.pos !== pos) db.questions[q.id] = { ...q, pos, updatedAt: nextTs() };
  });
  cache.clear();
}

/**
 * Позиция для вопроса: afterId — id вопроса, после которого вставить;
 * null — в конец; POSITION_START — в начало. excludeId — вопрос, который переносим.
 */
function computePos(sliceId, afterId, excludeId = null) {
  const list = getQuestions(sliceId).filter((q) => q.id !== excludeId);
  if (!list.length) return POS_STEP;
  if (afterId === POSITION_START) return list[0].pos - POS_STEP;

  const i = afterId ? list.findIndex((q) => q.id === afterId) : -1;
  if (i === -1) return list[list.length - 1].pos + POS_STEP;

  const prev = list[i];
  const next = list[i + 1];
  if (!next) return prev.pos + POS_STEP;
  if (next.pos - prev.pos < 1e-6) {          // позиции слиплись — выравниваем срез и считаем заново
    renormalize(sliceId);
    return computePos(sliceId, afterId, excludeId);
  }
  return (prev.pos + next.pos) / 2;
}

// ---------- вопросы ----------

function cleanFields(f) {
  const question = String(f.question || '').trim();
  const answerHtml = sanitizeHtml(f.answerHtml);
  const ttsQuestion = String(f.ttsQuestion || '').trim();
  const ttsAnswer = String(f.ttsAnswer || '').trim();
  return {
    category: String(f.category || '').trim() || 'Общая тема',
    question,
    ttsQuestion: ttsQuestion === question ? '' : ttsQuestion,
    answerHtml,
    ttsAnswer: ttsAnswer === stripHtmlToPlainText(answerHtml) ? '' : ttsAnswer,
    feedbackNote: String(f.feedbackNote || '').trim(),
    code: String(f.code || '').replace(/\s+$/, ''),
  };
}

export function addQuestion(sliceId, fields, afterId = null) {
  if (!getSlice(sliceId)) return null;
  const id = uid('q');
  const q = { id, sliceId, pos: computePos(sliceId, afterId), ...cleanFields(fields), updatedAt: nextTs() };
  db.questions[id] = q;
  commit();
  return q;
}

/** placement: { sliceId?, afterId? } — передаётся, только если вопрос нужно перенести. */
export function updateQuestion(id, fields, placement = null) {
  const q = getQuestion(id);
  if (!q) return null;
  const next = { ...q, ...cleanFields({ ...q, ...fields }) };
  if (placement) {
    next.sliceId = placement.sliceId || q.sliceId;
    next.pos = computePos(next.sliceId, placement.afterId ?? null, id);
  }
  next.updatedAt = nextTs();
  db.questions[id] = next;
  commit();
  return next;
}

export function deleteQuestion(id) {
  const q = db.questions[id];
  if (!q || q.deleted) return;
  db.questions[id] = { id, sliceId: q.sliceId, pos: q.pos, deleted: true, updatedAt: nextTs() };
  commit();
}

/** Отмена удаления: возвращает вопрос из снимка, сделанного до удаления. */
export function restoreQuestion(snapshot) {
  if (!snapshot || !getSlice(snapshot.sliceId)) return null;
  db.questions[snapshot.id] = { ...snapshot, updatedAt: nextTs() };
  commit();
  return db.questions[snapshot.id];
}

export function renameTopic(sliceId, from, to) {
  const name = String(to || '').trim();
  if (!name || name === from) return 0;
  let n = 0;
  for (const q of getQuestions(sliceId)) {
    if (q.category === from) { db.questions[q.id] = { ...q, category: name, updatedAt: nextTs() }; n += 1; }
  }
  if (n) commit();
  return n;
}

// ---------- срезы ----------

export function addSlice({ title, spoken = '' }) {
  const id = uid('slice');
  db.slices[id] = { id, title: String(title).trim() || 'Новый срез', spoken: String(spoken).trim(), pos: nextPosForSlice(), updatedAt: nextTs() };
  commit();
  return db.slices[id];
}

export function updateSlice(id, { title, spoken }) {
  const s = getSlice(id);
  if (!s) return;
  db.slices[id] = { ...s, title: String(title ?? s.title).trim() || s.title, spoken: String(spoken ?? s.spoken).trim(), updatedAt: nextTs() };
  commit();
}

/** Удаляет срез вместе с его вопросами. Последний срез удалить нельзя. */
export function deleteSlice(id) {
  const s = getSlice(id);
  if (!s || getSlices().length <= 1) return false;
  getQuestions(id).forEach((q) => {
    db.questions[q.id] = { id: q.id, sliceId: id, pos: q.pos, deleted: true, updatedAt: nextTs() };
  });
  db.slices[id] = { id, deleted: true, pos: s.pos, updatedAt: nextTs() };
  commit();
  return true;
}

// ---------- прогресс ----------

export function setProgress(qid, patch) {
  const cur = db.progress[qid] || { learned: false, hard: false };
  db.progress[qid] = { learned: cur.learned, hard: cur.hard, ...patch, updatedAt: nextTs() };
  commit();
}

// ---------- сброс, импорт, экспорт, слияние ----------

/**
 * Возвращает встроенные срезы к исходному виду, помечает собственные вопросы удалёнными
 * и обнуляет прогресс. Это обычные правки с новой меткой времени, поэтому сброс
 * корректно доезжает до других устройств при синхронизации.
 */
export function resetToSeed() {
  const seed = getSeed();
  for (const s of Object.values(db.slices)) {
    if (!seed.slices[s.id] && !s.deleted) db.slices[s.id] = { id: s.id, deleted: true, pos: s.pos, updatedAt: nextTs() };
  }
  for (const q of Object.values(db.questions)) {
    if (!seed.questions[q.id] && !q.deleted) db.questions[q.id] = { id: q.id, sliceId: q.sliceId, pos: q.pos, deleted: true, updatedAt: nextTs() };
  }
  Object.values(seed.slices).forEach((s) => { db.slices[s.id] = { ...s, updatedAt: nextTs() }; });
  Object.values(seed.questions).forEach((q) => { db.questions[q.id] = { ...q, updatedAt: nextTs() }; });
  for (const id of Object.keys(db.progress)) db.progress[id] = { learned: false, hard: false, updatedAt: nextTs() };
  cache.clear();
  commit();
}

export function getSnapshot() {
  return db;
}

export function getFingerprint() {
  return fingerprint(db);
}

export function exportPayload() {
  return { app: 'js-trainer', version: DB_VERSION, exportedAt: new Date().toISOString(), db };
}

/** Сливает пришедшую базу (облако, файл, другая вкладка) с локальной. */
export function mergeRemote(raw, origin = 'remote') {
  const incoming = normalizeDb(raw);
  for (const q of Object.values(incoming.questions)) {
    if (!q.deleted && q.updatedAt > 0) q.answerHtml = sanitizeHtml(q.answerHtml);   // встроенные (0) — доверенные
  }
  const merged = mergeDbs(db, incoming);
  const changed = fingerprint(merged) !== fingerprint(db);
  if (changed) {
    db = merged;
    lastTs = Math.max(lastTs, maxTimestamp(db));
    ensureSlice();
    commit(origin);
  }
  return { changed, incoming };
}

/** Импорт из файла: новый формат (v3) или старый экспорт (slices + learnedIds + hardIds). */
export function importPayload(obj) {
  let incoming = null;
  if (obj && obj.db && obj.db.v === DB_VERSION) {
    incoming = obj.db;
  } else if (obj && Array.isArray(obj.slices) && obj.slices.length) {
    incoming = buildFromLegacy(obj.slices, obj.learnedIds, obj.hardIds, legacyTimestamp);
  }
  if (!incoming) return { ok: false, error: 'Файл не похож на экспорт тренажёра.' };

  // Обновляем метку времени импортируемых записей, чтобы они перебили более раннее удаление
  const ts = nextTs();
  if (incoming.slices && typeof incoming.slices === 'object') {
    for (const s of Object.values(incoming.slices)) {
      if (s && !s.deleted) s.updatedAt = ts;
    }
  }
  if (incoming.questions && typeof incoming.questions === 'object') {
    for (const q of Object.values(incoming.questions)) {
      if (q && !q.deleted) q.updatedAt = ts;
    }
  }

  return { ok: true, ...mergeRemote(incoming, 'local') };
}


// Другая вкладка изменила базу — подтягиваем изменения, а не затираем их своими.
window.addEventListener('storage', (e) => {
  if (e.key !== KEYS.db || !e.newValue) return;
  try { mergeRemote(JSON.parse(e.newValue)); } catch { /* повреждённые данные игнорируем */ }
});

window.addEventListener('pagehide', flushDb);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushDb(); });
