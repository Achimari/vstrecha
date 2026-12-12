// Проверки общей логики: приватность проекций, ответы, раунды, импорт/экспорт.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Meeting, allBlocks, meetingStats } from '../../shared/schema.ts';
import { newSession, applyCommand, submitAnswer, toScreen, toParticipant, runResults, findBlock, passageOf } from '../../shared/session.ts';
import { validateAnswer } from '../../shared/activities.ts';
import { exportMarkdown, importText } from '../../shared/markdown.ts';

const raw = JSON.parse(fs.readFileSync(new URL('../../content/meetings/v-chem-pravda-brat.json', import.meta.url), 'utf8'));
const meeting = Meeting.parse(raw);
const join = { code: 'TEST1', url: 'http://lan/j/TEST1' };
const fresh = () => {
  const s = newSession(structuredClone(meeting), 'TEST1', 'key', 0);
  s.participants.p1 = { token: 't1', joinedAt: 0 };
  s.participants.p2 = { token: 't2', joinedAt: 0 };
  applyCommand(s, { type: 'start' }, 0);
  return s;
};

test('конспект ведущего никогда не попадает на экран и телефоны', () => {
  const s = fresh();
  for (const b of allBlocks(meeting)) {
    applyCommand(s, { type: 'show', blockId: b.id }, 0);
    const scr = JSON.stringify(toScreen(s, 0, join));
    const ph = JSON.stringify(toParticipant(s, 'p1'));
    if (b.body.length > 40) {
      assert.ok(!scr.includes(b.body), `тело блока ${b.id} на экране`);
      assert.ok(!ph.includes(b.body), `тело блока ${b.id} на телефоне`);
    }
    for (const src of b.sources ?? []) assert.ok(!scr.includes(src.url ?? '\u0000'), 'источники только у ведущего');
  }
  // Текст для читалки на телефоне (/live/:code/passage): только стихи главного отрывка.
  const passage = JSON.stringify(passageOf(s.meeting));
  for (const b of allBlocks(meeting)) if (b.body.length > 40) assert.ok(!passage.includes(b.body), `тело блока ${b.id} в читалке`);
});

test('основная мысль скрыта до раскрытия; будущие вопросы не отправляются', () => {
  const s = fresh();
  applyCommand(s, { type: 'show', blockId: 'b2-idea' }, 0);
  assert.equal(toScreen(s, 0, join).block?.text, undefined);
  applyCommand(s, { type: 'step', delta: 1 }, 0);
  assert.match(toScreen(s, 0, join).block!.text!, /Основанием нашей надежды/);

  applyCommand(s, { type: 'show', blockId: 'b2-tq', item: 2 }, 0);
  assert.deepEqual(toScreen(s, 0, join).block?.items, [findBlock(meeting, 'b2-tq')!.items![2]]);
  assert.deepEqual(toParticipant(s, 'p1').block, null); // вопросы — только на экране
});

for (const id of ['b1-warmup', 'b2-tq']) {
  for (const [visibility, screen, phone] of [
    ['both', true, true], ['participants', false, true], ['on-action', true, true],
    ['screen', true, false], ['leader', false, false],
  ] as const) {
    test(`${id} (${visibility}): проекции получают только текущий вопрос согласно видимости`, () => {
      const s = fresh();
      const b = findBlock(s.meeting, id)!;
      b.visibility = visibility;
      b.body = 'Закрытая заметка ведущего о вопросах';
      applyCommand(s, { type: 'show', blockId: id }, 0);

      // Первый вопрос выбирается автоматически; затем ведущий переключает вперёд и назад.
      for (const index of [0, 2, 1]) {
        if (index !== 0) applyCommand(s, { type: 'item', index }, 0);
        const scr = toScreen(s, 0, join).block;
        const ph = toParticipant(s, 'p1').block;
        assert.deepEqual(scr?.items ?? null, screen ? [b.items![index]] : null);
        assert.deepEqual(ph?.items ?? null, phone ? [b.items![index]] : null);
        for (const view of [scr, ph]) {
          if (!view) continue;
          assert.equal(view.body, '');
          assert.equal(view.sources, undefined);
        }
      }

      applyCommand(s, { type: 'phones', on: false }, 0);
      assert.equal(toParticipant(s, 'p1').block, null);
    });
  }
}

test('ответы: проверка, защита от повтора, закрытый приём, раунды до/после', () => {
  const s = fresh();
  applyCommand(s, { type: 'activity', blockId: 'b3-sort', action: 'open' }, 0);
  const all = (cat: number) => Object.fromEntries(['promo', 'friend', 'money', 'popular', 'debate', 'breakup', 'respect', 'wrong'].map((id) => [id, cat]));
  assert.equal(submitAnswer(s, 'p1', 'b3-sort', 0, { placement: { promo: 0 } }, 0, 'r0'), 'Распределите все карточки');
  assert.equal(submitAnswer(s, 'p1', 'b3-sort', 0, { placement: all(0) }, 0, 'r1'), null);
  assert.equal(submitAnswer(s, 'p1', 'b3-sort', 0, { placement: all(1) }, 0, 'r2'), 'Ответ уже принят');
  assert.equal(submitAnswer(s, 'ghost', 'b3-sort', 0, { placement: all(1) }, 0, 'r3'), 'Участник не найден. Подключитесь заново.');
  assert.equal(submitAnswer(s, 'p2', 'b2-idea', 0, { choice: 0 }, 0, 'r4'), 'Эта активность уже не активна');

  // Подробности скрыты до раскрытия.
  assert.ok(!JSON.stringify(toParticipant(s, 'p2')).includes('благодаря обману'));
  applyCommand(s, { type: 'activity', blockId: 'b3-sort', action: 'close' }, 0);
  assert.equal(submitAnswer(s, 'p2', 'b3-sort', 0, { placement: all(1) }, 0, 'r5'), 'Приём ответов закрыт');
  applyCommand(s, { type: 'activity', blockId: 'b3-sort', action: 'results' }, 0);
  applyCommand(s, { type: 'activity', blockId: 'b3-sort', action: 'extra' }, 0);
  assert.ok(JSON.stringify(toParticipant(s, 'p2')).includes('благодаря обману'));

  applyCommand(s, { type: 'activity', blockId: 'b3-sort', action: 'next-round' }, 0);
  assert.deepEqual(toParticipant(s, 'p1').run?.prev, { placement: all(0) });
  assert.equal(submitAnswer(s, 'p1', 'b3-sort', 0, { placement: all(1) }, 0, 'r6'), 'Начался новый раунд — обновите экран');
  assert.equal(submitAnswer(s, 'p1', 'b3-sort', 1, { placement: all(1) }, 0, 'r7'), null);
  const res = runResults(findBlock(s.meeting, 'b3-sort')!, s.runs['b3-sort'], true);
  assert.equal(res.length, 2);
  assert.equal(res[0].type === 'sort' && res[0].cards[0].counts[0], 1);
  assert.equal(res[1].type === 'sort' && res[1].cards[0].counts[1], 1);
});

test('итоги на экране живые с открытия раунда, до открытия — нет; тексты — только одобренные', () => {
  const s = fresh();
  applyCommand(s, { type: 'cursor', blockId: 'b1-illusion' }, 0);
  assert.equal(toScreen(s, 0, join).run, null); // выбор блока не публикует ничего
  applyCommand(s, { type: 'activity', blockId: 'b1-illusion', action: 'open' }, 0);
  submitAnswer(s, 'p1', 'b1-illusion', 0, { choice: [2] }, 0, 'a');
  assert.equal(toScreen(s, 0, join).run?.count, 1);
  const r = toScreen(s, 0, join).run!.results![0];
  assert.ok(r.type === 'counts' && r.counts[2] === 1);
  assert.equal(toScreen(s, 0, join).block?.activity?.extra, undefined); // объяснение — только после раскрытия

  const a = { kind: 'text', prompt: '', maxLength: 280, resultsOnPhones: true } as const;
  assert.deepEqual(validateAnswer(a, { text: '  привет   мир ' }), { ok: true, value: { text: 'привет мир' } });
  assert.equal(validateAnswer(a, { text: '   ' }).ok, false);
});

test('личное размышление не принимается сервером', () => {
  const s = fresh();
  applyCommand(s, { type: 'show', blockId: 'b2-self' }, 0);
  assert.equal(submitAnswer(s, 'p1', 'b2-self', 0, { text: 'секрет' }, 0, 'x'), 'Эта активность не принимает ответы');
});

test('Markdown: экспорт и импорт без потерь', () => {
  const back = importText(exportMarkdown(meeting));
  assert.deepEqual(back.sections, meeting.sections);
  assert.equal(back.source, meeting.source);
  assert.equal(back.title, meeting.title);
  assert.deepEqual(back.cover, meeting.cover); // обложка библиотеки переживает экспорт
});

test('выбор блока ведущим не меняет экран; фото заголовка секции публично, конспект — нет', () => {
  const s = fresh();
  applyCommand(s, { type: 'show', blockId: 'b2-tq', item: 1 }, 0);
  const screen = () => { const { rev: _r, ...v } = toScreen(s, 0, join); return JSON.stringify(v); };
  const before = screen();
  applyCommand(s, { type: 'cursor', blockId: 'b5-head' }, 0);
  assert.equal(screen(), before);

  applyCommand(s, { type: 'show', blockId: 'b5-head' }, 0);
  const v = toScreen(s, 0, join);
  assert.equal(v.block?.media?.kind, 'image');
  assert.ok(v.block?.media?.alt);
  assert.equal(v.block?.body, '');
});

test('счётчики встречи вычисляются по блокам', () => {
  const kinds = allBlocks(meeting).flatMap((b) => (b.activity ? [b.activity.kind] : []));
  const st = meetingStats(meeting);
  assert.equal(st.responses + st.reflections + kinds.filter((k) => k === 'discussion').length, kinds.length);
  assert.deepEqual(st, { sections: 8, blocks: 55, responses: 14, reflections: 5, visuals: 10 });
});

test('импорт обычного конспекта сохраняет каждую строку', () => {
  const src = meeting.source;
  const m = importText(src);
  assert.equal(m.title, 'В чём правда, брат?');
  assert.equal(m.source, src);
  const dump = JSON.stringify(m.sections) + m.title;
  for (const line of src.split('\n').map((l) => l.trim()).filter(Boolean)) {
    assert.ok(dump.includes(JSON.stringify(line.replace(/^\d+\.\s+/, '')).slice(1, -1)) || line.startsWith('Дискуссия'), `потеряна строка: ${line}`);
  }
  assert.ok(m.sections.length >= 8);
});

test('Писание: публичная проекция добавляет только пометку о происхождении, без конспекта и источников', () => {
  const s = fresh();
  const b = allBlocks(meeting).find((x) => x.type === 'scripture' && x.provenance && x.visibility === 'both')!;
  applyCommand(s, { type: 'show', blockId: b.id }, 0);
  for (const v of [toScreen(s, 0, join).block!, toParticipant(s, 'p1').block!]) {
    assert.equal(v.provenance, b.provenance);
    assert.equal(v.body, '');
    assert.equal(v.sources, undefined);
  }
});

