// Окно синхронизации и индикаторы состояния (точка в шапке и в боковой панели).

import { formatTime } from '../core/utils.js';
import * as sync from '../sync/manager.js';
import { $, show, hide, registerActions, showAlert } from './dom.js';

const DOT = {
  off: 'bg-slate-500',
  idle: 'bg-emerald-500',
  syncing: 'bg-indigo-400 speaking-pulse',
  offline: 'bg-amber-500',
  error: 'bg-rose-500',
};

function statusLine(s) {
  switch (s.phase) {
    case 'off': return 'Не подключено';
    case 'syncing': return s.message || 'Синхронизация…';
    case 'offline': return s.message || 'Нет сети';
    case 'error': return s.message || 'Ошибка синхронизации';
    default: return s.lastSyncAt ? `Синхронизировано · ${formatTime(s.lastSyncAt)}` : 'Подключено';
  }
}

function sidebarLabel(s) {
  switch (s.phase) {
    case 'off': return 'Синхронизация между устройствами';
    case 'syncing': return 'Синхронизация…';
    case 'offline': return 'Синхронизация · нет сети';
    case 'error': return 'Синхронизация · ошибка';
    default: return `Синхронизировано · ${formatTime(s.lastSyncAt)}`;
  }
}

function renderStatus() {
  const s = sync.status;
  const dotClass = DOT[s.phase] || DOT.off;
  $('syncDot').className = `absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-slate-900 ${dotClass}`;
  $('syncDotSidebar').className = `w-2 h-2 rounded-full shrink-0 ${dotClass}`;
  $('syncDotModal').className = `w-2.5 h-2.5 rounded-full shrink-0 ${dotClass}`;
  $('syncSidebarLabel').textContent = sidebarLabel(s);
  $('syncStatusText').textContent = statusLine(s);

  const connected = sync.isConfigured();
  $('syncSetup').classList.toggle('hidden', connected);
  $('syncConnected').classList.toggle('hidden', !connected);
  $('syncGistLabel').textContent = sync.getGistId() || 'будет создан при первой отправке';
  $('syncNowBtn').disabled = s.phase === 'syncing';

  const err = $('syncErrorConnected');
  err.classList.toggle('hidden', s.phase !== 'error');
  err.textContent = s.phase === 'error' ? s.message : '';
}

function openSync() {
  show($('syncModal'));
  document.body.classList.add('modal-open');
  $('syncError').classList.add('hidden');
  renderStatus();
  if (!sync.isConfigured()) setTimeout(() => $('syncToken').focus(), 40);
}

function closeSync() {
  hide($('syncModal'));
  document.body.classList.remove('modal-open');
  $('syncToken').value = '';     // токен не должен висеть в поле
}

async function connect() {
  const btn = $('syncConnectBtn');
  const err = $('syncError');
  err.classList.add('hidden');
  btn.disabled = true;
  try {
    await sync.connect({ token: $('syncToken').value, gistId: $('syncGistId').value });
    $('syncToken').value = '';
    showAlert('Синхронизация подключена. Данные на устройствах объединены.');
  } catch (e) {
    err.textContent = e.message || 'Не удалось подключиться';
    err.classList.remove('hidden');
  } finally {
    btn.disabled = false;
    renderStatus();
  }
}

export function initSyncUi() {
  sync.onStatus(renderStatus);
  renderStatus();
  const modal = $('syncModal');
  let pressedOnBackdrop = false;
  modal.addEventListener('mousedown', (e) => { pressedOnBackdrop = e.target === modal; });
  modal.addEventListener('click', (e) => { if (e.target === modal && pressedOnBackdrop) closeSync(); });
  modal.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeSync(); } });
}

registerActions({
  click: {
    openSync,
    closeSync,
    syncNow: () => sync.syncNow().catch(() => { /* ошибка уже показана в статусе */ }),
    syncDisconnect: () => {
      if (!window.confirm('Отключить синхронизацию на этом устройстве? Данные на устройстве и в gist останутся.')) return;
      sync.disconnect();
      renderStatus();
    },
  },
  submit: { syncConnect: connect },
});
