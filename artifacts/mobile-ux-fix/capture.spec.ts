// Снимки «после» для artifacts/mobile-ux-fix/after. Запуск: скопировать в tests/e2e и `npx playwright test capture` (сервер e2e, .e2e-data).
import { test, expect, devices, type Page } from '@playwright/test';
const OUT = 'artifacts/mobile-ux-fix/after';
const MID = 'v-chem-pravda-brat';
const snap = (p: Page, n: string, full = false) => p.screenshot({ path: `${OUT}/${n}.png`, fullPage: full });

test('capture', async ({ page: leader, browser }) => {
  test.setTimeout(240_000);
  await leader.goto('/login'); await leader.fill('input[type=password]', 'e2e-pass'); await leader.click('button:has-text("Войти")'); await leader.waitForSelector('.mcard');
  const state = await leader.context().storageState();
  const ws = async (w: number, h = 844) => { const c = await browser.newContext({ ...devices['iPhone 13'], viewport: { width: w, height: h }, storageState: state }); return c.newPage(); };

  for (const w of [320, 360, 390, 430]) {
    const p = await ws(w);
    await p.goto('/'); await p.locator('.mcard').first().waitFor(); await snap(p, `library-${w}`);
    await p.goto(`/m/${MID}`); await p.locator('#main .meet-head').waitFor(); await snap(p, `outline-${w}`);
    await p.goto(`/edit/${MID}`); await p.locator('.ed-sec').first().waitFor(); await snap(p, `editor-${w}`);
    await p.context().close();
  }
  const p = await ws(390);
  await p.goto('/'); await p.locator('.mcard').first().waitFor();
  await p.click('.lib-filters-toggle'); await snap(p, 'library-filters-open-390');
  await p.click('button:has-text("Создать")'); await snap(p, 'create-390');
  await p.click('dialog button:has-text("Импорт конспекта")'); await snap(p, 'import-390');
  await p.goto(`/edit/${MID}`); await p.locator('.ed-sec').first().waitFor();
  await p.click('button:has-text("Сведения и оформление")'); await snap(p, 'editor-meta-390');
  await p.goto(`/m/${MID}`); await p.locator('.meet-head').waitFor();
  await p.click('button:has-text("Читать текст")'); await expect(p.locator('dialog.reader .reader-text p').first()).toBeVisible(); await snap(p, 'outline-reader-390');
  await p.goto(`/preview/${MID}`); await p.locator('.pv-bar').waitFor(); await snap(p, 'preview-390');

  const { code } = await (await leader.request.post('/api/sessions', { data: { meetingId: MID, fresh: true } })).json();
  const cmd = (c: object) => leader.request.post(`/api/live/${code}/cmd`, { data: c });
  await p.goto(`/lead/${code}`); await p.locator('.ws-mobilebar').waitFor(); await snap(p, 'leader-390');
  await p.click('.ws-panes button:has-text("Экран и ответы")'); await snap(p, 'leader-controls-390');
  await leader.setViewportSize({ width: 1440, height: 900 }); await leader.goto(`/lead/${code}`); await leader.locator('.fx-top').waitFor(); await snap(leader, 'leader-1440');

  const ph = await (await browser.newContext({ ...devices['iPhone 13'] })).newPage();
  await ph.goto(`/j/${code}`); await snap(ph, 'phone-welcome');
  await ph.click('button:has-text("Подключиться")'); await ph.locator('.ph-main').waitFor(); await snap(ph, 'phone-wait');
  await ph.click('.ph-bible'); await expect(ph.locator('.reader-text p').first()).toBeVisible(); await snap(ph, 'phone-reader');
  await ph.click('.reader-close');
  await cmd({ type: 'start' });
  const show = async (id: string, name: string, wait = 600) => { await cmd({ type: 'show', blockId: id }); await ph.waitForTimeout(wait); await snap(ph, name); };
  await show('b1-read', 'phone-scripture');
  await show('b1-illusion', 'phone-poll');
  await show('b3-head', 'phone-ledger-section', 1200);
  await show('b5-head', 'phone-track-section', 1200);
  await show('b4-orbit', 'phone-orbit');
  for (let i = 0; i < 3; i++) await cmd({ type: 'step', delta: 1 });
  await ph.waitForTimeout(500); await snap(ph, 'phone-orbit-revealed');
  await show('b5-dioko', 'phone-direction');
  for (let i = 0; i < 3; i++) await cmd({ type: 'step', delta: 1 });
  await ph.waitForTimeout(500); await snap(ph, 'phone-direction-revealed');
  await show('b3-sort', 'phone-sort-top');
  await ph.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await snap(ph, 'phone-sort-bottom');
  await ph.locator('.ph-bible').evaluate((e: HTMLElement) => e.click());
  await cmd({ type: 'show', blockId: 'b2-self' }); await ph.waitForTimeout(400);
  await show('b4-statement', 'phone-reader-task-notice');
  await ph.click('dialog.reader button:has-text("К заданию")');
  await show('b2-self', 'phone-reflection');
  await cmd({ type: 'pause' }); await ph.waitForTimeout(400); await snap(ph, 'phone-paused');
  await cmd({ type: 'resume' });
  await ph.context().setOffline(true); await ph.waitForTimeout(400); await snap(ph, 'phone-offline'); await ph.context().setOffline(false);
  await cmd({ type: 'end' }); await ph.waitForTimeout(600); await snap(ph, 'phone-ended');
});
