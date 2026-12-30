// «مساعدة»: أسماء الأزرار بين «» في النصوص موجودة حرفياً في الواجهة، فلا يبقى اسم قديم بعد تغييره
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { HELP_TOPICS, helpTopicForTab } from '../src/help/helpTopics';

const sources = (dir: string): string => fs.readdirSync(dir, { withFileTypes: true }).map(e => {
  const p = `${dir}/${e.name}`;
  if (e.isDirectory()) return p === 'src/help' ? '' : sources(p);
  return /\.tsx?$/.test(e.name) ? fs.readFileSync(p, 'utf8') : '';
}).join('\n');

test('كل نص بين «» موجود حرفياً في src خارج src/help', () => {
  const ui = sources('src');
  const texts = HELP_TOPICS.flatMap(t => [t.lead, ...t.tasks.flatMap(x => [x.q, x.a ?? '', ...(x.steps ?? []), ...(x.list ?? [])])]);
  const names = new Set(texts.flatMap(s => [...s.matchAll(/«([^»]*)»/g)].map(m => m[1])));
  assert.ok(names.size > 0);
  assert.deepEqual([...names].filter(n => !ui.includes(n)), []);
});

test('المعرّفات فريدة، ولكل تبويب موضوع', () => {
  const ids = HELP_TOPICS.map(t => t.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const tab of ['bids', 'study', 'report'] as const) assert.equal(HELP_TOPICS.find(t => t.id === helpTopicForTab(tab))?.tab, tab);
  assert.equal(helpTopicForTab(), ids[0]);
});
