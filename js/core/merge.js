// Формат базы и слияние двух копий (локальной и облачной).
// Модуль чистый: без DOM и localStorage — поэтому его легко тестировать (см. tests/).
//
// Принцип: каждая запись (срез, вопрос, запись о прогрессе) имеет updatedAt.
// При слиянии побеждает запись с большим updatedAt. Удаление — это запись с deleted: true
// («надгробие»), иначе удалённое на одном устройстве воскресало бы с другого.

export const DB_VERSION = 3;
export const POS_STEP = 1024;
export const COLLECTIONS = ['slices', 'questions', 'progress'];

export function emptyDb() {
  return { v: DB_VERSION, seeded: false, slices: {}, questions: {}, progress: {} };
}

const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
const str = (x, d = '') => (typeof x === 'string' ? x : d);
const num = (x, d = 0) => (Number.isFinite(x) ? x : d);

/** Приводит произвольный JSON к валидной базе, отбрасывая мусорные записи. */
export function normalizeDb(raw) {
  const out = emptyDb();
  if (!isObj(raw)) return out;
  out.seeded = Boolean(raw.seeded);

  for (const [id, s] of Object.entries(isObj(raw.slices) ? raw.slices : {})) {
    if (!isObj(s) || typeof s.id !== 'string' || s.id !== id) continue;
    out.slices[id] = s.deleted
      ? { id, deleted: true, pos: num(s.pos), updatedAt: num(s.updatedAt) }
      : { id, title: str(s.title, 'Без названия'), spoken: str(s.spoken), pos: num(s.pos), updatedAt: num(s.updatedAt) };
  }

  for (const [id, q] of Object.entries(isObj(raw.questions) ? raw.questions : {})) {
    if (!isObj(q) || typeof q.id !== 'string' || q.id !== id) continue;
    out.questions[id] = q.deleted
      ? { id, sliceId: str(q.sliceId), deleted: true, pos: num(q.pos), updatedAt: num(q.updatedAt) }
      : {
          id,
          sliceId: str(q.sliceId),
          pos: num(q.pos),
          category: str(q.category, 'Общая тема'),
          question: str(q.question),
          ttsQuestion: str(q.ttsQuestion),
          answerHtml: str(q.answerHtml),
          ttsAnswer: str(q.ttsAnswer),
          feedbackNote: str(q.feedbackNote),
          code: str(q.code),
          updatedAt: num(q.updatedAt),
        };
  }

  for (const [id, p] of Object.entries(isObj(raw.progress) ? raw.progress : {})) {
    if (!isObj(p)) continue;
    out.progress[id] = { learned: Boolean(p.learned), hard: Boolean(p.hard), updatedAt: num(p.updatedAt) };
  }
  return out;
}

/**
 * Выбор между локальной (a) и пришедшей (b) записью.
 * При равных updatedAt побеждает локальная — кроме случая, когда одна из записей удалена.
 */
export function pickNewer(a, b) {
  if (!a) return b;
  if (!b) return a;
  if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt ? a : b;
  if (Boolean(a.deleted) !== Boolean(b.deleted)) return a.deleted ? a : b;
  return a;
}

export function mergeDbs(local, incoming) {
  const out = emptyDb();
  out.seeded = Boolean(local.seeded || incoming.seeded);
  for (const coll of COLLECTIONS) {
    const keys = new Set([...Object.keys(local[coll] || {}), ...Object.keys(incoming[coll] || {})]);
    for (const key of keys) out[coll][key] = pickNewer(local[coll]?.[key], incoming[coll]?.[key]);
  }
  return out;
}

/** Короткий «отпечаток» состояния: равенство отпечатков = нечего отправлять/сохранять. */
export function fingerprint(db) {
  return COLLECTIONS.map((coll) =>
    Object.keys(db[coll] || {}).sort()
      .map((k) => `${k}:${db[coll][k].updatedAt}${db[coll][k].deleted ? 'x' : ''}`)
      .join(',')
  ).join('|');
}
