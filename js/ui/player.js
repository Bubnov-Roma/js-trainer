// Аудио-цикл: вопрос → пауза на ваш ответ → ответ → следующий вопрос.
// Здесь же навигация вперёд/назад, потому что она перезапускает озвучку.

import * as db from '../core/db.js';
import { stripHtmlToPlainText } from '../core/utils.js';
import { state, synth, hooks } from '../state.js';
import { getCurrentQuestion, getNumbers } from '../queue.js';
import { $, registerActions, showAlert } from './dom.js';
import { renderSidebar } from './sidebar.js';
import { renderCurrentCard } from './card.js';

// ---------- что именно произносится ----------

/** «Срез второй, вопрос 5. …» — номер считается по месту в срезе, поэтому вставки его не ломают. */
function spokenQuestion(item) {
  const slice = db.getSlice(item.sliceId);
  const n = getNumbers().get(item.id) ?? 1;
  const prefix = slice?.spoken ? `${slice.spoken}, вопрос ${n}. ` : `Вопрос ${n}. `;
  return prefix + (item.ttsQuestion || item.question);
}

const spokenAnswer = (item) => item.ttsAnswer || stripHtmlToPlainText(item.answerHtml);

// ---------- состояние плеера в интерфейсе ----------

function setText(id, value) {
  const el = $(id);
  if (el) el.textContent = value;
}

function setPlayerUI(statusText, dotClass, isPlayingState) {
  setText('playerStatusText', statusText);

  const dotEl = $('statusDot');
  if (dotEl) dotEl.className = `w-2.5 h-2.5 rounded-full shrink-0 ${dotClass}`;

  const playing = Boolean(isPlayingState && !state.isPaused);
  const playIcon = $('playIcon');
  const pauseIcon = $('pauseIcon');
  if (playIcon) playIcon.classList.toggle('hidden', playing);
  if (pauseIcon) pauseIcon.classList.toggle('hidden', !playing);

  setText(
    'playPauseLabel',
    playing ? 'Пауза' : (state.isPaused ? 'Продолжить' : 'Слушать вопрос')
  );

  const playPauseBtn = $('playPauseBtn');
  if (playPauseBtn) {
    playPauseBtn.classList.toggle('is-active', Boolean(playing || state.isPaused));
  }
}

function clearTimers() {
  if (state.timerInterval) {
    clearInterval(state.timerInterval);
    state.timerInterval = null;
  }
  const box = $('pauseTimerBox');
  box.classList.add('hidden');
  box.classList.remove('flex');
  $('pauseProgressWrap').classList.add('hidden');
}

export function stopAudio() {
  clearTimers();
  if (synth) { try { synth.cancel(); } catch { /* ignore */ } }
  state.isPlaying = false;
  state.isPaused = false;
  state.phase = 'idle';
  setPlayerUI('Готов к тренировке', 'bg-slate-400', false);
}
hooks.stopAudio = stopAudio;

// ---------- озвучка ----------

function pickVoice() {
  const chosen = state.systemVoices.find((v) => v.voiceURI === $('voiceSelect').value);
  // Без сети «онлайн»-голоса (например, сетевые голоса Google) молчат — берём встроенный русский.
  if (!navigator.onLine && (!chosen || !chosen.localService)) {
    const local = state.systemVoices.find((v) => v.localService && (v.lang || '').toLowerCase().includes('ru'));
    if (local) return local;
  }
  return chosen;
}

function speakText(text) {
  return new Promise((resolve, reject) => {
    if (!synth) { reject(new Error('No speechSynthesis')); return; }
    try {
      synth.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'ru-RU';
      utterance.rate = parseFloat($('rateRange').value) || 1.05;
      const voice = pickVoice();
      if (voice) utterance.voice = voice;
      utterance.onend = () => resolve();
      utterance.onerror = (e) => {
        if (e && (e.error === 'interrupted' || e.error === 'canceled')) resolve();
        else reject(e);
      };
      synth.speak(utterance);
    } catch (err) {
      reject(err);
    }
  });
}

async function startQuestionCycle() {
  stopAudio();
  const item = getCurrentQuestion();
  if (!item) return;
  const number = getNumbers().get(item.id);

  state.isPlaying = true;
  state.isPaused = false;
  state.phase = 'speaking_question';
  setPlayerUI(`Читаю вопрос #${number}...`, 'bg-indigo-500 speaking-pulse', true);

  try {
    await speakText(spokenQuestion(item));
    if (!state.isPlaying) return;
    beginThinkingPause();
  } catch {
    showAlert('Озвучка недоступна в этом окружении — используйте таймер паузы и ответ на карточке.');
    state.isPlaying = true;
    beginThinkingPause();
  }
}

function beginThinkingPause() {
  const setting = $('thinkPauseSelect').value;
  if (setting === '0') { speakAnswerPhase(); return; }

  state.phase = 'thinking_pause';
  const timerBox = $('pauseTimerBox');
  const timerLabel = $('pauseTimerLabel');
  const wrap = $('pauseProgressWrap');
  const bar = $('pauseProgressBar');
  timerBox.classList.remove('hidden');
  timerBox.classList.add('flex');

  if (setting === 'manual') {
    setPlayerUI('Ваш выход! Ответьте вслух и нажмите «Ответить сейчас»', 'bg-amber-500 speaking-pulse', true);
    timerLabel.textContent = 'Ожидание вашего ответа (вручную)';
    wrap.classList.add('hidden');
    return;
  }

  const seconds = parseInt(setting, 10);
  state.pauseTotal = seconds * 10;
  state.pauseRemaining = state.pauseTotal;
  wrap.classList.remove('hidden');
  bar.style.width = '100%';
  timerLabel.textContent = `Пауза на ваш ответ: ${seconds}с`;
  setPlayerUI(`Ответьте вслух (${seconds} сек)...`, 'bg-amber-500 speaking-pulse', true);

  state.timerInterval = setInterval(() => {
    if (!state.isPlaying || state.isPaused) return;
    state.pauseRemaining -= 1;
    timerLabel.textContent = `Пауза на ваш ответ: ${Math.ceil(state.pauseRemaining / 10)}с`;
    bar.style.width = `${Math.max(0, (state.pauseRemaining / state.pauseTotal) * 100)}%`;
    if (state.pauseRemaining <= 0) { clearTimers(); speakAnswerPhase(); }
  }, 100);
}

export function skipPauseToAnswer() {
  clearTimers();
  speakAnswerPhase();
}

async function speakAnswerPhase() {
  const item = getCurrentQuestion();
  if (!item) return;
  if (synth) { try { synth.cancel(); } catch { /* ignore */ } }

  state.isPlaying = true;
  state.isPaused = false;
  state.phase = 'speaking_answer';
  setPlayerUI(`Озвучиваю ответ #${getNumbers().get(item.id)}...`, 'bg-emerald-500 speaking-pulse', true);

  try {
    await speakText(spokenAnswer(item));
    if (!state.isPlaying) return;
  } catch { /* озвучка недоступна — идём дальше по таймеру */ }
  handleAfterAnswer();
}

function handleAfterAnswer() {
  const autoNext = $('autoNextSelect').value;
  if (autoNext === 'stop') {
    stopAudio();
    setPlayerUI('Вопрос завершён', 'bg-emerald-500', false);
    return;
  }

  const delay = parseInt(autoNext, 10);
  state.phase = 'next_pause';
  state.pauseTotal = delay * 10;
  state.pauseRemaining = state.pauseTotal;
  const wrap = $('pauseProgressWrap');
  const bar = $('pauseProgressBar');
  wrap.classList.remove('hidden');
  bar.style.width = '100%';
  setPlayerUI(`Следующий вопрос через ${delay}с...`, 'bg-indigo-400', true);

  state.timerInterval = setInterval(() => {
    if (!state.isPlaying || state.isPaused) return;
    state.pauseRemaining -= 1;
    bar.style.width = `${Math.max(0, (state.pauseRemaining / state.pauseTotal) * 100)}%`;
    if (state.pauseRemaining > 0) return;

    clearTimers();
    if (state.currentIndex < state.order.length - 1) {
      state.currentIndex += 1;
      renderSidebar();
      renderCurrentCard();
      startQuestionCycle();
    } else {
      stopAudio();
      setPlayerUI('Все вопросы списка пройдены!', 'bg-emerald-500', false);
    }
  }, 100);
}

// ---------- управление ----------

export function togglePlayPause() {
  if (state.phase === 'thinking_pause' && $('thinkPauseSelect').value === 'manual') { skipPauseToAnswer(); return; }
  if (!state.isPlaying) { startQuestionCycle(); return; }

  const speaking = state.phase === 'speaking_question' || state.phase === 'speaking_answer';
  if (state.isPaused) {
    state.isPaused = false;
    if (synth && speaking) { try { synth.resume(); } catch { /* ignore */ } }
    setPlayerUI(state.phase === 'speaking_question' ? 'Озвучиваю вопрос...' : 'Озвучиваю ответ...', 'bg-indigo-500 speaking-pulse', true);
  } else {
    state.isPaused = true;
    if (synth && speaking) { try { synth.pause(); } catch { /* ignore */ } }
    setPlayerUI('На паузе', 'bg-amber-500', false);
  }
}

export function repeatQuestion() { startQuestionCycle(); }
export function playAnswerOnly() { clearTimers(); speakAnswerPhase(); }

function step(delta) {
  if (!state.order.length) return;
  const wasPlaying = state.isPlaying;
  stopAudio();
  state.currentIndex = (state.currentIndex + delta + state.order.length) % state.order.length;
  renderSidebar();
  renderCurrentCard();
  if (wasPlaying) startQuestionCycle();
}
export const prevQuestion = () => step(-1);
export const nextQuestion = () => step(1);

registerActions({
  click: {
    prevQuestion,
    nextQuestion,
    togglePlayPause,
    stopAudio,
    repeatQuestion,
    playAnswerOnly,
    skipPauseToAnswer,
  },
});
