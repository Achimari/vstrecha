import { useEffect, useRef, useState } from 'react';

export const W = 1920;
export const H = 1080;

/** Масштаб холста 1920×1080 под размер контейнера (вписать с полями). */
export function useFit<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [scale, setScale] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setScale(Math.min(e.contentRect.width / W, e.contentRect.height / H)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, scale };
}

/** Размер шрифта по длине текста: длинный текст — мельче, без переполнения слайда. */
export function fitText(text: string | undefined, steps: [number, number][], min: number) {
  const n = text?.length ?? 0;
  for (const [len, size] of steps) if (n <= len) return size;
  return min;
}

/** «Филиппийцам 3:1–6» → { from: 1, to: 6 } */
export function parseRange(ref: string) {
  const m = ref.match(/(\d+):(\d+)(?:\s*[–-]\s*(\d+))?/);
  return m ? { chapter: +m[1], from: +m[2], to: +(m[3] ?? m[2]) } : null;
}
