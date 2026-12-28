'use strict';

const { test, expect } = require('@playwright/test');
const { readFontState, waitForFonts } = require('./helpers');

const FONT_DELAY_MS = 800;

async function openWithSlowFontNetwork(page, url) {
  await page.route('**/*.woff2', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, FONT_DELAY_MS));
    await route.continue();
  });

  await page.addInitScript(() => {
    window.__layoutShifts = [];
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (!entry.hadRecentInput) window.__layoutShifts.push(entry.value);
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });

  await page.goto(url, { waitUntil: 'domcontentloaded' });
}

async function expectCorrectFontsAtFirstVisiblePaint(page) {
  await expect(page.locator('body')).toBeVisible();

  // К моменту, когда страница становится видимой, фирменные шрифты уже
  // должны быть применены — иначе гость увидит fallback-шрифт и его подмену.
  expect(await readFontState(page)).toEqual({ oswald: true, caveat: true, manrope: true });

  await waitForFonts(page);
  await page.waitForTimeout(100);

  const layoutShifts = await page.evaluate(() => window.__layoutShifts);
  const totalShift = layoutShifts.reduce((sum, value) => sum + value, 0);
  expect(totalShift, 'после первого кадра вёрстка не должна перестраиваться').toBe(0);
}

test.describe('Загрузка шрифтов', () => {
  test('главная страница сразу загружается с фирменными шрифтами без перестройки', async ({
    page,
  }) => {
    await openWithSlowFontNetwork(page, '/');
    await expectCorrectFontsAtFirstVisiblePaint(page);
  });

  test('страница политики сразу загружается с фирменными шрифтами без перестройки', async ({
    page,
  }) => {
    await openWithSlowFontNetwork(page, '/privacy.html');
    await expectCorrectFontsAtFirstVisiblePaint(page);
  });
});
