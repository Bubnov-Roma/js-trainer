import './setup.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeHtml, markdownLiteToHtml, stripHtmlToPlainText, escapeHtml } from '../js/core/utils.js';

test('sanitizeHtml: убирает опасное, сохраняет форматирование и классы списков', () => {
  const dirty = '<p onclick="x()">Привет <b>мир</b> <i>и</i> <a href="javascript:alert(1)">ссылка</a> <a href="https://a.b">ок</a></p>'
    + '<script>alert(1)</script><img src=x onerror=alert(1)><div style="color:red">блок</div>'
    + '<ul class="list-disc pl-5 evil&quot;x"><li>раз</li></ul><iframe src="//x"></iframe><svg><circle/></svg><h3>Заголовок</h3>';
  const clean = sanitizeHtml(dirty);
  assert.ok(!/script|onclick|onerror|javascript:|iframe|<img|style=|<svg|<div|<h3/i.test(clean), clean);
  assert.match(clean, /<strong>мир<\/strong>/);
  assert.match(clean, /<em>и<\/em>/);
  assert.match(clean, /<a href="https:\/\/a\.b" target="_blank" rel="noopener noreferrer">ок<\/a>/);
  assert.match(clean, /<ul class="list-disc pl-5"><li>раз<\/li><\/ul>/);
  assert.match(clean, /<p>блок<\/p>/);
});

test('sanitizeHtml: пустые абзацы от contenteditable удаляются, исходные ответы не портятся', () => {
  assert.equal(sanitizeHtml('<p>a</p><p><br></p><p> </p><p>b</p>'), '<p>a</p><p>b</p>');
  const original = '<p>Текст <strong>ключ</strong> и <code>x()</code></p><ul class="list-disc pl-5 space-y-1.5"><li>один</li><li>два</li></ul>';
  assert.equal(sanitizeHtml(original), original);
  assert.equal(sanitizeHtml('<p>a</p><ul class="list-disc">\n </ul><ol><li><br></li></ol><ul><li>x</li><li> </li></ul>'), '<p>a</p><ul><li>x</li></ul>');
  assert.equal(sanitizeHtml(''), '');
  assert.equal(sanitizeHtml(null), '');
});

test('markdownLiteToHtml: абзацы, списки, жирный, курсив, код; HTML экранируется', () => {
  assert.equal(markdownLiteToHtml('Первый **важный** абзац\nс переносом\n\nВторой `код`'),
    '<p>Первый <strong>важный</strong> абзац<br>с переносом</p><p>Второй <code>код</code></p>');
  assert.equal(markdownLiteToHtml('- один\n- два'), '<ul><li>один</li><li>два</li></ul>');
  assert.equal(markdownLiteToHtml('1. раз\n2) два'), '<ol><li>раз</li><li>два</li></ol>');
  assert.equal(markdownLiteToHtml('a * b * c'), '<p>a * b * c</p>');            // умножение не превращается в курсив
  assert.equal(markdownLiteToHtml('*наклон*'), '<p><em>наклон</em></p>');
  assert.equal(markdownLiteToHtml('<script>x</script>'), '<p>&lt;script&gt;x&lt;/script&gt;</p>');
});

test('stripHtmlToPlainText: пункты списков не слипаются', () => {
  assert.equal(stripHtmlToPlainText('<p>Итак:</p><ul><li>раз</li><li>два.</li></ul><p>Всё</p>'), 'Итак: раз. два. Всё');
});

test('escapeHtml', () => {
  assert.equal(escapeHtml(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
});
