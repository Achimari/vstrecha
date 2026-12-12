// Публичные границы данных: текст отрывка для читалки, анонимность ответов у ведущего, счётчик отрывков.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Meeting, allBlocks } from '../../shared/schema.ts';
import * as S from '../../shared/session.ts';
import { exportMarkdown, importText } from '../../shared/markdown.ts';

const raw = JSON.parse(fs.readFileSync(new URL('../../content/meetings/v-chem-pravda-brat.json', import.meta.url), 'utf8'));
const meeting = Meeting.parse(raw);
const clone = () => structuredClone(meeting);

test('читалка: ровно 21 стих основного отрывка и пометка о происхождении — больше ничего из встречи', () => {
  const p = S.passageOf(meeting)!;
  assert.equal(p.ref, meeting.ref);
  assert.deepEqual(p.verses.map((v) => v.n), Array.from({ length: 21 }, (_, i) => String(i + 1)));
  assert.match(p.provenance ?? '', /Ст\. 1–2 — Синодальный перевод; ст\. 3–21 — в редакции конспекта/);
  assert.deepEqual(Object.keys(p).sort(), ['provenance', 'ref', 'verses']);
  for (const v of p.verses) assert.deepEqual(Object.keys(v).sort(), ['n', 'text']);
  const json = JSON.stringify(p);
  // Ни конспекта ведущего, ни исходника, ни вопросов, ни основных мыслей.
  for (const b of allBlocks(meeting)) {
    if (b.body && b.body.length > 30) assert.ok(!json.includes(b.body.slice(0, 30)), `body ${b.id}`);
    for (const it of b.items ?? []) if (it.length > 20 && b.type !== 'scripture') assert.ok(!json.includes(it.slice(0, 20)), `item ${b.id}`);
  }
  assert.ok(!json.includes(meeting.source.slice(0, 40)));
  assert.ok(!json.includes(meeting.bigIdea.slice(0, 20)));
  for (const o of meeting.outline) if (o.idea.length > 15) assert.ok(!json.includes(o.idea.slice(0, 15)));
  for (const b of allBlocks(meeting)) if (b.type === 'big-idea' && b.text) assert.ok(!json.includes(b.text.slice(0, 20)));
});

test('явное обозначение главного отрывка: скрытый или неверный блок — null, без подмены другим', () => {
  const hidden = clone();
  allBlocks(hidden).find((b) => b.id === 'b1-read')!.visibility = 'leader';
  assert.equal(S.passageOf(hidden), null);
  const bad = clone(); bad.mainPassage = 'нет-такого';
  assert.equal(S.passageOf(bad), null);
  const nonScripture = clone(); nonScripture.mainPassage = allBlocks(nonScripture).find((b) => b.type !== 'scripture')!.id;
  assert.equal(S.passageOf(nonScripture), null);
});

test('без обозначения: первый открытый отрывок с той же ссылкой; старые встречи без полей работают', () => {
  const legacy = clone(); delete legacy.mainPassage;
  for (const b of allBlocks(legacy)) delete b.provenance;
  const p = S.passageOf(legacy)!;
  assert.equal(p.verses.length, 21);
  assert.equal(p.provenance, undefined); // читалка честно пишет «Текст из материалов встречи»
  const noRef = clone(); delete noRef.mainPassage; noRef.ref = '';
  assert.equal(S.passageOf(noRef), null);
  const other = clone(); delete other.mainPassage; other.ref = 'Иоанна 3:16';
  assert.equal(S.passageOf(other), null);
});

test('пустые стихи не выдумываются и не показываются; все пустые — отрывка нет', () => {
  const m = clone();
  const b = allBlocks(m).find((x) => x.id === 'b1-read')!;
  b.verses![4].text = '  ';
  assert.equal(S.passageOf(m)!.verses.length, 20);
  for (const v of b.verses!) v.text = '';
  assert.equal(S.passageOf(m), null);
  assert.equal(S.toParticipant(S.newSession(m, 'X', 'k', 0), 'p').meta.passage, false);
});

test('телефон знает только, есть ли текст и сколько отрывков; снимок сессии не меняется правкой встречи', () => {
  const s = S.newSession(clone(), 'X', 'k', 0);
  s.participants.p = { token: 't', joinedAt: 0 };
  const meta = S.toParticipant(s, 'p').meta;
  assert.deepEqual(Object.keys(meta).sort(), ['outlineCount', 'passage', 'ref', 'theme', 'title']);
  assert.equal(meta.passage, true);
  assert.equal(meta.outlineCount, S.outlineCount(meeting));
  const edited = clone();
  allBlocks(edited).find((b) => b.id === 'b1-read')!.verses![0].text = 'ПРАВКА';
  assert.notEqual(S.passageOf(s.meeting)!.verses[0].text, 'ПРАВКА'); // сервер отдаёт текст из s.meeting
});

test('счётчик отрывков считает только строки со ссылкой на стих', () => {
  const m = clone();
  m.outline = [{ ref: '2:1–10', idea: 'a' }, { ref: 'Вступление', idea: 'b' }, { ref: '2:11–14', idea: 'c' }] as any;
  assert.equal(S.outlineCount(m), 2);
});

test('ведущий видит ответы без идентификаторов участников и без псевдонимов', () => {
  const s = S.newSession(clone(), 'X', 'k', 0);
  for (const p of ['alice', 'bob']) s.participants[p] = { token: `t-${p}`, nick: `Ник-${p}`, joinedAt: 0 };
  S.applyCommand(s, { type: 'start' }, 0);
  S.applyCommand(s, { type: 'navigate', delta: 1 }, 0);
  const id = s.stage.blockId!;
  const b = S.findBlock(s.meeting, id)!;
  assert.ok(b.activity);
  assert.equal(b.activity!.kind, 'poll');
  const answer = { choice: [0] };
  assert.equal(S.submitAnswer(s, 'alice', id, 0, answer, 5, 'a1'), null);
  assert.equal(S.submitAnswer(s, 'bob', id, 0, answer, 6, 'b1'), null);
  const runs = S.leaderRuns(s.runs);
  const json = JSON.stringify(runs);
  for (const leak of ['alice', 'bob', 'Ник-', 't-alice']) assert.ok(!json.includes(leak), leak);
  const resp = runs[id].rounds[0].responses;
  assert.equal(new Set(resp.map((r) => r.pid)).size, 2); // счёт участников сохранён
  assert.ok(resp.every((r) => r.at === 0 && /^r\d+$/.test(r.pid)));
  assert.equal(s.runs[id].rounds[0].responses[0].pid, 'alice'); // исходное состояние не тронуто
});

test('Markdown и JSON сохраняют главный отрывок, происхождение текста и сведения о фото', () => {
  const back = importText(exportMarkdown(meeting));
  assert.equal(back.mainPassage, 'b1-read');
  const fromJson = Meeting.parse(JSON.parse(JSON.stringify(meeting)));
  const b = allBlocks(back).find((x) => x.id === 'b1-read')!;
  assert.equal(b.provenance, allBlocks(fromJson).find((x) => x.id === 'b1-read')!.provenance);
  const img = allBlocks(back).find((x) => x.id === 'b3-head')!.media!;
  assert.deepEqual({ w: img.width, h: img.height, role: img.role, focus: img.focus }, { w: 768, h: 1280, role: 'photo', focus: '50% 55%' });
});
