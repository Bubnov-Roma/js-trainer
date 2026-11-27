// Состояние сессии интерфейса (не данные!). Данные — в core/db.js.

export const state = {
  currentSliceId: null,
  currentIndex: 0,
  order: [],              // id вопросов в порядке прохождения (с учётом фильтров и перемешивания)
  topicFilter: 'all',
  statusFilter: 'all',
  searchQuery: '',
  isShuffled: false,

  isAnswerBlurred: false,
  answerFontSize: 15,

  systemVoices: [],
  piperEnabled: false,

  isPlaying: false,
  isPaused: false,
  phase: 'idle',          // idle | speaking_question | thinking_pause | speaking_answer | next_pause
  pauseRemaining: 0,
  pauseTotal: 0,
  timerInterval: null,
};

export const synth = 'speechSynthesis' in window ? window.speechSynthesis : null;

/** Мост между модулями без циклических импортов: player.js подставляет свою реализацию. */
export const hooks = {
  stopAudio: () => {},
};
