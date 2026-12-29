'use strict';

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { test, expect } = require('@playwright/test');
const {
  EXPECTED,
  watchPage,
  waitForFonts,
  readFontState,
  checkHorizontalOverflow,
  openHome,
  expectImageLoaded,
  expectVisibleFocus,
} = require('./helpers');

const ROOT = path.resolve(__dirname, '..');
const INDEX_FILE_URL = pathToFileURL(path.join(ROOT, 'index.html')).href;

test.describe('Загрузка и каркас страницы', () => {
  test('открывается без ошибок, внешних запросов и горизонтальной прокрутки', async ({ page }) => {
    const issues = await openHome(page);

    await expect(page).toHaveTitle(EXPECTED.title);
    await expect(page.locator('html')).toHaveAttribute('lang', 'ru');

    const description = page.locator('meta[name="description"]');
    await expect(description).toHaveCount(1);
    const descriptionContent = await description.getAttribute('content');
    expect(descriptionContent).toBeTruthy();
    expect(descriptionContent.length).toBeGreaterThan(40);
    expect(descriptionContent).toMatch(/[А-Яа-яЁё]/);

    const headings = page.locator('h1');
    await expect(headings).toHaveCount(1);
    await expect(headings.first()).toBeVisible();
    const h1Text = (await headings.first().innerText()).trim();
    expect(h1Text.length).toBeGreaterThan(0);

    await checkHorizontalOverflow(page);

    const images = await page.locator('img').evaluateAll((elements) =>
      elements.map((element) => ({
        src: element.getAttribute('src'),
        alt: element.getAttribute('alt'),
        width: element.getAttribute('width'),
        height: element.getAttribute('height'),
        loading: element.getAttribute('loading'),
        naturalWidth: element.naturalWidth,
        naturalHeight: element.naturalHeight,
        complete: element.complete,
      })),
    );
    expect(images.length).toBeGreaterThan(0);
    for (const image of images) {
      expect(image.src, 'у изображения должен быть локальный src').toBeTruthy();
      expect(image.src).not.toMatch(/^https?:\/\//);
      expect(image.alt, `alt у ${image.src}`).toBeTruthy();
      expect(image.alt.trim().length, `alt у ${image.src}`).toBeGreaterThan(2);
      expect(image.alt, `alt у ${image.src} должен быть на русском`).toMatch(/[А-Яа-яЁё]/);
      expect(Number(image.width), `width у ${image.src}`).toBeGreaterThan(0);
      expect(Number(image.height), `height у ${image.src}`).toBeGreaterThan(0);
      if (image.loading !== 'lazy') {
        expect(image.complete, `изображение ${image.src} не догрузилось`).toBe(true);
        expect(image.naturalWidth, `изображение ${image.src} не загрузилось`).toBeGreaterThan(0);
      }
    }

    const imageCount = images.length;
    for (let index = 0; index < imageCount; index += 1) {
      await expectImageLoaded(page.locator('img').nth(index), images[index].src);
    }

    expect(await page.evaluate(() => document.fonts.status)).toBe('loaded');
    expect(await readFontState(page)).toEqual({ oswald: true, caveat: true, manrope: true });

    const origin = new URL(page.url()).origin;
    for (const url of issues.requests) {
      expect(url.startsWith(origin), `внешний запрос: ${url}`).toBe(true);
    }
    expect(issues.consoleErrors, 'ошибки в консоли').toEqual([]);
    expect(issues.failedRequests, 'проваленные запросы').toEqual([]);
  });

  test('подключены метатеги, favicon и Open Graph/Twitter', async ({ page }) => {
    await openHome(page);

    const meta = await page.evaluate(() => {
      const read = (selector) => {
        const element = document.querySelector(selector);
        return element ? element.getAttribute(element.tagName === 'LINK' ? 'href' : 'content') : null;
      };
      return {
        description: read('meta[name="description"]'),
        iconHref: read('link[rel~="icon"]'),
        ogTitle: read('meta[property="og:title"]'),
        ogDescription: read('meta[property="og:description"]'),
        ogType: read('meta[property="og:type"]'),
        ogImage: read('meta[property="og:image"]'),
        twitterCard: read('meta[name="twitter:card"]'),
        twitterTitle: read('meta[name="twitter:title"]'),
        twitterDescription: read('meta[name="twitter:description"]'),
        twitterImage: read('meta[name="twitter:image"]'),
      };
    });

    expect(meta.description).toBeTruthy();
    expect(meta.iconHref).toBeTruthy();
    expect(meta.iconHref).not.toMatch(/^https?:\/\//);
    expect(meta.ogTitle).toBe(EXPECTED.title);
    expect(meta.ogDescription).toBeTruthy();
    expect(meta.ogType).toBe('website');
    expect(meta.ogImage).toBeTruthy();
    expect(meta.ogImage).not.toMatch(/^https?:\/\//);
    expect(meta.twitterCard).toBe('summary_large_image');
    expect(meta.twitterTitle).toBe(EXPECTED.title);
    expect(meta.twitterDescription).toBeTruthy();
    expect(meta.twitterImage).toBeTruthy();
    expect(meta.twitterImage).not.toMatch(/^https?:\/\//);

    for (const asset of [meta.iconHref, meta.ogImage]) {
      const assetUrl = new URL(asset, page.url()).href;
      const response = await page.request.get(assetUrl);
      expect(response.ok(), `локальный ассет не найден: ${asset}`).toBe(true);
      const contentType = response.headers()['content-type'] || '';
      if (asset === meta.iconHref) {
        expect(contentType).toMatch(/svg|icon/);
      } else {
        expect(contentType).toMatch(/^image\//);
      }
    }
  });

  test('на странице нет ссылок на соцсети', async ({ page }) => {
    await openHome(page);

    const links = await page.locator('a[href]').evaluateAll((elements) =>
      elements.map((element) => element.getAttribute('href')),
    );
    const socialPattern =
      /(vk\.com|vk\.ru|instagram\.com|facebook\.com|ok\.ru|tiktok\.com|youtube\.com|twitter\.com|x\.com)/i;
    for (const href of links) {
      expect(href, 'ссылка на соцсеть').not.toMatch(socialPattern);
    }
  });

  test('открывается напрямую с диска (file://)', async ({ page }) => {
    const issues = watchPage(page);
    await page.goto(INDEX_FILE_URL);
    await page.waitForLoadState('load');
    await waitForFonts(page);

    await expect(page).toHaveTitle(EXPECTED.title);
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('h1')).toBeVisible();

    const heroImage = page.locator('img[data-hero-image]');
    await expect(heroImage).toBeVisible();
    expect(
      await heroImage.evaluate((image) => image.complete && image.naturalWidth > 0),
      'hero-фото не загрузилось с диска',
    ).toBe(true);

    const phone = page.locator('footer a[href^="tel:"]');
    await expect(phone).toHaveText(EXPECTED.phoneDisplay);
    await expect(phone).toHaveAttribute('href', EXPECTED.phoneHref);
    await expect(page.locator('footer')).toContainText(EXPECTED.address);
    await expect(page.locator('footer')).toContainText(EXPECTED.hours);

    expect(await readFontState(page)).toEqual({ oswald: true, caveat: true, manrope: true });

    for (const url of issues.requests) {
      expect(url.startsWith('file://'), `страница с диска не должна обращаться в сеть: ${url}`).toBe(true);
    }

    await checkHorizontalOverflow(page);
    expect(issues.consoleErrors, 'ошибки в консоли').toEqual([]);
    expect(issues.failedRequests, 'проваленные запросы').toEqual([]);
  });
});

test.describe('Шапка и навигация', () => {
  test('шапка липкая, с текстовой SVG-маркой «СТАМБУЛ» и якорем «Контакты»', async ({ page }) => {
    await openHome(page);

    const header = page.locator('body > header');
    await expect(header).toBeVisible();
    expect(await header.evaluate((element) => getComputedStyle(element).position)).toBe('sticky');

    const logo = header.locator('svg').first();
    await expect(logo).toBeVisible();
    const logoText = (await logo.textContent()).replace(/\s+/g, ' ').trim();
    expect(logoText).toContain('СТАМБУЛ');

    const contactsLink = header.locator('a[href="#contacts"]');
    await expect(contactsLink).toHaveCount(1);
    await expect(contactsLink).toHaveText('Контакты');

    const viewportWidth = page.viewportSize().width;
    if (viewportWidth <= 768) {
      await expect(page.locator('header button[aria-controls]')).toBeVisible();
      await expect(contactsLink).toBeHidden();
    } else {
      await expect(page.locator('header button[aria-controls]')).toBeHidden();
      await expect(contactsLink).toBeVisible();
    }

    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const headerBox = await header.boundingBox();
    expect(headerBox, 'шапка должна оставаться видимой после прокрутки').not.toBeNull();
    expect(Math.abs(headerBox.y)).toBeLessThanOrEqual(1);
  });

  test('переход по якорю «Контакты» показывает футер', async ({ page }) => {
    await openHome(page);

    const footer = page.locator('#contacts');
    await expect(footer).toBeVisible();
    expect(await footer.evaluate((element) => element.tagName)).toBe('FOOTER');

    const viewportWidth = page.viewportSize().width;
    const header = page.locator('body > header');
    if (viewportWidth <= 768) {
      const toggle = header.locator('button[aria-controls]');
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    }

    await header.locator('a[href="#contacts"]').click();

    await expect
      .poll(
        async () =>
          footer.evaluate((element) => {
            const rect = element.getBoundingClientRect();
            return rect.top < window.innerHeight && rect.bottom > 0;
          }),
        { message: 'футер должен оказаться в зоне видимости после перехода по якорю' },
      )
      .toBe(true);

    const positions = await page.evaluate(() => {
      const headerRect = document.querySelector('body > header').getBoundingClientRect();
      const footerRect = document.querySelector('#contacts').getBoundingClientRect();
      return { headerBottom: headerRect.bottom, footerTop: footerRect.top };
    });
    expect(positions.footerTop).toBeGreaterThanOrEqual(positions.headerBottom - 1);
  });

  test('на мобильной ширине меню открывается и закрывается кнопкой', async ({ page }) => {
    const viewportWidth = page.viewportSize().width;
    test.skip(viewportWidth > 768, 'поведение бургер-меню проверяется на ширине 360 px');

    await openHome(page);

    const header = page.locator('body > header');
    const toggle = header.locator('button[aria-controls]');
    const contactsLink = header.locator('a[href="#contacts"]');
    const navId = await toggle.getAttribute('aria-controls');
    expect(navId).toBeTruthy();
    const nav = header.locator(`#${navId}`);

    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(contactsLink).toBeHidden();
    const labelClosed = await toggle.getAttribute('aria-label');
    expect(labelClosed).toMatch(/меню/i);

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(contactsLink).toBeVisible();
    await expect(nav).toBeVisible();
    await checkHorizontalOverflow(page);
    const labelOpened = await toggle.getAttribute('aria-label');
    expect(labelOpened).toMatch(/меню/i);
    expect(labelOpened).not.toBe(labelClosed);

    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(contactsLink).toBeHidden();

    await toggle.click();
    await expect(contactsLink).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(contactsLink).toBeHidden();
    await expect(toggle).toBeFocused();
  });
});

test.describe('Hero, преимущества и футер', () => {
  test('hero показывает заголовок, подводку, фото шаурмы и печать', async ({ page }) => {
    await openHome(page);

    const hero = page.locator('main section').first();
    await expect(hero).toBeVisible();
    await expect(hero.locator('h1')).toBeVisible();
    await expect(hero.locator('h1')).toHaveCount(1);

    const heroText = await hero.innerText();
    expect(heroText).toMatch(/шаурм/i);
    expect(heroText.length).toBeGreaterThan(80);

    const heroImage = hero.locator('img[data-hero-image]');
    await expect(heroImage).toBeVisible();
    const imageInfo = await heroImage.evaluate((image) => ({
      alt: image.getAttribute('alt'),
      width: image.getAttribute('width'),
      height: image.getAttribute('height'),
      naturalWidth: image.naturalWidth,
      naturalHeight: image.naturalHeight,
      complete: image.complete,
    }));
    expect(imageInfo.complete).toBe(true);
    expect(imageInfo.naturalWidth).toBeGreaterThanOrEqual(600);
    expect(imageInfo.naturalHeight).toBeGreaterThanOrEqual(600);
    expect(Number(imageInfo.width)).toBe(imageInfo.naturalWidth);
    expect(Number(imageInfo.height)).toBe(imageInfo.naturalHeight);
    expect(imageInfo.alt).toMatch(/[А-Яа-яЁё]/);

    const stamp = hero.locator('[data-stamp]');
    await expect(stamp).toBeVisible();
    const stampBox = await stamp.boundingBox();
    expect(stampBox.width).toBeGreaterThan(80);
    expect(stampBox.height).toBeGreaterThan(80);
  });

  test('заголовок hero не выходит за колонку и не наезжает на фото при увеличенном шрифте', async ({
    page,
  }) => {
    test.skip(page.viewportSize().width <= 768, 'проверка для широкого экрана и крупного шрифта');

    const scenarios = [
      { width: 3840, height: 2160, rootFontSize: 16, twoColumns: true },
      { width: 3840, height: 2160, rootFontSize: 24, twoColumns: true },
      { width: 360, height: 800, rootFontSize: 24, twoColumns: false },
    ];

    for (const scenario of scenarios) {
      await page.setViewportSize({ width: scenario.width, height: scenario.height });
      await openHome(page);
      await page.evaluate((size) => {
        document.documentElement.style.fontSize = `${size}px`;
      }, scenario.rootFontSize);

      const metrics = await page.evaluate(() => {
        const box = (selector) => document.querySelector(selector).getBoundingClientRect();
        const accent = box('.hero__title-accent');
        const content = box('.hero__content');
        const photo = box('.hero__photo-wrap');
        return {
          accentRight: accent.right,
          contentRight: content.right,
          photoLeft: photo.left,
        };
      });

      const label = `${scenario.width}px, root ${scenario.rootFontSize}px`;
      expect(
        metrics.accentRight,
        `акцент заголовка выходит из колонки (${label})`,
      ).toBeLessThanOrEqual(metrics.contentRight + 0.5);
      if (scenario.twoColumns) {
        expect(
          metrics.accentRight,
          `акцент заголовка наезжает на фото (${label})`,
        ).toBeLessThan(metrics.photoLeft);
      }
      await checkHorizontalOverflow(page);
    }
  });

  test('полоса из четырёх преимуществ с иконками отображается', async ({ page }) => {
    await openHome(page);

    const section = page.getByRole('region', { name: 'Преимущества' });
    await expect(section).toBeVisible();

    const items = section.locator('li');
    await expect(items).toHaveCount(4);
    for (let index = 0; index < 4; index += 1) {
      await expect(items.nth(index)).toBeVisible();
      const icon = items.nth(index).locator('svg');
      await expect(icon).toHaveCount(1);
      await expect(icon).toBeVisible();
      const iconBox = await icon.boundingBox();
      expect(iconBox.width).toBeGreaterThanOrEqual(24);
      expect(iconBox.height).toBeGreaterThanOrEqual(24);
    }

    const text = (await section.innerText()).replace(/\s+/g, ' ');
    expect(text).toMatch(/6 видов шаурмы/i);
    expect(text).toMatch(/Два размера/i);
    expect(text).toMatch(/Добавки на выбор/i);
    expect(text).toMatch(/Заказ без звонка/i);
    expect(text).toMatch(/Через мессенджер — без звонка\./i);
    expect(text).not.toMatch(/Telegram или WhatsApp/i);
  });

  test('футер показывает часы, адрес и кликабельный телефон', async ({ page }) => {
    await openHome(page);

    const footer = page.locator('footer#contacts');
    await expect(footer).toBeVisible();
    await expect(footer).toContainText(EXPECTED.hours);
    await expect(footer).toContainText(EXPECTED.address);

    const phone = footer.locator('a[href^="tel:"]');
    await expect(phone).toHaveCount(1);
    await expect(phone).toHaveText(EXPECTED.phoneDisplay);
    await expect(phone).toHaveAttribute('href', EXPECTED.phoneHref);

    const footerText = (await footer.innerText()).replace(/\s+/g, ' ');
    expect(footerText).toContain('Стамбул');
  });

  test('в нижней строке футера есть ссылка на политику, открывающаяся в той же вкладке', async ({
    page,
  }) => {
    const issues = await openHome(page);

    const bottom = page.locator('footer#contacts .site-footer__bottom');
    const policyLink = bottom.getByRole('link', {
      name: 'Политика обработки персональных данных',
    });
    await expect(policyLink).toHaveCount(1);
    await expect(policyLink).toBeVisible();
    await expect(policyLink).toHaveAttribute('href', 'privacy.html');
    await expect(policyLink).not.toHaveAttribute('target', /.+/);

    await policyLink.focus();
    await expect(policyLink).toBeFocused();
    await expectVisibleFocus(policyLink, 'ссылка на политику в футере');

    await policyLink.click();
    await page.waitForLoadState('load');
    expect(page.url()).toContain('privacy.html');
    await expect(page.locator('h1')).toHaveText('Политика обработки персональных данных');

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });
});

test.describe('Конфигурация заведения', () => {
  test('название, телефон, адрес и часы берутся из одного конфигурационного блока', async ({ page }) => {
    const customConfig = {
      name: 'Босфор',
      phone: '+7 900 000-00-00',
      whatsapp: '79000000000',
      telegramUsername: '',
      address: 'Тестовый адрес, 1',
      hours: 'ежедневно 09:00–21:00',
    };
    const customTitle = `${customConfig.name} — шаурма в Адыгейске`;

    await page.route('**/js/config.js', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/javascript; charset=utf-8',
        body: `window.STAMBUL_CONFIG = ${JSON.stringify(customConfig)};`,
      }),
    );

    const issues = await openHome(page);

    const footer = page.locator('footer#contacts');
    await expect(footer).toContainText(customConfig.phone);
    await expect(footer).toContainText(customConfig.address);
    await expect(footer).toContainText(customConfig.hours);

    const phone = footer.locator('a[href^="tel:"]');
    await expect(phone).toHaveText(customConfig.phone);
    await expect(phone).toHaveAttribute('href', 'tel:+79000000000');
    await expect(footer).not.toContainText(EXPECTED.phoneDisplay);
    await expect(footer).not.toContainText(EXPECTED.address);
    await expect(footer).not.toContainText(EXPECTED.hours);

    await expect(page).toHaveTitle(customTitle);

    const meta = await page.evaluate(() => ({
      description: document.querySelector('meta[name="description"]').content,
      ogTitle: document.querySelector('meta[property="og:title"]').content,
      ogDescription: document.querySelector('meta[property="og:description"]').content,
      ogSiteName: document.querySelector('meta[property="og:site_name"]').content,
      twitterTitle: document.querySelector('meta[name="twitter:title"]').content,
      twitterDescription: document.querySelector('meta[name="twitter:description"]').content,
    }));
    expect(meta.ogTitle).toBe(customTitle);
    expect(meta.twitterTitle).toBe(customTitle);
    expect(meta.ogSiteName).toBe(customConfig.name);
    for (const value of [meta.description, meta.ogDescription, meta.twitterDescription]) {
      expect(value).toContain(`«${customConfig.name}»`);
      expect(value).not.toContain('Стамбул');
    }

    const nameSlots = await page.locator('[data-config="name"]').evaluateAll((elements) =>
      elements.map((element) => ({
        text: element.textContent,
        uppercase: element.hasAttribute('data-config-uppercase'),
      })),
    );
    expect(nameSlots.length).toBeGreaterThanOrEqual(5);
    for (const slot of nameSlots) {
      expect(slot.text).toBe(slot.uppercase ? customConfig.name.toLocaleUpperCase('ru-RU') : customConfig.name);
    }

    const bodyText = await page.locator('body').innerText();
    expect(bodyText).toContain('БОСФОР');
    expect(bodyText).toContain('Босфор');
    expect(bodyText).not.toMatch(/стамбул/i);

    const logoLabels = await page.locator('.logo').evaluateAll((links) =>
      links.map((link) => link.getAttribute('aria-label')),
    );
    expect(logoLabels).toEqual([
      `${customConfig.name} — в начало страницы`,
      `${customConfig.name} — в начало страницы`,
    ]);

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('в конфигурации есть тестовые контакты Telegram/WhatsApp, заполненный maxProfileUrl и комментарии на русском', async () => {
    const configSource = fs.readFileSync(path.join(ROOT, 'js', 'config.js'), 'utf8');

    expect(configSource).toMatch(/telegramUsername\s*:\s*['"]chronos1231['"]/);
    expect(configSource).toMatch(/whatsapp\s*:\s*['"]\+?79891433775['"]/);
    expect(configSource).toMatch(/maxProfileUrl\s*:\s*['"]https:\/\/max\.ru\/u\/[A-Za-z0-9_-]+['"]/);
    expect(configSource).toMatch(
      /\/\/[^\n]*[А-Яа-яЁё][^\n]*\n\s*maxProfileUrl\s*:/,
    );
    expect(configSource).toMatch(/\/\/[^\n]*[А-Яа-яЁё][^\n]*/);
    expect(configSource).toMatch(/комментар|укажите|впишите|username/i);
    expect(configSource).toMatch(/phone\s*:/);
    expect(configSource).toMatch(/whatsapp\s*:/);
    expect(configSource).toMatch(/address\s*:/);
    expect(configSource).toMatch(/hours\s*:/);
  });
});
