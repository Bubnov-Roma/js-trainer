// Безопасная обёртка над localStorage и список всех ключей приложения.
// Ключи *_v2 сохранены, чтобы настройки и данные из прежней версии не пропали.

export const KEYS = {
  db: 'js_trainer_db_v3',            // основная база: срезы, вопросы, прогресс
  sync: 'js_trainer_sync_v1',        // токен и id gist для синхронизации

  activeSlice: 'js_trainer_active_slice_v2',
  fontSize: 'js_trainer_font_size_v2',
  voice: 'js_trainer_voice_v2',
  rate: 'js_trainer_rate_v2',
  thinkPause: 'js_trainer_think_pause_v2',
  autoNext: 'js_trainer_auto_next_v2',
  piper: 'js_trainer_piper_v2',

  // Старый формат (до v3) — читается только один раз при миграции
  legacySlices: 'js_trainer_slices_v2',
  legacyLearned: 'js_trainer_learned_v2',
  legacyHard: 'js_trainer_hard_v2',
};

export function getItem(key, fallback = null) {
  try {
    const val = window.localStorage.getItem(key);
    return val !== null ? val : fallback;
  } catch {
    return fallback;
  }
}

/** @returns {boolean} true, если запись удалась (false — квота или приватный режим) */
export function setItem(key, value) {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function removeItem(key) {
  try { window.localStorage.removeItem(key); } catch { /* ignore */ }
}

export function getJson(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) ?? fallback;
  } catch {
    return fallback;
  }
}

export function setJson(key, value) {
  return setItem(key, JSON.stringify(value));
}
