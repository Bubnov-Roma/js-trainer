import './setup.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from './setup.js';
import { INITIAL_SLICES } from '../js/data/initial-slices.js';

const field = (n) => ({ category: 'Тест', question: `Вопрос ${n}`, answerHtml: `<p>Ответ ${n}</p>` });
const ids = (db, sliceId) => db.getQuestions(sliceId).map((q) => q.id);

test('первый запуск: встроенные срезы загружены, речевой текст сохранён', async () => {
  const db = await freshDb();
  assert.deepEqual(db.getSlices().map((s) => [s.id, db.getQuestions(s.id).length]), [['srez-1', 12], ['srez-2', 35]]);
  assert.equal(db.getSlice('srez-1').spoken, 'Срез первый');
  assert.equal(db.getSlice('srez-2').spoken, 'Срез второй');

  const q = db.getQuestion('s2-1');
  assert.match(q.ttsQuestion, /эйч-ти-ти-пи/);        // фонетика не потерялась
  assert.ok(!/^Срез/.test(q.ttsQuestion));            // префикс «Срез второй, вопрос 1.» убран — он динамический
  assert.equal(q.ttsAnswer, INITIAL_SLICES[1].questions[0].ttsAnswer);
  assert.equal(db.getQuestionNumber(q), 1);
  assert.equal(q.updatedAt, 0);                       // встроенные уступают любой правке
});

test('вставка в начало, середину и конец; номера пересчитываются сами', async () => {
  const db = await freshDb();
  const before = ids(db, 'srez-1');

  const mid = db.addQuestion('srez-1', field('mid'), before[2]);       // после 3-го
  const first = db.addQuestion('srez-1', field('first'), db.POSITION_START);
  const last = db.addQuestion('srez-1', field('last'), null);

  const after = ids(db, 'srez-1');
  assert.equal(after.length, 15);
  assert.equal(after[0], first.id);
  assert.equal(after[after.length - 1], last.id);
  assert.equal(after[4], mid.id);                                       // 1 новый в начале + 3 старых → пятый
  assert.deepEqual(after.filter((i) => before.includes(i)), before);    // относительный порядок старых не нарушен
  assert.equal(db.getQuestionNumber(db.getQuestion(before[0])), 2);     // старый №1 теперь №2
});

test('многократная вставка в одно и то же место не ломает порядок', async () => {
  const db = await freshDb();
  const [a, b] = ids(db, 'srez-1');
  const inserted = [];
  for (let i = 0; i < 60; i += 1) inserted.push(db.addQuestion('srez-1', field(i), a).id);   // всегда сразу после a
  const order = ids(db, 'srez-1');
  assert.equal(order[0], a);
  assert.deepEqual(order.slice(1, 61), inserted.reverse());             // каждая новая встаёт перед предыдущей
  assert.equal(order[61], b);
  assert.equal(new Set(order).size, order.length);
});

test('редактирование: поля, перенос в другой срез и позицию', async () => {
  const db = await freshDb();
  const q = db.getQuestion('s1-1');
  const upd = db.updateQuestion('s1-1', { question: 'Новая формулировка', answerHtml: '<p>Новый <b>ответ</b></p>' });
  assert.equal(upd.question, 'Новая формулировка');
  assert.equal(upd.answerHtml, '<p>Новый <strong>ответ</strong></p>');
  assert.equal(upd.pos, q.pos);                                          // без placement позиция не меняется
  assert.ok(upd.updatedAt > 0);
  assert.equal(upd.ttsQuestion, q.ttsQuestion);                          // речевую версию не затираем

  db.updateQuestion('s1-1', {}, { sliceId: 'srez-2', afterId: 's2-3' });
  assert.equal(db.getQuestion('s1-1').sliceId, 'srez-2');
  assert.equal(ids(db, 'srez-2')[3], 's1-1');
  assert.equal(db.getQuestions('srez-1').length, 11);
});

test('озвучка: текст, совпадающий с автогенерацией, не хранится', async () => {
  const db = await freshDb();
  const q = db.addQuestion('srez-1', { ...field('x'), ttsQuestion: 'Вопрос x', ttsAnswer: 'Ответ x' });
  assert.equal(q.ttsQuestion, '');
  assert.equal(q.ttsAnswer, '');
  const custom = db.addQuestion('srez-1', { ...field('y'), ttsAnswer: 'эйч-ти-ти-пи' });
  assert.equal(custom.ttsAnswer, 'эйч-ти-ти-пи');
});

test('удаление вопроса и среза', async () => {
  const db = await freshDb();
  db.deleteQuestion('s1-2');
  assert.equal(db.getQuestion('s1-2'), null);
  assert.equal(db.getQuestions('srez-1').length, 11);
  assert.equal(db.getSnapshot().questions['s1-2'].deleted, true);        // надгробие осталось для синхронизации

  assert.equal(db.deleteSlice('srez-1'), true);
  assert.equal(db.getSlices().length, 1);
  assert.equal(db.deleteSlice('srez-2'), false);                         // последний срез защищён
});

test('прогресс', async () => {
  const db = await freshDb();
  db.setProgress('s1-1', { learned: true });
  db.setProgress('s1-2', { hard: true });
  db.setProgress('s1-1', { hard: true });
  assert.equal(db.isLearned('s1-1'), true);
  assert.equal(db.isHard('s1-1'), true);
  assert.equal(db.isHard('s1-2'), true);
  assert.equal(db.countLearned('srez-1'), 1);
});

test('миграция из старого формата: данные владельца не теряются', async () => {
  const legacy = JSON.parse(JSON.stringify(INITIAL_SLICES));
  legacy[1].questions.push({
    id: 'srez-2-q-1700000000000', number: 36, category: 'Моя тема', question: 'Мой вопрос из старой версии',
    ttsQuestion: 'Вопрос 36. Мой вопрос из старой версии', answerHtml: '<p>Мой ответ</p>',
    ttsAnswer: 'Мой ответ', feedbackNote: 'Не забыть', code: 'let a = 1;',
  });
  legacy.push({ id: 'slice-1700000000001', title: 'Срез №3', questions: [{
    id: 'slice-1700000000001-q-1', number: 1, category: 'Async', question: 'Что такое event loop?',
    ttsQuestion: 'Вопрос 1. Что такое event loop?', answerHtml: '<p>Цикл событий</p>', ttsAnswer: 'Цикл событий', feedbackNote: '', code: '',
  }] });

  const db = await freshDb({ storage: {
    js_trainer_slices_v2: legacy, js_trainer_learned_v2: ['s1-1', 's2-5'], js_trainer_hard_v2: ['s2-5'],
  } });

  assert.deepEqual(db.getSlices().map((s) => s.id), ['srez-1', 'srez-2', 'slice-1700000000001']);
  assert.equal(db.getQuestions('srez-2').length, 36);
  const mine = db.getQuestion('srez-2-q-1700000000000');
  assert.equal(mine.question, 'Мой вопрос из старой версии');
  assert.equal(mine.ttsQuestion, '');                                    // совпадало с текстом → хранить нечего
  assert.equal(mine.ttsAnswer, '');
  assert.ok(mine.updatedAt > 0);                                         // свои данные «новее» встроенных
  assert.equal(db.getQuestion('s2-1').updatedAt, 0);                     // нетронутые встроенные — как у seed
  assert.equal(db.getSnapshot().slices['srez-2'].updatedAt, 0);
  assert.equal(db.getSlice('slice-1700000000001').spoken, '');           // у своего среза озвучка просто «Вопрос N.»
  assert.equal(db.isLearned('s1-1'), true);
  assert.equal(db.isHard('s2-5'), true);
  assert.equal(db.isHard('s1-1'), false);
});

test('миграция: изменённый встроенный вопрос не теряется', async () => {
  const legacy = JSON.parse(JSON.stringify(INITIAL_SLICES));
  legacy[0].questions[0].answerHtml = '<p>Я переписал этот ответ</p>';
  const db = await freshDb({ storage: { js_trainer_slices_v2: legacy } });
  assert.equal(db.getQuestion('s1-1').answerHtml, '<p>Я переписал этот ответ</p>');
  assert.ok(db.getQuestion('s1-1').updatedAt > 0);
});

test('импорт: новый и старый формат файла сливаются, а не заменяют', async () => {
  const a = await freshDb();
  a.addQuestion('srez-1', field('из файла'), null);
  const file = JSON.parse(JSON.stringify(a.exportPayload()));

  const b = await freshDb();
  b.addQuestion('srez-1', field('локальный'), null);
  const res = b.importPayload(file);
  assert.equal(res.ok, true);
  assert.deepEqual(b.getQuestions('srez-1').slice(-2).map((q) => q.question).sort(), ['Вопрос из файла', 'Вопрос локальный']);

  const oldFormat = { slices: JSON.parse(JSON.stringify(INITIAL_SLICES)), learnedIds: ['s1-3'], hardIds: [] };
  assert.equal(b.importPayload(oldFormat).ok, true);
  assert.equal(b.isLearned('s1-3'), true);
  assert.equal(b.importPayload({ foo: 1 }).ok, false);
});

test('сброс возвращает встроенное, убирает своё и доезжает как обычная правка', async () => {
  const db = await freshDb();
  db.updateQuestion('s1-1', { question: 'испорчено' });
  const mine = db.addQuestion('srez-1', field('моё'));
  db.setProgress('s1-2', { learned: true });
  db.resetToSeed();
  assert.equal(db.getQuestion('s1-1').question, INITIAL_SLICES[0].questions[0].question);
  assert.equal(db.getQuestion(mine.id), null);
  assert.equal(db.isLearned('s1-2'), false);
  assert.ok(db.getQuestion('s1-1').updatedAt > 0);
});

test('персистентность: после перезагрузки данные на месте', async () => {
  const db = await freshDb();
  const q = db.addQuestion('srez-1', field('сохранить'), 's1-2');
  db.flushDb();
  const raw = JSON.parse(window.localStorage.getItem('js_trainer_db_v3'));
  assert.equal(raw.questions[q.id].question, 'Вопрос сохранить');
  const reload = await import('../js/core/db.js?instance=reload');
  reload.loadDb();
  assert.equal(reload.getQuestion(q.id).question, 'Вопрос сохранить');
  assert.equal(reload.getQuestions('srez-1')[2].id, q.id);
});
