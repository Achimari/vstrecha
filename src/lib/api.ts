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

export type Conn = 'connecting' | 'live' | 'lost';

/** Подписка на поток состояния. EventSource сам переподключается; после переподключения приходит полное состояние. */
export function useLive<T>(url: string | null): { data: T | null; conn: Conn; error: string | null } {
  const [data, setData] = useState<T | null>(null);
  const [conn, setConn] = useState<Conn>('connecting');
  const [error, setError] = useState<string | null>(null);
  const failures = useRef(0);
  useEffect(() => {
    if (!url) return;
    let es: EventSource | null = null;
    let timer: ReturnType<typeof setTimeout>;
    let closed = false;
    const open = () => {
      es = new EventSource(url);
      es.onopen = () => { failures.current = 0; setConn('live'); setError(null); };
      es.onmessage = (e) => { setData(JSON.parse(e.data)); setConn('live'); };
      es.onerror = () => {
        setConn('lost');
        if (es?.readyState === EventSource.CLOSED && !closed) {
          // Сервер отказал (403/404) или упал — проверим причину и попробуем снова.
          failures.current++;
          fetch(url.replace('/stream', '/info').replace(/\?.*/, '')).then(async (r) => {
            if (!r.ok) setError((await r.json().catch(() => ({}))).error ?? 'Встреча недоступна');
          }).catch(() => {});
          timer = setTimeout(open, Math.min(10_000, 1000 * failures.current));
        }
      };
    };
    open();
    return () => { closed = true; clearTimeout(timer); es?.close(); };
  }, [url]);
  return { data, conn, error };
}

/** Состояние в localStorage, переживающее ошибки доступа (приватный режим). */
export const storage = {
  get<T>(key: string, fallback: T): T {
    try { const v = localStorage.getItem(key); return v == null ? fallback : (JSON.parse(v) as T); } catch { return fallback; }
  },
  set(key: string, value: unknown) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* недоступно — не критично */ }
  },
  del(key: string) {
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
