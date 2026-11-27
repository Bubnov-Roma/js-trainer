// Оркестратор синхронизации: скачать → слить с локальной базой → при необходимости отправить.
// Слияние всегда «объединяющее» (см. core/merge.js), поэтому синхронизация ничего не затирает:
// даже если два устройства менялись офлайн, после обмена оба получат всё.

import { KEYS, getJson, setJson, removeItem } from '../core/storage.js';
import { DB_VERSION, normalizeDb, fingerprint } from '../core/merge.js';
import { debounce } from '../core/utils.js';
import * as db from '../core/db.js';
import * as gist from './gist.js';

/** phase: 'off' | 'idle' | 'syncing' | 'offline' | 'error' */
export const status = { phase: 'off', message: '', lastSyncAt: 0 };

const listeners = new Set();
let config = getJson(KEYS.sync, null);   // { token, gistId, lastSyncAt }
let running = null;
let rerun = false;

if (config?.token) {
  status.phase = 'idle';
  status.lastSyncAt = config.lastSyncAt || 0;
}

export const isConfigured = () => Boolean(config?.token);
export const getGistId = () => config?.gistId || '';

export function onStatus(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function setStatus(phase, message = '') {
  status.phase = phase;
  status.message = message;
  listeners.forEach((fn) => fn(status));
}

function saveConfig() {
  setJson(KEYS.sync, config);
}

/** Подключает устройство: проверяет токен и сразу выполняет первую синхронизацию. */
export async function connect({ token, gistId = '' }) {
  const clean = String(token || '').trim();
  if (!clean) throw new gist.SyncError('auth', 'Вставьте токен');
  setStatus('syncing', 'Проверяю токен…');
  try {
    await gist.verifyToken(clean);
  } catch (err) {
    setStatus(config?.token ? 'idle' : 'off', '');
    throw err;
  }
  config = { token: clean, gistId: String(gistId || '').trim() || null, lastSyncAt: 0 };
  saveConfig();
  await syncNow();
}

export function disconnect() {
  config = null;
  removeItem(KEYS.sync);
  status.lastSyncAt = 0;
  setStatus('off', '');
}

function parseRemote(text) {
  if (!text || !text.trim()) return null;               // пустой файл — первый запуск
  let obj;
  try { obj = JSON.parse(text); } catch { throw new gist.SyncError('format', 'Файл в gist повреждён (не JSON). Данные не тронуты'); }
  if (!obj || !obj.db || obj.db.v !== DB_VERSION) {
    throw new gist.SyncError('format', 'Файл в gist имеет неизвестный формат. Данные не тронуты');
  }
  return obj.db;
}

async function runSync() {
  setStatus('syncing', 'Синхронизация…');
  try {
    if (!config.gistId) {
      config.gistId = await gist.findGist(config.token);
      if (config.gistId) saveConfig();
    }

    let remote = null;
    if (config.gistId) {
      try {
        remote = parseRemote(await gist.readGist(config.token, config.gistId));
      } catch (err) {
        if (err.code !== 'notfound') throw err;
        config.gistId = null;                            // gist удалили вручную — создадим заново
        saveConfig();
      }
    }

    let remoteFingerprint = null;
    if (remote) {
      const { incoming } = db.mergeRemote(remote);
      remoteFingerprint = fingerprint(incoming);
    }

    const payload = () => JSON.stringify(db.exportPayload());
    if (!config.gistId) {
      config.gistId = await gist.createGist(config.token, payload());
    } else if (remoteFingerprint !== db.getFingerprint()) {
      await gist.writeGist(config.token, config.gistId, payload());
    }

    config.lastSyncAt = Date.now();
    status.lastSyncAt = config.lastSyncAt;
    saveConfig();
    setStatus('idle', '');
  } catch (err) {
    const code = err.code || 'http';
    if (code === 'network') setStatus(navigator.onLine ? 'error' : 'offline', err.message);
    else setStatus('error', err.message || 'Ошибка синхронизации');
    throw err;
  }
}

/** Запускает синхронизацию; параллельные вызовы схлопываются в один повтор. */
export async function syncNow() {
  if (!config?.token) return;
  if (!navigator.onLine) {
    setStatus('offline', 'Нет сети — синхронизирую при подключении');
    return;
  }
  if (running) {
    rerun = true;
    return running;
  }
  running = runSync().finally(() => { running = null; });
  try {
    await running;
  } finally {
    if (rerun) {
      rerun = false;
      syncNow().catch(() => {});
    }
  }
}

const quietSync = () => { syncNow().catch(() => { /* статус уже показан в интерфейсе */ }); };
const schedulePush = debounce(quietSync, 4000);

export function initSync() {
  // Любая локальная правка → отправка через пару секунд (если подключено).
  db.subscribe(({ origin }) => {
    if (origin === 'local' && isConfigured()) schedulePush();
  });

  window.addEventListener('online', () => { if (isConfigured()) quietSync(); });
  window.addEventListener('offline', () => { if (isConfigured()) setStatus('offline', 'Нет сети — синхронизирую при подключении'); });

  // Вернулись в приложение — подтягиваем изменения с других устройств.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && isConfigured() && Date.now() - status.lastSyncAt > 60_000) quietSync();
  });
  setInterval(() => {
    if (document.visibilityState === 'visible' && isConfigured() && Date.now() - status.lastSyncAt > 5 * 60_000) quietSync();
  }, 60_000);

  if (isConfigured()) setTimeout(quietSync, 1200);
  if (isConfigured() && !navigator.onLine) setStatus('offline', 'Нет сети — синхронизирую при подключении');
}
