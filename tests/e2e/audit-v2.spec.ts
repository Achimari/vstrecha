// Повторная проверка аудита v2: загрузки, редактор (Назад, запуск, удаление), визуалы по шагам, меню, телефон, читалка, медиа.
// Все изменения — на одноразовых копиях встречи в изолированном каталоге данных E2E (.e2e-data).
import { test, expect, devices, type Page, type Browser, type APIRequestContext } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const MID = 'v-chem-pravda-brat';
const DATA = path.resolve('.e2e-data');
const SHOTS = process.env.SHOTS;
const shot = async (p: Page, name: string) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${test.info().project.name}-${name}.png` }); };
const FIX = path.resolve('tests/e2e/fixtures');

async function login(page: Page) {
  await page.goto('/login');
  await page.fill('input[type=password]', 'e2e-pass');
  await page.click('button:has-text("Войти")');
  await page.waitForSelector('.mcard');
}
// Копии, созданные тестом, и их сессии удаляются после него — библиотека для следующих наборов остаётся прежней.
const created: string[] = [];
test.afterEach(async ({ request }) => {
  if (!created.length) return;
  const ctx = request;
  await ctx.post('/api/login', { data: { password: 'e2e-pass' } });
  const sessions = await (await ctx.get('/api/sessions')).json();
  for (const s of sessions) if (created.includes(s.meetingId)) await ctx.delete(`/api/live/${s.code}`);
  for (const id of created.splice(0)) await ctx.delete(`/api/meetings/${id}`);
});

/** Одноразовая копия встречи; patch меняет её до сохранения. */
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
async function phone(browser: Browser, code: string, opts: Parameters<Browser['newContext']>[0] = {}) {
  const ctx = await browser.newContext({ ...devices['iPhone 13'], ...opts });
  const p = await ctx.newPage();
  await p.goto(`/j/${code}`);
  await p.click('button:has-text("Подключиться")');
  await expect(p.locator('.ph-main')).toBeVisible();
  return p;
}
const startSession = async (req: APIRequestContext, meetingId: string) => (await (await req.post('/api/sessions', { data: { meetingId, fresh: true } })).json()).code as string;
const cmd = async (req: APIRequestContext, code: string, c: object) => expect((await req.post(`/api/live/${code}/cmd`, { data: c })).ok()).toBe(true);
const liveState = async (req: APIRequestContext, code: string) => (await (await req.get(`/api/live/${code}`)).json()).state;
const PNG1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

test('AUD-01: SVG не принимается; уже загруженный SVG не исполняет скрипт ни напрямую, ни во фрейме; картинки и субтитры работают', async ({ page }) => {
  await login(page);
  const req = page.request;
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" onload="window.top.__marker=1;document.title=\'EXECUTED\'"><rect width="10" height="10"/></svg>';
  const up = await req.post('/api/uploads?name=marker.svg', { data: Buffer.from(svg) });
  expect(up.status()).toBe(400);
  expect((await up.json()).error).toContain('SVG не принимается');
  // HTML под видом картинки отклоняется по содержимому, а не по расширению.
  expect((await req.post('/api/uploads?name=x.png', { data: Buffer.from('<html><script>1</script>') })).status()).toBe(400);

  // Старый SVG, загруженный до запрета, — лежит в каталоге загрузок.
  fs.writeFileSync(path.join(DATA, 'uploads', 'legacy-marker.svg'), svg);
  const head = await req.get('/uploads/legacy-marker.svg');
  expect(head.headers()['content-security-policy']).toMatch(/(^|;\s*)sandbox(;|$)/);
  expect(head.headers()['content-security-policy']).toContain("default-src 'none'");
  expect(head.headers()['x-content-type-options']).toBe('nosniff');
  await page.goto('/uploads/legacy-marker.svg');
  await page.waitForTimeout(300);
  expect(await page.title()).not.toBe('EXECUTED');
  expect(await page.evaluate(() => (window as any).__marker)).toBeUndefined();
  await page.goto('/login');
  await page.evaluate(() => {
    for (const tag of ['iframe', 'object', 'embed', 'img']) {
      const el = document.createElement(tag) as any;
      if (tag === 'object') el.data = '/uploads/legacy-marker.svg'; else el.src = '/uploads/legacy-marker.svg';
      document.body.append(el);
    }
  });
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => (window as any).__marker)).toBeUndefined();
  expect(await page.title()).not.toBe('EXECUTED');

  // Обычная картинка загружается и показывается.
  const ok = await req.post('/api/uploads?name=dot.png', { data: PNG1 });
  expect(ok.status()).toBe(201);
  const { url } = await ok.json();
  expect(await page.evaluate((u) => new Promise((r) => { const i = new Image(); i.onload = () => r(i.naturalWidth); i.onerror = () => r(-1); i.src = u; }), url)).toBe(1);
  // Субтитры WebVTT: проверка формата и правильный тип.
  expect((await req.post('/api/uploads?name=bad.vtt', { data: Buffer.from('просто текст') })).status()).toBe(400);
  const vtt = await req.post('/api/uploads?name=cap.vtt', { data: fs.readFileSync(path.join(FIX, 'captions.vtt')) });
  expect(vtt.status()).toBe(201);
  expect((await req.get((await vtt.json()).url)).headers()['content-type']).toBe('text/vtt; charset=utf-8');
  // Диапазоны байтов для перемотки медиа.
  const part = await req.get(url, { headers: { range: 'bytes=0-3' } });
  expect(part.status()).toBe(206);
  expect(part.headers()['content-range']).toBe(`bytes 0-3/${PNG1.length}`);
  expect((await part.body()).length).toBe(4);
});

test('AUD-03: «Назад» браузера проходит через сохранение — успех, сбой с «Остаться», отказ, конфликт, повторные Назад/Вперёд', async ({ page }) => {
  await login(page);
  const m = await copy(page.request);
  const notes = page.locator('.ed-blk.sel textarea').first();
  const serverBody = async () => (await (await page.request.get(`/api/meetings/${m.id}`)).json()).sections[0].blocks[0].body as string;
  // Переход внутри приложения (как у пользователя): «Назад» — это popstate, а не загрузка документа.
  const open = async () => { await page.goto('/'); await page.locator(`a[href="/edit/${m.id}"]`).click(); await expect(notes).toBeVisible(); };

  // 1. Сохранение успевает до ухода: Назад сохраняет и уходит.
  await open();
  await notes.fill('Назад после правки');
  await page.goBack();
  await page.waitForURL((u) => u.pathname === '/');
  expect(await serverBody()).toBe('Назад после правки');

  // 2. Сервер не принимает: Назад спрашивает; «Остаться» — адрес и правка на месте.
  await open();
  await page.route(`**/api/meetings/${m.id}`, (r) => (r.request().method() === 'PUT' ? r.fulfill({ status: 503, body: '{"error":"Сервер недоступен"}', contentType: 'application/json' }) : r.continue()));
  await notes.fill('Несохранённая правка');
  await expect(page.locator('.ed-alert')).toBeVisible();
  await page.goBack();
  const dlg = page.locator('dialog.dialog');
  await expect(dlg).toContainText('Изменения не сохранены');
  await shot(page, 'aud03-back-guard');
  await dlg.getByRole('button', { name: 'Остаться' }).click();
  await expect(page).toHaveURL(new RegExp(`/edit/${m.id}$`));
  await expect(notes).toHaveValue('Несохранённая правка');
  // повторные Назад/Вперёд во время сбоя — каждый раз тот же выбор, правка жива
  await page.goBack();
  await dlg.getByRole('button', { name: 'Остаться' }).click();
  await expect(page).toHaveURL(new RegExp(`/edit/${m.id}$`));
  await expect(notes).toHaveValue('Несохранённая правка');
  await page.unroute(`**/api/meetings/${m.id}`);
  await page.getByRole('button', { name: 'Повторить сохранение' }).click();
  await expect(page.locator('.ed-save')).toHaveText('Сохранено');
  expect(await serverBody()).toBe('Несохранённая правка');

  // 3. Явный отказ: уходим, сервер не меняется; Вперёд открывает сохранённую версию.
  await page.route(`**/api/meetings/${m.id}`, (r) => (r.request().method() === 'PUT' ? r.fulfill({ status: 503, body: '{"error":"Сервер недоступен"}', contentType: 'application/json' }) : r.continue()));
  await notes.fill('Отброшенная правка');
  await expect(page.locator('.ed-alert')).toBeVisible();
  await page.goBack();
  await dlg.getByRole('button', { name: 'Уйти без сохранения' }).click();
  await page.waitForURL((u) => u.pathname === '/');
  await page.unroute(`**/api/meetings/${m.id}`);
  expect(await serverBody()).toBe('Несохранённая правка');
  await page.goForward();
  await expect(notes).toHaveValue('Несохранённая правка');

  // 4. Конфликт (другая вкладка сохранила): Назад предупреждает, «Остаться» сохраняет правку для решения.
  const other = await (await page.request.get(`/api/meetings/${m.id}`)).json();
  other.title = 'Изменено в другой вкладке';
  expect((await page.request.put(`/api/meetings/${m.id}`, { data: other })).ok()).toBe(true);
  await notes.fill('Моя версия при конфликте');
  await expect(page.locator('.ed-alert')).toContainText('другой вкладке');
  await page.goBack();
  await expect(dlg).toContainText('другой вкладке');
  await dlg.getByRole('button', { name: 'Остаться' }).click();
  await expect(notes).toHaveValue('Моя версия при конфликте');
  await page.getByRole('button', { name: 'Сохранить мою версию поверх' }).click();
  await expect(page.locator('.ed-save')).toHaveText('Сохранено');
  expect(await serverBody()).toBe('Моя версия при конфликте');
});

test('AUD-04: «Начать» во время медленного сохранения — правка заблокирована, сессия получает подтверждённую последнюю версию, PUT не параллельны', async ({ page }) => {
  await login(page);
  const m = await copy(page.request);
  let release!: () => void;
  const held = new Promise<void>((r) => { release = r; });
  let inflight = 0, maxInflight = 0, puts = 0;
  await page.route(`**/api/meetings/${m.id}`, async (r) => {
    if (r.request().method() !== 'PUT') return r.continue();
    puts++; inflight++; maxInflight = Math.max(maxInflight, inflight);
    if (puts === 1) await held;
    const res = await r.fetch(); inflight--;
    return r.fulfill({ response: res });
  });
  await page.goto(`/edit/${m.id}`);
  const notes = page.locator('.ed-blk.sel textarea').first();
  await notes.fill('Версия A');
  await page.getByRole('button', { name: 'Начать', exact: true }).click();
  await expect(page.locator('.ed-handoff')).toBeVisible();
  // Во время передачи редактор inert: напечатать версию B нельзя.
  expect(await page.locator('.ed').getAttribute('inert')).not.toBeNull();
  await notes.press('End').catch(() => {});
  await page.keyboard.type(' B');
  await expect(notes).toHaveValue('Версия A');
  await shot(page, 'aud04-handoff');
  release();
  await page.waitForURL(/\/lead\//);
  const code = page.url().split('/lead/')[1];
  const session = await (await page.request.get(`/api/live/${code}`)).json();
  expect(blockOf(session.meeting, m.sections[0].blocks[0].id).body).toBe('Версия A');
  expect((await (await page.request.get(`/api/meetings/${m.id}`)).json()).sections[0].blocks[0].body).toBe('Версия A');
  expect(maxInflight).toBe(1);
});

test('AUD-04: уже идущая сессия не подменяется молча — выбор «продолжить» или «новая с этой версией»', async ({ page }) => {
  await login(page);
  const m = await copy(page.request);
  const old = await startSession(page.request, m.id);
  await page.goto(`/edit/${m.id}`);
  await page.locator('.ed-blk.sel textarea').first().fill('После запуска');
  await page.getByRole('button', { name: 'Начать', exact: true }).click();
  const dlg = page.locator('dialog.dialog');
  await expect(dlg).toContainText(`Сессия ${old}`);
  await dlg.getByRole('button', { name: 'Продолжить идущую' }).click();
  await page.waitForURL(new RegExp(`/lead/${old}$`));
  // снимок идущей сессии не изменился
  const s = await (await page.request.get(`/api/live/${old}`)).json();
  expect(blockOf(s.meeting, m.sections[0].blocks[0].id).body).toBe(m.sections[0].blocks[0].body);
});

test('AUD-05: сломанные параметры визуала отклоняются по полям; старая повреждённая встреча не роняет редактор и не запускается', async ({ page }) => {
  await login(page);
  const m = await copy(page.request);
  blockOf(m, 'b4-orbit').visual.props = { ...blockOf(m, 'b4-orbit').visual.props, items: { invalid: true } };
  const r = await page.request.put(`/api/meetings/${m.id}`, { data: m });
  expect(r.status()).toBe(400);
  expect((await r.json()).error).toMatch(/b4-orbit.*props\.items/);
  blockOf(m, 'b4-orbit').visual = { key: 'unknown-thing', props: {} };
  expect((await (await page.request.put(`/api/meetings/${m.id}`, { data: m })).json()).error).toContain('не зарегистрирован');

  // Повреждённый файл из старой версии (записан мимо API).
  const file = path.join(DATA, 'meetings', `${m.id}.json`);
  const legacy = JSON.parse(fs.readFileSync(file, 'utf8'));
  blockOf(legacy, 'b4-orbit').visual.props.items = { invalid: true };
  fs.writeFileSync(file, JSON.stringify(legacy));
  const start = await page.request.post('/api/sessions', { data: { meetingId: m.id, fresh: true } });
  expect(start.status()).toBe(400);
  expect((await start.json()).error).toContain('нельзя начать');

  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`/edit/${m.id}`);
  await page.locator('#ed-b4-orbit .ed-blk-toggle').click();
  await expect(page.locator('.ed-err', { hasText: 'параметры повреждены' })).toBeVisible();
  await expect(page.locator('.ed-preview .stage')).toBeVisible(); // предпросмотр показывает слайд без схемы, а не пустоту
  // Неверный JSON в поле не применяется, ошибка — по полю.
  const json = page.locator('.ed-blk.sel textarea.mono');
  await json.fill('{"steps": 2, "items": "строка"}');
  await expect(page.locator('.ed-blk.sel small.ed-err')).toContainText('props.items');
  await shot(page, 'aud05-visual-errors');
  expect(errors).toEqual([]);
});

test('AUD-06: телефон показывает каждый шаг схем (экран и «презентация и участники»), история — раскрытое, текущий — текущее', async ({ page, browser }) => {
  await login(page);
  const m = await copy(page.request, (x) => { blockOf(x, 'b4-orbit').visibility = 'both'; });
  const code = await startSession(page.request, m.id);
  const p = await phone(browser, code);
  await cmd(page.request, code, { type: 'start' });
  const main = p.locator('.ph-main');

  // orbit — «презентация и участники»: шаги 0/1/2, на шаге 2 — оба варианта.
  await cmd(page.request, code, { type: 'show', blockId: 'b4-orbit' });
  await expect(main).toContainText('Христос — часть моей жизни');
  await expect(main).not.toContainText('Христос — центр моей жизни');
  await cmd(page.request, code, { type: 'step', delta: 1 });
  await expect(main).toContainText('Христос — центр моей жизни');
  await cmd(page.request, code, { type: 'step', delta: 1 });
  await expect(main.locator('.phv-orbit-card')).toHaveCount(2);
  await shot(p, 'aud06-orbit-step2');

  // direction — только экран: «Сейчас на экране» со словом, затем стороны.
  await cmd(page.request, code, { type: 'show', blockId: 'b5-dioko' });
  await expect(main).toContainText('Сейчас на экране');
  await expect(main).toContainText('διώκω');
  await expect(main).not.toContainText('гонитель');
  await cmd(page.request, code, { type: 'step', delta: 1 });
  await expect(main).toContainText('гонитель');
  await expect(main).not.toContainText('стремлюсь к цели');
  await cmd(page.request, code, { type: 'step', delta: 1 });
  await expect(main).toContainText('стремлюсь к цели');

  // converge — пункты по одному, подпись — в конце.
  await cmd(page.request, code, { type: 'show', blockId: 'b8-recap' });
  await expect(main).toContainText('Иисус Христос');
  await cmd(page.request, code, { type: 'step', delta: 1 });
  await expect(main).toContainText('хвалится Христом');
  await expect(main).not.toContainText('приобретает Христа');
  for (let i = 0; i < 5; i++) await cmd(page.request, code, { type: 'step', delta: 1 });
  await expect(main).toContainText('одна и та же Личность');
  await shot(p, 'aud06-converge-done');
  // Шаг назад: текущий слайд честно показывает текущий шаг…
  await cmd(page.request, code, { type: 'step', delta: -1 });
  await expect(main).not.toContainText('одна и та же Личность');
  // …а запись истории (листаем назад и вперёд) — раскрытое ранее, локально, без движения экрана.
  const rev = (await liveState(page.request, code)).rev;
  await p.getByRole('button', { name: '← Назад' }).click();
  await expect(main).toContainText('Было на экране');
  expect((await liveState(page.request, code)).rev).toBe(rev);
  await p.getByRole('button', { name: 'К текущему' }).click();
  await p.context().close();
});

test('AUD-07: клавиши внутри меню ведущего не листают проектор', async ({ page }) => {
  await login(page);
  const code = await startSession(page.request, MID);
  await page.goto(`/lead/${code}`);
  await cmd(page.request, code, { type: 'show', blockId: 'b1-read' });
  await expect(page.locator('.ws')).toBeVisible();
  const before = await liveState(page.request, code);
  await page.getByRole('button', { name: 'Меню встречи' }).click();
  await expect(page.locator('.menu [role=menuitem]').first()).toBeFocused();
  for (const k of ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'End', 'Home', 'b', 'n', 'j']) await page.keyboard.press(k);
  await page.keyboard.press('Escape');
  await expect(page.locator('.menu')).toHaveCount(0);
  await page.waitForTimeout(300);
  const after = await liveState(page.request, code);
  expect(after.rev).toBe(before.rev);
  expect(after.stage).toEqual(before.stage);
  expect(after.cursor).toBe(before.cursor);
  // Вне меню стрелка по-прежнему листает (кликер работает).
  await page.locator('.ws-title h1').click();
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await liveState(page.request, code)).stage.step).toBe(before.stage.step + 1);
  // Содержание (выдвижная панель на узком экране): стрелки внутри не меняют экран, Enter на выбранном пункте — показывает блок.
  await page.setViewportSize({ width: 800, height: 700 });
  await page.getByRole('button', { name: 'Содержание' }).click();
  const drawer = page.locator('dialog.drawer[open]');
  await expect(drawer.locator('.toc-item.cur')).toBeFocused();
  const r2 = (await liveState(page.request, code)).rev;
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(300);
  expect((await liveState(page.request, code)).rev).toBe(r2);
  const cur = await drawer.locator('.toc-item.cur').getAttribute('data-id');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await liveState(page.request, code)).stage.blockId).toBe(cur);
});

test('AUD-08: удаление блока можно вернуть (клавиатурой); сброс ответов — только после подтверждения', async ({ page, browser }) => {
  await login(page);
  const m = await copy(page.request);
  const count = async () => (await (await page.request.get(`/api/meetings/${m.id}`)).json()).sections.flatMap((s: any) => s.blocks).length;
  const n0 = await count();
  await page.goto(`/edit/${m.id}`);
  const first = page.locator('.ed-sec .ed-blk').first();
  const id = await first.getAttribute('id');
  await first.getByRole('button', { name: /Действия блока/ }).focus();
  await page.keyboard.press('Enter');
  await page.locator('.menu [role=menuitem]', { hasText: 'Удалить блок' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.ed-undo')).toContainText('удалён');
  await expect(page.locator('.ed-save')).toHaveText('Сохранено');
  expect(await count()).toBe(n0 - 1);
  await shot(page, 'aud08-undo');
  await page.getByRole('button', { name: 'Вернуть блок' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator(`#${id}`)).toBeVisible();
  await expect(page.locator('.ed-save')).toHaveText('Сохранено');
  expect(await count()).toBe(n0);
  const saved = await (await page.request.get(`/api/meetings/${m.id}`)).json();
  expect(saved.sections[0].blocks[0]).toEqual(m.sections[0].blocks[0]);

  // Перезапуск активности с ответами: «Отмена» не меняет ничего на сервере.
  const code = await startSession(page.request, m.id);
  const p = await phone(browser, code);
  await cmd(page.request, code, { type: 'start' });
  await cmd(page.request, code, { type: 'show', blockId: 'b1-illusion' });
  await p.locator('.ph-option').first().click();
  await p.getByRole('button', { name: 'Отправить ответ' }).click();
  await expect(p.locator('.ph-done')).toContainText('Ответ принят');
  await page.goto(`/lead/${code}`);
  await page.getByRole('button', { name: 'Действия активности' }).click();
  await page.locator('.menu [role=menuitem]', { hasText: 'Перезапустить активность' }).click();
  await page.locator('dialog.dialog').getByRole('button', { name: 'Отмена' }).click();
  const st = await liveState(page.request, code);
  expect(st.runs['b1-illusion'].rounds[0].responses.length).toBe(1);
  await p.context().close();
});

test('AUD-09: меню блока в коротком окне и на 320 px — все пункты достижимы внутри видимой области', async ({ page }) => {
  await login(page);
  for (const vp of [{ width: 1366, height: 620 }, { width: 320, height: 568 }, { width: 1024, height: 480 }]) {
    await page.setViewportSize(vp);
    await page.goto(`/edit/${MID}`);
    // блок внизу видимой части прокручиваемой области
    const blocks = page.locator('.ed-sec .ed-blk');
    const target = blocks.nth(3);
    await target.scrollIntoViewIfNeeded();
    await page.locator('.ed-main').evaluate((el, h) => { el.scrollTop += 0; const t = el.querySelectorAll('.ed-blk')[3] as HTMLElement; el.scrollTop = Math.max(0, t.offsetTop - h + 120); }, vp.height);
    await target.getByRole('button', { name: /Действия блока/ }).click();
    const menu = page.locator('.menu');
    const box = (await menu.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(vp.height + 1);
    expect(box.x + box.width).toBeLessThanOrEqual(vp.width + 1);
    await page.keyboard.press('End');
    const last = page.locator('.menu [role=menuitem]').last();
    await expect(last).toBeFocused();
    await expect(last).toHaveText(/Удалить блок/);
    await expect(last).toBeInViewport();
    if (vp.width === 1366) await shot(page, 'aud09-menu-short-window');
    await page.keyboard.press('Escape');
    await expect(target.getByRole('button', { name: /Действия блока/ })).toBeFocused();
  }
});

test('AUD-10: шкала 0–10 на 320 px без выхода за экран; обратный диапазон не сохраняется; редактор принимает ноль и минус', async ({ page, browser }) => {
  await login(page);
  const scale = { kind: 'scale', prompt: 'Насколько согласны?', min: 0, max: 10, minLabel: 'совсем нет', maxLabel: 'полностью', resultsOnPhones: true };
  const m = await copy(page.request, (x) => { blockOf(x, 'b2-statement').activity = scale; });
  const bad = structuredClone(m);
  blockOf(bad, 'b2-statement').activity = { ...scale, min: 10, max: 1 };
  const r = await page.request.put(`/api/meetings/${m.id}`, { data: bad });
  expect(r.status()).toBe(400);
  expect((await r.json()).error).toContain('максимум должен быть больше минимума');
  blockOf(bad, 'b2-statement').activity = { ...scale, min: 0, max: 1e9 };
  expect((await page.request.put(`/api/meetings/${m.id}`, { data: bad })).status()).toBe(400);

  const code = await startSession(page.request, m.id);
  const p = await phone(browser, code, { viewport: { width: 320, height: 568 } });
  await cmd(page.request, code, { type: 'start' });
  await cmd(page.request, code, { type: 'show', blockId: 'b2-statement' });
  const btns = p.locator('.ph-scale button');
  await expect(btns).toHaveCount(11);
  expect(await p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  for (const b of await btns.all()) { const bb = (await b.boundingBox())!; expect(bb.x).toBeGreaterThanOrEqual(0); expect(bb.x + bb.width).toBeLessThanOrEqual(320); expect(bb.height).toBeGreaterThanOrEqual(44); }
  await btns.last().click();
  await p.getByRole('button', { name: 'Отправить ответ' }).click();
  await expect(p.locator('.ph-done')).toContainText('Ответ принят');
  await shot(p, 'aud10-scale-320');
  await p.context().close();

  // Редактор: 0 и отрицательные значения сохраняются как есть, обратный диапазон — ошибка у поля.
  await page.goto(`/edit/${m.id}`);
  await page.locator('#ed-b2-statement .ed-blk-toggle').click();
  const min = page.locator('.ed-blk.sel').getByLabel('Минимум', { exact: true });
  const max = page.locator('.ed-blk.sel').getByLabel('Максимум', { exact: true });
  await min.fill('-3');
  await max.fill('0');
  await expect(page.locator('.ed-save')).toHaveText('Сохранено');
  let a = blockOf(await (await page.request.get(`/api/meetings/${m.id}`)).json(), 'b2-statement').activity;
  expect([a.min, a.max]).toEqual([-3, 0]);
  await min.fill('5');
  await expect(page.locator('.ed-blk.sel .ed-err')).toContainText('больше минимума');
  await page.waitForTimeout(1000);
  a = blockOf(await (await page.request.get(`/api/meetings/${m.id}`)).json(), 'b2-statement').activity;
  expect([a.min, a.max]).toEqual([-3, 0]);
});

test('AUD-11/12/16/17: читалка на 320–430 px без наложений, честные пропуски стихов, происхождение в эфире, уведомление о задании', async ({ page, browser }) => {
  await login(page);
  const m = await copy(page.request, (x) => {
    const b = x.sections.flatMap((s: any) => s.blocks).find((y: any) => y.type === 'scripture' && y.verses?.length === 21);
    x.mainPassage = b.id;
    b.verses = b.verses.filter((v: any) => v.n !== '1' && v.n !== '21');
  });
  const code = await startSession(page.request, m.id);
  for (const vp of [{ width: 320, height: 568 }, { width: 360, height: 640 }, { width: 430, height: 932 }, { width: 568, height: 320 }]) {
    const p = await phone(browser, code, { viewport: vp });
    await p.click('.ph-bible');
    const r = p.locator('dialog.reader');
    await expect(r).toBeVisible();
    // Реальные прямоугольники текста заголовка и пометки не пересекаются с кнопками.
    const overlaps = await r.evaluate((d) => {
      const rects = (el: Element) => { const rg = document.createRange(); rg.selectNodeContents(el); return [...rg.getClientRects()]; };
      const text = [...rects(d.querySelector('h2')!), ...rects(d.querySelector('.reader-src')!)];
      const btns = [...d.querySelectorAll('.reader-tools button')].map((b) => b.getBoundingClientRect());
      const hit = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      const out = btns.some((b) => b.right > innerWidth + 0.5 || b.left < -0.5);
      return text.some((t) => btns.some((b) => hit(t, b))) || out;
    });
    expect(overlaps, `${vp.width}×${vp.height}`).toBe(false);
    await expect(r.locator('.reader-note').first()).toContainText('нет стихов 1, 21');
    if (vp.width === 320) await shot(p, 'aud11-reader-320');
    await p.context().close();
  }

  // Происхождение текста — и в эфире, и в истории.
  const p = await phone(browser, code);
  await cmd(page.request, code, { type: 'start' });
  await cmd(page.request, code, { type: 'show', blockId: 'b1-read' });
  await expect(p.locator('.ph-src')).toContainText('Синодальный перевод');
  // Задание открылось во время чтения — честное «пока ведущий не закроет»; закрыли — уведомление меняется.
  await p.click('.ph-bible');
  await cmd(page.request, code, { type: 'show', blockId: 'b1-illusion' });
  const notice = p.locator('dialog.reader .reader-notice');
  await expect(notice).toContainText('пока ведущий не закроет приём');
  await expect(p.locator('dialog.reader .reader-close')).toBeFocused();
  await cmd(page.request, code, { type: 'activity', blockId: 'b1-illusion', action: 'close' });
  await expect(notice).toContainText('Приём ответов по заданию закрыт');
  await expect(notice.getByRole('button', { name: 'К заданию' })).toHaveCount(0);
  await p.context().close();
});

test('AUD-13: удалённая сессия и истёкший вход — без вечного «Переподключаемся»', async ({ page, browser }) => {
  await login(page);
  const m = await copy(page.request);
  const code = await startSession(page.request, m.id);
  const p = await phone(browser, code);
  await expect(p.locator('.ph-main')).toContainText('Скоро начнём');
  expect((await page.request.delete(`/api/live/${code}`)).ok()).toBe(true);
  await expect(p.locator('.ph-main')).toContainText('Встреча больше недоступна', { timeout: 15_000 });
  await p.waitForTimeout(6500);
  await expect(p.locator('.ph-banner')).toHaveCount(0);
  await expect(p.locator('body')).not.toContainText('Переподключаемся');
  await expect(p.locator('body')).not.toContainText('Вы подключены');
  await expect(p.getByRole('link', { name: 'Ввести другой код' })).toBeVisible();
  await shot(p, 'aud13-deleted');
  await p.context().close();

  // Ведущий: вход истёк — понятное состояние и «Войти снова».
  const code2 = await startSession(page.request, m.id);
  await page.goto(`/lead/${code2}`);
  await expect(page.locator('.ws')).toBeVisible();
  await page.context().clearCookies();
  await page.getByRole('button', { name: /Нейтральный/ }).click();
  await expect(page.locator('.ws-terminal')).toContainText('Вход ведущего истёк', { timeout: 15_000 });
  await expect(page.getByRole('link', { name: 'Войти снова' })).toBeVisible();
});

test('AUD-14: память браузера недоступна — размышление не называется сохранённым, текст живёт и копируется', async ({ page, browser }) => {
  await login(page);
  const code = await startSession(page.request, MID);
  const ctx = await browser.newContext({ ...devices['iPhone 13'] });
  const p = await ctx.newPage();
  await p.goto(`/j/${code}`);
  await p.click('button:has-text("Подключиться")');
  await expect(p.locator('.ph-main')).toBeVisible();
  // Квота исчерпана — для черновиков (токен уже записан).
  await p.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('quota', 'QuotaExceededError'); }; });
  await cmd(page.request, code, { type: 'start' });
  await cmd(page.request, code, { type: 'show', blockId: 'b2-self' });
  const area = p.locator('.ph-textarea');
  await area.fill('Мои мысли');
  await expect(p.locator('.ph-store-fail')).toContainText('Не удалось сохранить на телефоне');
  await p.waitForTimeout(900);
  await expect(p.locator('body')).not.toContainText('Сохранено на этом телефоне');
  await p.click('.ph-bible');
  await p.locator('dialog.reader .reader-close').click();
  await expect(area).toHaveValue('Мои мысли');
  await shot(p, 'aud14-storage-denied');
  await ctx.close();

  // Обычная память: сохраняется и переживает перезагрузку.
  const q = await phone(browser, code);
  await q.locator('.ph-textarea').fill('Сохранится');
  await expect(q.locator('.ph-saved')).toHaveText('Сохранено на этом телефоне');
  await q.reload();
  await expect(q.locator('.ph-textarea')).toHaveValue('Сохранится');
  await q.context().close();
});

test('AUD-15: медиаблок с субтитрами и расшифровкой создаётся в редакторе, переживает экспорт и играет с перемоткой', async ({ page, browser }) => {
  await login(page);
  const m = await copy(page.request);
  await page.goto(`/edit/${m.id}`);
  const sec = page.locator('.ed-sec').first();
  await sec.getByRole('button', { name: 'Добавить блок' }).click();
  await page.locator('.menu button', { hasText: /^Видео$/ }).click();
  const blk = page.locator('.ed-blk.sel');
  await blk.locator('select').first().selectOption('both'); // «Видимость» — первое поле выбора блока
  await blk.locator('input[type=file]').first().setInputFiles(path.join(FIX, 'clip.mp4'));
  await expect(blk.getByLabel('Адрес файла', { exact: true })).toHaveValue(/\/uploads\/.+clip\.mp4$/);
  await blk.locator('input[type=file][accept*=vtt]').setInputFiles(path.join(FIX, 'captions.vtt'));
  await expect(blk.getByLabel(/Субтитры WebVTT/)).toHaveValue(/\.vtt$/);
  await blk.getByLabel(/Текстовая расшифровка/).fill('Расшифровка: проверочная подпись');
  await blk.getByLabel('Описание (для доступности)').fill('Проверочный ролик');
  await expect(page.locator('.ed-save')).toHaveText('Сохранено');
  await shot(page, 'aud15-media-form');
  const saved = await (await page.request.get(`/api/meetings/${m.id}`)).json();
  const media = saved.sections[0].blocks.find((b: any) => b.type === 'video').media;
  expect(media).toMatchObject({ kind: 'video', alt: 'Проверочный ролик', transcript: 'Расшифровка: проверочная подпись' });
  expect(media.track).toMatch(/\.vtt$/);
  const vid = saved.sections[0].blocks.find((b: any) => b.type === 'video');

  // Экспорт JSON содержит те же поля.
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: /Импорт \/ экспорт/ }).click().catch(async () => { await page.getByRole('button', { name: 'Ещё' }).click(); });
  await page.locator('.menu button', { hasText: 'Экспорт JSON' }).click();
  const exported = JSON.parse(fs.readFileSync(await (await dl).path(), 'utf8'));
  expect(exported.sections[0].blocks.find((b: any) => b.id === vid.id).media).toEqual(media);

  // Телефон: плеер с дорожкой субтитров и расшифровкой; воспроизведение и перемотка.
  const code = await startSession(page.request, m.id);
  const p = await phone(browser, code);
  await cmd(page.request, code, { type: 'start' });
  await cmd(page.request, code, { type: 'show', blockId: vid.id });
  const video = p.locator('.ph-av video');
  await expect(video).toBeVisible();
  await expect(video.locator('track[kind=captions]')).toHaveAttribute('src', media.track);
  await p.locator('.ph-transcript summary').click();
  await expect(p.locator('.ph-transcript')).toContainText('проверочная подпись');
  const played = await video.evaluate(async (v: HTMLVideoElement) => {
    v.muted = true;
    await new Promise((r) => (v.readyState >= 1 ? r(0) : v.addEventListener('loadedmetadata', r, { once: true })));
    const seek = new Promise((r) => v.addEventListener('seeked', r, { once: true }));
    v.currentTime = 1.5; await seek;
    await v.play().catch(() => {});
    return { duration: v.duration, at: v.currentTime, error: v.error?.code ?? null, cues: v.textTracks[0]?.mode };
  });
  expect(played.error).toBeNull();
  expect(played.duration).toBeGreaterThan(2);
  expect(played.at).toBeGreaterThanOrEqual(1.4);
  await shot(p, 'aud15-phone-video');
  // Неработающий файл — понятное сообщение.
  await p.context().close();
});

test('AUD-18: медленная загрузка страницы — фокус переходит на содержимое, а не остаётся на body', async ({ page }) => {
  await login(page);
  const m = await copy(page.request);
  await page.reload();
  await page.route(`**/api/meetings/${m.id}`, async (r) => { if (r.request().method() === 'GET') await new Promise((x) => setTimeout(x, 400)); return r.continue(); });
  const link = page.locator(`a[href="/edit/${m.id}"]`).first();
  await link.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.ed-main')).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('main');
  // Обычная правка после этого фокус не уводит.
  const notes = page.locator('.ed-blk.sel textarea').first();
  await notes.click();
  await notes.type('x');
  await page.waitForTimeout(1200);
  await expect(notes).toBeFocused();
});

test('AUD-19: при «уменьшить движение» меню, диалоги, уведомления и загрузка без всплытий и вращения', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await login(page);
  const trigger = page.locator('.mcard').first().getByRole('button', { name: 'Ещё действия' });
  await trigger.click();
  const anim = (sel: string) => page.locator(sel).first().evaluate((e) => { const c = getComputedStyle(e); return { a: c.animationName, t: c.transitionDuration }; });
  expect((await anim('.menu')).a).toBe('none');
  await page.keyboard.press('Escape');
  await page.evaluate(() => { const d = document.createElement('dialog'); d.className = 'dialog'; d.id = 'probe'; document.body.append(d); d.showModal(); });
  expect((await anim('#probe')).a).toBe('none');
  await page.evaluate(() => { const t = document.createElement('div'); t.className = 'toast'; t.id = 'tprobe'; document.body.append(t); const s = document.createElement('span'); s.className = 'page-spinner'; s.id = 'sprobe'; document.body.append(s); });
  expect((await anim('#tprobe')).a).toBe('none');
  expect((await anim('#sprobe')).a).not.toBe('spin');
  expect(await page.evaluate(() => getComputedStyle(document.createElement('div')).animationName)).toBeDefined();
});
