// Настройки озвучки: голос, скорость, паузы, Piper. Хранятся на устройстве (не синхронизируются:
// список голосов у телефона и компьютера разный).

import { KEYS, getItem, setItem } from '../core/storage.js';
import { state, synth } from '../state.js';
import { $, registerActions, showAlert } from './dom.js';

const isRu = (v) => (v.lang || '').toLowerCase().includes('ru');

export function loadSystemVoices() {
  if (!synth) return;
  try {
    const all = synth.getVoices() || [];
    state.systemVoices = [...all.filter(isRu), ...all.filter((v) => !isRu(v))];
    populateVoiceSelect();
  } catch (e) {
    console.warn('getVoices warning:', e);
  }
}

function populateVoiceSelect() {
  const select = $('voiceSelect');
  const saved = getItem(KEYS.voice);
  select.innerHTML = '';

  if (!state.systemVoices.length) {
    select.innerHTML = '<option value="">Голос по умолчанию (ru-RU)</option>';
    return;
  }
  state.systemVoices.forEach((voice) => {
    const opt = document.createElement('option');
    opt.value = voice.voiceURI;
    // «офлайн» — голос встроен в систему и работает без сети (важно для режима без интернета)
    opt.textContent = `${isRu(voice) ? '🇷🇺 ' : ''}${voice.name} (${voice.lang})${voice.localService ? ' · офлайн' : ''}`;
    select.appendChild(opt);
  });

  if (saved && state.systemVoices.some((v) => v.voiceURI === saved)) {
    select.value = saved;
  } else {
    const local = state.systemVoices.find((v) => isRu(v) && v.localService);
    const any = state.systemVoices.find(isRu);
    if (local || any) select.value = (local || any).voiceURI;
  }
}

function setPiper(enabled) {
  state.piperEnabled = Boolean(enabled);
  setItem(KEYS.piper, String(state.piperEnabled));
  $('ttsEngineBadge').textContent = state.piperEnabled ? 'Piper TTS (fallback Web Speech)' : 'Web Speech API';
  $('piperStatusText').textContent = state.piperEnabled
    ? 'Локальный движок Piper не предзагружен: используется Web Speech API как резерв.'
    : 'Активен системный Web Speech API (офлайн/браузер)';
}

function updateRateLabel() {
  $('rateValue').textContent = `${(parseFloat($('rateRange').value || '1.05')).toFixed(2)}x`;
}

function saveSettings() {
  setItem(KEYS.rate, $('rateRange').value);
  setItem(KEYS.thinkPause, $('thinkPauseSelect').value);
  setItem(KEYS.autoNext, $('autoNextSelect').value);
}

export function restoreSettings() {
  const rate = getItem(KEYS.rate);
  if (rate) $('rateRange').value = rate;
  updateRateLabel();
  const think = getItem(KEYS.thinkPause);
  if (think) $('thinkPauseSelect').value = think;
  const next = getItem(KEYS.autoNext);
  if (next) $('autoNextSelect').value = next;
  const piper = getItem(KEYS.piper) === 'true';
  $('piperModeToggle').checked = piper;
  setPiper(piper);
}

export function initSpeechVoices() {
  if (!synth) {
    showAlert('Встроенная озвучка (Web Speech API) недоступна в этом браузере. Карточки, фильтры и таймеры работают.', { sticky: true });
    return;
  }
  try {
    loadSystemVoices();
    if (typeof synth.addEventListener === 'function') synth.addEventListener('voiceschanged', loadSystemVoices);
    else synth.onvoiceschanged = loadSystemVoices;
  } catch (err) {
    console.warn('Speech init warning:', err);
  }
}

export function toggleMobileSettings(open) {
  const drawer = $('settingsDrawer');
  drawer.classList.toggle('translate-y-full', !open);
  drawer.classList.toggle('translate-y-0', open);
  $('mobileSettingsOverlay').classList.toggle('hidden', !open);
}

registerActions({
  click: {
    openSettings: () => toggleMobileSettings(true),
    closeSettings: () => toggleMobileSettings(false),
  },
  change: {
    voiceChange: (el) => setItem(KEYS.voice, el.value),
    saveSettings,
    piperToggle: (el) => setPiper(el.checked),
  },
  input: { rateInput: updateRateLabel },
});
