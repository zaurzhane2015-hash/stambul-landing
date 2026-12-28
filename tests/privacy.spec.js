'use strict';

const path = require('path');
const { pathToFileURL } = require('url');
const { test, expect } = require('@playwright/test');
const {
  EXPECTED,
  MIN_TOUCH_TARGET,
  watchPage,
  waitForFonts,
  readFontState,
  checkHorizontalOverflow,
  openPage,
  expectVisibleFocus,
  auditContrast,
} = require('./helpers');

const ROOT = path.resolve(__dirname, '..');
const PRIVACY_FILE_URL = pathToFileURL(path.join(ROOT, 'privacy.html')).href;
const POLICY_TITLE = 'Политика обработки персональных данных — Стамбул';
const POLICY_HEADING = 'Политика обработки персональных данных';
const POLICY_DATE = '28.12.2026';

async function openPrivacy(page) {
  return openPage(page, '/privacy.html');
}

test.describe('Страница политики обработки персональных данных', () => {
  test('загружается без ошибок и внешних запросов, с корректными метатегами и структурой', async ({
    page,
  }) => {
    const issues = await openPrivacy(page);

    await expect(page).toHaveTitle(POLICY_TITLE);
    await expect(page.locator('html')).toHaveAttribute('lang', 'ru');

    const meta = await page.evaluate(() => {
      const read = (selector) => {
        const element = document.querySelector(selector);
        return element ? element.getAttribute('content') : null;
      };
      return {
        description: read('meta[name="description"]'),
        ogTitle: read('meta[property="og:title"]'),
        ogDescription: read('meta[property="og:description"]'),
        twitterTitle: read('meta[name="twitter:title"]'),
        twitterDescription: read('meta[name="twitter:description"]'),
      };
    });

    expect(meta.description).toBeTruthy();
    expect(meta.description).toMatch(/политик|персональн/i);
    expect(meta.description).not.toMatch(/шаурм/i);
    expect(meta.ogTitle).toBe(POLICY_TITLE);
    expect(meta.ogDescription).toBe(meta.description);
    expect(meta.twitterTitle).toBe(POLICY_TITLE);
    expect(meta.twitterDescription).toBe(meta.description);
    await expect(page).not.toHaveTitle(/шаурм/i);

    const structure = await page.evaluate(() => {
      const headings = Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6')).map(
        (element) => ({
          level: Number(element.tagName.slice(1)),
          text: (element.textContent || '').trim().replace(/\s+/g, ' '),
        }),
      );
      return {
        header: document.querySelectorAll('body > header').length,
        main: document.querySelectorAll('body > main').length,
        footer: document.querySelectorAll('body > footer').length,
        headings,
      };
    });

    expect(structure.header).toBe(1);
    expect(structure.main).toBe(1);
    expect(structure.footer).toBe(1);
    expect(structure.headings[0]).toEqual({ level: 1, text: POLICY_HEADING });
    expect(structure.headings.filter((heading) => heading.level === 1)).toHaveLength(1);
    let previousLevel = 0;
    for (const heading of structure.headings) {
      expect(heading.text).toBeTruthy();
      expect(
        heading.level,
        `пропуск уровня заголовков перед «${heading.text}»`,
      ).toBeLessThanOrEqual(previousLevel + 1);
      previousLevel = heading.level;
    }

    expect(await page.evaluate(() => document.fonts.status)).toBe('loaded');
    expect(await readFontState(page)).toEqual({ oswald: true, caveat: true, manrope: true });

    const externalAssets = await page.evaluate(() =>
      Array.from(document.querySelectorAll('script[src], link[href], img[src]'))
        .map((element) => element.getAttribute('src') || element.getAttribute('href'))
        .filter((value) => /^(?:https?:)?\/\//.test(value || '')),
    );
    expect(externalAssets).toEqual([]);

    const externalLinks = await page.evaluate(() =>
      Array.from(document.querySelectorAll('a[href]'))
        .map((element) => element.getAttribute('href') || '')
        .filter((href) => /^(?:https?:)?\/\//.test(href)),
    );
    expect(externalLinks).toEqual([]);

    const origin = new URL(page.url()).origin;
    for (const url of issues.requests) {
      expect(url.startsWith(origin), `внешний запрос: ${url}`).toBe(true);
    }
    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('содержит обязательные разделы, дату редакции и не содержит выдуманных реквизитов или пометки «шаблон»', async ({
    page,
  }) => {
    const issues = await openPrivacy(page);
    const mainText = (await page.locator('main').innerText()).replace(/\s+/g, ' ');
    const fullText = (await page.locator('body').innerText()).replace(/\s+/g, ' ');

    const requiredPatterns = [
      ['общие положения', /общие положения/i],
      ['дата редакции', new RegExp(POLICY_DATE.replace(/\./g, '\\.'))],
      ['оператор', /владелец заведения\s+[„«"]Стамбул[“»"]/i],
      ['имя', /имя/i],
      ['телефон', /телефон/i],
      ['адрес доставки', /адрес доставки/i],
      ['комментарий', /комментарий/i],
      ['цели', /оформление и передача заказа/i],
      ['связь по заказу', /связь с гостем по заказу/i],
      ['правовые основания', /правовые основания/i],
      ['статичный сайт', /статичен/i],
      ['не отправляются на сервер', /не отправляются на сервер/i],
      ['текст заказа в браузере', /текст заказа формируется.*в браузере/i],
      ['передача самим гостем', /передаётся самим гостем/i],
      ['мессенджер MAX', /\bMAX\b/],
      ['мессенджер Telegram', /\bTelegram\b/],
      ['мессенджер WhatsApp', /\bWhatsApp\b/],
      ['оператор получает в мессенджере', /оператор получает сообщение.*в мессенджере/i],
      ['отсутствие cookie', /не использует файлы cookie/i],
      ['отсутствие аналитики и трекеров', /трекеры/i],
      ['localStorage только состав Корзины', /localStorage хранит только состав Корзины/i],
      ['сроки хранения и уничтожения', /сроки хранения и порядок уничтожения/i],
      ['права субъекта', /права субъекта персональных данных/i],
      ['порядок обращения', /порядок обращения/i],
      ['порядок изменения политики', /порядок изменения политики/i],
    ];
    for (const [label, pattern] of requiredPatterns) {
      expect(mainText, `отсутствует содержание: ${label}`).toMatch(pattern);
    }

    const forbiddenPatterns = [
      ['ИНН', /\bинн\b/i],
      ['ОГРН', /\bогрн/i],
      ['ФИО', /\bфио\b/i],
      ['email', /e-?mail|электронн\S*\s+почт/i],
      ['адрес электронной почты', /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i],
      ['пометка «шаблон»', /шаблон/i],
    ];
    for (const [label, pattern] of forbiddenPatterns) {
      expect(fullText, `лишнее упоминание (${label})`).not.toMatch(pattern);
    }

    const footer = page.locator('footer#contacts');
    await expect(footer).toContainText(EXPECTED.address);
    await expect(footer).toContainText(EXPECTED.hours);
    const footerPhone = footer.locator('a[href^="tel:"]');
    await expect(footerPhone).toHaveText(EXPECTED.phoneDisplay);
    await expect(footerPhone).toHaveAttribute('href', EXPECTED.phoneHref);

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('подставляет название, адрес, телефон и часы из конфигурации', async ({ page }) => {
    const customConfig = {
      name: 'Босфор',
      phone: '+7 900 000-00-00',
      whatsapp: '79000000000',
      telegramUsername: '',
      maxProfileUrl: '',
      address: 'Тестовый адрес, 1',
      hours: 'ежедневно 09:00–21:00',
    };
    await page.route('**/js/config.js', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/javascript; charset=utf-8',
        body: `window.STAMBUL_CONFIG = ${JSON.stringify(customConfig)};`,
      }),
    );

    const issues = await openPrivacy(page);
    const expectedTitle = `Политика обработки персональных данных — ${customConfig.name}`;

    await expect(page).toHaveTitle(expectedTitle);
    const meta = await page.evaluate(() => ({
      description: document.querySelector('meta[name="description"]').content,
      ogTitle: document.querySelector('meta[property="og:title"]').content,
      ogSiteName: document.querySelector('meta[property="og:site_name"]').content,
      twitterTitle: document.querySelector('meta[name="twitter:title"]').content,
    }));
    expect(meta.ogTitle).toBe(expectedTitle);
    expect(meta.twitterTitle).toBe(expectedTitle);
    expect(meta.ogSiteName).toBe(customConfig.name);
    expect(meta.description).toContain(`«${customConfig.name}»`);
    expect(meta.description).not.toMatch(/шаурм|стамбул/i);

    const bodyText = await page.locator('body').innerText();
    expect(bodyText).toContain(`владелец заведения „${customConfig.name}“`);
    expect(bodyText).toContain(customConfig.address);
    expect(bodyText).toContain(customConfig.phone);
    expect(bodyText).toContain(customConfig.hours);
    expect(bodyText).not.toMatch(/стамбул/i);
    expect(bodyText).not.toContain(EXPECTED.phoneDisplay);
    expect(bodyText).not.toContain(EXPECTED.address);
    expect(bodyText).not.toContain(EXPECTED.hours);

    const telLinks = await page.locator('a[href^="tel:"]').evaluateAll((elements) =>
      elements.map((element) => ({
        href: element.getAttribute('href'),
        text: element.textContent.trim(),
      })),
    );
    expect(telLinks.length).toBeGreaterThanOrEqual(2);
    for (const link of telLinks) {
      expect(link.href).toBe('tel:+79000000000');
      expect(link.text).toBe(customConfig.phone);
    }

    const logoLabels = await page.locator('.logo').evaluateAll((links) =>
      links.map((link) => link.getAttribute('aria-label')),
    );
    expect(logoLabels).toEqual([
      `${customConfig.name} — на главную страницу`,
      `${customConfig.name} — на главную страницу`,
    ]);

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('логотип ведёт на главную страницу', async ({ page }) => {
    const issues = await openPrivacy(page);
    const headerLogo = page.locator('body > header .logo');
    await expect(headerLogo).toHaveAttribute('href', 'index.html');
    await headerLogo.click();
    await page.waitForLoadState('load');
    await expect(page).toHaveURL(/\/index\.html$/);
    await expect(page).toHaveTitle(EXPECTED.title);

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('работает офлайн при открытии с диска (file://)', async ({ page, context }) => {
    const issues = watchPage(page);
    await context.setOffline(true);
    await page.goto(PRIVACY_FILE_URL);
    await page.waitForLoadState('load');
    await waitForFonts(page);

    await expect(page).toHaveTitle(POLICY_TITLE);
    await expect(page.locator('h1')).toHaveCount(1);
    expect(await page.evaluate(() => document.fonts.status)).toBe('loaded');
    expect(await readFontState(page)).toEqual({ oswald: true, caveat: true, manrope: true });

    const footer = page.locator('footer#contacts');
    await expect(footer).toContainText(EXPECTED.address);
    await expect(footer.locator('a[href^="tel:"]')).toHaveText(EXPECTED.phoneDisplay);
    await checkHorizontalOverflow(page);

    for (const url of issues.requests) {
      expect(url.startsWith('file://'), `офлайн-страница не должна обращаться в сеть: ${url}`).toBe(
        true,
      );
    }
    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('не переполняется, читаема и имеет контраст не ниже 4.5:1', async ({ page }) => {
    const issues = await openPrivacy(page);
    const viewport = page.viewportSize();

    await checkHorizontalOverflow(page);

    const blocks = [
      ['шапка', 'body > header'],
      ['основное содержимое', 'main'],
      ['футер', 'body > footer'],
    ];
    for (const [label, selector] of blocks) {
      const metrics = await page.locator(selector).evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return {
          left: rect.left,
          right: rect.right,
          scrollWidth: element.scrollWidth,
          clientWidth: element.clientWidth,
        };
      });
      expect(metrics.left, `${label}: левая граница`).toBeGreaterThanOrEqual(-1);
      expect(metrics.right, `${label}: правая граница`).toBeLessThanOrEqual(viewport.width + 1);
      expect(metrics.scrollWidth, `${label}: переполнение`).toBeLessThanOrEqual(
        metrics.clientWidth + 1,
      );
    }

    if (viewport.width <= 768) {
      const headerLinks = page.locator('body > header a[href]');
      const count = await headerLinks.count();
      for (let index = 0; index < count; index += 1) {
        const box = await headerLinks.nth(index).boundingBox();
        expect(box.height, `высота ссылки в шапке №${index + 1}`).toBeGreaterThanOrEqual(
          MIN_TOUCH_TARGET,
        );
        expect(box.x + box.width, `правая граница ссылки в шапке №${index + 1}`).toBeLessThanOrEqual(
          viewport.width + 1,
        );
      }
    }

    const contrastProblems = await auditContrast(page);
    expect(
      contrastProblems,
      `низкий контраст на странице политики: ${JSON.stringify(contrastProblems)}`,
    ).toEqual([]);

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('все ссылки доступны по Tab, имеют понятные подписи и видимый фокус', async ({ page }) => {
    const issues = await openPrivacy(page);

    const links = await page.locator('a[href]').evaluateAll((elements) =>
      elements.map((element) => ({
        href: element.getAttribute('href'),
        label: (element.getAttribute('aria-label') || element.textContent || '').trim(),
      })),
    );
    expect(links.length).toBe(9);
    for (const link of links) {
      expect(link.label.length, `пустая подпись у ссылки ${link.href}`).toBeGreaterThan(2);
    }

    const tabSequence = [
      ['skip-link', page.locator('.skip-link')],
      ['логотип в шапке', page.locator('body > header .logo')],
      ['кнопка «На главную» в шапке', page.locator('body > header .privacy-back')],
      ['телефон в разделе оператора', page.locator('section[aria-labelledby="policy-operator"] a[href^="tel:"]')],
      ['телефон в разделе прав', page.locator('section[aria-labelledby="policy-rights"] a[href^="tel:"]')],
      ['кнопка «Вернуться на главную»', page.locator('.privacy-page__actions a[href="index.html"]')],
      ['логотип в футере', page.locator('footer .logo')],
      ['телефон в футере', page.locator('footer a[href^="tel:"]')],
      ['ссылка «На главную» в футере', page.locator('footer .site-footer__link')],
    ];

    for (const [label, locator] of tabSequence) {
      await page.keyboard.press('Tab');
      await expect(locator, `порядок Tab: ${label}`).toBeFocused();
      await expectVisibleFocus(locator, label);
    }

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });
});
