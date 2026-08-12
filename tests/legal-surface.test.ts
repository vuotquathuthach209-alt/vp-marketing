import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const read = (name: string) => fs.readFileSync(path.join(process.cwd(), 'src', 'public', name), 'utf8');

test('public legal pages describe Revenue Desk rather than the frozen chatbot suite', () => {
  const privacy = read('privacy.html');
  const terms = read('terms.html');
  const deletion = read('data-deletion.html');
  const all = `${privacy}\n${terms}\n${deletion}`;
  assert.match(all, /Sonder Revenue Desk/);
  assert.match(privacy, /không scrape Google Maps/i);
  assert.match(terms, /OAuth/);
  assert.match(deletion, /chỉ được ghi <strong>hoàn tất<\/strong> sau khi/i);
  assert.doesNotMatch(all, /mkt\.sondervn\.com|tự trả lời comment|chatbot AI đa kênh|đăng bài tự động/i);
  assert.doesNotMatch(all, /cdn\.tailwindcss\.com/);
});
