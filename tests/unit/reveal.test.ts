// Границы раскрытия: что уходит в публичные проекции на каждом шаге, контракты визуалов, шкалы, нумерация стихов.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Meeting, allBlocks, type Block } from '../../shared/schema.ts';
import * as S from '../../shared/session.ts';
import { meetingIssues, scaleIssue, validateAnswer, aggregate } from '../../shared/activities.ts';
import { visualIssues, visualSteps, revealVisual } from '../../shared/visuals.ts';

const raw = JSON.parse(fs.readFileSync(new URL('../../content/meetings/v-chem-pravda-brat.json', import.meta.url), 'utf8'));
const meeting = Meeting.parse(raw);
const join = { code: 'T', url: 'http://lan/j/T' };

/** Сессия с телефоном p1; блок id получает нужную видимость. */
function live(vis?: Block['visibility'], id?: string, patch?: (b: Block) => void) {
  const m = structuredClone(meeting);
  if (id) { const b = allBlocks(m).find((x) => x.id === id)!; if (vis) b.visibility = vis; patch?.(b); }
  const s = S.newSession(m, 'T', 'k', 0);
  s.participants.p1 = { token: 't1', joinedAt: 0 };
  return s;
}
/** Всё, что видит публика: проектор, телефон, история телефона. */
const pub = (s: S.SessionState) => JSON.stringify([S.toScreen(s, 1, join), S.toParticipant(s, 'p1'), S.historyFor(s, 'p1')]);
const block = (id: string) => allBlocks(meeting).find((b) => b.id === id)!;

test('обложка: проектор получает только ссылки отрывков, без ключевых мыслей', () => {
  const s = live();
  const view = S.toScreen(s, 0, join);
  assert.deepEqual(view.meta.outline, meeting.outline.map((o) => ({ ref: o.ref })));
  const json = pub(s);
  for (const o of meeting.outline) assert.ok(!json.includes(o.idea), `мысль «${o.idea}» на обложке`);
  // и на любом заголовке секции с картой главы
  for (const b of allBlocks(meeting).filter((x) => x.visual?.key === 'passage-map')) {
    S.applyCommand(s, { type: 'start' }, 0);
    S.applyCommand(s, { type: 'show', blockId: b.id }, 0);
    for (const o of meeting.outline) assert.ok(!JSON.stringify(S.toScreen(s, 0, join)).includes(o.idea), `${b.id}: ${o.idea}`);
  }
});

/** Ожидания по шагам для визуалов встречи: строка → с какого шага она может быть публичной. */
function futureStrings(b: Block): [string, number][] {
  const p = b.visual!.props as any;
  switch (b.visual!.key) {
    case 'orbit': return [[p.variants[0].caption, 0], [p.variants[1].caption, 1]];
    case 'direction': return [[p.left.text, 1], [p.left.original, 1], [p.right.text, 2], [p.right.original, 2], [p.caption, 2]];
    case 'converge': return [...p.items.map((it: any, i: number) => [it.text, i + 1] as [string, number]), [p.caption, p.items.length + 1]];
    default: return [];
  }
}

for (const id of ['b4-orbit', 'b5-dioko', 'b8-recap']) {
  for (const vis of ['screen', 'both'] as const) {
    test(`${id} (${vis}): на каждом шаге в проекциях и истории — только раскрытое`, () => {
      const s = live(vis, id);
      S.applyCommand(s, { type: 'start' }, 0);
      S.applyCommand(s, { type: 'show', blockId: id }, 0);
      const b = S.findBlock(s.meeting, id)!;
      const steps = S.stepCount(b);
      assert.ok(steps >= 2);
      const exp = futureStrings(b);
      for (let k = 0; k <= steps; k++) {
        if (k) S.applyCommand(s, { type: 'step', delta: 1 }, 0);
        assert.equal(s.stage.step, k);
        const json = pub(s);
        for (const [str, from] of exp) assert.equal(json.includes(JSON.stringify(str).slice(1, -1)), k >= from, `шаг ${k}: «${str}» (с шага ${from})`);
        // Телефон получает текущий шаг — своя вёрстка не застревает на шаге 0.
        assert.equal(S.toParticipant(s, 'p1').step, k);
        if (vis === 'both') assert.ok(S.toParticipant(s, 'p1').block?.visual, 'визуал на телефоне');
      }
      // Шаг назад: история не прячет уже раскрытое, текущий шаг — честный.
      S.applyCommand(s, { type: 'step', delta: -1 }, 0);
      const h = S.historyFor(s, 'p1').find((e) => e.blockId === id)!;
      assert.equal(h.step, steps);
      assert.equal(S.toParticipant(s, 'p1').step, steps - 1);
    });
  }
}

test('orbit: выбор ведущего (центр) раскрывает свою подпись, чужое — нет; некорректный центр игнорируется', () => {
  const p = block('b4-orbit').visual!;
  const at0 = revealVisual(p, 0, { center: 'Христос' })! as any;
  assert.equal(at0.center, 'Христос');
  assert.equal(at0.variants[1].caption, (p.props as any).variants[1].caption);
  const bad = revealVisual(p, 0, { center: '<b>чужое</b>' })! as any;
  assert.equal(bad.center, undefined);
  assert.equal(bad.variants[1], null);
});

test('визуалы: параметры проверяются по ключу; ошибки указывают поле', () => {
  for (const b of allBlocks(meeting)) if (b.visual) assert.deepEqual(visualIssues(b.visual), [], b.id);
  assert.deepEqual(meetingIssues(meeting), []);
  const bad = (key: string, props: unknown) => visualIssues({ key, props: props as any });
  assert.match(bad('orbit', { items: { invalid: true } })[0], /props\.items/);
  assert.match(bad('orbit', { steps: Number.NaN })[0], /props\.steps/);
  assert.match(bad('orbit', { steps: 7 })[0], /props\.steps/);
  assert.match(bad('direction', { steps: 2 })[0], /props\.word/);
  assert.match(bad('converge', { steps: 3, center: 'Ц', items: [{ text: 'a' }] })[0], /props\.steps.*\+ 1/);
  assert.match(bad('converge', { center: 'Ц', items: 'abc' })[0], /props\.items/);
  assert.match(bad('passage-map', { active: 1.5 })[0], /props\.active/);
  assert.match(bad('<script>', {})[0], /не зарегистрирован/);
  // необязательные поля можно опустить
  assert.deepEqual(bad('orbit', {}), []);
  assert.deepEqual(bad('converge', { center: 'Ц', items: [{ text: 'a' }] }), []);
  assert.equal(visualSteps({ key: 'converge', props: { center: 'Ц', items: [{ text: 'a' }, { text: 'b' }] } }), 3);
});

test('повреждённый визуал в сохранённых данных: проекции не падают, схема не уходит, шагов нет', () => {
  const s = live('both', 'b4-orbit', (b) => { b.visual!.props = { items: { invalid: true }, steps: 'x' }; });
  S.applyCommand(s, { type: 'start' }, 0);
  assert.equal(S.applyCommand(s, { type: 'show', blockId: 'b4-orbit' }, 0), null);
  assert.equal(S.stepCount(S.findBlock(s.meeting, 'b4-orbit')), 0);
  assert.equal(S.toScreen(s, 0, join).block?.visual, undefined);
  assert.equal(S.toParticipant(s, 'p1').block?.visual, undefined);
  assert.ok(meetingIssues(s.meeting).some((e) => e.includes('b4-orbit') && e.includes('props.items')));
  // неизвестный ключ — тоже без исполнения и без падения
  const u = live('both', 'b4-orbit', (b) => { b.visual = { key: 'eval', props: { code: 'alert(1)' } }; });
  S.applyCommand(u, { type: 'start' }, 0);
  S.applyCommand(u, { type: 'show', blockId: 'b4-orbit' }, 0);
  assert.ok(!pub(u).includes('alert(1)'));
});

test('Писание: публичный блок несёт пометку о происхождении — и больше ничего нового', () => {
  const s = live();
  S.applyCommand(s, { type: 'start' }, 0);
  const id = allBlocks(meeting).find((b) => b.type === 'scripture' && b.provenance && b.visibility === 'both')!.id;
  S.applyCommand(s, { type: 'show', blockId: id }, 0);
  const b = S.toParticipant(s, 'p1').block!;
  assert.equal(b.provenance, S.findBlock(s.meeting, id)!.provenance);
  assert.deepEqual(Object.keys(b).filter((k) => (b as any)[k] !== undefined).sort(),
    ['activity', 'body', 'heading', 'id', 'items', 'provenance', 'ref', 'text', 'title', 'type', 'verses', 'visibility', 'visual'].filter((k) => (b as any)[k] !== undefined).sort());
  assert.equal(b.body, '');
  assert.equal(b.sources, undefined);
  const h = S.historyFor(s, 'p1').find((e) => e.blockId === id)!;
  assert.equal(h.block.provenance, b.provenance);
  // у прочих блоков поля нет
  S.applyCommand(s, { type: 'show', blockId: 'b4-orbit' }, 0);
  assert.equal(S.toScreen(s, 0, join).block?.provenance, undefined);
});

test('шкала: упорядоченный ограниченный диапазон; повреждённая не падает и не принимает ответы', () => {
  assert.equal(scaleIssue({ min: 0, max: 10 }), null);
  assert.equal(scaleIssue({ min: -3, max: 3 }), null);
  assert.match(scaleIssue({ min: 5, max: 5 })!, /больше минимума/);
  assert.match(scaleIssue({ min: 10, max: 1 })!, /больше минимума/);
  assert.match(scaleIssue({ min: 0, max: 1e9 })!, /от -100 до 100/);
  assert.match(scaleIssue({ min: -50, max: 50 })!, /не больше 21/);
  assert.match(scaleIssue({ min: 0.5, max: 3 })!, /целые/);
  const rev = { kind: 'scale', prompt: '', min: 10, max: 1, minLabel: '', maxLabel: '', resultsOnPhones: true } as const;
  assert.equal(validateAnswer(rev as any, { value: 5 }).ok, false);
  assert.doesNotThrow(() => aggregate(rev as any, [], undefined, true));
  const huge = { ...rev, min: 0, max: 1e9 };
  assert.equal((aggregate(huge as any, [], undefined, true) as any).counts.length, 0);
  const m = structuredClone(meeting);
  allBlocks(m).find((b) => b.activity)!.activity = rev as any;
  assert.ok(meetingIssues(m).some((e) => /activity: максимум/.test(e)));
});

test('нумерация стихов: пропуски в начале, середине и конце; нестандартная и многоглавная — честные пометки', () => {
  const r = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => ({ n: String(a + i) }));
  assert.deepEqual(S.verseCoverage('Филиппийцам 3:1–21', r(1, 21)), { missing: [], notes: [] });
  assert.deepEqual(S.verseCoverage('Филиппийцам 3:1–21', r(2, 20)).missing, ['1', '21']);
  assert.deepEqual(S.verseCoverage('Флп 3:1-9', [...r(1, 3), ...r(7, 9)]).missing, ['4–6']);
  assert.deepEqual(S.verseCoverage('Флп 3:1–21', []), { missing: [], notes: [] });
  assert.deepEqual(S.verseCoverage('Флп 3:1–4', [{ n: '1' }, { n: '2–3' }, { n: '4а' }]).missing, []);
  const odd = S.verseCoverage('Флп 3:1–3', [{ n: '1' }, { n: 'x' }, { n: '2' }, { n: '2' }, { n: '3' }]);
  assert.ok(odd.notes.some((n) => n.includes('x')) && odd.notes.some((n) => n.includes('повторяются')));
  const multi = S.verseCoverage('Флп 3:20–4:1', [{ n: '20' }, { n: '21' }, { n: '1' }]);
  assert.deepEqual(multi.missing, []);
  assert.ok(multi.notes[0].includes('несколько глав'));
  assert.ok(S.verseCoverage('Флп 3:1–3', [...r(1, 3), { n: '9' }]).notes.some((n) => n.includes('вне диапазона')));
});
