// Телефон и узкие экраны: читалка Библии, прокрутка заданий, сохранение правок, ширины, клавиатура, сбои, медиа, приватность.
import { test, expect, devices, type Page, type Browser } from '@playwright/test';
import type { Meeting } from '../../shared/schema.ts';

const MID = 'v-chem-pravda-brat';
const SHOTS = process.env.SHOTS;
const shot = async (p: Page, name: string) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png` }); };

async function login(page: Page) {
  await page.goto('/login');
  await page.fill('input[type=password]', 'e2e-pass');
  await page.click('button:has-text("Войти")');
  await page.waitForSelector('.mcard');
}
async function phone(browser: Browser, code: string, nick: string, opts: Parameters<Browser['newContext']>[0] = {}) {
  const ctx = await browser.newContext({ ...devices['iPhone 13'], ...opts });
  const p = await ctx.newPage();
  await p.goto(`/j/${code}`);
  await p.fill('input[placeholder="Можно оставить пустым"]', nick);
  await p.click('button:has-text("Подключиться")');
  await expect(p.locator('.ph-main')).toBeVisible();
  return p;
}
const session = async (leader: Page) => (await (await leader.request.post('/api/sessions', { data: { meetingId: MID, fresh: true } })).json()).code as string;
const cmd = async (leader: Page, code: string, c: object) => expect((await leader.request.post(`/api/live/${code}/cmd`, { data: c })).ok()).toBe(true);
const rev = async (leader: Page, code: string) => (await (await leader.request.get(`/api/live/${code}`)).json()).state.rev as number;
const noHScroll = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const reader = (p: Page) => p.locator('dialog.reader');
// Нажатие пальцем не прокручивает страницу; click() Playwright сначала прокручивает липкую шапку «в вид» — там, где меряем прокрутку, нажимаем из страницы.
const tapBible = (p: Page) => p.locator('.ph-bible').evaluate((e: HTMLElement) => e.click());

test('вопросы для дискуссии и по Писанию: «Презентация и участники» показывает текущий вопрос на телефоне', async ({ page: leader, browser, context }) => {
  await login(leader);
  const m: Meeting = await (await leader.request.post(`/api/meetings/${MID}/duplicate`)).json();
  let code: string | undefined;
  let p: Page | undefined;
  try {
    const questions = m.sections.flatMap((s) => s.blocks).filter((b) => ['b1-warmup', 'b2-tq'].includes(b.id));
    expect(questions).toHaveLength(2);
    for (const b of questions) b.visibility = 'both';
    expect((await leader.request.put(`/api/meetings/${m.id}`, { data: m })).ok()).toBe(true);
    code = (await (await leader.request.post('/api/sessions', { data: { meetingId: m.id, fresh: true } })).json()).code;
    const screen = await context.newPage();
    await screen.goto(`/screen/${code}`);
    p = await phone(browser, code!, 'Читатель', { viewport: { width: 320, height: 740 } });
    const main = p.locator('.ph-main');
    await cmd(leader, code!, { type: 'start' });

    for (const b of questions) {
      await cmd(leader, code!, { type: 'show', blockId: b.id });
      await expect(screen.locator('.layer.in .q-text')).toHaveText(b.items![0]);
      await expect(main.locator('.ph-question')).toHaveText(b.items![0]);
      await expect(main).not.toContainText(b.items![1]);
      expect(await noHScroll(p)).toBe(true);

      await cmd(leader, code!, { type: 'navigate', delta: 1 });
      await expect(screen.locator('.layer.in .q-text')).toHaveText(b.items![1]);
      await expect(main.locator('.ph-question')).toHaveText(b.items![1]);
      await expect(main).not.toContainText(b.items![2]);

      // История на телефоне не переключает проектор; возврат к эфиру показывает текущий вопрос.
      const before = await rev(leader, code!);
      await p.getByRole('button', { name: '← Назад' }).click();
      await expect(main.locator('.ph-question')).toHaveText(b.items![0]);
      await expect(main).toContainText('Было на экране');
      expect(await rev(leader, code!)).toBe(before);
      await expect(screen.locator('.layer.in .q-text')).toHaveText(b.items![1]);
      await p.getByRole('button', { name: 'К текущему' }).click();
      await expect(main.locator('.ph-question')).toHaveText(b.items![1]);

      await cmd(leader, code!, { type: 'navigate', delta: -1 });
      await expect(main.locator('.ph-question')).toHaveText(b.items![0]);
      await p.reload();
      await expect(main.locator('.ph-question')).toHaveText(b.items![0]);
      await shot(p, `phone-questions-${b.type}`);
    }
  } finally {
    await p?.context().close();
    if (code) await leader.request.delete(`/api/live/${code}`);
    await leader.request.delete(`/api/meetings/${m.id}`);
  }
});

test('читалка: доступна в ожидании, в эфире, в задании, на паузе и после конца; Назад закрывает; черновик и прокрутка целы', async ({ page: leader, browser }) => {
  await login(leader);
  const code = await session(leader);
  const a = await phone(browser, code, 'Читатель');
  const b = await phone(browser, code, 'Сосед');

  // Ожидание: текст есть, происхождение честное, фокус возвращается на кнопку.
  await a.click('.ph-bible');
  await expect(reader(a)).toBeVisible();
  await expect(reader(a).locator('.reader-text p')).toHaveCount(21);
  await expect(reader(a).locator('.reader-src')).toContainText('Синодальный перевод');
  await expect(reader(a).locator('.reader-close')).toBeFocused();
  await shot(a, 'reader-waiting');
  await a.keyboard.press('Escape');
  await expect(reader(a)).toBeHidden();
  await expect(a.locator('.ph-bible')).toBeFocused();

  // Эфир: прокрутка страницы и читалки сохраняются; «Назад» браузера закрывает читалку, а не встречу.
  await cmd(leader, code, { type: 'start' });
  await cmd(leader, code, { type: 'show', blockId: 'b1-read' });
  await expect.poll(() => a.evaluate(() => document.documentElement.scrollHeight)).toBeGreaterThan(1500);
  await a.evaluate(() => window.scrollTo(0, 400));
  const y = await a.evaluate(() => window.scrollY);
  const r0 = await rev(leader, code);
  const url = a.url();
  await tapBible(a);
  await reader(a).locator('.reader-body').evaluate((el) => { el.scrollTop = 300; });
  await a.goBack();
  await expect(reader(a)).toBeHidden();
  expect(a.url()).toBe(url);
  expect(Math.abs((await a.evaluate(() => window.scrollY)) - y)).toBeLessThan(4);
  await tapBible(a);
  expect(await reader(a).locator('.reader-body').evaluate((el) => el.scrollTop)).toBeGreaterThan(250);
  await a.click('.reader-close');
  expect(Math.abs((await a.evaluate(() => window.scrollY)) - y)).toBeLessThan(4);
  expect(await rev(leader, code)).toBe(r0); // чтение ничего не меняет на сервере, экране и у соседа
  await expect(b.locator('dialog.reader')).toBeHidden();

  // Размышление: черновик переживает открытие читалки.
  await cmd(leader, code, { type: 'show', blockId: 'b2-self' });
  const area = a.locator('textarea').first();
  await area.fill('Мой черновик');
  await a.click('.ph-bible');
  await a.click('.reader-close');
  await expect(area).toHaveValue('Мой черновик');

  // Задание открылось во время чтения: подсказка и «К заданию».
  await a.click('.ph-bible');
  await cmd(leader, code, { type: 'show', blockId: 'b3-sort' });
  // Честно: ответить можно, пока приём открыт, — не «подождёт».
  await expect(reader(a).locator('.reader-notice')).toContainText('Ответить можно, пока ведущий не закроет приём');
  await shot(a, 'reader-task-notice');
  await reader(a).getByRole('button', { name: 'К заданию' }).click();
  await expect(reader(a)).toBeHidden();
  await expect(a.locator('#task-q')).toBeInViewport();

  // Пауза и завершение.
  await cmd(leader, code, { type: 'pause' });
  await a.click('.ph-bible');
  await expect(reader(a).locator('.reader-text p')).toHaveCount(21);
  await a.click('.reader-close');
  await cmd(leader, code, { type: 'end' });
  await a.getByRole('button', { name: 'Открыть библейский текст' }).click();
  await expect(reader(a).locator('.reader-text p')).toHaveCount(21);

  // Сервер: без токена участника — 403; с токеном — только отрывок.
  expect((await a.request.get(`/api/live/${code}/passage`)).status()).toBe(403);
  const token = await a.evaluate((c) => JSON.parse(localStorage.getItem(`vs:p:${c}`)!), code);
  const body = await (await a.request.get(`/api/live/${code}/passage?token=${token}`)).json();
  expect(Object.keys(body)).toEqual(['passage']);
  expect(Object.keys(body.passage).sort()).toEqual(['provenance', 'ref', 'verses']);
  await a.context().close(); await b.context().close();
});

test('прокрутка: новое задание начинается с заголовка, чужие ответы не сбивают позицию', async ({ page: leader, browser }) => {
  await login(leader);
  const code = await session(leader);
  const a = await phone(browser, code, 'А');
  const b = await phone(browser, code, 'Б');
  await cmd(leader, code, { type: 'start' });
  await cmd(leader, code, { type: 'show', blockId: 'b1-read' });
  await expect.poll(() => a.evaluate(() => document.documentElement.scrollHeight)).toBeGreaterThan(2400);
  await a.evaluate(() => window.scrollTo(0, 1500));
  expect(await a.evaluate(() => window.scrollY)).toBeGreaterThan(500);
  await cmd(leader, code, { type: 'show', blockId: 'b3-sort' });
  await expect(a.locator('#task-q')).toBeInViewport();
  expect(await a.evaluate(() => window.scrollY)).toBeLessThan(40);

  await a.evaluate(() => window.scrollTo(0, 300));
  const cards = b.locator('.ph-card');
  for (let i = 0; i < 8; i++) await cards.nth(i).locator('button').nth(0).click();
  await b.click('button:has-text("Отправить ответ")');
  await expect(b.locator('.ph-done')).toBeVisible();
  await a.waitForTimeout(400);
  expect(Math.abs((await a.evaluate(() => window.scrollY)) - 300)).toBeLessThan(4);

  // Кнопка «Отправить» не перекрыта нижней панелью истории.
  const send = await a.locator('.ph-send').boundingBox();
  const dock = await a.locator('.ph-dock').boundingBox();
  if (send && dock) expect(send.y + send.height).toBeLessThanOrEqual(dock.y + 1);
  await a.context().close(); await b.context().close();
});

test('ведущий не получает идентификаторы, токены и псевдонимы участников', async ({ page: leader, browser }) => {
  await login(leader);
  const code = await session(leader);
  const a = await phone(browser, code, 'ТайныйНик');
  await cmd(leader, code, { type: 'start' });
  await cmd(leader, code, { type: 'show', blockId: 'b1-illusion' });
  await a.click('.ph-option:has-text("Они одинаковые")');
  await a.click('button:has-text("Отправить ответ")');
  await expect(a.locator('.ph-done, .ph-mine').first()).toBeVisible();
  const token = await a.evaluate((c) => JSON.parse(localStorage.getItem(`vs:p:${c}`)!), code);
  const raw = await (await leader.request.get(`/api/live/${code}`)).text();
  expect(typeof token).toBe('string');
  expect(raw.includes('ТайныйНик'), 'псевдоним у ведущего').toBe(false);
  expect(raw.includes(token), 'токен у ведущего').toBe(false);
  const st = JSON.parse(raw).state;
  expect(st.participants).toBeUndefined();
  expect(st.nicks).toBeUndefined();
  expect(st.runs['b1-illusion'].rounds[0].responses[0].pid).toBe('r0');
  await a.context().close();
});

test('редактор: правки не теряются при мгновенном уходе и «Начать»; сбой и конфликт сохранения восстановимы', async ({ page }) => {
  await login(page);
  const body = async () => (await (await page.request.get(`/api/meetings/${MID}`)).json()).sections[0].blocks.find((x: any) => x.id === 'b1-warmup').body;
  const edit = async (text: string) => {
    await page.goto(`/edit/${MID}`);
    await page.locator('.ed-blk-toggle', { hasText: 'Вопросы для разогрева' }).click();
    await page.locator('.ed-blk.sel textarea').first().fill(text);
  };

  await edit('Уход сразу после правки');
  await page.click('.brand'); // без ожидания автосохранения
  await page.waitForURL((u) => u.pathname === '/');
  expect(await body()).toBe('Уход сразу после правки');

  await edit('Старт сразу после правки');
  await page.getByRole('button', { name: 'Начать', exact: true }).click();
  // Если встреча уже идёт (её снимок старше редактора), редактор спрашивает: продолжить её или начать новую с этой версией.
  const fresh = page.getByRole('button', { name: 'Начать новую с этой версией' });
  await expect(fresh.or(page.locator('.ws'))).toBeVisible();
  if (await fresh.isVisible()) await fresh.click();
  await page.waitForURL(/\/lead\//);
  expect(await body()).toBe('Старт сразу после правки');

  // Сеть упала: предупреждение, правка остаётся, «Повторить сохранение» доводит до конца.
  await page.route(`**/api/meetings/${MID}`, (r) => r.request().method() === 'PUT' ? r.abort() : r.fallback());
  await edit('Правка при сбое');
  await expect(page.locator('.ed-alert')).toContainText('Изменения не сохранены');
  await page.unroute(`**/api/meetings/${MID}`);
  await page.click('.ed-alert button:has-text("Повторить сохранение")');
  await expect(page.locator('.ed-save')).toHaveText('Сохранено');
  expect(await body()).toBe('Правка при сбое');

  // Конфликт версий (409): выбор за человеком.
  await page.route(`**/api/meetings/${MID}`, (r) => r.request().method() === 'PUT'
    ? r.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'Встречу изменили в другой вкладке' }) }) : r.fallback());
  await edit('Правка при конфликте');
  await expect(page.locator('.ed-alert')).toContainText('Встречу изменили');
  await expect(page.locator('.ed-alert button:has-text("Сохранить мою версию поверх")')).toBeVisible();
  await expect(page.locator('.ed-alert button:has-text("Скачать мою версию")')).toBeVisible();
  await shot(page, 'editor-conflict');
  await page.unroute(`**/api/meetings/${MID}`);
  await page.click('.ed-alert button:has-text("Сохранить мою версию поверх")');
  await expect(page.locator('.ed-save')).toHaveText('Сохранено');
  expect(await body()).toBe('Правка при конфликте');
});

test('ширины 320–1440: ни одна рабочая страница не прокручивается вбок, верхняя панель в пределах экрана', async ({ page }) => {
  await login(page);
  const code = await session(page);
  const pages = ['/', `/m/${MID}`, `/edit/${MID}`, `/lead/${code}`, `/preview/${MID}`];
  for (const width of [320, 360, 390, 430, 768, 1024, 1366, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    for (const path of pages) {
      await page.goto(path);
      await page.locator('#main').waitFor();
      expect(await noHScroll(page), `${path} @ ${width}`).toBe(true);
      const out = await page.evaluate(() => [...document.querySelectorAll('button, a[href], input, select, textarea')]
        .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && !e.closest('dialog:not([open]), .sr-only, .skip-link') && (r.right > innerWidth + 1 || r.left < -1); }).map((e) => `${e.className}: ${e.textContent}`));
      expect(out, `${path} @ ${width}`).toEqual([]);
    }
  }
  // Телефон: фильтры библиотеки свёрнуты под кнопкой «Фильтры».
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('/');
  await expect(page.locator('#lib-filters')).toBeHidden();
  await page.click('.lib-filters-toggle');
  await expect(page.locator('#lib-filters')).toBeVisible();
  await expect(page.locator('.lib-filters-toggle')).toHaveAttribute('aria-expanded', 'true');
  // Сенсорный экран: цели не меньше 44px.
  const ctx = await page.context().browser()!.newContext({ ...devices['iPhone 13'], storageState: await page.context().storageState() });
  const p = await ctx.newPage();
  await p.goto('/');
  await p.locator('.mcard').first().waitFor();
  const small = await p.evaluate(() => [...document.querySelectorAll('.mcard-actions .btn, .topbar .btn')]
    .filter((e) => e.getBoundingClientRect().height > 0 && e.getBoundingClientRect().height < 44).length);
  expect(small).toBe(0);
  await ctx.close();
});

test('клавиатура: меню, переключатели вариантов, перемещение блока без перетаскивания', async ({ page: leader, browser }) => {
  await login(leader);
  // Меню карточки: стрелки, Escape возвращает фокус.
  const trigger = leader.locator('.mcard').first().getByRole('button', { name: 'Ещё действия' });
  await trigger.focus();
  await leader.keyboard.press('Enter');
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  const items = leader.locator('.menu [role=menuitem]');
  await expect(items.first()).toBeFocused();
  await leader.keyboard.press('ArrowDown');
  await expect(items.nth(1)).toBeFocused();
  await leader.keyboard.press('Escape');
  await expect(leader.locator('.menu')).toHaveCount(0);
  await expect(trigger).toBeFocused();

  // Варианты голосования — настоящие радиокнопки.
  const code = await session(leader);
  const a = await phone(browser, code, 'К');
  await cmd(leader, code, { type: 'start' });
  await cmd(leader, code, { type: 'show', blockId: 'b1-illusion' });
  const radios = a.getByRole('radio');
  await expect(radios).toHaveCount(3);
  await radios.first().focus();
  await a.keyboard.press('Space');
  await expect(radios.first()).toBeChecked();
  await a.keyboard.press('ArrowDown');
  await expect(radios.nth(1)).toBeChecked();
  await a.context().close();

  // Редактор: блок раскрывается кнопкой и перемещается из меню.
  await leader.goto(`/edit/${MID}`);
  await leader.locator('.ed-sec .ed-blk').first().waitFor();
  const ids = () => leader.evaluate(() => [...document.querySelectorAll('.ed-sec')[0].querySelectorAll('.ed-blk')].map((e) => e.id));
  const before = await ids();
  const toggle = leader.locator(`#${before[0]} .ed-blk-toggle`);
  const was = await toggle.getAttribute('aria-expanded'); // первый блок открыт при загрузке
  await toggle.focus();
  await leader.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', was === 'true' ? 'false' : 'true');
  await leader.keyboard.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', was!);
  await leader.locator(`#${before[0]} .ed-blk-head`).getByRole('button', { name: /Действия блока/ }).focus();
  await leader.keyboard.press('Enter');
  await leader.locator('.menu [role=menuitem]', { hasText: 'Переместить ниже' }).focus();
  await leader.keyboard.press('Enter');
  expect((await ids()).slice(0, 2)).toEqual([before[1], before[0]]);
  await expect(leader.locator('.ed-save')).toHaveText('Сохранено');
  // вернуть порядок для следующих проверок
  await leader.locator(`#${before[0]} .ed-blk-head`).getByRole('button', { name: /Действия блока/ }).click();
  await leader.locator('.menu [role=menuitem]', { hasText: 'Переместить выше' }).click();
  await expect(leader.locator('.ed-save')).toHaveText('Сохранено');
});

test('сбои: библиотека при 503 предлагает повторить; телефон при обрыве показывает баннер и последнее состояние', async ({ page, browser }) => {
  await login(page);
  await page.route('**/api/meetings', (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"Сервер перегружен"}' }));
  await page.goto('/');
  await expect(page.locator('.page-state.error')).toContainText('Не удалось загрузить');
  await page.unroute('**/api/meetings');
  await page.getByRole('button', { name: 'Повторить' }).click();
  await expect(page.locator('.mcard').first()).toBeVisible();

  const code = await session(page);
  const a = await phone(browser, code, 'Связь');
  await cmd(page, code, { type: 'start' });
  await cmd(page, code, { type: 'show', blockId: 'b1-read' });
  await expect(a.locator('.ph-main')).toContainText('1');
  await a.context().setOffline(true);
  await expect(a.locator('.ph-banner')).toContainText('Связь потеряна');
  await expect(a.locator('.ph-live-chip.stale, .ph-badge.stale').first()).toBeVisible();
  await shot(a, 'phone-offline');
  await a.context().setOffline(false);
  await expect(a.locator('.ph-banner')).toHaveCount(0, { timeout: 15_000 });
  await a.context().close();
});

test('медиа и движение: фото с ограниченной обрезкой, ошибка загрузки с повтором, без «02 / 00», анимации выключены', async ({ page, browser }) => {
  await login(page);
  const code = await session(page);
  const a = await phone(browser, code, 'Фото', { reducedMotion: 'reduce' });
  await cmd(page, code, { type: 'start' });
  await cmd(page, code, { type: 'show', blockId: 'b3-head' });
  const img = a.locator('.ph-fig img');
  await expect(img).toBeVisible();
  await expect(img).toHaveAttribute('alt', /тетрадь/);
  const box = (await a.locator('.ph-fig-frame').boundingBox())!;
  expect(box.height).toBeLessThanOrEqual(box.width + 1); // портрет 768×1280 не занимает весь экран
  expect(await a.locator('body').innerText()).not.toMatch(/\b\d{2} \/ 00\b/);
  expect(await a.evaluate(() => getComputedStyle(document.querySelector('.ph-conn')!).animationName)).toBe('none');
  await shot(a, 'phone-photo');

  // Пропавший файл: подпись с описанием и «Повторить» вместо пустого места.
  await a.route('**/media/gain-loss-ledger.webp*', (r) => r.fulfill({ status: 404, body: '' }));
  await a.reload();
  await expect(a.locator('.ph-fig-fail')).toContainText('тетрадь');
  await a.unroute('**/media/gain-loss-ledger.webp*');
  await a.locator('.ph-fig-fail button:has-text("Повторить")').click();
  await expect(a.locator('.ph-fig img')).toBeVisible();
  await a.context().close();
});

test('короткий экран, DPR 2–3 и масштаб 200%: задание отправляется, читалка и кнопка «Дальше» ведущего в пределах экрана', async ({ page: leader, browser }) => {
  await login(leader);
  const code = await session(leader);
  await cmd(leader, code, { type: 'start' });
  await cmd(leader, code, { type: 'show', blockId: 'b3-sort' });
  // 320×568 (DPR 2) и 390×500 (DPR 3, как при открытой клавиатуре); 640×400 — ноутбук 1280×800 при 200%.
  for (const [width, height, dpr] of [[320, 568, 2], [390, 500, 3], [640, 400, 2]]) {
    const p = await phone(browser, code, `w${width}`, { viewport: { width, height }, deviceScaleFactor: dpr });
    expect(await noHScroll(p), `phone ${width}`).toBe(true);
    await expect(p.locator('#task-q')).toBeInViewport();
    const send = p.locator('.ph-send button, button:has-text("Отправить ответ")').first();
    await send.scrollIntoViewIfNeeded();
    const s = (await send.boundingBox())!;
    expect(s.y + s.height, `send ${width}`).toBeLessThanOrEqual(height);
    await tapBible(p);
    const close = (await reader(p).locator('.reader-close').boundingBox())!;
    expect(close.y).toBeGreaterThanOrEqual(0);
    expect(close.x + close.width).toBeLessThanOrEqual(width);
    await shot(p, `short-${width}x${height}`);
    await p.context().close();
  }
  for (const [width, height] of [[390, 500], [640, 400]]) {
    await leader.setViewportSize({ width, height });
    await leader.goto(`/lead/${code}`);
    const next = leader.locator('.ws-mobilebar .btn-primary').first();
    await expect(next).toBeInViewport();
    expect(await noHScroll(leader), `leader ${width}`).toBe(true);
  }
});
