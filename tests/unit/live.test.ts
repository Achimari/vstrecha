// Живая встреча: автозапуск активностей, живые графики, личная история телефона, приватность.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Meeting, allBlocks } from '../../shared/schema.ts';
import * as S from '../../shared/session.ts';
import type { SessionState } from '../../shared/session.ts';

const meeting = Meeting.parse(JSON.parse(fs.readFileSync(new URL('../../content/meetings/v-chem-pravda-brat.json', import.meta.url), 'utf8')));
const join = { code: 'LIVE1', url: '' };
const cmd = (s: SessionState, c: unknown) => assert.equal(S.applyCommand(s, S.Command.parse(c), 0), null);
const nav = (s: SessionState) => cmd(s, { type: 'navigate', delta: 1 });
const running = () => {
  const s = S.newSession(structuredClone(meeting), 'LIVE1', 'key', 0);
  s.participants.a = { token: 'ta', joinedAt: 0 };
  s.participants.b = { token: 'tb', joinedAt: 0 };
  cmd(s, { type: 'start' });
  return s;
};
const vote = (s: SessionState, pid: string, blockId: string, answer: unknown, round = 0) =>
  S.submitAnswer(s, pid, blockId, round, answer, 0, `${pid}-${blockId}-${round}`);
const allCards = (cat: number) => Object.fromEntries(['promo', 'friend', 'money', 'popular', 'debate', 'breakup', 'respect', 'wrong'].map((id) => [id, cat]));
// История нужна как функция, а не поле: так тест падает на проверке, а не на импорте, пока её нет.
const history = (s: SessionState, pid = 'a') => ((S as any).historyFor?.(s, pid) ?? []) as { key: string; block: any; mine?: unknown[]; results?: unknown }[];

test('кликер на первую активность запущенной встречи сразу открывает приём ответов на обоих телефонах', () => {
  const s = running();
  nav(s);
  assert.equal(s.stage.blockId, 'b1-illusion');
  assert.equal(s.runs['b1-illusion']?.phase, 'open');
  for (const pid of ['a', 'b']) assert.equal((S.toParticipant(s, pid).run as any)?.accepting, true);
  assert.equal(vote(s, 'a', 'b1-illusion', { choice: [2] }), null);
});

test('«На экран» открывает свежую активность, выбор в содержании — нет; до начала встречи — тоже нет', () => {
  const s = running();
  cmd(s, { type: 'cursor', blockId: 'b2-statement' });
  assert.equal(s.runs['b2-statement'], undefined);
  cmd(s, { type: 'show', blockId: 'b2-statement' });
  assert.equal((s.runs['b2-statement'] as S.Run).phase, 'open');

  const ready = S.newSession(structuredClone(meeting), 'R', 'k', 0);
  cmd(ready, { type: 'show', blockId: 'b2-statement' });
  assert.equal(ready.runs['b2-statement']?.phase ?? 'ready', 'ready');
  cmd(ready, { type: 'start' }); // старт на свежей активности открывает её
  assert.equal(ready.runs['b2-statement'].phase, 'open');
});

test('без телефонов активность не открывается и кликер идёт дальше без ожидания ответов', () => {
  const s = running();
  cmd(s, { type: 'phones', on: false });
  nav(s);
  assert.equal(s.runs['b1-illusion']?.phase ?? 'ready', 'ready');
  nav(s); nav(s);
  assert.equal(s.stage.blockId, 'b1-warmup');
});

test('живой график: первый голос виден сразу, второй — следом, без «Показать результаты»', () => {
  const s = running();
  nav(s);
  const counts = () => { const r = S.toScreen(s, 2, join).run?.results?.[0]; return r?.type === 'counts' ? r : null; };
  assert.deepEqual(counts()?.counts, [0, 0, 0]); // нулевое состояние — честные нули, не null
  vote(s, 'a', 'b1-illusion', { choice: [2] });
  assert.deepEqual(counts()?.counts, [0, 0, 1]);
  vote(s, 'b', 'b1-illusion', { choice: [0] });
  assert.deepEqual(counts()?.counts, [1, 0, 1]);
  assert.equal(counts()?.total, 2);
  const json = JSON.stringify(S.toScreen(s, 2, join));
  assert.ok(!json.includes('"pid"') && !json.includes('"ta"') && !json.includes('"tb"'), 'ни идентификаторов, ни токенов');
});

test('кликер не раскрывает ответ иллюзии, пока идёт голосование: закрыть → проверить → дальше', () => {
  const s = running();
  nav(s);
  const measured = () => s.stage.step >= 1 || s.runs['b1-illusion'].extraShown;
  nav(s);
  assert.equal(s.runs['b1-illusion'].phase, 'closed');
  assert.equal(measured(), false);
  assert.equal(S.toScreen(s, 0, join).block?.activity?.extra, undefined);
  nav(s);
  assert.ok(measured());
  assert.equal(S.toScreen(s, 0, join).block?.activity?.extra, 'Линии одинаковой длины.');
  nav(s);
  assert.equal(s.stage.blockId, 'b1-warmup');
});

test('уход с открытой активности закрывает приём, ответы сохраняются; возврат не открывает заново', () => {
  const s = running();
  nav(s);
  vote(s, 'a', 'b1-illusion', { choice: [1] });
  cmd(s, { type: 'show', blockId: 'b1-warmup' });
  assert.equal(s.runs['b1-illusion'].phase, 'closed');
  assert.equal(s.runs['b1-illusion'].rounds[0].responses.length, 1);
  cmd(s, { type: 'show', blockId: 'b1-illusion' });
  assert.equal(s.runs['b1-illusion'].phase, 'closed');
  assert.equal(vote(s, 'b', 'b1-illusion', { choice: [1] }), 'Приём ответов закрыт');
});

test('сортировка: два раунда кликером, подробности между ними, живое сравнение во втором раунде', () => {
  const s = running();
  cmd(s, { type: 'show', blockId: 'b3-sort' });
  assert.equal(s.runs['b3-sort'].phase, 'open');
  vote(s, 'a', 'b3-sort', { placement: allCards(0) });
  nav(s); // закрыть
  assert.ok(!JSON.stringify(S.toScreen(s, 0, join)).includes('благодаря обману'));
  nav(s); // подробности
  assert.ok(JSON.stringify(S.toScreen(s, 0, join)).includes('благодаря обману'));
  nav(s); // второй раунд
  const run = s.runs['b3-sort'];
  assert.equal(run.round, 1);
  assert.equal(run.phase, 'open');
  assert.deepEqual(S.toParticipant(s, 'a').run?.prev, { placement: allCards(0) });
  assert.equal(vote(s, 'b', 'b3-sort', { placement: allCards(1) }, 1), null);
  const res = S.toScreen(s, 0, join).run?.results;
  assert.equal(res?.length, 2);
  assert.ok(res?.[1].type === 'sort' && res[1].cards[0].counts[1] === 1);
  nav(s); // закрыть второй раунд
  nav(s); // дальше — следующий блок
  assert.equal(s.stage.blockId, 'b3-tq');
});

test('устаревшая команда следующего раунда отклоняется', () => {
  const s = running();
  cmd(s, { type: 'show', blockId: 'b3-sort' });
  cmd(s, { type: 'activity', blockId: 'b3-sort', action: 'next-round', round: 0 });
  assert.notEqual(S.applyCommand(s, S.Command.parse({ type: 'activity', blockId: 'b3-sort', action: 'next-round', round: 0 }), 0), null);
  assert.equal(s.runs['b3-sort'].round, 1);
});

test('модерация и resultsOnPhones=false не ослабляются живыми графиками', () => {
  const s = running();
  const text = { id: 'tx', type: 'activity', visibility: 'both', title: '', body: '', activity: { kind: 'text', prompt: 'Что думаете?', maxLength: 280, resultsOnPhones: true } } as const;
  const hidden = { id: 'hp', type: 'activity', visibility: 'both', title: '', body: '', activity: { kind: 'poll', prompt: 'Тайно?', options: ['Да', 'Нет'], multi: false, resultsOnPhones: false } } as const;
  s.meeting.sections[0].blocks.push(text as any, hidden as any);
  cmd(s, { type: 'show', blockId: 'tx' });
  vote(s, 'a', 'tx', { text: 'неодобренный ответ' });
  assert.ok(!JSON.stringify(S.toScreen(s, 0, join)).includes('неодобренный'));
  assert.ok(!JSON.stringify(S.toParticipant(s, 'b')).includes('неодобренный'));
  cmd(s, { type: 'moderate', blockId: 'tx', round: 0, status: 'approved' });
  assert.ok(JSON.stringify(S.toScreen(s, 0, join)).includes('неодобренный'));

  cmd(s, { type: 'show', blockId: 'hp' });
  vote(s, 'a', 'hp', { choice: [0] });
  assert.ok(S.toScreen(s, 0, join).run?.results);
  assert.equal(S.toParticipant(s, 'a').run?.results, null);
});

test('на паузе и после завершения приём не идёт, телефон не показывает кнопку отправки', () => {
  const s = running();
  nav(s);
  cmd(s, { type: 'pause' });
  assert.equal((S.toParticipant(s, 'a').run as any)?.accepting, false);
  assert.equal(vote(s, 'a', 'b1-illusion', { choice: [0] }), 'Встреча на паузе');
  cmd(s, { type: 'resume' });
  assert.equal(vote(s, 'a', 'b1-illusion', { choice: [0] }), null);
  cmd(s, { type: 'end' });
  assert.equal(vote(s, 'b', 'b1-illusion', { choice: [0] }), 'Встреча сейчас не идёт');
});

test('история телефона: показанные вопросы, Писание и картинки, без будущего и приватного', () => {
  const s = running();
  nav(s); // иллюзия
  nav(s); nav(s); // закрыть, проверить
  nav(s); nav(s); // вопрос 1, вопрос 2
  cmd(s, { type: 'show', blockId: 'b1-read' });
  cmd(s, { type: 'show', blockId: 'b3-head' });
  cmd(s, { type: 'show', blockId: 'b2-idea' }); // основная мысль ещё скрыта
  const h = history(s);
  const keys = h.map((e) => e.key);
  assert.ok(keys.includes('b1-warmup#0') && keys.includes('b1-warmup#1'), 'каждый показанный вопрос — отдельная запись');
  assert.ok(!keys.includes('b1-warmup#2'), 'будущие вопросы не попадают в историю');
  const json = JSON.stringify(h);
  const warm = allBlocks(meeting).find((b) => b.id === 'b1-warmup')!;
  assert.ok(json.includes(warm.items![1]) && !json.includes(warm.items![2]));
  // Писание — только показанная страница, а не весь отрывок «со всеми раскрытиями».
  assert.equal(h.find((e) => e.key === 'b1-read')?.block.verses?.length, S.versePages(allBlocks(meeting).find((b) => b.id === 'b1-read')!)[0].length);
  assert.equal(h.find((e) => e.key === 'b3-head')?.block.media?.kind, 'image');
  assert.ok(!json.includes('Основанием нашей надежды'), 'нераскрытая мысль не в истории');
  for (const b of allBlocks(meeting)) if (b.body.length > 40) assert.ok(!json.includes(b.body), `конспект ${b.id}`);
  assert.ok(!json.includes('"body":"') || !/"body":"[^"]/.test(json));
  assert.ok(!json.includes('"pid"') && !json.includes('"token"'));

  // Раскрытие обновляет ту же запись, а не создаёт новую.
  nav(s);
  const after = history(s);
  assert.equal(after.length, h.length);
  assert.ok(JSON.stringify(after).includes('Основанием нашей надежды'));
});

test('история не дублируется от голосов и не зависит от счётчиков; закрытая активность только для чтения', () => {
  const s = running();
  nav(s);
  const n = history(s).length;
  const rev = (S.toParticipant(s, 'a') as any).history?.rev;
  vote(s, 'a', 'b1-illusion', { choice: [2] });
  vote(s, 'b', 'b1-illusion', { choice: [0] });
  assert.equal(history(s).length, n);
  assert.equal((S.toParticipant(s, 'a') as any).history?.rev, rev);
  assert.ok(n >= 1);
  cmd(s, { type: 'show', blockId: 'b1-warmup' });
  const old = history(s, 'a').find((e) => e.key === 'b1-illusion@0');
  assert.deepEqual(old?.mine, [{ choice: [2] }]);
  assert.equal(vote(s, 'b', 'b1-illusion', { choice: [1] }), 'Эта активность уже не активна');

  // Сессии без истории начинают собирать её с текущего состояния, не выдумывая прошлое по done[].
  const legacy = running();
  legacy.done = ['b1-illusion', 'b1-warmup'];
  delete (legacy as any).history;
  assert.deepEqual(history(legacy), []);
  cmd(legacy, { type: 'show', blockId: 'b1-read' });
  assert.deepEqual(history(legacy).map((e) => e.key), ['b1-read']);
});

test('история ограничена и не попадает в проекцию экрана и состояние ведущего', () => {
  const s = running();
  for (let i = 0; i < 200; i++) cmd(s, { type: 'show', blockId: 'b2-tq', item: i % 5 });
  assert.ok(history(s).length <= 5);
  assert.ok(!('history' in S.toScreen(s, 0, join)));
});
