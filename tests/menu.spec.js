'use strict';

const { test, expect } = require('@playwright/test');

const NBSP = '\u00A0';

function normalizeText(text) {
  return text.replace(/[ \t\r\n]+/g, ' ').trim();
}

function formatPrice(amount) {
  return `${String(amount).replace(/\B(?=(\d{3})+(?!\d))/g, NBSP)}${NBSP}₽`;
}

function formatFromPrice(amount) {
  return `от${NBSP}${formatPrice(amount)}`;
}

/**
 * Эталонный список меню из спецификации (issue #1): категории, позиции,
 * варианты и цены. Один и тот же набор должен быть виден в аккордеоне,
 * а Хиты меню — на карточках.
 */
const MENU_REFERENCE = [
  {
    category: 'Шаурма',
    items: [
      { name: 'Шаурма классическая', variants: [['Большая', 300], ['Маленькая', 250]] },
      { name: 'Шаурма в сырном лаваше', variants: [['Большая', 300], ['Маленькая', 250]] },
      { name: 'Шаурма три сыра', variants: [['Большая', 350], ['Маленькая', 300]] },
      { name: 'Шаурма вегетарианская', variants: [['', 250]] },
      { name: 'Шаурма в пите', variants: [['', 300]] },
      { name: 'Шаурма турецкая', variants: [['Большая', 330], ['Маленькая', 270]] },
    ],
  },
  {
    category: 'Блюда',
    items: [
      { name: 'Гиро', variants: [['', 350]] },
      { name: 'Фахитос', variants: [['', 300]] },
      { name: 'Данар', variants: [['', 300]] },
      { name: '«Скепасти»', variants: [['', 420]] },
    ],
  },
  {
    category: 'Сендвичи и снеки',
    items: [
      { name: 'Сендвич с курицей', variants: [['', 300]] },
      { name: 'Сендвич с говядиной', variants: [['', 300]] },
      { name: 'Хот-дог в лаваше', variants: [['', 220]] },
      { name: 'Хот-дог в булочке', variants: [['', 200]] },
      { name: 'Фрибургер', variants: [['', 200]] },
      { name: 'Наггетсы', variants: [['6 шт.', 200], ['9 шт.', 250]] },
      { name: 'Картофель фри', variants: [['', 150]] },
      { name: 'Сырные шарики', variants: [['', 250]] },
      { name: 'Луковые кольца', variants: [['', 230]] },
    ],
  },
  {
    category: 'Напитки и соусы',
    items: [
      { name: 'Чай', variants: [['', 50]] },
      { name: 'Кофе', variants: [['', 50]] },
      { name: 'Соусы', variants: [['', 40]] },
    ],
  },
  {
    category: 'Добавки',
    items: [
      { name: 'Огурцы', variants: [['', 30]] },
      { name: 'Грибы', variants: [['', 30]] },
      { name: 'Сыр', variants: [['', 40]] },
      { name: 'Халапеньо', variants: [['', 30]] },
    ],
  },
];

const ALL_ITEMS = MENU_REFERENCE.flatMap((group) => group.items);
expect(ALL_ITEMS.length).toBe(26);

const EXPECTED_HITS = [
  { name: 'Шаурма классическая', price: formatFromPrice(250) },
  { name: 'Шаурма в сырном лаваше', price: formatFromPrice(250) },
  { name: 'Гиро', price: formatPrice(350) },
  { name: 'Данар', price: formatPrice(300) },
];

const ADDONS_REFERENCE = [
  { name: 'Огурцы', price: formatPrice(30) },
  { name: 'Грибы', price: formatPrice(30) },
  { name: 'Сыр', price: formatPrice(40) },
  { name: 'Халапеньо', price: formatPrice(30) },
];

const NAV_LINKS = [
  { text: 'Хиты', href: '#hits', section: '#hits' },
  { text: 'Меню', href: '#menu', section: '#menu' },
  { text: 'Добавки', href: '#addons', section: '#addons' },
  { text: 'О нас', href: '#about', section: '#about' },
  { text: 'Контакты', href: '#contacts', section: '#contacts' },
];

const EXPECTED = {
  title: 'Стамбул — шаурма в Адыгейске',
  phoneDisplay: '+7 964 464-00-86',
  phoneHref: 'tel:+79644640086',
  address: 'Республика Адыгея, Адыгейск, проспект Ленина',
  hours: 'пн–пт 10:00–22:00, сб–вс выходной',
};

function watchPage(page) {
  const issues = { consoleErrors: [], failedRequests: [] };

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

  return issues;
}

async function openHome(page) {
  const issues = watchPage(page);
  await page.goto('/');
  await page.waitForLoadState('load');
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  return issues;
}

function isMobileProject(page) {
  return page.viewportSize().width <= 768;
}

async function checkHorizontalOverflow(page) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(metrics.scrollWidth, `горизонтальная прокрутка: ${JSON.stringify(metrics)}`).toBeLessThanOrEqual(
    metrics.clientWidth + 1,
  );
}

async function waitForScrollSettle(page) {
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        let last = window.scrollY;
        let stableFrames = 0;
        function step() {
          if (window.scrollY === last) stableFrames += 1;
          else stableFrames = 0;
          last = window.scrollY;
          if (stableFrames >= 12) resolve();
          else requestAnimationFrame(step);
        }
        requestAnimationFrame(step);
      }),
  );
}

async function expectSectionBelowHeader(page, sectionSelector) {
  await waitForScrollSettle(page);

  const positions = await page.evaluate((selector) => {
    const section = document.querySelector(selector);
    if (!section) return null;
    const rect = section.getBoundingClientRect();
    const headerBottom = document.querySelector('body > header').getBoundingClientRect().bottom;
    return {
      top: rect.top,
      bottom: rect.bottom,
      headerBottom,
      viewportHeight: window.innerHeight,
    };
  }, sectionSelector);

  expect(positions, `раздел ${sectionSelector} должен существовать`).not.toBeNull();
  expect(
    positions.top,
    `${sectionSelector} не должен прятаться под липкой шапкой`,
  ).toBeGreaterThanOrEqual(positions.headerBottom - 1);
  expect(positions.top, `${sectionSelector} должен быть в зоне видимости`).toBeLessThan(
    positions.viewportHeight,
  );
  expect(positions.bottom, `${sectionSelector} должен быть виден`).toBeGreaterThan(positions.headerBottom);
}

async function imageIsLoaded(locator) {
  await locator.scrollIntoViewIfNeeded();
  await expect
    .poll(async () => locator.evaluate((image) => image.complete && image.naturalWidth > 0), {
      message: 'изображение не загрузилось',
    })
    .toBe(true);
}

function checkLocalImageAttributes(info, label) {
  expect(info.src, `src у ${label}`).toBeTruthy();
  expect(info.src, `src у ${label} должен быть локальным`).not.toMatch(/^(https?:)?\/\//);
  expect(info.alt, `alt у ${label}`).toBeTruthy();
  expect(info.alt, `alt у ${label} должен быть на русском`).toMatch(/[А-Яа-яЁё]/);
  expect(Number(info.width), `width у ${label}`).toBeGreaterThan(0);
  expect(Number(info.height), `height у ${label}`).toBeGreaterThan(0);
}

test.describe('Навигация по разделам', () => {
  test('в шапке есть ссылки «Хиты», «Меню», «Добавки», «О нас», «Контакты»', async ({ page }) => {
    await openHome(page);

    const header = page.locator('body > header');
    for (const link of NAV_LINKS) {
      const anchor = header.locator(`a[href="${link.href}"]`);
      await expect(anchor, `ссылка «${link.text}» в шапке`).toHaveCount(1);
      await expect(anchor).toHaveText(link.text);
    }

    if (isMobileProject(page)) {
      await header.locator('[data-nav-toggle]').click();
    }

    for (const link of NAV_LINKS) {
      await expect(header.locator(`a[href="${link.href}"]`)).toBeVisible();
    }
  });

  test('в hero есть кнопки «Смотреть меню» и «Заказать» с рабочими переходами', async ({ page }) => {
    await openHome(page);

    const hero = page.locator('#hero');
    const viewMenu = hero.getByRole('link', { name: 'Смотреть меню' });
    const order = hero.getByRole('link', { name: 'Заказать' });

    await expect(viewMenu).toHaveCount(1);
    await expect(order).toHaveCount(1);
    await expect(viewMenu).toHaveAttribute('href', '#menu');
    await expect(order).toHaveAttribute('href', '#hits');

    const issues = watchPage(page);
    await viewMenu.click();
    await expectSectionBelowHeader(page, '#menu');

    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await expect(hero).toBeInViewport();
    await order.click();
    await expectSectionBelowHeader(page, '#hits');

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('якорные переходы из шапки открывают нужные разделы под шапкой', async ({ page }) => {
    await openHome(page);
    const header = page.locator('body > header');

    for (const link of NAV_LINKS) {
      if (isMobileProject(page)) {
        const toggle = header.locator('[data-nav-toggle]');
        if ((await toggle.getAttribute('aria-expanded')) !== 'true') {
          await toggle.click();
        }
      }

      const anchor = header.locator(`a[href="${link.href}"]`);
      await anchor.click();

      if (isMobileProject(page)) {
        await expect(header.locator('[data-nav-toggle]')).toHaveAttribute('aria-expanded', 'false');
      }

      await expectSectionBelowHeader(page, link.section);

      if (link.section === '#hits' || link.section === '#menu') {
        const positions = await page.evaluate((selector) => {
          const rect = document.querySelector(selector).getBoundingClientRect();
          const headerBottom = document.querySelector('body > header').getBoundingClientRect().bottom;
          return { top: rect.top, headerBottom };
        }, link.section);
        expect(positions.top, `${link.section} должен учитывать высоту шапки`).toBeGreaterThanOrEqual(
          positions.headerBottom - 1,
        );
        expect(positions.top, `${link.section} должен быть у верха экрана`).toBeLessThanOrEqual(
          positions.headerBottom + 32,
        );
      }
    }
  });

  test('на мобильной ширине бургер открывает все пункты и закрывается после перехода', async ({ page }) => {
    test.skip(!isMobileProject(page), 'бургер проверяется на мобильной ширине');

    await openHome(page);
    const header = page.locator('body > header');
    const toggle = header.locator('[data-nav-toggle]');

    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');

    for (const link of NAV_LINKS) {
      const anchor = header.locator(`a[href="${link.href}"]`);
      await expect(anchor).toBeVisible();
      await expect(anchor).toHaveText(link.text);
    }

    await header.locator('a[href="#addons"]').click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(header.locator('a[href="#addons"]')).toBeHidden();
    await expectSectionBelowHeader(page, '#addons');
    await checkHorizontalOverflow(page);
  });
});

test.describe('Каталог меню', () => {
  test('единый набор данных содержит 5 категорий, 26 позиций, варианты и список хитов', async ({ page }) => {
    await openHome(page);

    const catalog = await page.evaluate(() => window.STAMBUL_MENU);
    expect(catalog, 'каталог меню должен быть доступен как window.STAMBUL_MENU').toBeTruthy();

    expect(Array.isArray(catalog.categories)).toBe(true);
    expect(catalog.categories.map((category) => category.name)).toEqual(
      MENU_REFERENCE.map((group) => group.category),
    );
    for (const category of catalog.categories) {
      expect(category.id, 'id категории').toMatch(/^[a-z0-9-]+$/);
    }
    const categoryIds = new Set(catalog.categories.map((category) => category.id));
    expect(categoryIds.size).toBe(5);

    expect(Array.isArray(catalog.items)).toBe(true);
    expect(catalog.items).toHaveLength(26);

    const ids = catalog.items.map((item) => item.id);
    expect(new Set(ids).size).toBe(26);
    for (const id of ids) {
      expect(id, 'стабильный id позиции').toMatch(/^[a-z0-9-]+$/);
    }

    for (const group of MENU_REFERENCE) {
      const category = catalog.categories.find((entry) => entry.name === group.category);
      const items = catalog.items.filter((item) => item.category === category.id);
      expect(items.map((item) => item.name), `состав категории «${group.category}»`).toEqual(
        group.items.map((item) => item.name),
      );

      for (const referenceItem of group.items) {
        const item = items.find((entry) => entry.name === referenceItem.name);
        expect(Array.isArray(item.variants), `варианты «${referenceItem.name}»`).toBe(true);
        expect(item.variants.map((variant) => [variant.label || '', variant.price])).toEqual(
          referenceItem.variants,
        );
      }
    }

    expect(Array.isArray(catalog.hits)).toBe(true);
    expect(catalog.hits).toHaveLength(4);
    expect(new Set(catalog.hits).size).toBe(4);
    const hitNames = catalog.hits.map((id) => {
      const item = catalog.items.find((entry) => entry.id === id);
      expect(item, `хит ${id} должен существовать в каталоге`).toBeTruthy();
      return item.name;
    });
    expect(hitNames).toEqual(EXPECTED_HITS.map((hit) => hit.name));
  });
});

test.describe('Хиты меню', () => {
  test('ровно четыре карточки с фото, описанием и ценами', async ({ page }) => {
    await openHome(page);
    const hits = page.locator('#hits');
    await expect(hits).toBeVisible();

    await expect(hits.getByRole('heading', { level: 2 })).toContainText(/Хиты меню/i);

    const cards = hits.locator('article');
    await expect(cards).toHaveCount(4);

    for (let index = 0; index < EXPECTED_HITS.length; index += 1) {
      const expected = EXPECTED_HITS[index];
      const card = cards.nth(index);

      await expect(card.getByRole('heading', { level: 3 })).toHaveText(expected.name);

      const price = card.locator('[data-hit-price]');
      await expect(price, `цена «${expected.name}»`).toHaveCount(1);
      await expect(price).toHaveText(expected.price);

      const description = (await card.locator('[data-hit-description]').innerText()).trim();
      expect(description.length, `описание «${expected.name}»`).toBeGreaterThan(15);
      expect(description, `описание «${expected.name}» на русском`).toMatch(/[А-Яа-яЁё]/);

      const image = card.locator('img');
      await expect(image).toHaveCount(1);
      await expect(image).toHaveAttribute('loading', 'lazy');
      await expect(image).toHaveAttribute('decoding', 'async');
      await expect(image, `alt у фото «${expected.name}»`).not.toHaveAttribute('alt', '');

      const info = await image.evaluate((element) => ({
        src: element.getAttribute('src'),
        alt: element.getAttribute('alt'),
        width: element.getAttribute('width'),
        height: element.getAttribute('height'),
      }));
      checkLocalImageAttributes(info, `фото «${expected.name}»`);
      await imageIsLoaded(image);
    }

    const viewAll = hits.getByRole('link', { name: 'Всё меню' });
    await expect(viewAll).toHaveCount(1);
    await expect(viewAll).toHaveAttribute('href', '#menu');
    await viewAll.click();
    await expectSectionBelowHeader(page, '#menu');
  });

  test('в карточках хитов с двумя размерами цена показана как «от 250 ₽» с неразрывным пробелом', async ({ page }) => {
    await openHome(page);
    const hits = page.locator('#hits');
    const prices = await hits.locator('[data-hit-price]').allInnerTexts();
    expect(prices.map((value) => value.trim())).toEqual(EXPECTED_HITS.map((hit) => hit.price));
    expect(prices[0]).toContain(`от${NBSP}250${NBSP}₽`);
    expect(prices[0]).not.toContain('от 250 ₽');
    for (const value of prices) {
      expect(value).not.toMatch(/\d ₽/);
    }
  });
});

test.describe('Полное меню', () => {
  test('аккордеон по категориям: «Шаурма» раскрыта, остальные свёрнуты', async ({ page }) => {
    await openHome(page);
    const menu = page.locator('#menu');
    await expect(menu).toBeVisible();

    const triggers = menu.locator('button[aria-controls]');
    await expect(triggers).toHaveCount(5);

    const names = (await triggers.allInnerTexts()).map(normalizeText);
    expect(names).toEqual(MENU_REFERENCE.map((group) => group.category));

    for (let index = 0; index < MENU_REFERENCE.length; index += 1) {
      const trigger = triggers.nth(index);
      const controls = await trigger.getAttribute('aria-controls');
      expect(controls, 'aria-controls у кнопки категории').toBeTruthy();
      const panel = menu.locator(`#${controls}`);
      await expect(panel, `панель категории «${MENU_REFERENCE[index].category}»`).toHaveCount(1);
      await expect(panel).toHaveAttribute('aria-labelledby', await trigger.getAttribute('id'));

      if (index === 0) {
        await expect(trigger).toHaveAttribute('aria-expanded', 'true');
        await expect(panel).toBeVisible();
      } else {
        await expect(trigger).toHaveAttribute('aria-expanded', 'false');
        await expect(panel).toBeHidden();
      }
    }

    const firstPanel = menu.locator(`#${await triggers.first().getAttribute('aria-controls')}`);
    await expect(firstPanel.locator('li')).toHaveCount(MENU_REFERENCE[0].items.length);
  });

  test('категории раскрываются и сворачиваются мышью и клавиатурой', async ({ page }) => {
    await openHome(page);
    const menu = page.locator('#menu');

    const bluda = menu.getByRole('button', { name: 'Блюда', exact: true });
    const bludaPanel = menu.locator(`#${await bluda.getAttribute('aria-controls')}`);

    await expect(bluda).toHaveAttribute('aria-expanded', 'false');
    await bluda.click();
    await expect(bluda).toHaveAttribute('aria-expanded', 'true');
    await expect(bludaPanel).toBeVisible();
    await expect(bludaPanel).toContainText('Гиро');

    await bluda.click();
    await expect(bluda).toHaveAttribute('aria-expanded', 'false');
    await expect(bludaPanel).toBeHidden();

    const snacks = menu.getByRole('button', { name: 'Сендвичи и снеки', exact: true });
    const snacksPanel = menu.locator(`#${await snacks.getAttribute('aria-controls')}`);

    await snacks.focus();
    await page.keyboard.press('Enter');
    await expect(snacks).toHaveAttribute('aria-expanded', 'true');
    await expect(snacksPanel).toBeVisible();
    await expect(snacksPanel).toContainText('Наггетсы');

    await page.keyboard.press('Space');
    await expect(snacks).toHaveAttribute('aria-expanded', 'false');
    await expect(snacksPanel).toBeHidden();
  });

  test('после раскрытия всех категорий видны все 26 позиций и цены в формате «1 050 ₽»', async ({ page }) => {
    await openHome(page);
    const menu = page.locator('#menu');
    const triggers = menu.locator('button[aria-controls]');

    for (let index = 0; index < await triggers.count(); index += 1) {
      const trigger = triggers.nth(index);
      if ((await trigger.getAttribute('aria-expanded')) !== 'true') {
        await trigger.click();
      }
      await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    }

    let totalItems = 0;
    for (let index = 0; index < MENU_REFERENCE.length; index += 1) {
      const group = MENU_REFERENCE[index];
      const trigger = triggers.nth(index);
      const panel = menu.locator(`#${await trigger.getAttribute('aria-controls')}`);
      await expect(panel).toBeVisible();

      const items = panel.locator('li');
      await expect(items, `количество позиций в «${group.category}»`).toHaveCount(group.items.length);
      totalItems += await items.count();

      for (let itemIndex = 0; itemIndex < group.items.length; itemIndex += 1) {
        const reference = group.items[itemIndex];
        const text = normalizeText(await items.nth(itemIndex).innerText());

        expect(text, `название «${reference.name}»`).toContain(reference.name);
        for (const [label, amount] of reference.variants) {
          if (label) expect(text, `вариант «${label}» у «${reference.name}»`).toContain(label);
          const price = formatPrice(amount);
          expect(text, `цена ${price} у «${reference.name}»`).toContain(price);
        }
      }

      const panelText = await panel.innerText();
      expect(panelText, `цены в «${group.category}» должны разделяться неразрывным пробелом`).not.toMatch(
        /\d ₽/,
      );
    }

    expect(totalItems).toBe(26);

    const catalogIds = await page.evaluate(() => window.STAMBUL_MENU.items.map((item) => item.id));
    const renderedIds = await menu.locator('li[data-item-id]').evaluateAll((items) =>
      items.map((item) => item.getAttribute('data-item-id')),
    );
    expect(new Set(renderedIds).size).toBe(26);
    expect([...renderedIds].sort()).toEqual([...catalogIds].sort());
  });
});

test.describe('Добавки и О нас', () => {
  test('тёмный блок «Добавки» показывает огурцы, грибы, сыр и халапеньо с ценами и крупным фото', async ({ page }) => {
    await openHome(page);
    const addons = page.locator('#addons');
    await expect(addons).toBeVisible();

    await expect(addons.getByRole('heading', { level: 2 })).toContainText('Сделай по-своему');
    await expect(addons).toContainText('Добавки');

    const items = addons.locator('li');
    await expect(items).toHaveCount(4);
    for (let index = 0; index < ADDONS_REFERENCE.length; index += 1) {
      const expected = ADDONS_REFERENCE[index];
      const text = normalizeText(await items.nth(index).innerText());
      expect(text, `добавка «${expected.name}»`).toContain(expected.name);
      expect(text, `цена «${expected.name}»`).toContain(expected.price);
      expect(text, `цена «${expected.name}» с неразрывным пробелом`).not.toMatch(/\d ₽/);
    }

    const image = addons.locator('img');
    await expect(image).toHaveCount(1);
    await expect(image).toHaveAttribute('loading', 'lazy');
    await expect(image).toHaveAttribute('decoding', 'async');

    const info = await image.evaluate((element) => ({
      src: element.getAttribute('src'),
      alt: element.getAttribute('alt'),
      width: element.getAttribute('width'),
      height: element.getAttribute('height'),
    }));
    checkLocalImageAttributes(info, 'фото блока «Добавки»');
    await imageIsLoaded(image);
    const box = await image.boundingBox();
    expect(box.width).toBeGreaterThanOrEqual(280);

    const colors = await addons.evaluate((element) => {
      const style = getComputedStyle(element);
      return { background: style.backgroundColor };
    });
    const channels = colors.background.match(/\d+/g).map(Number);
    expect(channels[0] + channels[1] + channels[2], 'фон блока «Добавки» должен быть тёмным').toBeLessThan(
      150,
    );
  });

  test('жёлтый блок «О нас» содержит нейтральный текст, печать, часы и контакты из конфигурации', async ({ page }) => {
    await openHome(page);
    const about = page.locator('#about');
    await expect(about).toBeVisible();

    await expect(about.getByRole('heading', { level: 2 })).toContainText('О нас');
    const text = (await about.innerText()).replace(/\s+/g, ' ');

    expect(text).toMatch(/шаурмечн/i);
    expect(text).toContain(EXPECTED.address);
    expect(text).toContain(EXPECTED.hours);

    const phone = about.locator('a[href^="tel:"]');
    await expect(phone).toHaveCount(1);
    await expect(phone).toHaveText(EXPECTED.phoneDisplay);
    await expect(phone).toHaveAttribute('href', EXPECTED.phoneHref);

    const stamp = about.locator('[data-stamp]');
    await expect(stamp).toBeVisible();
    const box = await stamp.boundingBox();
    expect(box.width).toBeGreaterThanOrEqual(80);
    expect(box.height).toBeGreaterThanOrEqual(80);

    const colors = await about.evaluate((element) => getComputedStyle(element).backgroundColor);
    const channels = colors.match(/\d+/g).map(Number);
    expect(channels[0], 'блок «О нас» должен быть жёлтым').toBeGreaterThan(220);
    expect(channels[1]).toBeGreaterThan(160);
    expect(channels[2]).toBeLessThan(100);
  });

  test('в текстах витрины нет запрещённых утверждений, рейтингов, отзывов и скидок', async ({ page }) => {
    await openHome(page);

    const showcaseText = await page
      .locator('#hits, #menu, #addons, #about')
      .evaluateAll((elements) => elements.map((element) => element.innerText).join('\n'));

    const forbidden = [
      /лучш/i,
      /сам(ый|ая|ое|ые)\s+вкусн/i,
      /100\s*%/i,
      /халял/i,
      /рейтинг/i,
      /отзыв/i,
      /скидк/i,
      /акци[яиюей]/i,
      /бесплатн/i,
      /клиент/i,
      /лет\s+на\s+рынке/i,
      /instagram|vk\.com|t\.me|wa\.me/i,
    ];
    for (const pattern of forbidden) {
      expect(showcaseText, `запрещённый текст по шаблону ${pattern}`).not.toMatch(pattern);
    }

    const hitDescriptions = await page.locator('#hits [data-hit-description]').allInnerTexts();
    expect(hitDescriptions).toHaveLength(4);
    for (const description of hitDescriptions) {
      expect(description, 'описание хита не должно перечислять ингредиенты').not.toMatch(
        /куриц|говядин|свинин|лук|помидор|огурц|капуст|морков|картош|чеснок|специ|соус/i,
      );
    }
  });

  test('витрина отображается без ошибок консоли и проваленных запросов', async ({ page }) => {
    const issues = await openHome(page);
    await checkHorizontalOverflow(page);
    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });
});

test.describe('Мобильная вёрстка витрины', () => {
  test('на 360 px карточки хитов и блоки «Добавки» / «О нас» складываются в одну колонку', async ({ page }) => {
    test.skip(!isMobileProject(page), 'проверяется на ширине 360 px');

    await openHome(page);
    const viewportWidth = page.viewportSize().width;

    const cards = page.locator('#hits article');
    await expect(cards).toHaveCount(4);
    const cardBoxes = [];
    for (let index = 0; index < 4; index += 1) {
      const box = await cards.nth(index).boundingBox();
      expect(box, `карточка хита ${index + 1}`).not.toBeNull();
      cardBoxes.push(box);
    }
    for (let index = 0; index < cardBoxes.length; index += 1) {
      expect(Math.abs(cardBoxes[index].x - cardBoxes[0].x), 'карточки хитов в одну колонку').toBeLessThanOrEqual(1);
      expect(cardBoxes[index].width).toBeLessThanOrEqual(viewportWidth);
      if (index > 0) {
        expect(cardBoxes[index].y).toBeGreaterThanOrEqual(
          cardBoxes[index - 1].y + cardBoxes[index - 1].height - 1,
        );
      }
    }

    const addonsBox = await page.locator('#addons').boundingBox();
    const aboutBox = await page.locator('#about').boundingBox();
    expect(addonsBox).not.toBeNull();
    expect(aboutBox).not.toBeNull();
    expect(Math.abs(addonsBox.x - aboutBox.x), '«Добавки» и «О нас» в одну колонку').toBeLessThanOrEqual(1);
    expect(aboutBox.y).toBeGreaterThanOrEqual(addonsBox.y + addonsBox.height - 1);
    expect(addonsBox.width).toBeLessThanOrEqual(viewportWidth);
    expect(aboutBox.width).toBeLessThanOrEqual(viewportWidth);

    await checkHorizontalOverflow(page);
  });
});
