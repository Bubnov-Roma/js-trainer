// PWA: сервис-воркер (офлайн), установка на экран, индикатор «офлайн», защита данных от очистки.

import { $, registerActions, showAlert } from './ui/dom.js';

let installPrompt = null;

const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream;

function updateOnlineBadge() {
  $('offlineBadge').classList.toggle('hidden', navigator.onLine);
}

function showInstallButton() {
  const btn = $('installBtn');
  btn.classList.remove('hidden');
  btn.classList.add('flex');
}

async function installApp() {
  if (installPrompt) {
    installPrompt.prompt();
    await installPrompt.userChoice.catch(() => {});
    installPrompt = null;
    $('installBtn').classList.add('hidden');
  } else if (isIos()) {
    showAlert('На iPhone/iPad: нажмите «Поделиться» в Safari → «На экран «Домой»». Приложение появится как обычное и будет работать без интернета.', { sticky: true });
  }
}

export function initPwa() {
  updateOnlineBadge();
  window.addEventListener('online', updateOnlineBadge);
  window.addEventListener('offline', updateOnlineBadge);

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installPrompt = e;
    if (!isStandalone()) showInstallButton();
  });
  window.addEventListener('appinstalled', () => $('installBtn').classList.add('hidden'));
  if (isIos() && !isStandalone()) showInstallButton();

  window.addEventListener('trainer:storage-error', () => {
    showAlert('Не удалось сохранить данные на устройстве (память браузера заполнена или запрещена). Сделайте экспорт в файл.', { sticky: true });
  });

  // Просим браузер не вычищать локальные данные при нехватке места.
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('Service worker не зарегистрирован:', err));
  }
}

registerActions({ click: { installApp } });
