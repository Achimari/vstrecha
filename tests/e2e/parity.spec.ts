// Телефон следует за содержимым и раскрытием презентации (аудит phone-presentation-parity).
// Проектор — настольный контекст, телефоны — независимые контексты 320/390/430 px. Запускается в Chromium и WebKit.
import { test, expect, devices, type Page, type Browser, type APIRequestContext } from '@playwright/test';

const MID = 'v-chem-pravda-brat';
const SHOTS = process.env.SHOTS;
const shot = async (p: Page, name: string) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${test.info().project.name}-${name}.png` }); };
const WIDTHS = [320, 390, 430];

async function login(page: Page) {
  await page.goto('/login');
  await page.fill('input[type=password]', 'e2e-pass');
  await page.click('button:has-text("Войти")');
  await page.waitForSelector('.mcard');
}
const created: string[] = [];
test.afterEach(async ({ request }) => {
  if (!created.length) return;
  await request.post('/api/login', { data: { password: 'e2e-pass' } });
  const sessions = await (await request.get('/api/sessions')).json();
  for (const s of sessions) if (created.includes(s.meetingId)) await request.delete(`/api/live/${s.code}`);
  for (const id of created.splice(0)) await request.delete(`/api/meetings/${id}`);
});
/** Одноразовая копия встречи (подготовленная встреча не меняется). */
async function copy(req: APIRequestContext, patch?: (m: any) => void): Promise<any> {
  const c = await (await req.post(`/api/meetings/${MID}/duplicate`)).json();
  created.push(c.id);
  if (!patch) return c;
  patch(c);
  const r = await req.put(`/api/meetings/${c.id}`, { data: c });
  expect(r.status(), await r.text()).toBe(200);
  return r.json();
}
const blockOf = (m: any, id: string) => m.sections.flatMap((s: any) => s.blocks).find((b: any) => b.id === id);
async function phone(browser: Browser, code: string, width = 390, height = 740) {
  const ctx = await browser.newContext({ ...devices['iPhone 13'], viewport: { width, height } });
  const p = await ctx.newPage();
  await p.goto(`/j/${code}`);
  await p.click('button:has-text("Подключиться")');
  await expect(p.locator('.ph-main')).toBeVisible();
  return p;
}
const phones = (browser: Browser, code: string) => Promise.all(WIDTHS.map((w) => phone(browser, code, w)));
async function screenOf(browser: Browser, code: string, key: string) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 810 } });
  const s = await ctx.newPage();
  await s.goto(`/screen/${code}?key=${key}`);
  return s;
}
async function start(page: Page, meetingId: string) {
  const r = await (await page.request.post('/api/sessions', { data: { meetingId, fresh: true } })).json();
  return { code: r.code as string, key: (await (await page.request.get(`/api/live/${r.code}`)).json()).screenKey as string };
}
const cmd = async (req: APIRequestContext, code: string, c: object) => expect((await req.post(`/api/live/${code}/cmd`, { data: c })).ok()).toBe(true);
const rev = async (req: APIRequestContext, code: string) => (await (await req.get(`/api/live/${code}`)).json()).state.rev as number;
const noHScroll = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
/** Публичные данные телефона: свежий снимок истории по его токену. */
const historyJson = (p: Page, code: string) => p.evaluate(async (c) => {
  const t = JSON.parse(localStorage.getItem(`vs:p:${c}`)!);
  return JSON.stringify(await (await fetch(`/api/live/${c}/history?token=${encodeURIComponent(t)}`)).json());
}, code);
const closeAll = async (...ps: Page[]) => { for (const p of ps) await p.context().close(); };

test('b8-final: вступление по шагам и финальный вопрос — на шаге 3; черновик размышления сохраняется', async ({ page, browser }) => {
  await login(page);
  const m = await copy(page.request);
  const b = blockOf(m, 'b8-final');
  const { code, key } = await start(page, m.id);
  const screen = await screenOf(browser, code, key);
  const ps = await phones(browser, code);
  await cmd(page.request, code, { type: 'start' });
  await cmd(page.request, code, { type: 'show', blockId: 'b8-final' });
  const slide = screen.locator('.layer.in');

  for (let step = 0; step <= 3; step++) {
    if (step) await cmd(page.request, code, { type: 'step', delta: 1 });
    const n = Math.min(step, 2);
    await expect(slide.locator('.concl-lines p')).toHaveCount(n);
    await expect(slide.locator('.concl-text')).toHaveCount(step === 3 ? 1 : 0);
    for (const p of ps) {
      const main = p.locator('.ph-main');
      await expect(main.locator('.ph-items li')).toHaveCount(n);
      for (let i = 0; i < n; i++) await expect(main.locator('.ph-items li').nth(i)).toHaveText(b.items[i]);
      if (step < 3) {
        await expect(main.locator('h1')).toHaveText(b.heading);
        await expect(main).not.toContainText(b.text);
        await expect(main.locator('textarea')).toHaveCount(0);
        expect(await historyJson(p, code)).not.toContain(b.text);
      } else {
        await expect(main.locator('.ph-reflect')).toHaveText(b.text);
        await expect(main.locator('textarea')).toBeVisible();
      }
      expect(await noHScroll(p)).toBe(true);
    }
    await shot(ps[0], `b8-final-step${step}`);
  }
  // Черновик — только на телефоне, переживает перезагрузку; вступление остаётся.
  const p = ps[0];
  await p.locator('textarea').fill('Мой ответ себе');
  await expect(p.locator('.ph-saved')).toHaveText('Сохранено на этом телефоне');
  await p.reload();
  await expect(p.locator('textarea')).toHaveValue('Мой ответ себе');
  await expect(p.locator('.ph-items li')).toHaveCount(2);
  // Обычное размышление — сразу с вопросом.
  await cmd(page.request, code, { type: 'show', blockId: 'b2-self' });
  await expect(p.locator('.ph-reflect')).toHaveText(blockOf(m, 'b2-self').activity.prompt);
  await closeAll(screen, ...ps);
});

test('только на презентации: шаг назад прячет мысль и на телефоне; история, поздний вход, перезагрузка', async ({ page, browser }) => {
  await login(page);
  const m = await copy(page.request, (x) => { blockOf(x, 'b4-idea').visibility = 'screen'; });
  const text = blockOf(m, 'b4-idea').text;
  const { code, key } = await start(page, m.id);
  const screen = await screenOf(browser, code, key);
  const ps = await phones(browser, code);
  await cmd(page.request, code, { type: 'start' });
  await cmd(page.request, code, { type: 'show', blockId: 'b4-idea' });
  for (let i = 0; i < 4; i++) await cmd(page.request, code, { type: 'step', delta: 1 });
  await expect(screen.locator('.layer.in .idea-text')).toHaveText(text);
  for (const p of ps) await expect(p.locator('.ph-main .ph-idea')).toHaveText(text);
  await cmd(page.request, code, { type: 'step', delta: -1 });
  await expect(screen.locator('.layer.in .idea-text')).toHaveCount(0);
  for (const p of ps) {
    const main = p.locator('.ph-main');
    await expect(main).toContainText('Сейчас на экране');
    await expect(main.locator('.ph-items li')).toHaveCount(3);
    await expect(main).not.toContainText(text);
  }
  await shot(ps[0], 'screen-only-step-back');
  // Поздний вход и перезагрузка — тот же текущий вид.
  const late = await phone(browser, code, 320);
  await expect(late.locator('.ph-main .ph-items li')).toHaveCount(3);
  await expect(late.locator('.ph-main')).not.toContainText(text);
  await ps[1].reload();
  await expect(ps[1].locator('.ph-main .ph-items li')).toHaveCount(3);
  await expect(ps[1].locator('.ph-main')).not.toContainText(text);

  // История помнит раскрытое; листание не двигает экран.
  await cmd(page.request, code, { type: 'show', blockId: 'b4-self' });
  const p = ps[0];
  await expect(p.locator('.ph-reflect')).toBeVisible();
  const before = await rev(page.request, code);
  await p.getByRole('button', { name: '← Назад' }).click();
  await expect(p.locator('.ph-main')).toContainText('Было на экране');
  await expect(p.locator('.ph-main .ph-idea')).toHaveText(text);
  expect(await rev(page.request, code)).toBe(before);
  await expect(screen.locator('.layer.in .refl-text')).toBeVisible();
  await p.getByRole('button', { name: 'К текущему' }).click();
  await expect(p.locator('.ph-reflect')).toBeVisible();
  await closeAll(screen, late, ...ps);
});

test('заголовок раздела: главный заголовок, раздел встречи и ссылка; карта главы — отрывки, без дублей', async ({ page, browser }) => {
  await login(page);
  const m = await copy(page.request, (x) => {
    x.sections[2].blocks.unshift({ id: 'x-head', type: 'heading', visibility: 'both', heading: 'Новый раздел встречи', ref: 'Флп 3:7' });
  });
  const { code, key } = await start(page, m.id);
  const screen = await screenOf(browser, code, key);
  const ps = await phones(browser, code);
  await cmd(page.request, code, { type: 'start' });
  await cmd(page.request, code, { type: 'show', blockId: 'x-head' });
  await expect(screen.locator('.layer.in h1.section-title')).toHaveText('Новый раздел встречи');
  await expect(screen.locator('.layer.in .label')).toHaveText(`03 / ${String(m.sections.length).padStart(2, '0')}`);
  for (const p of ps) {
    const main = p.locator('.ph-main');
    await expect(main.locator('h1')).toHaveText('Новый раздел встречи');
    await expect(main.locator('.ph-kicker')).toHaveText(`Раздел 3 из ${m.sections.length}`);
    await expect(main.locator('.ph-ref')).toHaveText('Флп 3:7');
    await expect(main).not.toContainText('Обсуждаем вслух');
  }
  await shot(ps[0], 'plain-heading');
  // Карта главы (только экран): счёт отрывков, один заголовок, одна фотография, без «Раздел».
  await cmd(page.request, code, { type: 'show', blockId: 'b3-head' });
  for (const p of ps) {
    const main = p.locator('.ph-main');
    await expect(main.locator('.ph-kicker')).toHaveText('Отрывок 2 из 5');
    await expect(main.locator('h1')).toHaveCount(1);
    await expect(main.locator('h1')).toHaveText(blockOf(m, 'b3-head').heading);
    await expect(main.locator('img')).toHaveCount(1);
    await expect(main).not.toContainText('Раздел');
    await expect(main).not.toContainText('Обсуждаем вслух');
  }
  // История: тот же заголовок раздела.
  await ps[0].getByRole('button', { name: '← Назад' }).click();
  await expect(ps[0].locator('.ph-main h1')).toHaveText('Новый раздел встречи');
  await expect(ps[0].locator('.ph-main .ph-kicker')).toHaveText(`Раздел 3 из ${m.sections.length}`);
  await closeAll(screen, ...ps);
});

test('вопросы подборки: номер вперёд и назад; новый вопрос начинается сверху', async ({ page, browser }) => {
  await login(page);
  const long = 'Подробное пояснение к вопросу для узкого экрана. '.repeat(30);
  const m = await copy(page.request, (x) => {
    blockOf(x, 'b2-tq').visibility = 'both';
    x.sections[1].blocks.push({ id: 'x-q', type: 'discussion-questions', visibility: 'both', heading: 'Обсудим', items: [`Первый вопрос. ${long}`, `Второй вопрос. ${long}`] });
  });
  const items = blockOf(m, 'b2-tq').items;
  const { code, key } = await start(page, m.id);
  const screen = await screenOf(browser, code, key);
  const ps = await phones(browser, code);
  await cmd(page.request, code, { type: 'start' });
  await cmd(page.request, code, { type: 'show', blockId: 'b2-tq' });
  for (const index of [0, 1, 2, 1]) {
    if (index) await cmd(page.request, code, { type: 'item', index });
    await expect(screen.locator('.layer.in .q-text')).toHaveText(items[index]);
    await expect(screen.locator('.layer.in .label em')).toHaveText(` · ${index + 1} / ${items.length}`);
    for (const p of ps) {
      await expect(p.locator('.ph-main .ph-question')).toHaveText(items[index]);
      await expect(p.locator('.ph-main .ph-kicker')).toHaveText(`${blockOf(m, 'b2-tq').heading} · Вопрос ${index + 1} из ${items.length}`);
    }
  }
  // Длинный вопрос, телефон прокручен вниз: следующий вопрос — с начала.
  const p = ps[0];
  await cmd(page.request, code, { type: 'show', blockId: 'x-q' });
  await expect(p.locator('.ph-question')).toContainText('Первый вопрос');
  await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  expect(await p.evaluate(() => window.scrollY)).toBeGreaterThan(300);
  await cmd(page.request, code, { type: 'item', index: 1 });
  await expect(p.locator('.ph-question')).toContainText('Второй вопрос');
  await expect.poll(() => p.evaluate(() => window.scrollY)).toBeLessThan(40);
  // Обычное обновление (новый участник в счётчике) не сбрасывает прокрутку.
  await p.evaluate(() => window.scrollTo(0, 300));
  const extra = await phone(browser, code, 390);
  await p.waitForTimeout(400);
  expect(Math.abs((await p.evaluate(() => window.scrollY)) - 300)).toBeLessThan(4);
  await closeAll(screen, extra, ...ps);
});

test('сравнение: превью правой стороны как на экране, вперёд и назад; история — раскрытое', async ({ page, browser }) => {
  await login(page);
  const m = await copy(page.request, (x) => {
    x.sections[1].blocks.push({ id: 'x-cmp', type: 'text', visibility: 'both', heading: 'Сравним',
      compare: { left: { title: 'Моя правда', text: 'Что я считаю приобретением' }, right: { title: 'Правда Христа', text: 'Что Павел счёл тщетой' } } });
  });
  const { code, key } = await start(page, m.id);
  const screen = await screenOf(browser, code, key);
  const ps = await phones(browser, code);
  await cmd(page.request, code, { type: 'start' });
  await cmd(page.request, code, { type: 'show', blockId: 'x-cmp' });
  const check = async (rightOn: boolean) => {
    await expect(screen.locator('.layer.in .cmp-side.r')).toHaveClass(rightOn ? /\bon\b/ : /^(?!.*\bon\b).*/);
    await expect(screen.locator('.layer.in .cmp-side.l')).toHaveClass(/\bon\b/);
    for (const p of ps) {
      const right = p.locator('.ph-compare [data-side=right]');
      await expect(right).toHaveClass(rightOn ? 'on' : 'next');
      await expect(right).toContainText('Правда Христа');
      await expect(p.locator('.ph-compare [data-side=left]')).toHaveClass('on');
      await expect(p.locator('.ph-main .ph-next')).toHaveCount(rightOn ? 0 : 1);
    }
  };
  await check(false);
  await shot(ps[0], 'compare-step0');
  await cmd(page.request, code, { type: 'step', delta: 1 });
  await check(false);
  await cmd(page.request, code, { type: 'step', delta: 1 });
  await check(true);
  await cmd(page.request, code, { type: 'step', delta: -1 });
  await check(false);
  await cmd(page.request, code, { type: 'step', delta: 1 });
  await cmd(page.request, code, { type: 'step', delta: -1 });
  // Уходим и смотрим запись истории: раскрыто до шага 2.
  await cmd(page.request, code, { type: 'show', blockId: 'b2-self' });
  await ps[0].getByRole('button', { name: '← Назад' }).click();
  await expect(ps[0].locator('.ph-compare [data-side=right]')).toHaveClass('on');
  await closeAll(screen, ...ps);
});

test('Писание: отметка страницы и стиха на экране, назад; весь текст и прокрутка читающего сохраняются', async ({ page, browser }) => {
  await login(page);
  const m = await copy(page.request);
  const verses = blockOf(m, 'b1-read').verses;
  const { code, key } = await start(page, m.id);
  const screen = await screenOf(browser, code, key);
  const ps = await phones(browser, code);
  await cmd(page.request, code, { type: 'start' });
  await cmd(page.request, code, { type: 'show', blockId: 'b1-read' });
  const onScreen = async () => screen.locator('.layer.in .scr-verse sup').allTextContents();
  await expect(screen.locator('.layer.in .scr-verse')).not.toHaveCount(0);
  const page0 = await onScreen();
  for (const p of ps) {
    await expect(p.locator('.ph-scripture > p:has(sup)')).toHaveCount(verses.length);
    await expect(p.locator('.ph-scripture p.on sup')).toHaveText(page0);
    await expect(p.locator('.ph-onscreen')).toContainText(`На экране: ст. ${page0[0]}–${page0.at(-1)} · страница 1 из`);
  }
  // Читающий прокрутил — смена страницы его не сдвигает.
  const p = ps[1];
  await p.evaluate(() => window.scrollTo(0, 1500));
  const y = await p.evaluate(() => window.scrollY);
  await cmd(page.request, code, { type: 'step', delta: 1 });
  await expect(screen.locator('.layer.in .scr-pages')).toContainText('2 /');
  const page1 = await onScreen();
  for (const q of ps) await expect(q.locator('.ph-scripture p.on sup')).toHaveText(page1);
  expect(Math.abs((await p.evaluate(() => window.scrollY)) - y)).toBeLessThan(4);
  // «Показать» ведёт к стихам на экране.
  await p.locator('.ph-onscreen button').evaluate((e: HTMLElement) => e.click());
  await expect(p.locator('.ph-scripture p.on').first()).toBeInViewport();
  // Назад и выделенный стих.
  await cmd(page.request, code, { type: 'step', delta: -1 });
  for (const q of ps) await expect(q.locator('.ph-scripture p.on sup')).toHaveText(page0);
  await cmd(page.request, code, { type: 'item', index: 7 });
  await expect(screen.locator('.layer.in .scr-focus')).toHaveText(verses[7].text);
  for (const q of ps) {
    await expect(q.locator('.ph-scripture p.on sup')).toHaveText([verses[7].n]);
    await expect(q.locator('.ph-onscreen')).toContainText(`На экране: ст. ${verses[7].n}`);
  }
  await shot(ps[0], 'scripture-focus');
  await closeAll(screen, ...ps);
});
