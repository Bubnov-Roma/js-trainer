// Тонкий клиент GitHub Gist API — вся «серверная часть» синхронизации.
// Данные лежат в приватном (secret) gist вашего аккаунта; токен нужен только с правом gist.

const API = 'https://api.github.com';
export const GIST_FILE = 'js-interview-trainer.json';
const GIST_DESCRIPTION = 'JS Interview Trainer — данные синхронизации (срезы, вопросы, прогресс)';

export class SyncError extends Error {
  /** code: 'network' | 'auth' | 'scope' | 'notfound' | 'limit' | 'format' | 'http' */
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

async function request(token, path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`${API}${path}`, {
      method,
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        Authorization: `Bearer ${token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw new SyncError('network', 'Нет соединения с GitHub');
  }

  if (res.status === 401) throw new SyncError('auth', 'Токен недействителен или отозван');
  if (res.status === 404) throw new SyncError('notfound', 'Не найдено (проверьте, что у токена есть право gist)');
  if (res.status === 403 || res.status === 429) {
    throw new SyncError('limit', 'GitHub временно отклонил запрос (лимит). Повторите чуть позже');
  }
  if (!res.ok) throw new SyncError('http', `GitHub ответил ошибкой ${res.status}`);
  return res;
}

/** Проверяет токен, возвращает логин. Если GitHub сообщает права токена — убеждается, что есть gist. */
export async function verifyToken(token) {
  const res = await request(token, '/user');
  const scopes = res.headers.get('x-oauth-scopes');
  if (scopes !== null && !scopes.split(',').map((s) => s.trim()).includes('gist')) {
    throw new SyncError('scope', 'У токена нет права «gist». Создайте токен с галочкой gist');
  }
  const user = await res.json();
  return user.login;
}

/** Ищет gist с данными тренажёра среди ваших (чтобы на втором устройстве хватило одного токена). */
export async function findGist(token) {
  for (let page = 1; page <= 5; page += 1) {
    const res = await request(token, `/gists?per_page=100&page=${page}`);
    const list = await res.json();
    const hit = list.find((g) => g.files && g.files[GIST_FILE]);
    if (hit) return hit.id;
    if (list.length < 100) break;
  }
  return null;
}

export async function createGist(token, content) {
  const res = await request(token, '/gists', {
    method: 'POST',
    body: { description: GIST_DESCRIPTION, public: false, files: { [GIST_FILE]: { content } } },
  });
  return (await res.json()).id;
}

export async function readGist(token, id) {
  const res = await request(token, `/gists/${encodeURIComponent(id)}`);
  const gist = await res.json();
  const file = gist.files && gist.files[GIST_FILE];
  if (!file) throw new SyncError('notfound', `В gist нет файла ${GIST_FILE}`);
  if (file.truncated && file.raw_url) {
    try {
      const raw = await fetch(file.raw_url, { cache: 'no-store' });
      if (raw.ok) return raw.text();
    } catch { /* падаем на ошибку ниже */ }
    throw new SyncError('network', 'Не удалось скачать большой файл данных');
  }
  return file.content ?? '';
}

export async function writeGist(token, id, content) {
  await request(token, `/gists/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: { files: { [GIST_FILE]: { content } } },
  });
}
