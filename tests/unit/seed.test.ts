// Засев встреч из content/meetings: первая копия, обновление нетронутой копии, сохранение правок.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-seed-'));
const store = await import('../../server/store.ts');
const ID = 'radost-rozhdestva';
const seeded = () => JSON.parse(fs.readFileSync(path.join(store.DATA, 'seeded.json'), 'utf8')) as string[];
const baks = () => fs.readdirSync(path.dirname(store.meetingPath(ID))).filter((f) => f.startsWith(`${ID}.json.bak-`));

test('засев: обновляет старую копию, сохраняет правки, не возвращает удалённую', () => {
  store.seedMeetings();
  const content = store.getMeeting(ID)!;
  assert.equal(seeded().filter((x) => x === ID).length, 1);

  // Старая копия из прежнего релиза → заменяется версией из content/, прежняя остаётся резервной.
  store.saveMeeting({ ...content, title: 'Старая версия', createdAt: '2020-01-01T00:00:00.000Z', updatedAt: '2020-01-01T00:00:00.000Z' });
  store.seedMeetings();
  const up = store.getMeeting(ID)!;
  assert.equal(up.title, content.title);
  assert.equal(up.createdAt, '2020-01-01T00:00:00.000Z');
  assert.equal(baks().length, 1);

  // Правка в редакторе позже файла content/ → сохраняется.
  store.saveMeeting({ ...up, title: 'Правка ведущего', updatedAt: '2999-01-01T00:00:00.000Z' });
  store.seedMeetings();
  assert.equal(store.getMeeting(ID)!.title, 'Правка ведущего');
  assert.equal(baks().length, 1);

  // Удалённая встреча не возвращается, id остаётся в журнале один раз.
  store.deleteMeeting(ID);
  store.seedMeetings();
  assert.equal(store.getMeeting(ID), null);
  assert.equal(seeded().filter((x) => x === ID).length, 1);
});
