// Браузерное окружение для тестов модулей, которые трогают window / localStorage / DOMParser.
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://trainer.test/' });
const { window } = dom;

globalThis.window = window;
globalThis.document = window.document;
globalThis.DOMParser = window.DOMParser;
globalThis.CustomEvent = window.CustomEvent;
Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true });
Object.defineProperty(globalThis, 'localStorage', { value: window.localStorage, configurable: true });

let counter = 0;
/** Свежий экземпляр db.js (у модуля своё состояние) поверх очищенного localStorage. */
export async function freshDb({ storage = {} } = {}) {
  window.localStorage.clear();
  for (const [k, v] of Object.entries(storage)) window.localStorage.setItem(k, JSON.stringify(v));
  counter += 1;
  const db = await import(`../js/core/db.js?instance=${counter}`);
  db.loadDb();
  return db;
}
