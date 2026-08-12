import assert from 'node:assert/strict';
import { test } from 'node:test';
import { safeJsonLdScriptPayload, sanitizePublishedHtml } from '../src/services/safe-published-html';

test('published article sanitizer preserves useful SEO markup and removes active content', () => {
  const result = sanitizePublishedHtml(`
    <h2 onclick="steal()">Kinh nghiệm</h2>
    <p>Nội dung <strong>hữu ích</strong>.</p>
    <script>alert(1)</script><iframe src="https://evil.example"></iframe>
    <a href="javascript:alert(2)" target="_blank">xấu</a>
    <a href="https://sondervn.com/khach-san" onclick="x()">tốt</a>
    <img src="https://sondervn.com/media/room.webp" onerror="x()" alt="Phòng" style="x:1">
  `);
  assert.match(result, /<h2>Kinh nghiệm<\/h2>/);
  assert.match(result, /<strong>hữu ích<\/strong>/);
  assert.match(result, /href="https:\/\/sondervn\.com\/khach-san"/);
  assert.match(result, /src="https:\/\/sondervn\.com\/media\/room\.webp"/);
  assert.doesNotMatch(result, /script|iframe|onclick|onerror|javascript:|style=/i);
});

test('JSON-LD payload cannot terminate its script element', () => {
  const payload = safeJsonLdScriptPayload(JSON.stringify({ headline: '</script><script>alert(1)</script>' }));
  assert.ok(payload);
  assert.doesNotMatch(payload!, /<\/script/i);
  assert.match(payload!, /\\u003c\/script/);
  assert.equal(safeJsonLdScriptPayload('{bad json'), null);
});
