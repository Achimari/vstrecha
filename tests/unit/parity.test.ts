// Телефон и презентация: одно и то же текущее публичное содержимое и раскрытие (аудит phone-presentation-parity).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Meeting, Block, allBlocks } from '../../shared/schema.ts';
import * as S from '../../shared/session.ts';

const raw = JSON.parse(fs.readFileSync(new URL('../../content/meetings/v-chem-pravda-brat.json', import.meta.url), 'utf8'));
const meeting = Meeting.parse(raw);
const join = { code: 'T', url: 'http://lan/j/T' };

/** Запущенная сессия с участником p1 на копии встречи; patch меняет копию (изолированно от content/). */
function live(patch?: (m: Meeting) => void) {
  const m = structuredClone(meeting);
  patch?.(m);
  const s = S.newSession(m, 'T', 'k', 0);
  s.participants.p1 = { token: 't1', joinedAt: 0 };
  S.applyCommand(s, { type: 'start' }, 0);
  return s;
}
const run = (s: S.SessionState, ...cmds: S.Command[]) => { for (const c of cmds) assert.equal(S.applyCommand(s, c, 0), null); };
const scr = (s: S.SessionState) => S.toScreen(s, 1, join);
const ph = (s: S.SessionState) => S.toParticipant(s, 'p1');
const pub = (s: S.SessionState) => JSON.stringify([scr(s), ph(s), S.historyFor(s, 'p1')]);
const find = (m: Meeting, id: string) => allBlocks(m).find((b) => b.id === id)!;

/** Новый блок в последней секции копии встречи (схема проверяет поля). */
const addBlock = (b: Partial<Block> & { id: string; type: Block['type'] }, section = -1) => (m: Meeting) => {
  m.sections.at(section)!.blocks.push(Block.parse(b));
};

test('b8-final: вступление и финальный вопрос раскрываются на телефоне по тем же шагам, что на экране', () => {
  const s = live();
  const b = find(s.meeting, 'b8-final');
  const question = b.text!;
  assert.equal(b.activity?.prompt, question);
  run(s, { type: 'show', blockId: 'b8-final' });
  assert.equal(S.stepCount(b), 3);
  for (let step = 0; step <= 3; step++) {
    if (step) run(s, { type: 'step', delta: 1 });
    const screen = scr(s).block!, phone = ph(s).block!;
    const items = b.items!.slice(0, Math.min(step, 2));
    assert.deepEqual(screen.items, items, `экран, шаг ${step}`);
    assert.deepEqual(phone.items, items, `телефон, шаг ${step}`);
    const open = step === 3;
    assert.equal(pub(s).includes(question), open, `вопрос в публичных данных на шаге ${step}`);
    assert.equal(phone.activity?.kind, 'reflection');
    assert.equal(phone.activity?.prompt, open ? question : '');
  }
  // Запись истории на последнем шаге — с вступлением и вопросом.
  const e = S.historyFor(s, 'p1').find((x) => x.blockId === 'b8-final')!;
  assert.deepEqual(e.block.items, b.items);
  assert.equal(e.block.activity?.prompt, question);
  // Обычное размышление без шагов — вопрос сразу.
  run(s, { type: 'show', blockId: 'b2-self' });
  assert.equal(ph(s).block?.activity?.prompt, find(s.meeting, 'b2-self').activity!.prompt);
});

test('размышление и обсуждение «после действия ведущего»: вопрос не уходит до раскрытия', () => {
  for (const kind of ['reflection', 'discussion'] as const) {
    const s = live(addBlock({ id: 'x-act', type: 'text', visibility: 'on-action', heading: 'Вопрос', text: 'Тайный вопрос обсуждения', activity: { kind, prompt: 'Тайный вопрос обсуждения' } as any }));
    run(s, { type: 'show', blockId: 'x-act' });
    assert.ok(!pub(s).includes('Тайный вопрос'), kind);
    run(s, { type: 'step', delta: 1 });
    assert.equal(ph(s).block?.activity?.prompt, 'Тайный вопрос обсуждения');
  }
});

test('слайд только для презентации: шаг назад прячет раскрытое и на телефоне; история помнит раскрытое', () => {
  const s = live((m) => { find(m, 'b4-idea').visibility = 'screen'; });
  const text = find(s.meeting, 'b4-idea').text!;
  run(s, { type: 'show', blockId: 'b4-idea' });
  for (let i = 0; i < 4; i++) run(s, { type: 'step', delta: 1 });
  assert.equal(ph(s).block, null);
  assert.equal(ph(s).screen?.text, text);
  run(s, { type: 'step', delta: -1 });
  assert.equal(scr(s).block?.text, undefined);
  assert.equal(ph(s).screen?.text, undefined, 'текущий вид на телефоне следует за экраном');
  assert.deepEqual(ph(s).screen, scr(s).block, 'телефон получает ровно проекцию экрана');
  assert.equal(ph(s).history.live, 'b4-idea');
  const e = S.historyFor(s, 'p1').find((x) => x.key === 'b4-idea')!;
  assert.equal(e.block.text, text, 'история не забывает показанное');
  // Затемнение и блок, видимый телефонам, — без «Сейчас на экране».
  run(s, { type: 'blackout', on: true });
  assert.equal(ph(s).screen, null);
  run(s, { type: 'blackout', on: false }, { type: 'show', blockId: 'b4-self' });
  assert.equal(ph(s).screen, null);
  assert.ok(ph(s).block);
});

test('заголовок раздела: номер раздела встречи на телефоне и в истории; карта главы считает отрывки отдельно', () => {
  const s = live(addBlock({ id: 'x-head', type: 'heading', visibility: 'both', heading: 'Новый раздел', ref: 'Флп 3:1' }));
  run(s, { type: 'show', blockId: 'x-head' });
  const total = s.meeting.sections.length;
  assert.deepEqual(scr(s).section && { index: scr(s).section!.index, total: scr(s).section!.total }, { index: total - 1, total });
  assert.deepEqual(ph(s).section, { index: total - 1, total, title: s.meeting.sections.at(-1)!.title });
  assert.equal(ph(s).block?.heading, 'Новый раздел');
  run(s, { type: 'show', blockId: 'b3-head' });
  assert.deepEqual(ph(s).section?.index, 2);
  assert.equal(ph(s).screen?.visual?.key, 'passage-map');
  assert.equal(ph(s).meta.outlineCount, 5);
  const h = S.historyFor(s, 'p1');
  assert.equal(h.find((e) => e.key === 'x-head')?.section?.index, total - 1);
  assert.equal(h.find((e) => e.key === 'b3-head')?.section?.index, 2);
});

test('вопросы подборки: выбранный вопрос и номер совпадают на экране и телефоне — вперёд и назад', () => {
  const s = live((m) => { find(m, 'b2-tq').visibility = 'both'; });
  const items = find(s.meeting, 'b2-tq').items!;
  run(s, { type: 'show', blockId: 'b2-tq' });
  for (const index of [0, 1, 2, 1, 0]) {
    if (ph(s).itemInfo?.index !== index) run(s, { type: 'item', index });
    assert.deepEqual(scr(s).itemInfo, { index, total: items.length });
    assert.deepEqual(ph(s).itemInfo, { index, total: items.length });
    assert.deepEqual(ph(s).block?.items, [items[index]]);
    assert.deepEqual(scr(s).block?.items, [items[index]]);
  }
  const h = S.historyFor(s, 'p1').filter((e) => e.blockId === 'b2-tq');
  assert.deepEqual(h.map((e) => e.itemInfo), [0, 1, 2].map((index) => ({ index, total: items.length })));
  // Только на экране — номер и вопрос через текущий снимок.
  run(s, { type: 'show', blockId: 'b3-tq', item: 3 });
  assert.deepEqual(ph(s).itemInfo, { index: 3, total: find(s.meeting, 'b3-tq').items!.length });
  assert.deepEqual(ph(s).screen?.items, scr(s).block?.items);
});

test('сравнение: фокус и приглушённое превью — одно правило для экрана и телефона; скрытое не уходит', () => {
  const compare = { left: { title: 'Слева', text: 'Левая сторона' }, right: { title: 'Справа', text: 'Правая сторона' } };
  assert.deepEqual([0, 1, 2].map((k) => S.compareState({ visibility: 'both' }, k)),
    [{ left: true, right: false }, { left: true, right: false }, { left: true, right: true }]);
  assert.deepEqual(S.compareState({ visibility: 'on-action' }, 0), { left: false, right: false });
  const s = live(addBlock({ id: 'x-cmp', type: 'text', visibility: 'both', heading: 'Сравним', compare }));
  run(s, { type: 'show', blockId: 'x-cmp' });
  assert.deepEqual(ph(s).block?.compare, compare, 'превью публично, как на экране');
  assert.equal(ph(s).step, 0);
  run(s, { type: 'step', delta: 1 }, { type: 'step', delta: 1 }, { type: 'step', delta: -1 });
  assert.equal(ph(s).step, 1);
  // on-action: до раскрытия сравнения нет нигде, включая историю.
  const t = live(addBlock({ id: 'x-cmp2', type: 'text', visibility: 'on-action', heading: 'Сравним', compare }));
  run(t, { type: 'show', blockId: 'x-cmp2' });
  assert.ok(!pub(t).includes('Правая сторона'));
});

test('Писание: телефон знает страницу или выделенный стих на экране, в том числе после шага назад', () => {
  const s = live();
  const b = find(s.meeting, 'b1-read');
  const pages = S.versePages(b);
  run(s, { type: 'show', blockId: 'b1-read' });
  assert.equal(ph(s).block?.verses?.length, 21, 'весь отрывок для чтения остаётся');
  assert.deepEqual(ph(s).scripture, { on: pages[0], focus: null, page: 0, pages: pages.length });
  run(s, { type: 'step', delta: 1 }, { type: 'step', delta: 1 }, { type: 'step', delta: -1 });
  assert.deepEqual(ph(s).scripture?.on, pages[1]);
  run(s, { type: 'item', index: 7 });
  assert.deepEqual(ph(s).scripture, { on: [7], focus: 7, page: 1, pages: pages.length });
  run(s, { type: 'item', index: null });
  assert.equal(ph(s).scripture?.focus, null);
  // Только на экране: будущие страницы не уходят на телефон, текущая отмечена.
  const t = live((m) => { find(m, 'b1-read').visibility = 'screen'; });
  run(t, { type: 'show', blockId: 'b1-read' }, { type: 'step', delta: 1 });
  assert.equal(ph(t).screen?.verses?.length, pages[1].at(-1)! + 1);
  assert.deepEqual(ph(t).scripture?.on, pages[1]);
  run(t, { type: 'step', delta: -1 });
  assert.equal(ph(t).screen?.verses?.length, pages[0].at(-1)! + 1);
  assert.equal(S.historyFor(t, 'p1').find((e) => e.key === 'b1-read')?.block.verses?.length, pages[1].at(-1)! + 1);
});

test('новые поля телефона не несут конспект, источники, мысли отрывков и состояние визуала', () => {
  const s = live();
  for (const b of allBlocks(s.meeting)) {
    run(s, { type: 'show', blockId: b.id });
    const v = ph(s);
    const json = JSON.stringify([v.screen, v.section, v.itemInfo, v.scripture]);
    if (b.body.length > 20) assert.ok(!json.includes(b.body), b.id);
    for (const o of s.meeting.outline) assert.ok(!json.includes(o.idea), `${b.id}: мысль отрывка`);
    assert.equal(v.screen?.sources, undefined);
    if (b.visibility === 'leader') assert.equal(v.screen, null, `${b.id}: только ведущему`);
  }
  assert.ok(!JSON.stringify(ph(s)).includes('"participants"'));
});
