/** Tailwind используется только при сборке: готовый css/tailwind.css лежит в репозитории,
 *  в браузер CDN-скрипт больше не грузится — приложение стартует быстрее и работает офлайн. */
module.exports = {
  darkMode: 'class',
  // Вопросы и ответы (js/data) в сканирование не входят: там обычный текст, а не классы.
  content: ['./index.html', './js/ui/**/*.js', './js/*.js'],
  // Классы, которые встречаются внутри HTML встроенных ответов.
  safelist: ['list-disc', 'pl-5', 'space-y-1', 'space-y-1.5', 'opacity-80'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
    },
  },
};
