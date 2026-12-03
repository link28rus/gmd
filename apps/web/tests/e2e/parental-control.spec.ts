import { expect, test, type Page } from '@playwright/test';

const accessToken = 'parental-control-test';
const user = { id: 'parent', email: 'parent@example.test', name: 'Родитель', locale: 'ru' };
const family = { id: 'family', name: 'Тестовая семья' };
const childId = 'child-sasha';

async function mockFamily(page: Page) {
  await page.route('**/api/me', (route) => route.fulfill({ json: { requiresConsent: false } }));
  await page.route('**/api/auth/refresh', (route) =>
    route.fulfill({ json: { accessToken, user, family } }),
  );
  await page.route('**/api/children', (route) =>
    route.fulfill({
      json: {
        children: [
          { id: 'child-dima', name: 'Дима' },
          { id: childId, name: 'Саша' },
        ],
      },
    }),
  );
  await page.route(`**/api/children/${childId}/app-control/**`, (route) => {
    const url = new URL(route.request().url());
    const operation = url.pathname.split('/app-control/')[1];
    if (operation === 'usage') {
      const week = url.searchParams.get('range') === 'week';
      const yesterday = url.searchParams.get('date') === 'yesterday';
      const byHour = Array<number>(week ? 7 : 24).fill(0);
      if (week) byHour[6] = 2760;
      else if (!yesterday) {
        byHour[10] = 30;
        byHour[13] = 2730;
      }
      return route.fulfill({
        json: {
          range: week ? 'week' : 'day',
          result: {
            totalSeconds: yesterday ? 0 : 2760,
            byHour,
            byPackage: [],
            byCategory: { games: yesterday ? 0 : 2760 },
            vsAverage: null,
          },
        },
      });
    }
    const emptyLists = {
      'installed-apps': { apps: [] },
      'app-rules': { rules: [] },
      schedules: { schedules: [] },
    };
    const status = {
      reportedAt: '2026-12-03T04:44:00Z',
      usageReportedAt: '2026-12-03T04:44:00Z',
      accessibility: true,
      usageStats: true,
      timezone: 'Asia/Vladivostok',
      applied: true,
    };
    if (operation === 'status') return route.fulfill({ json: status });
    if (operation === 'block-sessions/active') return route.fulfill({ body: 'null' });
    if (operation in emptyLists) {
      return route.fulfill({ json: emptyLists[operation as keyof typeof emptyLists] });
    }
    return route.abort();
  });
}

test('в кабинете имя остаётся в шапке, а блокировка и статистика читаются по порядку', async ({
  page,
}) => {
  await mockFamily(page);
  await page.addInitScript(
    ({ accessToken, user, family }) => {
      localStorage.setItem(
        'gmd-auth',
        JSON.stringify({ state: { accessToken, user, family }, version: 0 }),
      );
    },
    { accessToken, user, family },
  );
  await page.goto(`/cabinet/children/${childId}/parental-control`);

  const title = page.getByRole('heading', { name: /Родительский контроль.*Саша/ });
  await expect(title).toBeVisible();
  await expect(page.getByText('Дима', { exact: true })).toHaveCount(0);
  const block = page.getByRole('button', { name: 'Заблокировать приложения' });
  const stats = page.getByRole('region', { name: 'Экранное время' });
  await expect(stats.getByText('46 мин', { exact: true }).first()).toBeVisible();
  await expect(stats.getByText('Игры')).toBeVisible();
  await expect(stats.getByText(/Последний отчёт/)).toBeVisible();
  expect((await block.boundingBox())!.y).toBeLessThan((await stats.boundingBox())!.y);

  const bar = stats.getByRole('button', { name: /10:00.*30 сек/ });
  expect((await bar.locator('span').boundingBox())!.height).toBeGreaterThan(1);
  await bar.focus();
  await expect(stats.getByText(/10:00.*30 сек/)).toBeVisible();

  await stats.getByRole('button', { name: 'Вчера' }).click();
  await expect(stats.getByText('За этот период нет записей')).toBeVisible();
  await expect(stats.getByRole('button', { name: /10:00/ })).toHaveCount(0);

  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  expect((await title.boundingBox())!.y).toBeGreaterThanOrEqual(0);
});

test('встроенный маршрут показывает недельный график и закрывается через мост приложения', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await mockFamily(page);
  const bridgeMessages: unknown[] = [];
  await page.exposeFunction('recordBridgeMessage', (message: unknown) =>
    bridgeMessages.push(message),
  );
  await page.addInitScript(() => {
    const host = window as unknown as {
      PeriscopHost: { postMessage: (message: string) => void };
      recordBridgeMessage: (message: string) => void;
    };
    host.PeriscopHost = { postMessage: (message) => host.recordBridgeMessage(message) };
  });
  const hash = new URLSearchParams({
    t: accessToken,
    u: user.id,
    e: user.email,
    f: family.id,
    fn: family.name,
  });
  await page.goto(`/embed/parental-control/${childId}#${hash}`);

  const stats = page.getByRole('region', { name: 'Экранное время' });
  await stats.getByRole('button', { name: '7 дней' }).click();
  const weekBar = stats.getByRole('button', { name: /46 мин/ });
  expect((await weekBar.locator('span').boundingBox())!.height).toBeGreaterThan(1);
  await weekBar.click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);

  await page.getByRole('button', { name: 'Закрыть', exact: true }).click();
  await expect.poll(() => bridgeMessages).toEqual(['close']);
});
