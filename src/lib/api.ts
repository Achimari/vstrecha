// Обёртка над fetch и подпиской на живое состояние (SSE).
import { useEffect, useRef, useState } from 'react';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; raw?: BodyInit } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method: opts.method ?? (opts.body !== undefined || opts.raw ? 'POST' : 'GET'),
      headers: opts.raw ? undefined : { 'content-type': 'application/json' },
      body: opts.raw ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError(0, 'Нет связи с сервером. Проверьте подключение к сети.');
  }
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text();
  if (!res.ok) throw new ApiError(res.status, (data as any)?.error ?? 'Ошибка запроса');
  return data as T;
}

/** connecting — ещё ни разу не подключились; live — поток идёт; lost — связь была или не установилась, идёт повтор. */
export type Conn = 'connecting' | 'live' | 'lost';
/** Окончательный отказ (повтор не поможет): встреча удалена, вход истёк и т. п. */
export type Terminal = { status: number; message: string };

/** Проверка по умолчанию: встреча по-прежнему существует (404/410 — удалена или завершена навсегда). */
const infoProbe = (url: string) => async (): Promise<Terminal | null> => {
  const r = await fetch(url.replace('/stream', '/info').replace(/\?.*/, ''));
  if (r.status === 404 || r.status === 410) return { status: r.status, message: (await r.json().catch(() => ({}))).error ?? 'Встреча недоступна' };
  return null;
};

/**
 * Подписка на поток состояния. EventSource сам переподключается; после переподключения приходит полное состояние.
 * Когда поток оборвался, probe выясняет причину: временный сбой — пробуем снова с паузой; окончательный отказ
 * (встреча удалена, вход ведущего истёк) — error, повторы прекращаются, уже полученные данные остаются (data),
 * но conn больше не 'live'. retry — попробовать сейчас (в т. ч. после окончательного отказа).
 */
export function useLive<T>(url: string | null, probe?: () => Promise<Terminal | null>): { data: T | null; conn: Conn; error: string | null; status: number | null; retry: () => void } {
  const [data, setData] = useState<T | null>(null);
  const [conn, setConn] = useState<Conn>('connecting');
  const [terminal, setTerminal] = useState<Terminal | null>(null);
  const [nonce, setNonce] = useState(0);
  const failures = useRef(0);
  const probeRef = useRef(probe); probeRef.current = probe;
  useEffect(() => {
    if (!url) return;
    let es: EventSource | null = null;
    let timer: ReturnType<typeof setTimeout>;
    let closed = false;
    const open = () => {
      es = new EventSource(url);
      es.onopen = () => { failures.current = 0; setConn('live'); setTerminal(null); };
      es.onmessage = (e) => { setData(JSON.parse(e.data)); setConn('live'); };
      es.onerror = () => {
        setConn('lost');
        if (es?.readyState !== EventSource.CLOSED || closed) return;
        // Сервер отказал или упал: выясняем, временно ли это. Окончательный отказ — без новых попыток.
        failures.current++;
        const again = () => { if (!closed) timer = setTimeout(open, Math.min(10_000, 1000 * failures.current)); };
        (probeRef.current ?? infoProbe(url))().then((t) => { if (closed) return; if (t) setTerminal(t); else again(); }, again);
      };
    };
    // Телефон потерял сеть: открытый поток может молчать без ошибки — честно показываем «нет связи».
    const offline = () => { es?.close(); clearTimeout(timer); setConn('lost'); };
    const online = () => { es?.close(); clearTimeout(timer); failures.current = 0; open(); };
    window.addEventListener('offline', offline);
    window.addEventListener('online', online);
    open();
    return () => { closed = true; clearTimeout(timer); es?.close(); window.removeEventListener('offline', offline); window.removeEventListener('online', online); };
  }, [url, nonce]);
  const retry = () => { failures.current = 0; setTerminal(null); setConn((c) => (c === 'live' ? c : 'connecting')); setNonce((n) => n + 1); };
  return { data, conn, error: terminal?.message ?? null, status: terminal?.status ?? null, retry };
}

/**
 * Состояние в localStorage, переживающее ошибки доступа (приватный режим, переполнение).
 * set возвращает, удалось ли записать на устройство; значение в любом случае остаётся в памяти вкладки,
 * поэтому черновик не пропадает при смене экрана, но и не называется «сохранённым на телефоне».
 */
const memory = new Map<string, unknown>();
export const storage = {
  get<T>(key: string, fallback: T): T {
    try { const v = localStorage.getItem(key); if (v != null) return JSON.parse(v) as T; } catch { /* недоступно */ }
    return memory.has(key) ? (memory.get(key) as T) : fallback;
  },
  set(key: string, value: unknown): boolean {
    memory.set(key, value);
    try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
  },
  del(key: string) {
    memory.delete(key);
    try { localStorage.removeItem(key); } catch { /* недоступно — не критично */ }
  },
};

export const download = (name: string, text: string, type = 'text/plain') => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
