'use strict';

const { test, expect } = require('@playwright/test');
const {
  checkHorizontalOverflow,
  openHome,
  expandCategory,
  menuRow,
  hitCard,
  auditContrast,
  loadBrowserScripts,
  readDataSource,
  routeDataScript,
} = require('./helpers');

function sourceLines(source) {
  return source.split(/\r\n|\r|\n/);
}

function insertAfterLine(source, predicate, newLine) {
  const lines = sourceLines(source);
  const index = lines.findIndex(predicate);
  if (index === -1) throw new Error('В Файле данных не найдена строка для вставки');
  lines.splice(index + 1, 0, newLine);
  return lines.join('\n');
}

function lineNumberContaining(source, needle) {
  const index = sourceLines(source).findIndex((line) => line.includes(needle));
  if (index === -1) throw new Error(`В Файле данных нет строки с «${needle}»`);
  return index + 1;
}

async function expandAllCategories(page) {
  const triggers = page.locator('#menu .menu-accordion__trigger');
  const count = await triggers.count();
  for (let index = 0; index < count; index += 1) {
    const trigger = triggers.nth(index);
    if ((await trigger.getAttribute('aria-expanded')) !== 'true') {
      await trigger.click();
    }
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  }
}

test.describe('Описания в Файле данных (юнит)', () => {
  test('разбирает описание с двоеточиями и не сохраняет пустое или отсутствующее', () => {
    const browser = loadBrowserScripts(['js/catalog.js', 'js/data-parser.js']);
    const result = browser.STAMBUL_DATA_PARSER.parse(
      [
        '=== МЕНЮ ===',
        '# Блюда',
        'Гиро: 350',
        '  Описание: Гиро: мясо, соус: чесночный',
        'Фахитос: 300',
        '  Описание:',
        'Данар: 300',
        '  Описание:   ',
        'Шаурма классическая',
        '  Большая: 300',
        '  Маленькая: 250',
        '  Описание: Классическая: два размера',
        '# Добавки',
        'Огурцы: 30',
      ].join('\n'),
      { requireContacts: false },
    );

    expect(result.errors).toEqual([]);
    const byId = new Map(result.data.menu.items.map((item) => [item.id, item]));
    expect(byId.get('gyro').description).toBe('Гиро: мясо, соус: чесночный');
    expect(byId.get('fajitos').description).toBeUndefined();
    expect(byId.get('danar').description).toBeUndefined();
    expect(byId.get('shawarma-classic').description).toBe('Классическая: два размера');
    expect(result.data.catalog.getItem('danar').description).toBeUndefined();
  });
});

test.describe('Описания в полном меню', () => {
  test('выводит описание под названием, сохраняет двоеточия и скрывает пустое или отсутствующее', async ({
    page,
  }) => {
    let script = readDataSource();
    script = insertAfterLine(
      script,
      (line) => line.trim() === 'Фахитос: 300',
      '  Описание: Фахитос с курицей: соус, овощи и лаваш.',
    );
    script = insertAfterLine(
      script,
      (line) => line.trim() === 'Чай: 50',
      '  Описание:   ',
    );
    await routeDataScript(page, script);

    const issues = await openHome(page);

    const classicRow = menuRow(page, 'Шаурма классическая');
    const classicDescription = classicRow.locator('[data-menu-description]');
    await expect(classicDescription).toHaveCount(1);
    await expect(classicDescription).toHaveText(
      'Классическая шаурма. Два размера на выбор: Большая и Маленькая.',
    );
    const nameBox = await classicRow.locator('.menu-item__name').boundingBox();
    const descriptionBox = await classicDescription.boundingBox();
    expect(descriptionBox.y, 'описание должно быть под названием').toBeGreaterThanOrEqual(
      nameBox.y + nameBox.height - 1,
    );
    expect(descriptionBox.x, 'описание выровнено по названию').toBeGreaterThanOrEqual(
      nameBox.x - 1,
    );
    expect(
      descriptionBox.y - (nameBox.y + nameBox.height),
      'описание должно идти сразу под названием',
    ).toBeLessThanOrEqual(16);

    await expandCategory(page, 'Блюда');
    const fajitosRow = menuRow(page, 'Фахитос');
    await expect(fajitosRow.locator('[data-menu-description]')).toHaveText(
      'Фахитос с курицей: соус, овощи и лаваш.',
    );

    await expandCategory(page, 'Напитки и соусы');
    await expect(menuRow(page, 'Чай').locator('[data-menu-description]')).toHaveCount(0);
    await expect(menuRow(page, 'Кофе').locator('[data-menu-description]')).toHaveCount(0);

    const classicCard = hitCard(page, 'Шаурма классическая');
    await expect(classicCard.locator('[data-hit-description]')).toContainText(
      'Классическая шаурма',
    );
    await expect(classicCard.getByRole('button', { name: /Большая/ })).toBeVisible();

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('описание имеет доступную типографику, контраст не ниже 4,5:1 и не даёт прокрутки на 360 px', async ({
    page,
  }) => {
    const longDescription =
      'Большая порция: свежие овощи, соус на выбор и много начинки — описание не должно ломать вёрстку и вызывать горизонтальную прокрутку даже на узком экране.';
    let script = readDataSource();
    script = insertAfterLine(
      script,
      (line) => line.trim() === 'Фахитос: 300',
      `  Описание: ${longDescription}`,
    );
    await routeDataScript(page, script);

    await openHome(page);
    await expandAllCategories(page);

    const description = menuRow(page, 'Фахитос').locator('[data-menu-description]');
    await expect(description).toBeVisible();

    const typography = await description.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        fontSize: Number.parseFloat(style.fontSize),
        lineHeight: Number.parseFloat(style.lineHeight),
      };
    });
    expect(typography.fontSize).toBeGreaterThanOrEqual(14);
    expect(typography.lineHeight / typography.fontSize).toBeGreaterThanOrEqual(1.4);

    expect(await auditContrast(page), 'контраст описания и витрины').toEqual([]);
    await checkHorizontalOverflow(page);

    const box = await description.boundingBox();
    const viewportWidth = page.viewportSize().width;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(viewportWidth + 1);
  });
});

test.describe('Скрытие позиций в Файле данных', () => {
  test('Скрыто: да исключает позицию, хит и добавку из меню, Хитов, Добавок и Каталога', () => {
    const browser = loadBrowserScripts(['js/catalog.js', 'js/data-parser.js']);
    const parse = (text) => browser.STAMBUL_DATA_PARSER.parse(text, { requireContacts: false });
    const result = parse(
      [
        '=== МЕНЮ ===',
        '# Шаурма',
        'Шаурма классическая: 300',
        '  Фото: hit-classic.webp',
        '  Хит: да',
        'Шаурма вегетарианская: 250',
        '  Описание: Овощи и соус.',
        '  Скрыто: да',
        '# Блюда',
        'Гиро: 350',
        '  Фото: hit-gyro.jpg',
        '  Хит: да',
        '  Скрыто: да',
        'Данар: 300',
        '  Фото: hit-danar.jpg',
        '  Хит: да',
        '# Добавки',
        'Огурцы: 30',
        'Сыр: 40',
        '  Скрыто: да',
      ].join('\n'),
    );

    expect(result.errors).toEqual([]);
    const { menu, catalog } = result.data;
    expect(menu.items.map((item) => item.id)).toEqual([
      'shawarma-classic',
      'danar',
      'addon-cucumbers',
    ]);
    expect(menu.hits).toEqual(['shawarma-classic', 'danar']);
    expect(catalog.hits().map((item) => item.id)).toEqual(['shawarma-classic', 'danar']);
    expect(catalog.getItem('shawarma-vegetarian')).toBeNull();
    expect(catalog.getItem('gyro')).toBeNull();
    expect(catalog.getItem('addon-cheese')).toBeNull();
    expect(catalog.resolve('shawarma-vegetarian', 'standard')).toBeNull();
    expect(catalog.itemsInCategory('shawarma').map((item) => item.id)).toEqual([
      'shawarma-classic',
    ]);
    expect(catalog.itemsInCategory('dishes').map((item) => item.id)).toEqual(['danar']);
    expect(catalog.itemsInCategory('addons').map((item) => item.id)).toEqual([
      'addon-cucumbers',
    ]);
    expect(catalog.addons().map((addon) => addon.id)).toEqual(['addon-cucumbers']);
    expect(catalog.getAddon('addon-cheese')).toBeNull();
    expect(catalog.normalizeAddonIds(['addon-cheese', 'addon-cucumbers'])).toEqual([
      'addon-cucumbers',
    ]);
  });

  test('Скрыто: нет и удаление строки возвращают позицию, а удаление блока убирает её полностью', () => {
    const browser = loadBrowserScripts(['js/catalog.js', 'js/data-parser.js']);
    const parse = (text) => browser.STAMBUL_DATA_PARSER.parse(text, { requireContacts: false });
    const block = (hiddenLine) =>
      [
        '=== МЕНЮ ===',
        '# Блюда',
        'Гиро: 350',
        '  Фото: hit-gyro.jpg',
        '  Хит: да',
        ...(hiddenLine ? [hiddenLine] : []),
        '# Добавки',
        'Огурцы: 30',
      ].join('\n');

    const hidden = parse(block('  Скрыто: да'));
    expect(hidden.errors).toEqual([]);
    expect(hidden.data.menu.items.map((item) => item.id)).toEqual(['addon-cucumbers']);
    expect(hidden.data.menu.hits).toEqual([]);

    const explicitlyVisible = parse(block('  Скрыто: нет'));
    expect(explicitlyVisible.errors).toEqual([]);
    expect(explicitlyVisible.data.menu.items.map((item) => item.id)).toEqual([
      'gyro',
      'addon-cucumbers',
    ]);
    expect(explicitlyVisible.data.menu.hits).toEqual(['gyro']);
    expect(explicitlyVisible.data.catalog.hits().map((item) => item.id)).toEqual(['gyro']);

    const withoutHiddenLine = parse(block(null));
    expect(withoutHiddenLine.errors).toEqual([]);
    expect(withoutHiddenLine.data.menu.items.map((item) => item.id)).toEqual([
      'gyro',
      'addon-cucumbers',
    ]);
    expect(withoutHiddenLine.data.menu.hits).toEqual(['gyro']);

    const deletedBlock = parse(
      ['=== МЕНЮ ===', '# Блюда', '# Добавки', 'Огурцы: 30'].join('\n'),
    );
    expect(deletedBlock.errors).toEqual([]);
    expect(deletedBlock.data.menu.items.map((item) => item.id)).toEqual([
      'addon-cucumbers',
    ]);
    expect(deletedBlock.data.catalog.getItem('gyro')).toBeNull();
  });

  test('неверное значение Скрыто даёт понятную ошибку с номером строки в общем списке ошибок', () => {
    const browser = loadBrowserScripts(['js/catalog.js', 'js/data-parser.js']);
    const parse = (text) => browser.STAMBUL_DATA_PARSER.parse(text, { requireContacts: false });
    const result = parse(
      [
        '=== МЕНЮ ===',
        '# Блюда',
        'Гиро: 350',
        '  Скрыто: иногда',
        'Данар: 300',
        '  Скрыто:',
        '# Добавки',
        'Огурцы: 30',
      ].join('\n'),
    );

    expect(result.data).toBeNull();
    expect(result.errors.map((error) => error.line)).toEqual([4, 6]);
    for (const error of result.errors) {
      expect(error.message).toMatch(/Неверное значение поля «Скрыто»/);
      expect(error.hint).toMatch(/Скрыто: да/);
      expect(error.hint).toMatch(/Скрыто: нет/);
    }
    expect(result.errors[0].message).toContain('иногда');
  });
});

test.describe('Скрытие позиций на витрине и в Корзине', () => {
  test('скрытые позиция, хит и добавка не видны нигде, включая сохранённые строки Корзины', async ({
    page,
  }) => {
    let script = readDataSource();
    script = insertAfterLine(
      script,
      (line) => line.trim() === 'Фото: hit-classic.webp',
      '  Скрыто: да',
    );
    script = insertAfterLine(
      script,
      (line) => line.trim() === 'Сыр: 40',
      '  Скрыто: да',
    );
    await routeDataScript(page, script);

    const issues = await openHome(page);
    const savedRecords = [
      { itemId: 'shawarma-classic', variantId: 'large', addonIds: [], quantity: 1 },
      { itemId: 'shawarma-classic', variantId: 'small', addonIds: [], quantity: 2 },
      {
        itemId: 'gyro',
        variantId: 'standard',
        addonIds: ['addon-cheese', 'addon-cucumbers'],
        quantity: 1,
      },
      { itemId: 'tea', variantId: 'standard', addonIds: [], quantity: 1 },
    ];
    await page.evaluate((records) => {
      localStorage.setItem('stambul-cart', JSON.stringify(records));
    }, savedRecords);
    await page.reload();
    await page.waitForLoadState('load');

    const dataStillHasBlocks = await page.evaluate(() => ({
      source: window.STAMBUL_DATA,
    }));
    expect(dataStillHasBlocks.source).toContain('Шаурма классическая');
    expect(dataStillHasBlocks.source).toContain('Скрыто: да');

    await expect(page.locator('#hits article.hit-card')).toHaveCount(3);
    await expect(hitCard(page, 'Шаурма классическая')).toHaveCount(0);
    await expect(hitCard(page, 'Гиро')).toHaveCount(1);

    await expandAllCategories(page);
    await expect(menuRow(page, 'Шаурма классическая')).toHaveCount(0);
    await expect(menuRow(page, 'Сыр')).toHaveCount(0);
    await expect(page.locator('#addons li.addons__item')).toHaveCount(3);
    await expect(
      page.locator('#addons li.addons__item').filter({ hasText: 'Сыр' }),
    ).toHaveCount(0);
    await expect(page.locator('#menu')).not.toContainText('Классическая шаурма');
    await expect(page.locator('#menu li.menu-item')).toHaveCount(24);

    const cart = page.locator('body > header [data-cart-open]');
    await expect(cart.locator('[data-cart-count]')).toHaveText('2');
    await expect(cart.locator('[data-cart-sum]')).toHaveText('430\u00A0₽');
    await cart.click();

    const dialog = page.getByRole('dialog', { name: 'Корзина' });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.cart-line')).toHaveCount(2);
    await expect(dialog.locator('.cart-line').filter({ hasText: 'Шаурма классическая' })).toHaveCount(0);

    const gyroLine = dialog.locator('.cart-line').filter({ hasText: 'Гиро' });
    await expect(gyroLine).toHaveCount(1);
    await expect(gyroLine.locator('[data-cart-line-unit-price]')).toHaveText(
      '380\u00A0₽ / шт.',
    );
    await expect(gyroLine.locator('[data-cart-line-addons]')).toHaveText('Добавки: Огурцы');
    await expect(dialog.locator('[data-cart-total]')).toHaveText('430\u00A0₽');

    const addonsToggle = gyroLine.locator('[data-cart-addons-toggle]');
    if ((await addonsToggle.getAttribute('aria-expanded')) !== 'true') {
      await addonsToggle.click();
    }
    await expect(gyroLine.locator('[data-cart-addon]')).toHaveCount(3);
    await expect(gyroLine.locator('[data-cart-addon="addon-cheese"]')).toHaveCount(0);
    await expect(gyroLine.locator('[data-cart-addon="addon-cucumbers"]')).toBeChecked();

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('Скрыто: нет и удаление строки возвращают позицию и добавку на витрину и в выбор Добавок', async ({
    page,
  }) => {
    const visibleScript = readDataSource();
    let hiddenScript = insertAfterLine(
      visibleScript,
      (line) => line.trim() === 'Фото: hit-classic.webp',
      '  Скрыто: да',
    );
    hiddenScript = insertAfterLine(
      hiddenScript,
      (line) => line.trim() === 'Сыр: 40',
      '  Скрыто: да',
    );
    const returnedScript = insertAfterLine(
      visibleScript,
      (line) => line.trim() === 'Фото: hit-classic.webp',
      '  Скрыто: нет',
    );

    let script = hiddenScript;
    await page.route('**/js/data.js', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/javascript; charset=utf-8',
        body: script,
      }),
    );

    const issues = await openHome(page);
    await expect(hitCard(page, 'Шаурма классическая')).toHaveCount(0);
    await expect(page.locator('#addons li.addons__item')).toHaveCount(3);

    script = returnedScript;
    await page.reload();
    await page.waitForLoadState('load');
    await expect(hitCard(page, 'Шаурма классическая')).toHaveCount(1);
    await expect(
      menuRow(page, 'Шаурма классическая').locator('[data-menu-description]'),
    ).toHaveCount(1);
    await expect(
      page.locator('#addons li.addons__item').filter({ hasText: 'Сыр' }),
    ).toHaveCount(1);
    await expandCategory(page, 'Добавки');
    await expect(menuRow(page, 'Сыр')).toHaveCount(1);

    await hitCard(page, 'Гиро').getByRole('button', { name: /Добавить/ }).click();
    await page.locator('body > header [data-cart-open]').click();
    const line = page.getByRole('dialog', { name: 'Корзина' }).locator('.cart-line');
    await line.locator('[data-cart-addons-toggle]').click();
    await expect(line.locator('[data-cart-addon="addon-cheese"]')).toHaveCount(1);

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('неверное значение Скрыто показывает общий экран ошибки с номером строки', async ({
    page,
  }) => {
    let script = insertAfterLine(
      readDataSource(),
      (line) => line.trim() === 'Фото: hit-gyro.jpg',
      '  Скрыто: иногда',
    );
    const expectedLine = lineNumberContaining(script, 'Скрыто: иногда');
    await routeDataScript(page, script);

    const issues = await openHome(page);
    const screen = page.locator('[data-data-error]');
    await expect(screen).toBeVisible();
    const item = screen.locator('[data-data-error-list] > li');
    await expect(item).toHaveCount(1);
    await expect(item).toContainText(`Строка ${expectedLine}:`);
    await expect(item).toContainText('Неверное значение поля «Скрыто»: «иногда»');
    await expect(item).toContainText('Скрыто: да');
    await expect(item).toContainText('Скрыто: нет');
    await expect(page.locator('#menu, #hits, #addons')).toHaveCount(0);

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });
});

test.describe('Сохранённая Корзина со скрытыми позициями (юнит)', () => {
  test('игнорирует строки со скрытой позицией и убирает скрытую добавку из сохранённых строк', () => {
    const browser = loadBrowserScripts([
      'js/catalog.js',
      'js/data-parser.js',
      'js/cart-state.js',
    ]);
    const parsed = browser.STAMBUL_DATA_PARSER.parse(
      [
        '=== МЕНЮ ===',
        '# Блюда',
        'Гиро: 350',
        'Данар: 300',
        '  Скрыто: да',
        '# Добавки',
        'Огурцы: 30',
        'Сыр: 40',
        '  Скрыто: да',
      ].join('\n'),
      { requireContacts: false },
    );
    expect(parsed.errors).toEqual([]);
    const catalog = parsed.data.catalog;
    let stored = JSON.stringify([
      { itemId: 'danar', variantId: 'standard', addonIds: [], quantity: 2 },
      { itemId: 'gyro', variantId: 'standard', addonIds: ['addon-cheese', 'addon-cucumbers'], quantity: 1 },
      { itemId: 'addon-cheese', variantId: 'standard', addonIds: [], quantity: 1 },
    ]);
    const storage = {
      load: () => stored,
      save: (text) => {
        stored = text;
      },
      clear: () => {
        stored = null;
      },
    };
    const state = browser.STAMBUL_CART_STATE.create({ catalog, storage });

    const lines = state.getLines();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      itemId: 'gyro',
      variantId: 'standard',
      addonIds: ['addon-cucumbers'],
      quantity: 1,
      unitPrice: 380,
    });
    expect(state.getUnitCount()).toBe(1);
    expect(state.getTotal()).toBe(380);
    expect(state.addItem('danar', 'standard')).toBe(false);
    expect(state.addItem('addon-cheese', 'standard')).toBe(false);
    expect(state.setAddon('gyro', 'standard', ['addon-cucumbers'], 'addon-cheese', true)).toBeNull();
  });
});
