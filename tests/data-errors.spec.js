'use strict';

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { test, expect } = require('@playwright/test');
const {
  watchPage,
  waitForFonts,
  checkHorizontalOverflow,
  auditContrast,
  openPage,
  readDataSource,
  routeDataScript,
} = require('./helpers');

const ROOT = path.resolve(__dirname, '..');

function lineNumberContaining(source, needle) {
  const index = source.split('\n').findIndex((line) => line.includes(needle));
  if (index === -1) throw new Error(`В Файле данных нет строки с «${needle}»`);
  return index + 1;
}

function createBrokenDataScript() {
  const source = readDataSource();
  const priceLine = lineNumberContaining(source, 'Большая: 300');
  const phoneLine = lineNumberContaining(source, 'Телефон: +7 964 464-00-86');
  const body = source
    .replace('Большая: 300', 'Большая: триста')
    .replace('Телефон: +7 964 464-00-86', 'Телефон:');
  return { body, priceLine, phoneLine };
}

function copySiteWithBrokenData(testInfo) {
  const dir = testInfo.outputPath('broken-site');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  for (const file of ['index.html', 'privacy.html', 'favicon.svg']) {
    fs.copyFileSync(path.join(ROOT, file), path.join(dir, file));
  }
  for (const folder of ['css', 'js', 'assets']) {
    fs.cpSync(path.join(ROOT, folder), path.join(dir, folder), { recursive: true });
  }
  fs.writeFileSync(path.join(dir, 'js', 'data.js'), createBrokenDataScript().body, 'utf8');
  return dir;
}

async function expectErrorScreen(page, { priceLine, phoneLine }) {
  const screen = page.locator('[data-data-error]');
  await expect(screen).toBeVisible();

  const heading = screen.getByRole('heading', { level: 1 });
  await expect(heading).toHaveText('В файле данных есть ошибки');

  const items = screen.locator('[data-data-error-list] > li');
  await expect(items).toHaveCount(2);

  const lines = await items.evaluateAll((elements) =>
    elements.map((element) => {
      const match = /Строка (\d+):/.exec(element.innerText);
      return match ? Number(match[1]) : null;
    }),
  );
  expect(lines).toEqual([phoneLine, priceLine].sort((a, b) => a - b));

  const phoneItem = items.filter({ hasText: `Строка ${phoneLine}:` });
  await expect(phoneItem).toHaveCount(1);
  await expect(phoneItem).toContainText('Не заполнено обязательное поле «Телефон»');
  await expect(phoneItem).toContainText(/Телефон/);

  const priceItem = items.filter({ hasText: `Строка ${priceLine}:` });
  await expect(priceItem).toHaveCount(1);
  await expect(priceItem).toContainText('Неверная цена «триста»');
  await expect(priceItem).toContainText(/целым неотрицательным/i);

  await expect(screen).toContainText('js/data.js');
  await expect(screen).toContainText(/обратитесь к разработчику/i);

  const bodyText = await page.locator('body').innerText();
  expect(bodyText).not.toMatch(/\bundefined\b|NaN/);
}

test.describe('Экран ошибки Файла данных', () => {
  test('главная на сервере показывает русский экран ошибки и не запускает зависимые блоки', async ({
    page,
  }) => {
    const { body, priceLine, phoneLine } = createBrokenDataScript();
    await routeDataScript(page, body);

    const issues = await openPage(page, '/');
    await expectErrorScreen(page, { priceLine, phoneLine });

    await expect(page.locator('#hits, #menu, #addons, #about, #hero')).toHaveCount(0);
    await expect(page.locator('.hit-card, .menu-item, .addons__item')).toHaveCount(0);
    await expect(page.locator('.order-form')).toHaveCount(0);
    await expect(page.locator('[data-cart-open]')).toBeHidden();
    await expect(page.locator('body > footer')).toBeHidden();

    const cartButton = page.locator('[data-cart-open]').first();
    await cartButton.dispatchEvent('click');
    const cartRoot = page.locator('[data-cart-root]');
    expect(
      await cartRoot.evaluate((element) => element.hidden),
      'Корзина не должна инициализироваться при ошибках Файла данных',
    ).toBe(true);

    await checkHorizontalOverflow(page);
    expect(await auditContrast(page), 'контраст экрана ошибки').toEqual([]);

    const origin = new URL(page.url()).origin;
    for (const url of issues.requests) {
      expect(url.startsWith(origin), `внешний запрос: ${url}`).toBe(true);
    }
    expect(issues.consoleErrors, 'ошибки в консоли').toEqual([]);
    expect(issues.failedRequests, 'проваленные запросы').toEqual([]);
  });

  test('страница политики на сервере показывает экран ошибки вместо политики', async ({
    page,
  }) => {
    const { body, priceLine, phoneLine } = createBrokenDataScript();
    await routeDataScript(page, body);

    const issues = await openPage(page, '/privacy.html');
    await expectErrorScreen(page, { priceLine, phoneLine });

    await expect(page.locator('.privacy-page')).toHaveCount(0);
    await expect(page.locator('body > footer')).toBeHidden();

    await checkHorizontalOverflow(page);
    expect(await auditContrast(page), 'контраст экрана ошибки').toEqual([]);

    const origin = new URL(page.url()).origin;
    for (const url of issues.requests) {
      expect(url.startsWith(origin), `внешний запрос: ${url}`).toBe(true);
    }
    expect(issues.consoleErrors, 'ошибки в консоли').toEqual([]);
    expect(issues.failedRequests, 'проваленные запросы').toEqual([]);
  });

  test('если Файл данных не загрузил текст, главная показывает запасную ошибку без исключений', async ({
    page,
  }) => {
    await routeDataScript(page, '// Файл данных пуст\n');

    const issues = await openPage(page, '/');
    const screen = page.locator('[data-data-error]');
    await expect(screen).toBeVisible();
    await expect(screen.locator('[data-data-error-list] > li')).toHaveCount(1);
    await expect(screen).toContainText('Строка 1:');
    await expect(screen).toContainText('Не удалось прочитать Файл данных');
    await expect(screen).toContainText(/обратитесь к разработчику/i);

    const bodyText = await page.locator('body').innerText();
    expect(bodyText).not.toMatch(/\bundefined\b|NaN/);
    expect(issues.consoleErrors, 'ошибки в консоли').toEqual([]);
    expect(issues.failedRequests, 'проваленные запросы').toEqual([]);
  });

  test('экран ошибки открывается с диска (file://) на главной и в политике', async ({
    page,
    context,
  }, testInfo) => {
    const dir = copySiteWithBrokenData(testInfo);
    const { priceLine, phoneLine } = createBrokenDataScript();
    const issues = watchPage(page);

    await context.setOffline(true);

    for (const [file, mainSelector] of [
      ['index.html', '#main'],
      ['privacy.html', '#main'],
    ]) {
      await page.goto(pathToFileURL(path.join(dir, file)).href);
      await page.waitForLoadState('load');
      await waitForFonts(page);

      await expectErrorScreen(page, { priceLine, phoneLine });
      await expect(page.locator(mainSelector)).toBeVisible();
      await expect(page.locator('.hit-card, .menu-item, .addons__item')).toHaveCount(0);
      await expect(page.locator('.order-form')).toHaveCount(0);
      await checkHorizontalOverflow(page);
    }

    for (const url of issues.requests) {
      expect(url.startsWith('file://'), `запрос с диска ожидался, получен: ${url}`).toBe(true);
    }
    expect(issues.consoleErrors, 'ошибки в консоли').toEqual([]);
    expect(issues.failedRequests, 'проваленные запросы').toEqual([]);
  });
});
