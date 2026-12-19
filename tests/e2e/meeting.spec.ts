// Полный сценарий встречи: ведущий, окно презентации и два телефона в независимых сессиях браузера.
import { test, expect, devices, type Page, type Browser } from '@playwright/test';

const SHOTS = process.env.SHOTS; // каталог для скриншотов (необязательно)
const shot = async (p: Page, name: string) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png` }); };

async function login(page: Page) {
  await page.goto('/');
  await page.waitForURL(/login/);
  await page.fill('input[type=password]', 'e2e-pass');
  await page.click('button:has-text("Войти")');
  await page.waitForSelector('.mcard');
}

async function phone(browser: Browser, code: string, nick: string) {
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  const p = await ctx.newPage();
  await p.goto('/join');
  await p.fill('input[aria-label="Код встречи"]', code);
  await p.click('button:has-text("Продолжить")');
  await p.fill('input[placeholder="Можно оставить пустым"]', nick);
  await p.click('button:has-text("Подключиться")');
  await expect(p.locator('.ph-main')).toBeVisible();
  return p;
}

// Содержание сворачивается по секциям: любой блок — не больше двух нажатий (открыть секцию, выбрать блок).
async function tocClick(leader: Page, section: number, label: string) {
  const sec = leader.locator('.ws-left .toc-sec').nth(section - 1);
  const head = sec.locator('.toc-sec-title');
  if ((await head.getAttribute('aria-expanded')) === 'false') await head.click();
  await sec.locator('.toc-item', { hasText: label }).first().click();
}
const noHScroll = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
const act = (leader: Page, label: string | RegExp) => leader.locator('.act-panel button', { hasText: label }).first().click();

test('презентация: стрелки и кликер управляют шагами, ссылка экрана остаётся только для просмотра', async ({ page: leader, browser, context }) => {
  await login(leader);
  const response = await leader.request.post('/api/sessions', { data: { meetingId: 'v-chem-pravda-brat', fresh: true } });
  const { code } = await response.json();
  try {
    await leader.goto(`/lead/${code}`);
    await leader.locator('.ws').waitFor();
    const [screen] = await Promise.all([context.waitForEvent('page'), leader.getByRole('button', { name: /Презентация/ }).click()]);
    await expect(screen.locator('.layer.in .cover-title')).toBeVisible();
    await screen.keyboard.press('ArrowRight');
    await expect(screen.locator('.layer.in .vis-ml')).toBeVisible();
    await expect(leader.locator('#blk-b1-illusion')).toBeVisible();
    await screen.keyboard.press('PageDown');
    await expect(screen.locator('.layer.in .ml.measured')).toBeVisible();
    await screen.keyboard.press('PageDown');
    await expect(screen.locator('.layer.in .question .label')).toContainText('1 / 6');
    await screen.keyboard.press('PageUp');
    await expect(screen.locator('.layer.in .ml.measured')).toBeVisible();
    await screen.keyboard.press('ArrowRight');
    await expect(screen.locator('.layer.in .question .label')).toContainText('1 / 6');
    await screen.keyboard.press('ArrowRight');
    await screen.keyboard.press('ArrowRight');
    await expect(screen.locator('.layer.in .question .label')).toContainText('3 / 6');
  
    // Пробел на кнопке нажимает только её, без второго перехода из глобального обработчика.
    const next = screen.getByRole('button', { name: 'Дальше', exact: true });
    await screen.mouse.move(20, 20);
    await next.focus();
    await screen.keyboard.press('Space');
    await expect(screen.locator('.layer.in .question .label')).toContainText('4 / 6');
    await screen.getByRole('button', { name: 'Назад', exact: true }).click();
    await expect(screen.locator('.layer.in .question .label')).toContainText('3 / 6');
  
    const viewerContext = await browser.newContext();
    const viewer = await viewerContext.newPage();
    await viewer.goto(screen.url());
    await expect(viewer.locator('.layer.in .question .label')).toContainText('3 / 6');
    await expect(viewer.getByRole('button', { name: 'Дальше', exact: true })).toHaveCount(0);
    await viewer.keyboard.press('ArrowRight');
    expect((await viewer.request.post(`/api/live/${code}/cmd`, { data: { type: 'navigate', delta: 1 } })).status()).toBe(401);
    await screen.keyboard.press('ArrowRight');
    await expect(screen.locator('.layer.in .question .label')).toContainText('4 / 6');
    await expect(viewer.locator('.layer.in .question .label')).toContainText('4 / 6');
    await viewerContext.close();
  } finally {
    await leader.request.post(`/api/live/${code}/cmd`, { data: { type: 'end' } });
  }
});

test('встреча от библиотеки до завершения', async ({ page: leader, browser, context }) => {
  await login(leader);
  const card = leader.locator('.mcard', { has: leader.getByRole('heading', { name: 'В чём правда, брат?', exact: true }) });
  await expect(card).toHaveCount(1);
  // Обложка из public/media отдаётся сервером в production-сборке.
  await expect.poll(() => card.locator('.mcard-art img').evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBe(458);
  await shot(leader, '01-library');

  await card.getByRole('button', { name: 'Начать встречу' }).click();
  await leader.waitForURL(/\/lead\//);
  const code = leader.url().split('/').pop()!;
  await leader.click('.ws-top button:has-text("Начать встречу")');
  await expect(leader.locator('.ws-top .tag')).toContainText('Идёт');

  // Окно презентации открывается из рабочего пространства.
  const [screen] = await Promise.all([context.waitForEvent('page'), leader.click('button:has-text("Презентация")')]);
  await screen.setViewportSize({ width: 1600, height: 900 });
  await expect(screen.locator('.cover-title')).toHaveText('В чём правда, брат?');
  await expect(screen.locator('.cover-join')).toContainText(code);
  await shot(screen, '02-screen-cover');

  // Два участника подключаются по коду.
  const p1 = await phone(browser, code, 'Аня');
  const p2 = await phone(browser, code, '');
  await expect(p1.locator('h1')).toContainText('Слушаем');
  await expect(leader.locator('.ws-code')).toContainText('2');

  // Экран подключения.
  await leader.keyboard.press('q');
  await expect(screen.locator('.join-code')).toHaveText(code);
  await expect(screen.locator('.join-count')).toContainText('2');
  await shot(screen, '03-screen-join');

  // Оптическая иллюзия + голосование.
  await tocClick(leader, 1, 'Оптическая иллюзия');
  await act(leader, 'Запустить активность');
  await expect(screen.locator('.vis-ml')).toBeVisible();
  await expect(p1.locator('.ph-option')).toHaveCount(3);
  await shot(p1, '04-phone-poll');
  await p1.click('.ph-option:has-text("Они одинаковые")');
  await p1.click('button:has-text("Отправить ответ")');
  await expect(p1.locator('.ph-done')).toContainText('Ответ принят. Дождитесь продолжения обсуждения.');
  await p2.click('.ph-option:has-text("Верхняя")');
  await p2.click('button:has-text("Отправить ответ")');
  await expect(leader.locator('.act-status')).toContainText('2 / 2');

  // Повторная отправка в том же раунде отклоняется сервером.
  const token = await p2.evaluate((c) => JSON.parse(localStorage.getItem(`vs:p:${c}`)!), code);
  const blockId = 'b1-illusion';
  const dup = await p2.request.post(`/api/live/${code}/answer`, { data: { token, blockId, round: 0, answer: { choice: [0] } } });
  expect(dup.status()).toBe(409);
  expect((await dup.json()).error).toBe('Ответ уже принят');

  // Участник не может управлять встречей и читать состояние ведущего.
  expect((await p2.request.post(`/api/live/${code}/cmd`, { data: { type: 'end' } })).status()).toBe(401);
  expect((await p2.request.get(`/api/live/${code}`)).status()).toBe(401);
  expect((await p2.request.get(`/api/meetings/v-chem-pravda-brat`)).status()).toBe(401);
  expect((await p2.request.get(`/api/live/${code}/stream?role=screen&key=wrong`)).status()).toBe(403);

  // Итоги на экране живые — отдельная кнопка «Показать результаты» не нужна.
  await expect(screen.locator('.rail .res-bar')).toHaveCount(3);
  await act(leader, 'Закрыть приём ответов');
  await expect(p1.locator('.ph-results')).toBeVisible();
  await act(leader, 'Проверить ответ');
  await expect(screen.locator('.ml.measured')).toBeVisible();
  await screen.waitForTimeout(2600);
  await shot(screen, '05-screen-illusion-measured');

  // Вопрос по одному на экран. Выбор блока и вопроса не меняет экран — только «На экран».
  await tocClick(leader, 1, 'Вопросы для разогрева');
  await leader.locator('#blk-b1-warmup .fx-qlist button').nth(1).click();
  await expect(leader.locator('#blk-b1-warmup .fx-q-text')).toContainText('Если большинство людей');
  await expect(screen.locator('.ml.measured')).toBeVisible();
  await expect(screen.locator('.q-text')).toHaveCount(0);
  await expect(leader.locator('#blk-b1-warmup .cs-show')).toContainText('вопрос 2');
  // Предпросмотр выбранного блока показывает выбранный вопрос, а не то, что сейчас на экране.
  await expect(leader.locator('.pv-next')).toContainText('Если большинство людей');
  await expect(leader.locator('.ws-timer')).toContainText('из 90 мин');
  await leader.locator('#blk-b1-warmup .cs-show').click();
  await expect(screen.locator('.q-text')).toContainText('Если большинство людей');
  await expect(leader.locator('.pv-next')).toHaveCount(0);
  await expect(screen.locator('.question .label')).toContainText('2 / 6');
  await shot(screen, '06-screen-question');

  // Писание: страницы и отдельный стих.
  await tocClick(leader, 2, 'Филиппийцам 3:3–6');
  await expect(screen.locator('.q-text')).toContainText('Если большинство людей');
  await leader.locator('#blk-b2-text .cs-show').click();
  await expect(screen.locator('.scr-ref')).toHaveText('Филиппийцам 3:3–6');
  await leader.locator('#blk-b2-text .verse').nth(3).click();
  await expect(screen.locator('.scr-focus')).toContainText('гонитель Церкви Божией');
  await shot(screen, '07-screen-verse');

  // Основная мысль скрыта до действия ведущего и не уходит на экран заранее.
  await tocClick(leader, 2, 'Основная мысль');
  await leader.keyboard.press('Enter');
  await expect(screen.locator('.idea.concealed')).toBeVisible();
  await expect(screen.locator('.idea-text')).toHaveCount(0);
  await leader.keyboard.press('ArrowRight');
  await expect(screen.locator('.idea-text')).toContainText('Основанием нашей надежды');

  // Сортировка «Приобретение / Потеря» в два раунда.
  await tocClick(leader, 3, 'Практическое задание');
  await act(leader, 'Запустить активность');
  for (const p of [p1, p2]) {
    const cards = p.locator('.ph-card');
    await expect(cards).toHaveCount(8);
    for (let i = 0; i < 8; i++) await cards.nth(i).locator('button').nth(i % 3 === 0 ? 1 : 0).click();
    await p.click('button:has-text("Отправить ответ")');
    await expect(p.locator('.ph-done')).toBeVisible();
  }
  await expect(p1.locator('.ph-detail')).toHaveCount(0);
  await act(leader, 'Закрыть приём ответов');
  await act(leader, 'Добавить подробности');
  await expect(p1.locator('.ph-extra')).toBeVisible();
  await act(leader, 'Следующий раунд');
  await expect(p1.locator('.ph-detail')).toHaveCount(7);
  await shot(p1, '08-phone-sort-round2');
  for (const p of [p1, p2]) {
    for (let i = 0; i < 8; i++) await p.locator('.ph-card').nth(i).locator('button').nth(1).click();
    await p.click('button:has-text("Отправить ответ")');
    await expect(p.locator('.ph-done')).toBeVisible();
  }
  await act(leader, 'Закрыть приём ответов');
  await expect(screen.locator('.res-split.prev')).toHaveCount(8);
  await screen.waitForTimeout(1500);
  await shot(screen, '09-screen-sort-compare');

  // Личное размышление: на телефоне поле, на сервер ничего не уходит.
  await tocClick(leader, 2, 'Вопрос лично себе');
  await leader.keyboard.press('Enter');
  await expect(p1.locator('.ph-private')).toBeVisible();
  await p1.fill('.ph-textarea', 'личная запись');
  await shot(p1, '10-phone-reflection');

  // Вопрос участника ведущему → на экран.
  await p2.click('button:has-text("Задать вопрос ведущему")');
  await p2.fill('.ph-ask textarea', 'А как понять «почёл» и «почитаю»?');
  await p2.click('.ph-ask button:has-text("Отправить")');
  await leader.locator('.qrow button:has-text("На экран")').click();
  await expect(screen.locator('.stage-question')).toContainText('почёл');

  // Обновление страницы ведущего не теряет состояние.
  await leader.reload();
  await expect(leader.locator('.ws-top .tag')).toContainText('Идёт');
  await expect(leader.locator('#blk-b2-self.on-stage')).toBeVisible();

  // Утверждение: голосование, сброс ответов.
  await tocClick(leader, 7, 'Утверждение 1 из 6');
  await act(leader, 'Запустить активность');
  await p1.click('.ph-option:has-text("Не согласен")');
  await p1.click('button:has-text("Отправить ответ")');
  await expect(leader.locator('.act-status')).toContainText('1 / 2');
  await act(leader, 'Сбросить ответы');
  // Сброс удаляет ответы — только после подтверждения; «Отмена» ничего не меняет.
  await leader.locator('dialog.dialog').getByRole('button', { name: 'Отмена' }).click();
  await expect(leader.locator('.act-status')).toContainText('1 / 2');
  await act(leader, 'Сбросить ответы');
  await leader.locator('dialog.dialog').getByRole('button', { name: 'Сбросить ответы' }).click();
  await expect(leader.locator('.act-status')).toContainText('0 / 2');
  await expect(p1.locator('.ph-option')).toHaveCount(3);

  // Завершение.
  await leader.click('button[aria-label="Меню встречи"]');
  await leader.click('.menu button:has-text("Завершить встречу")');
  await leader.click('dialog button:has-text("Завершить")');
  await expect(p1.locator('h1')).toHaveText('Встреча завершена');
  await expect(screen.locator('.cover-join')).toContainText('Встреча завершена');
});

test('редактор: правка, автосохранение, экспорт и импорт', async ({ page }) => {
  await login(page);
  await page.click('a[aria-label="Редактировать"][href="/edit/v-chem-pravda-brat"]');
  await page.waitForURL(/\/edit\//);
  await page.locator('.ed-blk-head', { hasText: 'Вопросы для разогрева' }).click();
  const area = page.locator('.ed-blk.sel textarea').first();
  await area.fill('Заметка ведущего из теста');
  await expect(page.locator('.ed-save')).toHaveText('Сохранено', { timeout: 5000 });
  await shot(page, '11-editor');
  const m = await (await page.request.get('/api/meetings/v-chem-pravda-brat')).json();
  const b = m.sections[0].blocks.find((x: any) => x.id === 'b1-warmup');
  expect(b.body).toBe('Заметка ведущего из теста');
  expect(m.source.length).toBeGreaterThan(10_000);

  // Новая встреча из обычного текста конспекта.
  await page.goto('/');
  await page.click('button:has-text("Создать встречу")');
  await page.click('dialog button:has-text("Импорт конспекта")');
  await page.fill('dialog textarea', 'Тема: «Тест»\n1. Начало\nТекст ведущего.\nВопросы для дискуссии\nПервый вопрос?\nВторой вопрос?\n2. Конец\nОсновная мысль\nИтог.');
  await page.click('dialog button:has-text("Импортировать")');
  await page.waitForURL(/\/edit\//);
  await expect(page.locator('.ed-sec')).toHaveCount(2);
  await expect(page.locator('.ed-blk-title', { hasText: 'Вопросы для дискуссии' })).toBeVisible();
});

test('узкий экран: содержание в выдвижной панели, без горизонтальной прокрутки', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);
  expect(await noHScroll(page)).toBe(true);
  await page.locator('.mcard', { has: page.locator('h3', { hasText: 'В чём правда, брат?' }) }).getByRole('button', { name: /(Начать|Продолжить) встречу/ }).click();
  await page.waitForURL(/\/lead\//);
  await expect(page.locator('.fx-blk')).toBeVisible();
  expect(await noHScroll(page)).toBe(true);

  const drawer = page.locator('dialog.drawer');
  await page.click('.ws-nav-btn');
  await expect(drawer.locator('.toc-item.cur')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(page.locator('.ws-nav-btn')).toBeFocused();

  await page.click('.ws-nav-btn');
  await drawer.locator('.toc-sec-title').nth(2).click();
  await drawer.locator('.toc-item', { hasText: 'Практическое задание' }).click();
  await expect(drawer).toBeHidden();
  await expect(page.locator('#blk-b3-sort')).toBeVisible();
  await expect(page.locator('.act-target')).toContainText('не на экране');
  expect(await noHScroll(page)).toBe(true);

  await page.goto('/');
  await expect(page.locator('[aria-label="Идущие встречи"] .live-row')).toBeVisible();
  expect(await noHScroll(page)).toBe(true);
});

test('кривой адрес от сканера даёт 400 и не роняет сервер', async ({ request }) => {
  const http = await import('node:http');
  // Сырые пути: fetch/Playwright нормализуют их до отправки.
  const raw = (path: string) => new Promise<number>((ok, err) =>
    http.get({ host: 'localhost', port: 3199, path }, (r) => { r.resume(); ok(r.statusCode!); }).on('error', err));
  expect(await raw('//%2e%2e%2f%2eenv')).toBe(400);
  expect(await raw('/%E0%A4%A')).toBe(400);
  expect((await request.get('/api/me')).ok()).toBe(true);
});
