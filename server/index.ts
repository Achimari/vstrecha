// HTTP-сервер: REST для встреч, команды ведущего, ответы участников, SSE-трансляция состояния.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { Meeting, uid, meetingStats } from '../shared/schema.ts';
import {
  Command, applyCommand, newSession, submitAnswer, toParticipant, toScreen, runResults, findBlock, plan, historyFor,
  type SessionState, type Join,
} from '../shared/session.ts';
import * as store from './store.ts';

const PORT = Number(process.env.PORT ?? 3000);
const HOST = process.env.HOST ?? '0.0.0.0';
const PUBLIC_URL = process.env.PUBLIC_URL?.replace(/\/+$/, '');
// За HTTPS-доменом cookie ведущего не должна уходить по http; в локальной сети (http) флаг сломал бы вход.
const SECURE = PUBLIC_URL?.startsWith('https://') ? '; Secure' : '';
const DIST = path.join(store.ROOT, 'dist');
const PROD = process.env.NODE_ENV === 'production';

store.seedMeetings();
const sessions = new Map<string, SessionState>(store.loadSessions().map((s) => [s.code, s]));

/* ---------- Утилиты ---------- */

class HttpError extends Error { status: number; constructor(status: number, msg: string) { super(msg); this.status = status; } }
const fail = (status: number, msg: string): never => { throw new HttpError(status, msg); };

function send(res: http.ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  const data = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, { 'content-type': typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
  res.end(data);
}

async function readBody(req: http.IncomingMessage, limit = 4 << 20): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) { size += c.length; if (size > limit) fail(413, 'Слишком большой запрос'); chunks.push(c); }
  return Buffer.concat(chunks);
}
async function json(req: http.IncomingMessage): Promise<any> {
  try { return JSON.parse((await readBody(req)).toString('utf8') || '{}'); } catch (e) { if (e instanceof HttpError) throw e; return fail(400, 'Некорректный JSON'); }
}

const token = (n = 18) => crypto.randomBytes(n).toString('base64url');
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => {
  for (;;) {
    const c = Array.from(crypto.randomBytes(5), (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
    if (!sessions.has(c)) return c;
  }
};

/* ---------- Авторизация ведущего ---------- */

const sign = (v: string) => crypto.createHmac('sha256', store.SECRET).update(v).digest('base64url');
const cookies = (req: http.IncomingMessage) =>
  Object.fromEntries((req.headers.cookie ?? '').split(';').map((c) => c.trim().split('=').map(decodeURIComponent)).filter((p) => p.length === 2));

function isLeader(req: http.IncomingMessage) {
  const [exp, sig] = (cookies(req).vs_auth ?? '').split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const good = sign(exp);
  return sig.length === good.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(good));
}
const requireLeader = (req: http.IncomingMessage) => { if (!isLeader(req)) fail(401, 'Требуется вход ведущего'); };

const loginFails = new Map<string, { n: number; until: number }>();

/* ---------- Адрес подключения ---------- */

function lanUrls(req: http.IncomingMessage): string[] {
  const host = req.headers.host ?? `localhost:${PORT}`;
  const port = host.includes(':') ? host.split(':').pop() : '80';
  const ips = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i!.address);
  const local = /^(localhost|127\.|\[::1\])/.test(host);
  return [...new Set([PUBLIC_URL, local ? null : `http://${host}`, ...ips.map((ip) => `http://${ip}${port === '80' ? '' : `:${port}`}`)].filter(Boolean) as string[])];
}
const joinOf = (s: SessionState): Join => ({ code: s.code, url: `${s.joinBase ?? PUBLIC_URL ?? ''}/j/${s.code}` });

/* ---------- SSE ---------- */

interface Client { res: http.ServerResponse; role: 'leader' | 'screen' | 'participant'; pid?: string; leader?: boolean }
const clients = new Map<string, Set<Client>>();
const queued = new Set<string>();

const online = (code: string) => new Set([...(clients.get(code) ?? [])].filter((c) => c.role === 'participant').map((c) => c.pid)).size;

function leaderView(s: SessionState) {
  const { meeting: _m, participants, history: _h, ...rest } = s;
  const results: Record<string, unknown> = {};
  for (const [id, run] of Object.entries(s.runs)) {
    const b = findBlock(s.meeting, id);
    if (b?.activity) results[id] = runResults(b, run, false);
  }
  const nicks = Object.fromEntries(Object.entries(participants).map(([pid, p]) => [pid, p.nick ?? null]));
  return { ...rest, results, nicks, online: online(s.code), join: joinOf(s), now: Date.now() };
}

function viewFor(s: SessionState, c: Client) {
  if (c.role === 'leader') return leaderView(s);
  if (c.role === 'screen') {
    // Подсказку «что сделает Дальше» видит только окно проектора вошедшего ведущего, не зрительская ссылка.
    const p = c.leader ? plan(s, 1) : null;
    return { ...toScreen(s, online(s.code), joinOf(s)), next: p?.cmd.type === 'activity' ? p.label : null };
  }
  return toParticipant(s, c.pid!);
}

function write(c: Client, s: SessionState) {
  c.res.write(`data: ${JSON.stringify(viewFor(s, c))}\n\n`);
}

/** Склеивает частые изменения в одну рассылку и сохраняет состояние на диск. */
function changed(s: SessionState) {
  store.persistSession(s);
  if (queued.has(s.code)) return;
  queued.add(s.code);
  setTimeout(() => {
    queued.delete(s.code);
    const live = sessions.get(s.code);
    for (const c of clients.get(s.code) ?? []) live ? write(c, live) : c.res.end();
  }, 25);
}

setInterval(() => { for (const set of clients.values()) for (const c of set) c.res.write(': ping\n\n'); }, 20_000).unref();

function stream(req: http.IncomingMessage, res: http.ServerResponse, s: SessionState, url: URL) {
  const role = url.searchParams.get('role');
  let c: Client;
  if (role === 'leader') { requireLeader(req); c = { res, role }; }
  else if (role === 'screen') {
    const leader = isLeader(req);
    if (!leader && url.searchParams.get('key') !== s.screenKey) fail(403, 'Нет доступа к экрану презентации');
    c = { res, role, leader };
  } else {
    const pid = pidByToken(s, url.searchParams.get('token')) ?? fail(403, 'Подключитесь к встрече заново');
    c = { res, role: 'participant', pid };
  }
  res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' });
  res.write('retry: 1500\n\n');
  if (!clients.has(s.code)) clients.set(s.code, new Set());
  clients.get(s.code)!.add(c);
  write(c, s);
  if (c.role === 'participant') changed(s); // обновить счётчик подключённых
  req.on('close', () => {
    clients.get(s.code)?.delete(c);
    if (c.role === 'participant' && sessions.has(s.code)) changed(s);
  });
}

const pidByToken = (s: SessionState, t: string | null) =>
  t ? Object.entries(s.participants).find(([, p]) => p.token === t)?.[0] ?? null : null;

/* ---------- Маршруты ---------- */

const getSession = (code: string) => sessions.get(code.toUpperCase()) ?? fail(404, 'Встреча с таким кодом не найдена');

function summary(m: Meeting) {
  const { sections: _s, source: _src, ...meta } = m;
  return { ...meta, ...meetingStats(m), live: [...sessions.values()].filter((s) => s.meeting.id === m.id && s.status !== 'ended').map((s) => s.code) };
}

async function api(req: http.IncomingMessage, res: http.ServerResponse, url: URL) {
  const p = url.pathname.slice(4).split('/').filter(Boolean).map(decodeURIComponent);
  const m = req.method ?? 'GET';
  const param = p[0] === 'live' ? ':code' : ':id';
  const route = `${m} /${p.map((x, i) => (i === 1 && (p[0] === 'live' || p[0] === 'meetings') ? param : x)).join('/')}`;

  switch (route) {
    case 'GET /me':
      return send(res, 200, { leader: isLeader(req) });

    case 'POST /login': {
      const ip = req.socket.remoteAddress ?? '';
      const f = loginFails.get(ip);
      if (f && f.n >= 5 && f.until > Date.now()) fail(429, 'Слишком много попыток. Подождите минуту.');
      const { password } = await json(req);
      const ok = typeof password === 'string' && password.length === store.PASSWORD.length &&
        crypto.timingSafeEqual(Buffer.from(password), Buffer.from(store.PASSWORD));
      if (!ok) {
        loginFails.set(ip, { n: (f && f.until > Date.now() ? f.n : 0) + 1, until: Date.now() + 60_000 });
        fail(401, 'Неверный пароль');
      }
      loginFails.delete(ip);
      const exp = String(Date.now() + 30 * 864e5);
      return send(res, 200, { leader: true }, { 'set-cookie': `vs_auth=${exp}.${sign(exp)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 86400}${SECURE}` });
    }

    case 'POST /logout':
      return send(res, 200, { leader: false }, { 'set-cookie': `vs_auth=; Path=/; Max-Age=0${SECURE}` });

    case 'GET /meetings':
      requireLeader(req);
      return send(res, 200, store.listMeetings().map(summary).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));

    case 'POST /meetings': {
      requireLeader(req);
      const body = await json(req);
      const parsed = Meeting.safeParse({ ...body, id: uid(), createdAt: undefined, updatedAt: undefined });
      if (!parsed.success) fail(400, `Данные встречи не прошли проверку: ${parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
      store.saveMeeting(parsed.data!);
      return send(res, 201, parsed.data);
    }

    case 'GET /meetings/:id': {
      requireLeader(req);
      return send(res, 200, store.getMeeting(p[1]) ?? fail(404, 'Встреча не найдена'));
    }

    case 'PUT /meetings/:id': {
      requireLeader(req);
      const prev = store.getMeeting(p[1]) ?? fail(404, 'Встреча не найдена');
      const body = await json(req);
      if (body.baseUpdatedAt && body.baseUpdatedAt !== prev!.updatedAt) fail(409, 'Встречу изменили в другой вкладке. Обновите страницу.');
      const parsed = Meeting.safeParse({ ...body, id: prev!.id, createdAt: prev!.createdAt, updatedAt: new Date().toISOString() });
      if (!parsed.success) fail(400, `Ошибка проверки: ${parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
      store.saveMeeting(parsed.data!);
      return send(res, 200, parsed.data);
    }

    case 'POST /meetings/:id/duplicate': {
      requireLeader(req);
      const src = store.getMeeting(p[1]) ?? fail(404, 'Встреча не найдена');
      const now = new Date().toISOString();
      const copy = { ...src!, id: uid(), title: `${src!.title} (копия)`, status: 'draft' as const, archived: false, createdAt: now, updatedAt: now };
      store.saveMeeting(copy);
      return send(res, 201, copy);
    }

    case 'DELETE /meetings/:id':
      requireLeader(req);
      store.deleteMeeting(p[1]);
      return send(res, 200, { ok: true });

    case 'POST /uploads': {
      requireLeader(req);
      const name = (url.searchParams.get('name') ?? 'file').replace(/[^\w.-]+/g, '_').slice(-60);
      if (!/\.(png|jpe?g|webp|gif|svg|mp4|webm|mov|mp3|m4a|ogg|wav)$/i.test(name)) fail(400, 'Поддерживаются изображения, видео и аудио');
      const file = `${token(6)}-${name}`;
      fs.writeFileSync(path.join(store.UPLOADS, file), await readBody(req, 200 << 20));
      return send(res, 201, { url: `/uploads/${file}` });
    }

    case 'GET /join-urls':
      requireLeader(req);
      return send(res, 200, lanUrls(req));

    case 'GET /qr': {
      const text = url.searchParams.get('text') ?? '';
      if (!text || text.length > 300) fail(400, 'Некорректный текст для QR');
      const svg = await QRCode.toString(text, { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#00000000' } });
      return send(res, 200, svg, { 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=3600' });
    }

    case 'GET /sessions':
      requireLeader(req);
      return send(res, 200, [...sessions.values()].map((s) => ({
        code: s.code, meetingId: s.meeting.id, title: s.meeting.title, status: s.status, createdAt: s.createdAt,
        participants: Object.keys(s.participants).length, online: online(s.code),
      })).sort((a, b) => b.createdAt - a.createdAt));

    case 'POST /sessions': {
      requireLeader(req);
      const { meetingId, fresh } = await json(req);
      const existing = [...sessions.values()].find((s) => s.meeting.id === meetingId && s.status !== 'ended');
      if (existing && !fresh) return send(res, 200, { code: existing.code });
      const meeting = store.getMeeting(String(meetingId)) ?? fail(404, 'Встреча не найдена');
      if (existing) { applyCommand(existing, { type: 'end' }, Date.now()); changed(existing); }
      const s = newSession(meeting!, newCode(), token(), Date.now());
      s.joinBase = lanUrls(req)[0];
      sessions.set(s.code, s);
      changed(s);
      return send(res, 201, { code: s.code });
    }

    case 'GET /live/:code': {
      requireLeader(req);
      const s = getSession(p[1]);
      return send(res, 200, { meeting: s.meeting, screenKey: s.screenKey, state: leaderView(s), urls: lanUrls(req) });
    }

    case 'DELETE /live/:code': {
      requireLeader(req);
      const s = getSession(p[1]);
      sessions.delete(s.code);
      store.deleteSessionFile(s.code);
      for (const c of clients.get(s.code) ?? []) c.res.end();
      clients.delete(s.code);
      return send(res, 200, { ok: true });
    }

    case 'GET /live/:code/stream':
      return stream(req, res, getSession(p[1]), url);

    case 'POST /live/:code/cmd': {
      requireLeader(req);
      const s = getSession(p[1]);
      const cmd = Command.safeParse(await json(req));
      if (!cmd.success) fail(400, 'Неизвестная команда');
      const err = applyCommand(s, cmd.data!, Date.now());
      if (err) fail(409, err);
      changed(s);
      return send(res, 200, { ok: true, rev: s.rev });
    }

    case 'GET /live/:code/info': {
      const s = sessions.get(p[1].toUpperCase());
      if (!s) fail(404, 'Встреча с таким кодом не найдена');
      return send(res, 200, { code: s!.code, title: s!.meeting.title, status: s!.status, phones: s!.phones, theme: s!.meeting.theme });
    }

    case 'POST /live/:code/join': {
      const s = getSession(p[1]);
      if (s.status === 'ended') fail(410, 'Встреча уже завершена');
      if (!s.phones) fail(403, 'Ведущий проводит встречу без телефонов');
      const body = await json(req);
      const nick = typeof body.nick === 'string' ? body.nick.replace(/\s+/g, ' ').trim().slice(0, 24) || undefined : undefined;
      const known = pidByToken(s, typeof body.token === 'string' ? body.token : null);
      if (known) {
        if (nick !== undefined) s.participants[known].nick = nick;
        changed(s);
        return send(res, 200, { token: s.participants[known].token });
      }
      if (Object.keys(s.participants).length >= 500) fail(429, 'Достигнут предел участников');
      const pid = token(6);
      s.participants[pid] = { token: token(), nick, joinedAt: Date.now() };
      changed(s);
      return send(res, 201, { token: s.participants[pid].token });
    }

    case 'GET /live/:code/history': {
      // Личная история телефона: только показанное, в раскрытом на тот момент виде, плюс свои ответы участника.
      const s = getSession(p[1]);
      const pid = pidByToken(s, url.searchParams.get('token')) ?? fail(403, 'Подключитесь к встрече заново');
      return send(res, 200, { rev: s.historyRev ?? 0, entries: historyFor(s, pid!) });
    }

    case 'POST /live/:code/answer': {
      const s = getSession(p[1]);
      const body = await json(req);
      const pid = pidByToken(s, body.token) ?? fail(403, 'Подключитесь к встрече заново');
      const err = submitAnswer(s, pid!, String(body.blockId), Number(body.round), body.answer, Date.now(), token(6));
      if (err) fail(409, err);
      changed(s);
      return send(res, 200, { ok: true });
    }

    case 'POST /live/:code/ask': {
      const s = getSession(p[1]);
      const body = await json(req);
      const pid = pidByToken(s, body.token) ?? fail(403, 'Подключитесь к встрече заново');
      if (s.status === 'ended') fail(410, 'Встреча уже завершена');
      const text = typeof body.text === 'string' ? body.text.replace(/\s+/g, ' ').trim().slice(0, 280) : '';
      if (!text) fail(400, 'Напишите вопрос');
      if (s.questions.filter((q) => q.pid === pid).length >= 10) fail(429, 'Можно отправить не больше 10 вопросов');
      s.questions.push({ id: token(6), pid: pid!, text, at: Date.now(), status: 'new' });
      s.rev++;
      changed(s);
      return send(res, 200, { ok: true });
    }
  }
  fail(404, 'Не найдено');
}

/* ---------- Статика ---------- */

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.json': 'application/json',
};

function serveFile(res: http.ServerResponse, file: string, cache: string) {
  const type = MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
  res.writeHead(200, { 'content-type': type, 'cache-control': cache, 'x-content-type-options': 'nosniff' });
  fs.createReadStream(file).pipe(res);
}

function staticFiles(req: http.IncomingMessage, res: http.ServerResponse, url: URL) {
  const rel = decodeURIComponent(url.pathname);
  if (rel.startsWith('/uploads/')) {
    const f = path.join(store.UPLOADS, path.basename(rel));
    return fs.existsSync(f) ? serveFile(res, f, 'public, max-age=86400') : send(res, 404, 'Не найдено');
  }
  if (!PROD && !fs.existsSync(DIST)) return send(res, 404, 'Клиент не собран. В режиме разработки откройте адрес Vite (порт 5173) или выполните npm run build.');
  const f = path.join(DIST, path.normalize(rel).replace(/^(\.\.[/\\])+/, ''));
  if (f.startsWith(DIST) && fs.existsSync(f) && fs.statSync(f).isFile())
    return serveFile(res, f, rel.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
  if (req.method === 'GET') return serveFile(res, path.join(DIST, 'index.html'), 'no-cache');
  send(res, 404, 'Не найдено');
}

/* ---------- Запуск ---------- */

const server = http.createServer(async (req, res) => {
  try {
    // Разбор адреса внутри try: кривой путь от сканера (`//%2e%2e%2f.env`) иначе роняет весь процесс.
    const url = new URL(req.url ?? '/', 'http://x');
    if (url.pathname.startsWith('/api/')) await api(req, res, url);
    else staticFiles(req, res, url);
  } catch (e) {
    if (e instanceof HttpError) return send(res, e.status, { error: e.message });
    if (e instanceof URIError || (e as { code?: string }).code === 'ERR_INVALID_URL') return send(res, 400, 'Неверный адрес');
    console.error(e);
    if (!res.headersSent) send(res, 500, { error: 'Внутренняя ошибка сервера' });
  }
});

server.listen(PORT, HOST, () => {
  const urls = Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => `http://${i!.address}:${PORT}`);
  console.log(`\n  Встреча запущена: http://localhost:${PORT}`);
  for (const u of urls) console.log(`  В локальной сети: ${u}`);
  if (store.PASSWORD_FROM_FILE) console.log(`  Пароль ведущего:  ${store.PASSWORD}  (из ${path.join(store.DATA, 'secret.json')}; задайте LEADER_PASSWORD, чтобы изменить)`);
  console.log('');
});

const shutdown = () => { store.flushAll(); process.exit(0); };
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
