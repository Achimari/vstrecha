import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Meeting, allBlocks } from '../../shared/schema.ts';
import { Command, newSession, applyCommand, findBlock, stepCount, toScreen, versePages, type SessionState } from '../../shared/session.ts';

const meeting = Meeting.parse(JSON.parse(fs.readFileSync(new URL('../../content/meetings/v-chem-pravda-brat.json', import.meta.url), 'utf8')));
const fresh = () => newSession(structuredClone(meeting), 'TEST1', 'key', 0);
const navigate = (s: SessionState, delta: 1 | -1) => assert.equal(applyCommand(s, Command.parse({ type: 'navigate', delta }), 0), null);
const show = (s: SessionState, blockId: string, item?: number) => applyCommand(s, { type: 'show', blockId, item }, 0);

test('навигация презентации принимает только направление вперёд или назад', () => {
  for (const delta of [-1, 1]) assert.ok(Command.safeParse({ type: 'navigate', delta }).success);
  for (const delta of [0, 2, -2, '1', null]) assert.equal(Command.safeParse({ type: 'navigate', delta }).success, false);
});

test('с обложки переходим к первому публичному блоку; заметки и пропущенные блоки не показываем', () => {
  const s = fresh();
  navigate(s, 1);
  assert.equal(s.stage.blockId, 'b1-illusion');
  assert.equal(s.cursor, 'b1-illusion');
  assert.equal(s.stage.step, 0);
  assert.deepEqual(s.runs, {}); // До начала встречи навигация не открывает голосование (после — см. live.test.ts).

  const skipped = fresh();
  skipped.skipped.push('b1-illusion');
  navigate(skipped, 1);
  assert.equal(skipped.stage.blockId, 'b1-warmup');
});

test('сначала раскрываем шаги, затем переходим дальше; назад возвращаем последний шаг', () => {
  const s = fresh();
  navigate(s, 1);
  navigate(s, 1);
  assert.equal(s.stage.blockId, 'b1-illusion');
  assert.equal(s.stage.step, 1);
  navigate(s, 1);
  assert.equal(s.stage.blockId, 'b1-warmup');
  assert.equal(s.stage.item, 0);
  navigate(s, -1);
  assert.equal(s.stage.blockId, 'b1-illusion');
  assert.equal(s.stage.step, 1);
  assert.deepEqual(s.runs, {});
});

test('вопросы переключаются по одному, затем пропускаем закрытый переход к Писанию', () => {
  const s = fresh();
  show(s, 'b1-warmup');
  navigate(s, 1);
  assert.equal(s.stage.item, 1);
  navigate(s, -1);
  assert.equal(s.stage.item, 0);
  for (let i = 0; i < findBlock(meeting, 'b1-warmup')!.items!.length; i++) navigate(s, 1);
  assert.equal(s.stage.blockId, 'b1-read');
  navigate(s, -1);
  assert.equal(s.stage.blockId, 'b1-warmup');
  assert.equal(s.stage.item, 5);
});

test('страницы Писания и отдельные стихи переключаются до следующего блока', () => {
  const s = fresh();
  show(s, 'b1-read');
  const pages = versePages(findBlock(meeting, 'b1-read')!);
  assert.ok(pages.length > 1);
  for (let i = 1; i < pages.length; i++) {
    navigate(s, 1);
    assert.equal(s.stage.blockId, 'b1-read');
    assert.equal(s.stage.step, i);
  }
  navigate(s, 1);
  assert.equal(s.stage.blockId, 'b2-head');
  navigate(s, -1);
  assert.equal(s.stage.blockId, 'b1-read');
  assert.equal(s.stage.step, pages.length - 1);

  show(s, 'b2-text', 1);
  navigate(s, 1);
  assert.equal(s.stage.item, 2);
  navigate(s, -1);
  assert.equal(s.stage.item, 1);
});

test('основная мысль остаётся скрытой до следующего шага и снова скрывается при возврате', () => {
  const s = fresh();
  const join = { code: s.code, url: '' };
  show(s, 'b2-idea');
  assert.equal(toScreen(s, 0, join).block?.text, undefined);
  navigate(s, 1);
  assert.match(toScreen(s, 0, join).block!.text!, /Основанием нашей надежды/);
  assert.equal(toScreen(s, 0, join).block!.body, '');
  navigate(s, -1);
  assert.equal(toScreen(s, 0, join).block?.text, undefined);
});

test('границы презентации и отсутствие публичных блоков не вызывают переходов или ошибок', () => {
  const s = fresh();
  navigate(s, -1);
  assert.equal(s.stage.kind, 'cover');
  navigate(s, 1);
  navigate(s, -1);
  assert.equal(s.stage.kind, 'cover');

  const last = allBlocks(meeting).at(-1)!;
  show(s, last.id);
  s.stage.step = stepCount(last);
  const before = structuredClone(s.stage);
  navigate(s, 1);
  assert.deepEqual(s.stage, before);

  const privateOnly = fresh();
  privateOnly.meeting.sections = [{ id: 'private', title: '', blocks: allBlocks(meeting).filter((b) => b.visibility === 'leader') }];
  navigate(privateOnly, 1);
  assert.equal(privateOnly.stage.kind, 'cover');
});
