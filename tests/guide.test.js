const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { loadApp, scriptPaths, html, PUBLIC } = require('./load-app');

const app = loadApp();
const topics = JSON.parse(app.run('JSON.stringify(GUIDE.flatMap(g => g.topics.map(t => ({ ...t, go: !!t.go }))))'));

test('every button and page the guide names is in the app', () => {
  const rest = html + scriptPaths.filter(p => !/guide|leaflet/.test(p)).map(p => fs.readFileSync(path.join(PUBLIC, p), 'utf8')).join('\n');
  const intro = fs.readFileSync(path.join(PUBLIC, 'scripts/guide.js'), 'utf8').match(/<ol class="guide-steps">\s*<li>[\s\S]*?<\/ol>/)[0];
  const names = [...(topics.flatMap(t => [...t.steps, t.note || '']).join(' ') + intro).matchAll(/<b>(.*?)<\/b>/g)].map(m => m[1]).filter(n => !/^(iPhone|Android):$/.test(n));
  assert.ok(names.length > 30);
  assert.deepEqual([...new Set(names)].filter(n => !rest.includes(n)), []);
});

test('topics are complete, and a button always does something', () => {
  assert.ok(topics.length >= 15);
  for (const t of topics) {
    assert.ok(t.title && t.icon && t.steps.length >= 2, t.title);
    assert.equal(!!t.button, t.go, t.title);
  }
});

test('the guide has its own address', () => {
  assert.equal(app.run('parseView("?tab=guide").tab'), 'guide');
});
