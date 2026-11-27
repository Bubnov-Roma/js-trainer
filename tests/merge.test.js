import './setup.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { freshDb } from './setup.js';
import { mergeDbs, normalizeDb, fingerprint, pickNewer } from '../js/core/merge.js';

const clone = (x) => JSON.parse(JSON.stringify(x));
const field = (n) => ({ category: 'Тест', question: `Вопрос ${n}`, answerHtml: `<p>Ответ ${n}</p>` });

/** Два «устройства» стартуют с одного состояния, затем расходятся. */
async function twoDevices() {
  const a = await freshDb();
  a.addQuestion('srez-1', field('общий'), null);
  const base = clone(a.getSnapshot());
  const b = await freshDb();
  b.mergeRemote(base);
  return { a, b };
}

test('pickNewer: новее побеждает, при равенстве — локальная, удаление сильнее', () => {
  const old = { id: 'x', updatedAt: 1, question: 'old' };
  const fresh = { id: 'x', updatedAt: 2, question: 'new' };
  assert.equal(pickNewer(old, fresh), fresh);
  assert.equal(pickNewer(fresh, old), fresh);
  const same = { id: 'x', updatedAt: 2, question: 'other' };
  assert.equal(pickNewer(fresh, same), fresh);
  const tomb = { id: 'x', updatedAt: 2, deleted: true };
  assert.equal(pickNewer(fresh, tomb), tomb);
  assert.equal(pickNewer(tomb, fresh), tomb);
  assert.equal(pickNewer(undefined, fresh), fresh);
});

test('два устройства правят разное → после обмена оба видят всё и совпадают', async () => {
  const { a, b } = await twoDevices();

  a.updateQuestion('s1-1', { answerHtml: '<p>Правка с десктопа</p>' });
  a.addQuestion('srez-1', field('с десктопа'), 's1-2');
  b.addQuestion('srez-2', field('с телефона'), 's2-1');
  b.deleteQuestion('s1-5');
  b.setProgress('s1-7', { learned: true });

  const fromA = clone(a.getSnapshot());
  const fromB = clone(b.getSnapshot());
  a.mergeRemote(fromB);
  b.mergeRemote(fromA);

  assert.equal(fingerprint(a.getSnapshot()), fingerprint(b.getSnapshot()));        // сошлись
  for (const d of [a, b]) {
    assert.equal(d.getQuestion('s1-1').answerHtml, '<p>Правка с десктопа</p>');
    assert.ok(d.getQuestions('srez-1').some((q) => q.question === 'Вопрос с десктопа'));
    assert.ok(d.getQuestions('srez-2').some((q) => q.question === 'Вопрос с телефона'));
    assert.equal(d.getQuestion('s1-5'), null);
    assert.equal(d.isLearned('s1-7'), true);
  }
  assert.deepEqual(a.getQuestions('srez-1').map((q) => q.id), b.getQuestions('srez-1').map((q) => q.id)); // и порядок один
});

test('правка одного вопроса на двух устройствах: побеждает более поздняя', async () => {
  const { a, b } = await twoDevices();
  a.updateQuestion('s1-1', { question: 'раньше' });
  await new Promise((r) => setTimeout(r, 5));
  b.updateQuestion('s1-1', { question: 'позже' });
  a.mergeRemote(clone(b.getSnapshot()));
  b.mergeRemote(clone(a.getSnapshot()));
  assert.equal(a.getQuestion('s1-1').question, 'позже');
  assert.equal(b.getQuestion('s1-1').question, 'позже');
});

test('удалённое на одном устройстве не воскресает с другого', async () => {
  const { a, b } = await twoDevices();
  a.deleteQuestion('s1-3');
  b.mergeRemote(clone(a.getSnapshot()));
  assert.equal(b.getQuestion('s1-3'), null);
  a.mergeRemote(clone(b.getSnapshot()));
  assert.equal(a.getQuestion('s1-3'), null);
});

test('удаление среза каскадом убирает его вопросы на другом устройстве', async () => {
  const { a, b } = await twoDevices();
  a.deleteSlice('srez-1');
  b.mergeRemote(clone(a.getSnapshot()));
  assert.deepEqual(b.getSlices().map((s) => s.id), ['srez-2']);
  assert.equal(b.getQuestion('s1-1'), null);
});

test('слияние идемпотентно и коммутативно', async () => {
  const { a, b } = await twoDevices();
  a.addQuestion('srez-2', field('A'), 's2-4');
  b.addQuestion('srez-2', field('B'), 's2-4');
  const x = clone(a.getSnapshot());
  const y = clone(b.getSnapshot());
  const xy = mergeDbs(normalizeDb(x), normalizeDb(y));
  const yx = mergeDbs(normalizeDb(y), normalizeDb(x));
  assert.equal(fingerprint(xy), fingerprint(yx));
  assert.equal(fingerprint(mergeDbs(xy, normalizeDb(x))), fingerprint(xy));
});

test('часы: правка после слияния с «будущей» меткой всё равно новее', async () => {
  const { a, b } = await twoDevices();
  b.updateQuestion('s1-1', { question: 'метка из будущего' });
  const snap = clone(b.getSnapshot());
  snap.questions['s1-1'].updatedAt += 3_600_000;               // у второго устройства часы убежали на час вперёд
  a.mergeRemote(snap);
  a.updateQuestion('s1-1', { question: 'ответ после синхронизации' });
  assert.equal(a.getQuestion('s1-1').question, 'ответ после синхронизации');
  b.mergeRemote(clone(a.getSnapshot()));
  assert.equal(b.getQuestion('s1-1').question, 'ответ после синхронизации');
});

test('мусор из облака отбрасывается и не ломает базу', async () => {
  const a = await freshDb();
  const before = a.getQuestions('srez-1').length;
  const res = a.mergeRemote({
    v: 3, slices: { bad: { id: 'other' }, ok: { id: 'ok', title: 'Облачный', pos: 5, updatedAt: 9 } },
    questions: { q1: 'not an object', q2: { id: 'q2', sliceId: 'ok', question: 'Q', answerHtml: '<img src=x onerror=alert(1)><p onclick="x()">Ок</p><script>1</script>', updatedAt: 10, pos: 1 } },
    progress: { z: null },
  });
  assert.equal(res.changed, true);
  assert.equal(a.getQuestions('srez-1').length, before);
  assert.equal(a.getQuestion('q2').answerHtml, '<p>Ок</p>');          // очищено при приёме
  assert.equal(a.getSlice('ok').title, 'Облачный');
  assert.equal(a.mergeRemote('строка').changed, false);
  assert.equal(a.mergeRemote(null).changed, false);
});
