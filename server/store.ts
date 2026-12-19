// Хранилище: JSON-файлы в DATA_DIR. Запись атомарная (tmp + rename).
// ponytail: один процесс, файлы вместо БД — при нескольких экземплярах сервера понадобится SQLite/Postgres.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Meeting } from '../shared/schema.ts';
import type { SessionState } from '../shared/session.ts';

export const ROOT = path.resolve(import.meta.dirname, '..');
export const DATA = path.resolve(process.env.DATA_DIR ?? path.join(ROOT, 'data'));
const dir = (...p: string[]) => { const d = path.join(DATA, ...p); fs.mkdirSync(d, { recursive: true }); return d; };
const MEETINGS = dir('meetings');
const SESSIONS = dir('sessions');
export const UPLOADS = dir('uploads');

const safeId = (id: string) => /^[a-z0-9-]{1,64}$/i.test(id);

export function writeJson(file: string, data: unknown) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 1));
  fs.renameSync(tmp, file);
}
const readJson = (file: string) => JSON.parse(fs.readFileSync(file, 'utf8'));

/* ---------- Секрет и пароль ведущего ---------- */

const secretFile = path.join(DATA, 'secret.json');
if (!fs.existsSync(secretFile)) {
  writeJson(secretFile, { secret: crypto.randomBytes(32).toString('hex'), password: crypto.randomBytes(6).toString('base64url') });
}
const secretData = readJson(secretFile) as { secret: string; password: string };
export const SECRET = secretData.secret;
export const PASSWORD = process.env.LEADER_PASSWORD || secretData.password;
export const PASSWORD_FROM_FILE = !process.env.LEADER_PASSWORD;

/* ---------- Встречи ---------- */

export const meetingPath = (id: string) => path.join(MEETINGS, `${id}.json`);

export function listMeetings(): Meeting[] {
  return fs.readdirSync(MEETINGS).filter((f) => f.endsWith('.json')).flatMap((f) => {
    try { return [Meeting.parse(readJson(path.join(MEETINGS, f)))]; }
    catch (e) { console.error(`Пропущен повреждённый файл встречи ${f}:`, (e as Error).message); return []; }
  });
}

export function getMeeting(id: string): Meeting | null {
  if (!safeId(id) || !fs.existsSync(meetingPath(id))) return null;
  return Meeting.parse(readJson(meetingPath(id)));
}

export function saveMeeting(m: Meeting) {
  if (!safeId(m.id)) throw new Error('Недопустимый id встречи');
  writeJson(meetingPath(m.id), m);
}

export function deleteMeeting(id: string) {
  if (safeId(id) && fs.existsSync(meetingPath(id))) fs.unlinkSync(meetingPath(id));
}

/**
 * Копирует встречи из content/meetings в данные при первом запуске (удалённые не возвращаются).
 * Уже засеянная встреча обновляется, если файл в content/ новее копии (updatedAt): правки из редактора
 * позже этой даты сохраняются. Заменённая копия остаётся рядом как <id>.json.bak-<время>.
 */
export function seedMeetings() {
  const seededFile = path.join(DATA, 'seeded.json');
  const seeded: string[] = fs.existsSync(seededFile) ? readJson(seededFile) : [];
  const src = path.join(ROOT, 'content', 'meetings');
  for (const f of fs.existsSync(src) ? fs.readdirSync(src) : []) {
    if (!f.endsWith('.json')) continue;
    const m = Meeting.parse(readJson(path.join(src, f)));
    if (seeded.includes(m.id)) {
      const cur = getMeeting(m.id);
      if (cur && m.updatedAt > cur.updatedAt) {
        fs.copyFileSync(meetingPath(m.id), `${meetingPath(m.id)}.bak-${Date.now()}`);
        saveMeeting({ ...m, createdAt: cur.createdAt });
        console.log(`Обновлена встреча из content/: ${m.title}`);
      }
      continue;
    }
    if (!fs.existsSync(meetingPath(m.id))) saveMeeting(m);
    seeded.push(m.id);
    console.log(`Добавлена встреча из content/: ${m.title}`);
  }
  writeJson(seededFile, seeded);
}

/* ---------- Сессии ---------- */

export function loadSessions(): SessionState[] {
  return fs.readdirSync(SESSIONS).filter((f) => f.endsWith('.json')).flatMap((f) => {
    try { return [readJson(path.join(SESSIONS, f)) as SessionState]; } catch { return []; }
  });
}

const timers = new Map<string, NodeJS.Timeout>();
const pending = new Map<string, SessionState>();

/** Отложенная запись: частые изменения (голоса) пишутся пачкой раз в 300 мс. */
export function persistSession(s: SessionState) {
  pending.set(s.code, s);
  if (timers.has(s.code)) return;
  timers.set(s.code, setTimeout(() => flushSession(s.code), 300));
}

function flushSession(code: string) {
  const s = pending.get(code);
  timers.delete(code); pending.delete(code);
  if (s) writeJson(path.join(SESSIONS, `${code}.json`), s);
}

export const flushAll = () => [...pending.keys()].forEach(flushSession);

export function deleteSessionFile(code: string) {
  clearTimeout(timers.get(code)); timers.delete(code); pending.delete(code);
  const f = path.join(SESSIONS, `${code}.json`);
  if (/^[A-Z0-9]{4,8}$/.test(code) && fs.existsSync(f)) fs.unlinkSync(f);
}
