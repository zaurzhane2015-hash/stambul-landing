'use strict';

const { expect } = require('@playwright/test');

const EXPECTED = {
  title: 'Стамбул — шаурма в Адыгейске',
  phoneDisplay: '+7 964 464-00-86',
  phoneHref: 'tel:+79644640086',
  address: 'Республика Адыгея, Адыгейск, проспект Ленина',
  hours: 'пн–пт 10:00–22:00, сб–вс выходной',
};

/**
 * Собирает всё, что гость не должен видеть при загрузке страницы:
 * ошибки консоли, исключения, проваленные запросы и ответы 4xx/5xx.
 */
function watchPage(page) {
  const issues = { consoleErrors: [], failedRequests: [], requests: [] };

  page.on('console', (message) => {
    if (message.type() === 'error') issues.consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => {
    issues.consoleErrors.push(String(error && error.stack ? error.stack : error));
  });
  page.on('requestfailed', (request) => {
    const failure = request.failure();
    issues.failedRequests.push(
      `${request.method()} ${request.url()} — ${failure ? failure.errorText : 'failed'}`,
    );
  });
  page.on('response', (response) => {
    if (response.status() >= 400) {
      issues.failedRequests.push(`${response.status()} ${response.url()}`);
    }
  });
  page.on('request', (request) => {
    issues.requests.push(request.url());
  });

  return issues;
}

async function waitForFonts(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
}

async function readFontState(page) {
  return page.evaluate(() => ({
    oswald: document.fonts.check('700 48px Oswald'),
    caveat: document.fonts.check('600 32px Caveat'),
    manrope: document.fonts.check('400 16px Manrope'),
  }));
}

async function checkHorizontalOverflow(page) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    innerWidth: window.innerWidth,
  }));
  expect(metrics.scrollWidth, `горизонтальная прокрутка: ${JSON.stringify(metrics)}`).toBeLessThanOrEqual(
    metrics.clientWidth + 1,
  );
}

async function openHome(page) {
  const issues = watchPage(page);
  await page.goto('/');
  await page.waitForLoadState('load');
  await waitForFonts(page);
  return issues;
}

async function expectImageLoaded(image, src) {
  await image.scrollIntoViewIfNeeded();
  await expect
    .poll(async () => image.evaluate((element) => element.complete && element.naturalWidth > 0), {
      message: `изображение ${src} не загрузилось после прокрутки`,
    })
    .toBe(true);
}

module.exports = {
  EXPECTED,
  watchPage,
  waitForFonts,
  readFontState,
  checkHorizontalOverflow,
  openHome,
  expectImageLoaded,
};
