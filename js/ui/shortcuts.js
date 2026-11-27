// Горячие клавиши и переключатели шапки (перемешивание, тема).

import { state, hooks } from '../state.js';
import { getCurrentQuestion, rebuildOrder } from '../queue.js';
import { $, registerActions } from './dom.js';
import { renderSidebar } from './sidebar.js';
import { renderCurrentCard } from './card.js';
import { togglePlayPause, nextQuestion, prevQuestion, repeatQuestion, playAnswerOnly, skipPauseToAnswer } from './player.js';
import { openAddAfterCurrent } from './editor.js';

function toggleShuffle() {
  hooks.stopAudio();
  const current = getCurrentQuestion();
  state.isShuffled = !state.isShuffled;
  const btn = $('shuffleBtn');
  btn.classList.toggle('bg-indigo-600', state.isShuffled);
  btn.classList.toggle('text-white', state.isShuffled);
  btn.classList.toggle('border-indigo-600', state.isShuffled);
  btn.classList.toggle('text-slate-300', !state.isShuffled);
  rebuildOrder(current ? current.id : null);
  renderSidebar();
  renderCurrentCard();
}

const isTyping = () => {
  const el = document.activeElement;
  return el && (['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName) || el.isContentEditable);
};

export function setupKeyboardShortcuts(openEditCurrent) {
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (isTyping() || document.body.classList.contains('modal-open')) return;

    const act = {
      Space: togglePlayPause,
      ArrowRight: nextQuestion,
      ArrowLeft: prevQuestion,
      KeyR: repeatQuestion,
      KeyE: openEditCurrent,
      KeyN: openAddAfterCurrent,
      Enter: () => (state.phase === 'thinking_pause' ? skipPauseToAnswer() : playAnswerOnly()),
    }[e.code];
    if (!act) return;
    e.preventDefault();
    act();
  });
}

registerActions({
  click: {
    toggleShuffle,
    toggleTheme: () => document.documentElement.classList.toggle('dark'),
  },
});
