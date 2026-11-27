import './setup.js';
import test from 'node:test';
import assert from 'node:assert/strict';

const db = await import('../js/core/db.js');
const sync = await import('../js/sync/manager.js');
const { GIST_FILE } = await import('../js/sync/gist.js');
const { fingerprint, normalizeDb } = await import('../js/core/merge.js');

// ---------- поддельный GitHub Gist API ----------
const server = { gists: new Map(), calls: [], token: 'ghp_good', failWith: null };

globalThis.fetch = async (url, opts = {}) => {
  const u = new URL(url);
  const method = opts.method || 'GET';
  server.calls.push(`${method} ${u.pathname}`);
  const json = (obj, status = 200, headers = {}) =>
    new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json', ...headers } });

  if (server.failWith) return json({}, server.failWith);
  if (opts.headers.Authorization !== `Bearer ${server.token}`) return json({ message: 'Bad credentials' }, 401);

  if (u.pathname === '/user') return json({ login: 'roman' }, 200, { 'x-oauth-scopes': 'gist' });
  if (u.pathname === '/gists' && method === 'GET') {
    return json([...server.gists.values()].map((g) => ({ id: g.id, files: { [GIST_FILE]: {} } })));
  }
  if (u.pathname === '/gists' && method === 'POST') {
    const body = JSON.parse(opts.body);
    assert.equal(body.public, false);                                   // gist обязан быть секретным
    const id = `g${server.gists.size + 1}`;
    server.gists.set(id, { id, content: body.files[GIST_FILE].content });
    return json({ id }, 201);
  }
  const m = u.pathname.match(/^\/gists\/(.+)$/);
  if (m) {
    const g = server.gists.get(m[1]);
    if (!g) return json({}, 404);
    if (method === 'PATCH') { g.content = JSON.parse(opts.body).files[GIST_FILE].content; return json({ id: g.id }); }
    return json({ id: g.id, files: { [GIST_FILE]: { content: g.content, truncated: false } } });
  }
  return json({}, 404);
};

// ---------- «устройства»: у каждого свой localStorage ----------
const devices = { desktop: null, phone: null };
function useDevice(name) {
  localStorage.clear();
  for (const [k, v] of Object.entries(devices[name] || {})) localStorage.setItem(k, v);
  db.loadDb();
  sync.disconnect();                                                    // конфиг менеджера берём заново через connect
}
function saveDevice(name) {
  db.flushDb();
  devices[name] = Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)]));
}
const field = (n) => ({ category: 'Sync', question: `Вопрос ${n}`, answerHtml: `<p>Ответ ${n}</p>` });
const patches = () => server.calls.filter((c) => c.startsWith('PATCH')).length;

test('сквозной сценарий: десктоп → телефон → десктоп', async () => {
  // десктоп: добавляет вопрос в середину и подключает синхронизацию (gist ещё нет → создаётся)
  useDevice('desktop');
  const added = db.addQuestion('srez-2', { ...field('с десктопа'), ttsQuestion: 'эйч-ти-эм-эль' }, 's2-3');
  await sync.connect({ token: 'ghp_good' });
  assert.equal(server.gists.size, 1);
  assert.equal(sync.status.phase, 'idle');
  assert.ok(sync.getGistId());
  saveDevice('desktop');

  // телефон: чистая установка, вводит только токен → gist находится сам
  useDevice('phone');
  assert.equal(db.getQuestion(added.id), null);
  await sync.connect({ token: 'ghp_good' });
  assert.equal(db.getQuestion(added.id).ttsQuestion, 'эйч-ти-эм-эль');
  assert.equal(db.getQuestions('srez-2')[3].id, added.id);               // встал в ту же позицию
  const before = patches();

  // телефон: правит, удаляет, отмечает выученным → отправляет
  db.updateQuestion('s2-1', { answerHtml: '<p>Правка на телефоне</p>' });
  db.deleteQuestion('s2-2');
  db.setProgress('s2-4', { learned: true });
  await sync.syncNow();
  assert.equal(patches(), before + 1);
  saveDevice('phone');

  // десктоп снова: получает всё с телефона
  useDevice('desktop');
  await sync.connect({ token: 'ghp_good' });
  assert.equal(db.getQuestion('s2-1').answerHtml, '<p>Правка на телефоне</p>');
  assert.equal(db.getQuestion('s2-2'), null);
  assert.equal(db.isLearned('s2-4'), true);
  assert.ok(db.getQuestion(added.id));
});

test('без изменений ничего не отправляется', async () => {
  useDevice('phone');
  await sync.connect({ token: 'ghp_good' });
  const before = patches();
  await sync.syncNow();
  await sync.syncNow();
  assert.equal(patches(), before);
});

test('офлайн-правки на обоих устройствах не теряются', async () => {
  useDevice('desktop');
  await sync.connect({ token: 'ghp_good' });
  const d = db.addQuestion('srez-1', field('десктоп офлайн'), null);
  saveDevice('desktop');

  useDevice('phone');
  await sync.connect({ token: 'ghp_good' });
  const p = db.addQuestion('srez-1', field('телефон офлайн'), null);
  await sync.syncNow();                                                  // телефон успел раньше
  saveDevice('phone');

  useDevice('desktop');
  await sync.connect({ token: 'ghp_good' });                             // десктоп догнал и отправил своё
  saveDevice('desktop');
  useDevice('phone');
  await sync.connect({ token: 'ghp_good' });

  for (const q of [d, p]) assert.ok(db.getQuestion(q.id), q.question);
  const cloud = JSON.parse([...server.gists.values()].find((g) => g.content.includes(d.id)).content);
  assert.equal(db.getFingerprint(), fingerprint(normalizeDb(cloud.db)));   // телефон и облако сошлись
});

test('повреждённый файл в gist: ошибка формата, ничего не затёрто ни локально, ни в облаке', async () => {
  useDevice('desktop');
  const [gid] = [...server.gists.keys()];
  const original = server.gists.get(gid).content;
  server.gists.get(gid).content = '{это не json';
  const localBefore = db.getFingerprint();
  await assert.rejects(sync.connect({ token: 'ghp_good' }), (e) => e.code === 'format');
  assert.equal(sync.status.phase, 'error');
  assert.equal(server.gists.get(gid).content, '{это не json');           // облако не перезаписано
  assert.equal(db.getFingerprint(), localBefore);
  server.gists.get(gid).content = original;
});

test('неверный токен и сетевые ошибки показываются статусом', async () => {
  useDevice('desktop');
  await assert.rejects(sync.connect({ token: 'ghp_bad' }), (e) => e.code === 'auth');
  assert.equal(sync.isConfigured(), false);                              // неверный токен не сохраняется

  await sync.connect({ token: 'ghp_good' });
  server.token = 'ghp_revoked';                                          // токен отозвали
  db.addQuestion('srez-1', field('после отзыва'));
  await assert.rejects(sync.syncNow(), (e) => e.code === 'auth');
  assert.equal(sync.status.phase, 'error');
  assert.ok(db.getQuestions('srez-1').some((q) => q.question === 'Вопрос после отзыва'));   // локально всё цело
  server.token = 'ghp_good';

  server.failWith = 429;
  await assert.rejects(sync.syncNow(), (e) => e.code === 'limit');
  server.failWith = null;
  await sync.syncNow();
  assert.equal(sync.status.phase, 'idle');
});

test('gist удалили вручную — создаётся новый с текущими данными', async () => {
  useDevice('desktop');
  await sync.connect({ token: 'ghp_good' });
  server.gists.clear();
  await sync.syncNow();
  assert.equal(server.gists.size, 1);
  const stored = JSON.parse([...server.gists.values()][0].content);
  assert.equal(stored.db.v, 3);
  assert.ok(Object.keys(stored.db.questions).length >= 47);
});
