// Живая встреча глазами ведущего, проектора и ДВУХ независимых телефонов:
// автозапуск голосования кликером, живой график, личная история на телефоне, устойчивые черновики.
import { test, expect, devices, type Page, type Browser } from '@playwright/test';

const SHOTS = process.env.SHOTS;
const shot = async (p: Page, name: string) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}.png` }); };

async function login(page: Page) {
  await page.goto('/login');
  await page.fill('input[type=password]', 'e2e-pass');
  await page.click('button:has-text("Войти")');
  await page.waitForSelector('.mcard');
}

async function phone(browser: Browser, code: string, nick: string) {
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  const p = await ctx.newPage();
  await p.goto(`/j/${code}`);
  await p.fill('input[placeholder="Можно оставить пустым"]', nick);
  await p.click('button:has-text("Подключиться")');
  await expect(p.locator('.ph-main')).toBeVisible();
  return p;
}
const tokenOf = (p: Page, code: string) => p.evaluate((c) => JSON.parse(localStorage.getItem(`vs:p:${c}`)!), code);
const vote = async (p: Page, option: string) => { await p.click(`.ph-option:has-text("${option}")`); await p.click('button:has-text("Отправить ответ")'); };
const Q1 = 'Почему наше восприятие оказалось неправильным?';
const Q2 = 'Если большинство людей считает одну линию длиннее';

test('кликер открывает голосование, график растёт вживую, телефон листает историю, черновик не сбрасывается', async ({ page: leader, browser, context }) => {
  await login(leader);
  const { code } = await (await leader.request.post('/api/sessions', { data: { meetingId: 'v-chem-pravda-brat', fresh: true } })).json();
  try {
    await leader.goto(`/lead/${code}`);
    const [screen] = await Promise.all([context.waitForEvent('page'), leader.getByRole('button', { name: /Презентация/ }).click()]);
    await screen.setViewportSize({ width: 1600, height: 900 });
    const a = await phone(browser, code, 'А');
    const b = await phone(browser, code, 'Б');

    // Явный старт из окна презентации.
    await screen.mouse.move(40, 40);
    await screen.getByRole('button', { name: 'Начать встречу' }).click();
    await expect(leader.locator('.ws-top .tag')).toContainText('Идёт');

    // 1. Кликер на первую активность — оба телефона сразу получают варианты.
    await screen.keyboard.press('ArrowRight');
    await expect(a.locator('.ph-option')).toHaveCount(3);
    await expect(b.locator('.ph-option')).toHaveCount(3);
    await expect(screen.locator('.layer.in .ml.measured')).toHaveCount(0);
    await screen.mouse.move(60, 60);
    await expect(screen.locator('.screen-hint-next')).toHaveText('Закрыть приём ответов');
    await expect(screen.locator('.layer.in .res-total')).toHaveText('0 ответов');
    await shot(screen, 'live-01-poll-zero');

    // 2. Голос А — на графике один ответ; голос Б — два. Без «Показать результаты».
    await vote(a, 'Они одинаковые');
    await expect(screen.locator('.layer.in .res-total')).toHaveText('1 ответ');
    await expect(screen.locator('.layer.in .res-bar-n').nth(2)).toHaveText('1');
    await shot(screen, 'live-02-poll-one');
    await vote(b, 'Верхняя');
    await expect(screen.locator('.layer.in .res-total')).toHaveText('2 ответа');
    await expect(screen.locator('.layer.in .res-bar-n').nth(0)).toHaveText('1');
    await shot(screen, 'live-03-poll-two');

    // 3. «Дальше» сначала закрывает приём и только потом раскрывает ответ иллюзии.
    await screen.keyboard.press('ArrowRight');
    await expect(leader.locator('.act-status')).toContainText('Приём завершён');
    await expect(screen.locator('.layer.in .ml.measured')).toHaveCount(0);
    await screen.keyboard.press('ArrowRight');
    await expect(screen.locator('.layer.in .ml.measured')).toBeVisible();
    await screen.keyboard.press('ArrowRight');
    await expect(screen.locator('.layer.in .q-text')).toContainText(Q1);
    await screen.keyboard.press('ArrowRight');
    await expect(screen.locator('.layer.in .q-text')).toContainText(Q2);

    // Вопрос «только для экрана» виден на телефоне как текущий слайд, а не экран ожидания.
    await expect(a.locator('.ph-badge.live')).toBeVisible();
    await expect(a.locator('.ph-question')).toContainText(Q2);

    // 6. А листает назад: меняется только телефон А; проектор и Б остаются в эфире.
    await a.click('button:has-text("← Назад")');
    await expect(a.locator('.ph-question')).toContainText(Q1);
    await expect(a.locator('.ph-review-bar')).toContainText('ранее показанное');
    await a.click('button:has-text("← Назад")');
    await expect(a.locator('.ph-mine')).toContainText('Они одинаковые');
    await expect(a.locator('.ph-option')).toHaveCount(0); // закрытая активность — только чтение
    await shot(a, 'live-04-phone-history');
    await expect(screen.locator('.layer.in .q-text')).toContainText(Q2);
    await expect(b.locator('.ph-question')).toContainText(Q2);
    await expect(b.locator('.ph-badge.live')).toBeVisible();

    // 9. Устаревший ответ на архивную активность отклоняется сервером.
    const ta = await tokenOf(a, code);
    const stale = await a.request.post(`/api/live/${code}/answer`, { data: { token: ta, blockId: 'b1-illusion', round: 0, answer: { choice: [1] } } });
    expect(stale.status()).toBe(409);

    // Ведущий выводит сортировку, А всё ещё смотрит историю — появляется подсказка.
    await leader.locator('.ws-left .toc-sec').nth(2).locator('.toc-sec-title').click();
    await leader.locator('.ws-left .toc-item', { hasText: 'Практическое задание' }).click();
    await leader.locator('#blk-b3-sort .cs-show').click();
    await expect(a.locator('.ph-review-bar.task')).toContainText('Открылось задание');
    await a.click('.ph-review-bar button');

    // 4. Сортировка: первый раунд от обоих.
    for (const p of [a, b]) {
      const cards = p.locator('.ph-card');
      await expect(cards).toHaveCount(8);
      for (let i = 0; i < 8; i++) await cards.nth(i).locator('button').nth(0).click();
      await p.click('button:has-text("Отправить ответ")');
      await expect(p.locator('.ph-done')).toBeVisible();
    }
    await expect(screen.locator('.layer.in .res-total')).toHaveText('2 ответа');
    await expect(a.locator('.ph-detail')).toHaveCount(0);
    await screen.keyboard.press('ArrowRight'); // закрыть
    await expect(screen.locator('.screen-hint-next')).toHaveText('Добавить подробности');
    await screen.keyboard.press('ArrowRight'); // подробности
    await expect(screen.locator('.layer.in')).toContainText('благодаря обману');
    await screen.keyboard.press('ArrowRight'); // второй раунд
    await expect(a.locator('.ph-detail')).toHaveCount(7); // у одной карточки подробностей нет

    // 5. А меняет незаконченный ответ второго раунда; Б отправляет; выбор А не сбрасывается.
    const first = a.locator('.ph-card').nth(0);
    await expect(first.locator('button').nth(0)).toHaveAttribute('aria-pressed', 'true'); // прежний раунд подставлен
    await first.locator('button').nth(1).click();
    await expect(first.locator('button').nth(1)).toHaveAttribute('aria-pressed', 'true');
    for (let i = 0; i < 8; i++) await b.locator('.ph-card').nth(i).locator('button').nth(1).click();
    await b.click('button:has-text("Отправить ответ")');
    await expect(screen.locator('.layer.in .res-total')).toHaveText('1 ответ');
    await expect(first.locator('button').nth(1)).toHaveAttribute('aria-pressed', 'true');

    // 7. История и возврат в эфир, затем перезагрузка: черновик на месте и не отправлен сам.
    await a.click('button:has-text("← Назад")');
    await expect(a.locator('.ph-review-bar')).toBeVisible();
    await a.click('.ph-histnav button:has-text("К текущему")');
    await expect(a.locator('.ph-card').nth(0).locator('button').nth(1)).toHaveAttribute('aria-pressed', 'true');
    await a.reload();
    await expect(a.locator('.ph-card').nth(0).locator('button').nth(1)).toHaveAttribute('aria-pressed', 'true');
    await expect(screen.locator('.layer.in .res-total')).toHaveText('1 ответ');
    await a.click('button:has-text("Отправить ответ")');
    await expect(a.locator('.ph-done')).toBeVisible();
    await expect(screen.locator('.layer.in .res-split.prev')).toHaveCount(8); // сравнение «до / после»
    await shot(screen, 'live-05-sort-compare');

    // 8. История: без будущего, конспекта и повторов; голоса не создают записей.
    const h = await (await a.request.get(`/api/live/${code}/history?token=${ta}`)).json();
    const keys: string[] = h.entries.map((e: any) => e.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toEqual(['b1-illusion@0', 'b1-warmup#0', 'b1-warmup#1', 'b3-sort@0', 'b3-sort@1']);
    const dump = JSON.stringify(h);
    expect(dump).not.toContain('"pid"');
    expect(dump).not.toContain('Что именно Павел называл преимуществом'); // нет будущих вопросов b3-tq
    expect(dump).not.toMatch(/"body":"[^"]/);

    // 11. Участник и зрительская ссылка не управляют встречей; история без токена закрыта.
    expect((await a.request.post(`/api/live/${code}/cmd`, { data: { type: 'navigate', delta: 1 } })).status()).toBe(401);
    expect((await b.request.post(`/api/live/${code}/cmd`, { data: { type: 'activity', blockId: 'b3-sort', action: 'open' } })).status()).toBe(401);
    expect((await a.request.get(`/api/live/${code}/history`)).status()).toBe(403);
    const viewerCtx = await browser.newContext();
    const viewer = await viewerCtx.newPage();
    await viewer.goto(screen.url());
    await expect(viewer.locator('.layer.in .res-split.prev')).toHaveCount(8);
    await expect(viewer.locator('.screen-hint-next')).toHaveCount(0);
    expect((await viewer.request.post(`/api/live/${code}/cmd`, { data: { type: 'navigate', delta: 1 } })).status()).toBe(401);
    await viewerCtx.close();

    // 10. Без телефонов: задание на экране с вариантами, голосование не открывается, телефоны не ждут.
    await leader.request.post(`/api/live/${code}/cmd`, { data: { type: 'phones', on: false } });
    await leader.request.post(`/api/live/${code}/cmd`, { data: { type: 'show', blockId: 'b7-s1' } });
    await expect(screen.locator('.layer.in .st-text')).toContainText('Искренность убеждений');
    await expect(screen.locator('.layer.in .agree-bar')).toHaveCount(0);
    const st = await (await leader.request.get(`/api/live/${code}`)).json();
    expect(st.state.runs['b7-s1']).toBeUndefined();
  } finally {
    await leader.request.post(`/api/live/${code}/cmd`, { data: { type: 'end' } });
  }
});
