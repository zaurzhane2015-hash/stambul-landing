'use strict';

const path = require('path');
const { pathToFileURL } = require('url');
const { test, expect } = require('@playwright/test');
const {
  EXPECTED,
  checkHorizontalOverflow,
  openHome,
  watchPage,
  waitForFonts,
} = require('./helpers');

const ROOT = path.resolve(__dirname, '..');
const INDEX_FILE_URL = pathToFileURL(path.join(ROOT, 'index.html')).href;
const NBSP = '\u00A0';

function formatPrice(amount) {
  return `${String(amount).replace(/\B(?=(\d{3})+(?!\d))/g, NBSP)}${NBSP}₽`;
}

function isMobileProject(page) {
  return page.viewportSize().width <= 768;
}

function headerCart(page) {
  return page.locator('body > header [data-cart-open]');
}

function cartDialog(page) {
  return page.getByRole('dialog', { name: 'Корзина' });
}

function hitCard(page, name) {
  return page
    .locator('#hits article.hit-card')
    .filter({ has: page.getByRole('heading', { level: 3, name, exact: true }) });
}

function hitAddButton(page, name, variantLabel) {
  const namePattern = variantLabel ? new RegExp(variantLabel) : /Добавить/;
  return hitCard(page, name).getByRole('button', { name: namePattern });
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function menuRow(page, name) {
  return page.locator('#menu li.menu-item').filter({
    has: page.locator('.menu-item__name', { hasText: new RegExp(`^${escapeRegExp(name)}$`) }),
  });
}

function menuAddButton(page, itemName, variantLabel) {
  const namePattern = variantLabel ? new RegExp(variantLabel) : /Добавить/;
  return menuRow(page, itemName).getByRole('button', { name: namePattern });
}

function addonRow(page, name) {
  return page.locator('#addons li.addons__item').filter({ hasText: name });
}

function addonsToggle(line) {
  return line.locator('[data-cart-addons-toggle]');
}

function addonCheckbox(line, addonName) {
  return line.getByRole('checkbox', { name: new RegExp(escapeRegExp(addonName)) });
}

async function openAddonsPanel(line) {
  const toggle = addonsToggle(line);
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') {
    await toggle.click();
  }
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
}

async function expandCategory(page, name) {
  const trigger = page.locator('#menu').getByRole('button', { name, exact: true });
  if ((await trigger.getAttribute('aria-expanded')) !== 'true') {
    await trigger.click();
  }
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
}

function cartLine(page, name, variantLabel) {
  let line = cartDialog(page).locator('.cart-line').filter({ hasText: name });
  if (variantLabel) line = line.filter({ hasText: variantLabel });
  return line;
}

async function expectHeaderEmpty(page) {
  const cart = headerCart(page);
  await expect(cart.locator('[data-cart-count]')).toBeHidden();
  await expect(cart.locator('[data-cart-sum]')).toBeHidden();
  await expect(cart, 'в пустой Корзине сумма в шапке не показывается').not.toContainText('₽');
}

async function expectHeaderSummary(page, count, total) {
  const cart = headerCart(page);
  const countElement = cart.locator('[data-cart-count]');
  const sumElement = cart.locator('[data-cart-sum]');

  await expect(countElement).toBeVisible();
  await expect(countElement).toHaveText(String(count));
  await expect(sumElement).toBeVisible();
  await expect(sumElement).toHaveText(formatPrice(total));
}

async function reloadHome(page) {
  await page.reload();
  await page.waitForLoadState('load');
  await waitForFonts(page);
}

test.describe('Добавление в Корзину', () => {
  test('кнопки добавления есть у хитов и блюд меню, а «Добавки» показаны только с ценами', async ({
    page,
  }) => {
    const issues = await openHome(page);
    const catalog = await page.evaluate(() => window.STAMBUL_MENU);
    expect(catalog, 'каталог меню должен быть доступен').toBeTruthy();

    for (const hitId of catalog.hits) {
      const item = catalog.items.find((entry) => entry.id === hitId);
      const card = hitCard(page, item.name);
      await expect(card, `карточка хита «${item.name}»`).toHaveCount(1);

      const buttons = card.getByRole('button');
      await expect(buttons, `кнопки добавления у хита «${item.name}»`).toHaveCount(
        item.variants.length,
      );
      for (let index = 0; index < item.variants.length; index += 1) {
        const variant = item.variants[index];
        await expect(buttons.nth(index)).toContainText(formatPrice(variant.price));
        if (variant.label) await expect(buttons.nth(index)).toContainText(variant.label);
      }
    }

    for (const trigger of await page.locator('#menu .menu-accordion__trigger').all()) {
      if ((await trigger.getAttribute('aria-expanded')) !== 'true') await trigger.click();
    }

    for (const item of catalog.items) {
      const row = menuRow(page, item.name);
      const buttons = row.getByRole('button');
      const isAddon = item.category === 'addons';

      await expect(buttons, `кнопки вариантов позиции «${item.name}»`).toHaveCount(
        isAddon ? 0 : item.variants.length,
      );
      for (let index = 0; index < item.variants.length; index += 1) {
        const variant = item.variants[index];
        const price = formatPrice(variant.price);
        if (isAddon) {
          await expect(row, `цена добавки «${item.name}»`).toContainText(price);
          continue;
        }
        const button = buttons.nth(index);
        await expect(button).toContainText(price);
        if (variant.label) await expect(button).toContainText(variant.label);
      }
    }

    await expect(page.locator('#menu')).toContainText(
      'Добавки выбираются в корзине — отдельно для каждой позиции.',
    );

    const addonItems = catalog.items.filter((item) => item.category === 'addons');
    await expect(page.locator('#addons li.addons__item')).toHaveCount(addonItems.length);
    for (const item of addonItems) {
      const row = addonRow(page, item.name);
      await expect(row.getByRole('button'), `кнопка добавки «${item.name}»`).toHaveCount(0);
      await expect(row).toContainText(formatPrice(item.variants[0].price));
    }
    await expect(page.locator('[data-add-to-cart][data-item-id^="addon-"]')).toHaveCount(0);

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('добавление не открывает Корзину, обновляет счётчик и сумму и показывает уведомление', async ({
    page,
  }) => {
    const issues = await openHome(page);
    await expectHeaderEmpty(page);

    const addClassicLarge = hitAddButton(page, 'Шаурма классическая', 'Большая');
    await addClassicLarge.click();

    await expect(cartDialog(page), 'Корзина не должна открываться сама').toBeHidden();
    await expectHeaderSummary(page, 1, 300);

    const toast = page.getByRole('status');
    await expect(toast).toBeVisible();
    await expect(toast).toHaveText('Добавлено в корзину');

    await addClassicLarge.click();
    await expect(cartDialog(page)).toBeHidden();
    await expectHeaderSummary(page, 2, 600);
    await expect(toast).toHaveText('Добавлено в корзину');

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('одинаковые сочетания объединяются, а разные варианты одной позиции — отдельные строки', async ({
    page,
  }) => {
    const issues = await openHome(page);

    const addLargeFromHit = hitAddButton(page, 'Шаурма классическая', 'Большая');
    const addSmallFromHit = hitAddButton(page, 'Шаурма классическая', 'Маленькая');

    await addLargeFromHit.click();
    await addLargeFromHit.click();
    await addSmallFromHit.click();
    await menuAddButton(page, 'Шаурма классическая', 'Большая').click();

    await expectHeaderSummary(page, 4, 1150);

    await headerCart(page).click();
    const dialog = cartDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.cart-line')).toHaveCount(2);

    const largeLine = cartLine(page, 'Шаурма классическая', 'Большая');
    await expect(largeLine).toHaveCount(1);
    await expect(largeLine).toContainText('300' + NBSP + '₽ / шт.');
    await expect(largeLine.locator('[data-cart-qty]')).toHaveText('3');
    await expect(largeLine.locator('[data-cart-line-sum]')).toHaveText(formatPrice(900));
    await expect(largeLine.getByRole('button', { name: /Удалить/ })).toBeVisible();

    const smallLine = cartLine(page, 'Шаурма классическая', 'Маленькая');
    await expect(smallLine).toHaveCount(1);
    await expect(smallLine).toContainText('250' + NBSP + '₽ / шт.');
    await expect(smallLine.locator('[data-cart-qty]')).toHaveText('1');
    await expect(smallLine.locator('[data-cart-line-sum]')).toHaveText(formatPrice(250));
    await expect(smallLine.getByRole('button', { name: /Уменьшить/ })).toBeDisabled();

    await expect(dialog.locator('[data-cart-total]')).toHaveText(formatPrice(1150));

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('количество, удаление, очистка и итог 2 × 300 + 350 + 50 = 1 000 ₽', async ({ page }) => {
    const issues = await openHome(page);

    const addClassicLarge = hitAddButton(page, 'Шаурма классическая', 'Большая');
    await addClassicLarge.click();
    await addClassicLarge.click();
    await hitAddButton(page, 'Гиро').click();

    await expandCategory(page, 'Напитки и соусы');
    await menuAddButton(page, 'Чай').click();

    await expectHeaderSummary(page, 4, 1000);

    await headerCart(page).click();
    const dialog = cartDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.cart-line')).toHaveCount(3);

    const classicLine = cartLine(page, 'Шаурма классическая', 'Большая');
    await expect(classicLine).toHaveCount(1);
    await expect(classicLine).toContainText('Шаурма классическая');
    await expect(classicLine).toContainText('Большая');
    await expect(classicLine).toContainText('300' + NBSP + '₽ / шт.');
    await expect(classicLine.locator('[data-cart-qty]')).toHaveText('2');
    await expect(classicLine.locator('[data-cart-line-sum]')).toHaveText(formatPrice(600));
    await expect(classicLine.getByRole('button', { name: /Уменьшить/ })).toBeEnabled();
    await expect(classicLine.getByRole('button', { name: /Увеличить/ })).toBeVisible();

    const gyroLine = cartLine(page, 'Гиро');
    await expect(gyroLine).toHaveCount(1);
    await expect(gyroLine).toContainText('350' + NBSP + '₽ / шт.');
    await expect(gyroLine.locator('[data-cart-qty]')).toHaveText('1');
    await expect(gyroLine.locator('[data-cart-line-sum]')).toHaveText(formatPrice(350));
    await expect(gyroLine.getByRole('button', { name: /Уменьшить/ })).toBeDisabled();

    const teaLine = cartLine(page, 'Чай');
    await expect(teaLine).toHaveCount(1);
    await expect(teaLine).toContainText('50' + NBSP + '₽ / шт.');
    await expect(teaLine.locator('[data-cart-qty]')).toHaveText('1');
    await expect(teaLine.locator('[data-cart-line-sum]')).toHaveText(formatPrice(50));
    await expect(teaLine.getByRole('button', { name: /Уменьшить/ })).toBeDisabled();

    const total = dialog.locator('[data-cart-total]');
    await expect(total).toHaveText(formatPrice(1000));
    await expect(dialog).toContainText('1' + NBSP + '000' + NBSP + '₽');

    await teaLine.getByRole('button', { name: /Увеличить/ }).click();
    await expect(teaLine.locator('[data-cart-qty]')).toHaveText('2');
    await expect(teaLine.locator('[data-cart-line-sum]')).toHaveText(formatPrice(100));
    await expect(teaLine.getByRole('button', { name: /Уменьшить/ })).toBeEnabled();
    await expect(total).toHaveText(formatPrice(1050));
    await expectHeaderSummary(page, 5, 1050);

    await teaLine.getByRole('button', { name: /Уменьшить/ }).click();
    await expect(teaLine.locator('[data-cart-qty]')).toHaveText('1');
    await expect(teaLine.getByRole('button', { name: /Уменьшить/ })).toBeDisabled();
    await expect(total).toHaveText(formatPrice(1000));
    await expectHeaderSummary(page, 4, 1000);

    await classicLine.getByRole('button', { name: /Уменьшить/ }).click();
    await expect(classicLine.locator('[data-cart-qty]')).toHaveText('1');
    await expect(classicLine.getByRole('button', { name: /Уменьшить/ })).toBeDisabled();
    await expect(classicLine.locator('[data-cart-line-sum]')).toHaveText(formatPrice(300));
    await expect(total).toHaveText(formatPrice(700));
    await expectHeaderSummary(page, 3, 700);

    await gyroLine.getByRole('button', { name: /Удалить/ }).click();
    await expect(gyroLine).toHaveCount(0);
    await expect(dialog.locator('.cart-line')).toHaveCount(2);
    await expect(total).toHaveText(formatPrice(350));
    await expectHeaderSummary(page, 2, 350);

    await dialog.getByRole('button', { name: 'Очистить корзину' }).click();
    await expect(dialog.locator('.cart-line')).toHaveCount(0);
    await expect(dialog.getByText('В корзине пока пусто')).toBeVisible();
    await expect(dialog.getByRole('link', { name: 'К меню' })).toBeVisible();
    await expect(dialog.locator('[data-cart-content]')).toBeHidden();
    await expect(total).toBeHidden();
    await expect(dialog.getByRole('button', { name: 'Очистить корзину' })).toBeHidden();
    await expectHeaderEmpty(page);

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('добавки привязываются к конкретной позиции и входят в её цену за штуку', async ({
    page,
  }) => {
    const issues = await openHome(page);

    const addClassicLarge = hitAddButton(page, 'Шаурма классическая', 'Большая');
    await addClassicLarge.click();
    await addClassicLarge.click();
    await hitAddButton(page, 'Шаурма в сырном лаваше', 'Большая').click();
    await expandCategory(page, 'Напитки и соусы');
    await menuAddButton(page, 'Чай').click();
    await expectHeaderSummary(page, 4, 950);

    await headerCart(page).click();
    const dialog = cartDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.cart-line')).toHaveCount(3);

    const classicLine = cartLine(page, 'Шаурма классическая', 'Большая');
    const cheeseLavashLine = cartLine(page, 'Шаурма в сырном лаваше', 'Большая');
    const teaLine = cartLine(page, 'Чай');
    await expect(addonsToggle(teaLine), 'напиткам добавки не предлагаются').toHaveCount(0);

    await openAddonsPanel(classicLine);
    await addonCheckbox(classicLine, 'Сыр').click();
    await expect(addonCheckbox(classicLine, 'Сыр')).toBeChecked();
    await expect(classicLine.locator('[data-cart-line-unit-price]')).toHaveText(
      `340${NBSP}₽ / шт.`,
    );
    await expect(classicLine.locator('[data-cart-line-sum]')).toHaveText(formatPrice(680));
    await expect(classicLine.locator('[data-cart-line-addons]')).toHaveText('Добавки: Сыр');
    await expect(dialog.locator('[data-cart-total]')).toHaveText(formatPrice(1030));
    await expectHeaderSummary(page, 4, 1030);

    await openAddonsPanel(cheeseLavashLine);
    await addonCheckbox(cheeseLavashLine, 'Огурцы').click();
    await addonCheckbox(cheeseLavashLine, 'Халапеньо').click();
    await expect(cheeseLavashLine.locator('[data-cart-line-unit-price]')).toHaveText(
      `360${NBSP}₽ / шт.`,
    );
    await expect(cheeseLavashLine.locator('[data-cart-line-addons]')).toContainText('Огурцы');
    await expect(cheeseLavashLine.locator('[data-cart-line-addons]')).toContainText('Халапеньо');
    await expect(classicLine.locator('[data-cart-line-addons]')).toHaveText('Добавки: Сыр');
    await expect(cheeseLavashLine.locator('[data-cart-line-sum]')).toHaveText(formatPrice(360));
    await expect(dialog.locator('[data-cart-total]')).toHaveText(formatPrice(1090));
    await expectHeaderSummary(page, 4, 1090);

    await openAddonsPanel(classicLine);
    await addonCheckbox(classicLine, 'Сыр').click();
    await expect(addonCheckbox(classicLine, 'Сыр')).not.toBeChecked();
    await expect(classicLine.locator('[data-cart-line-unit-price]')).toHaveText(
      `300${NBSP}₽ / шт.`,
    );
    await expect(classicLine.locator('[data-cart-line-sum]')).toHaveText(formatPrice(600));
    await expect(classicLine.locator('[data-cart-line-addons]')).toHaveCount(0);
    await expect(dialog.locator('[data-cart-total]')).toHaveText(formatPrice(1010));
    await expectHeaderSummary(page, 4, 1010);

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('одинаковые наборы добавок объединяются, а с разными наборами остаются отдельными строками', async ({
    page,
  }) => {
    const issues = await openHome(page);

    const addClassicLarge = hitAddButton(page, 'Шаурма классическая', 'Большая');
    await addClassicLarge.click();
    await addClassicLarge.click();
    await headerCart(page).click();
    const dialog = cartDialog(page);
    await expect(dialog.locator('.cart-line')).toHaveCount(1);

    const classicLine = cartLine(page, 'Шаурма классическая', 'Большая');
    await openAddonsPanel(classicLine);
    await addonCheckbox(classicLine, 'Сыр').click();
    await expect(classicLine.locator('[data-cart-line-sum]')).toHaveText(formatPrice(680));
    await expectHeaderSummary(page, 2, 680);

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await addClassicLarge.click();
    await expectHeaderSummary(page, 3, 980);

    await headerCart(page).click();
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.cart-line')).toHaveCount(2);

    const withCheese = dialog.locator('.cart-line').filter({ hasText: 'Добавки: Сыр' });
    const plainLine = dialog.locator('.cart-line').filter({ hasNotText: 'Добавки:' });
    await expect(withCheese).toHaveCount(1);
    await expect(plainLine).toHaveCount(1);

    await openAddonsPanel(plainLine);
    await addonCheckbox(plainLine, 'Сыр').click();
    await expect(dialog.locator('.cart-line')).toHaveCount(1);

    const mergedLine = cartLine(page, 'Шаурма классическая', 'Большая');
    await expect(mergedLine.locator('[data-cart-qty]')).toHaveText('3');
    await expect(mergedLine.locator('[data-cart-line-unit-price]')).toHaveText(
      `340${NBSP}₽ / шт.`,
    );
    await expect(mergedLine.locator('[data-cart-line-sum]')).toHaveText(formatPrice(1020));
    await expect(dialog.locator('[data-cart-total]')).toHaveText(formatPrice(1020));
    await expectHeaderSummary(page, 3, 1020);
    const cheeseCheckbox = addonCheckbox(mergedLine, 'Сыр');
    await expect(cheeseCheckbox).toBeChecked();
    await expect(cheeseCheckbox).toBeFocused();

    await cheeseCheckbox.click();
    await expect(addonCheckbox(mergedLine, 'Сыр')).not.toBeChecked();
    await expect(dialog.locator('.cart-line')).toHaveCount(1);
    await expect(mergedLine.locator('[data-cart-qty]')).toHaveText('3');
    await expect(mergedLine.locator('[data-cart-line-unit-price]')).toHaveText(
      `300${NBSP}₽ / шт.`,
    );
    await expect(mergedLine.locator('[data-cart-line-sum]')).toHaveText(formatPrice(900));
    await expect(mergedLine.locator('[data-cart-line-addons]')).toHaveCount(0);
    await expect(dialog.locator('[data-cart-total]')).toHaveText(formatPrice(900));
    await expectHeaderSummary(page, 3, 900);

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('выбор добавок доступен с клавиатуры и сохраняет фокус в открытой панели', async ({
    page,
  }) => {
    const issues = await openHome(page);
    await hitAddButton(page, 'Шаурма классическая', 'Большая').click();
    await headerCart(page).click();
    const dialog = cartDialog(page);
    await expect(dialog).toBeVisible();

    const line = cartLine(page, 'Шаурма классическая', 'Большая');
    const toggle = addonsToggle(line);
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    const panelId = await toggle.getAttribute('aria-controls');
    expect(panelId, 'у кнопки добавок должен быть aria-controls').toBeTruthy();
    const panel = dialog.locator(`#${panelId}`);
    await expect(panel).toBeHidden();
    await expect(panel).toHaveAttribute('role', 'group');

    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(panel).toBeVisible();

    const cheese = addonCheckbox(line, 'Сыр');
    await expect(cheese).toHaveAccessibleName(/Сыр/);
    await expect(cheese).toHaveAccessibleName(/40/);
    await cheese.focus();
    await page.keyboard.press('Space');
    await expect(cheese).toBeChecked();
    await expect(cheese).toBeFocused();
    await expect(line.locator('[data-cart-line-sum]')).toHaveText(formatPrice(340));
    await expectHeaderSummary(page, 1, 340);

    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(panel).toBeHidden();

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(headerCart(page)).toBeFocused();

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });
});

test.describe('Пустая Корзина и переход к меню', () => {
  test('hero «Заказать» открывает пустую Корзину с заглушкой и «К меню», оформление скрыто', async ({
    page,
  }) => {
    const issues = await openHome(page);
    await expectHeaderEmpty(page);

    await page.locator('#hero').getByRole('button', { name: 'Заказать' }).click();

    const dialog = cartDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('role', 'dialog');
    await expect(dialog).toHaveAttribute('aria-modal', 'true');

    await expect(dialog.getByText('В корзине пока пусто')).toBeVisible();

    const toMenu = dialog.getByRole('link', { name: 'К меню' });
    await expect(toMenu).toBeVisible();
    await expect(toMenu).toHaveAttribute('href', '#menu');

    await expect(dialog.locator('[data-cart-content]')).toBeHidden();
    await expect(dialog.locator('.cart-line')).toHaveCount(0);
    await expect(dialog.locator('[data-cart-total]')).toBeHidden();
    await expect(dialog.locator('form')).toHaveCount(0);
    await expect(dialog.locator('[type="submit"]')).toHaveCount(0);
    await expect(dialog.locator('button:visible')).toHaveCount(1);

    await toMenu.click();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(/#menu$/);
    await expect
      .poll(() => page.evaluate(() => document.querySelector('#menu').getBoundingClientRect().top))
      .toBeLessThan(200);

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });
});

test.describe('Сохранение и устойчивость Корзины', () => {
  test('состав Корзины сохраняется в localStorage и восстанавливается после перезагрузки', async ({
    page,
  }) => {
    const issues = await openHome(page);

    const addClassicLarge = hitAddButton(page, 'Шаурма классическая', 'Большая');
    await addClassicLarge.click();
    await addClassicLarge.click();
    await hitAddButton(page, 'Гиро').click();
    await expectHeaderSummary(page, 3, 950);

    await headerCart(page).click();
    const dialog = cartDialog(page);
    await expect(dialog).toBeVisible();
    const gyroLine = cartLine(page, 'Гиро');
    await openAddonsPanel(gyroLine);
    await addonCheckbox(gyroLine, 'Огурцы').click();
    await expectHeaderSummary(page, 3, 980);
    await expect(dialog.locator('[data-cart-total]')).toHaveText(formatPrice(980));

    const stored = await page.evaluate(() =>
      Object.entries(localStorage).map(([key, value]) => ({ key, value })),
    );
    expect(stored, 'состав Корзины должен сохраняться в localStorage').toHaveLength(1);
    const savedEntries = JSON.parse(stored[0].value);
    expect(Array.isArray(savedEntries)).toBe(true);
    expect(savedEntries).toHaveLength(2);
    expect(savedEntries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          itemId: 'shawarma-classic',
          variantId: 'large',
          addonIds: [],
          quantity: 2,
        }),
        expect.objectContaining({
          itemId: 'gyro',
          variantId: 'standard',
          addonIds: ['addon-cucumbers'],
          quantity: 1,
        }),
      ]),
    );

    await reloadHome(page);
    await expectHeaderSummary(page, 3, 980);
    await expect(cartDialog(page)).toBeHidden();

    await headerCart(page).click();
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.cart-line')).toHaveCount(2);
    await expect(cartLine(page, 'Шаурма классическая', 'Большая').locator('[data-cart-qty]')).toHaveText(
      '2',
    );
    const restoredGyro = cartLine(page, 'Гиро');
    await expect(restoredGyro.locator('[data-cart-line-sum]')).toHaveText(formatPrice(380));
    await expect(restoredGyro.locator('[data-cart-line-addons]')).toHaveText('Добавки: Огурцы');
    await expect(dialog.locator('[data-cart-total]')).toHaveText(formatPrice(980));

    await openAddonsPanel(restoredGyro);
    await expect(addonCheckbox(restoredGyro, 'Огурцы')).toBeChecked();

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('испорченное значение в localStorage даёт пустую Корзину без ошибок', async ({ page }) => {
    const issues = await openHome(page);

    await hitAddButton(page, 'Шаурма классическая', 'Большая').click();
    const storageKey = await page.evaluate(() => Object.keys(localStorage)[0]);
    expect(storageKey, 'после добавления должен появиться ключ localStorage').toBeTruthy();

    await page.evaluate(
      ({ key, value }) => localStorage.setItem(key, value),
      { key: storageKey, value: '{broken json' },
    );

    await reloadHome(page);

    await expectHeaderEmpty(page);
    await headerCart(page).click();
    const dialog = cartDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('В корзине пока пусто')).toBeVisible();
    await expect(dialog.locator('.cart-line')).toHaveCount(0);
    await expectHeaderEmpty(page);

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('устаревшие и неизвестные записи localStorage молча игнорируются', async ({ page }) => {
    const issues = await openHome(page);

    await hitAddButton(page, 'Шаурма классическая', 'Большая').click();
    const storageKey = await page.evaluate(() => Object.keys(localStorage)[0]);
    expect(storageKey, 'после добавления должен появиться ключ localStorage').toBeTruthy();

    const records = [
      null,
      'broken',
      { itemId: 'unknown-item', variantId: 'standard', quantity: 5 },
      { itemId: 'gyro', variantId: 'unknown-variant', quantity: 2 },
      { itemId: 'shawarma-classic', variantId: 'large', quantity: 0 },
      { itemId: 'garbage' },
      { itemId: 'addon-cucumbers', variantId: 'standard', quantity: 3 },
      { itemId: 'addon-cheese', variantId: 'standard', quantity: 1 },
      { itemId: 'shawarma-classic', variantId: 'large', quantity: 1, addonIds: 'addon-cheese' },
      { itemId: 'tea', variantId: 'standard', quantity: 2 },
      {
        itemId: 'shawarma-classic',
        variantId: 'large',
        quantity: 1,
        addonIds: ['addon-unknown', 'addon-cheese', 'addon-cheese'],
      },
      { itemId: 'gyro', variantId: 'standard', quantity: 1 },
    ];

    await page.evaluate(
      ({ key, value }) => localStorage.setItem(key, value),
      { key: storageKey, value: JSON.stringify(records) },
    );

    await reloadHome(page);

    await expectHeaderSummary(page, 4, 790);
    await headerCart(page).click();
    const dialog = cartDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.cart-line')).toHaveCount(3);
    await expect(dialog.locator('.cart-line[data-item-id^="addon-"]')).toHaveCount(0);
    await expect(cartLine(page, 'Чай').locator('[data-cart-qty]')).toHaveText('2');
    await expect(cartLine(page, 'Чай').locator('[data-cart-line-sum]')).toHaveText(formatPrice(100));
    const classicLine = cartLine(page, 'Шаурма классическая', 'Большая');
    await expect(classicLine.locator('[data-cart-line-sum]')).toHaveText(formatPrice(340));
    await expect(classicLine.locator('[data-cart-line-unit-price]')).toHaveText(
      `340${NBSP}₽ / шт.`,
    );
    await expect(classicLine.locator('[data-cart-line-addons]')).toHaveText('Добавки: Сыр');
    await expect(cartLine(page, 'Гиро').locator('[data-cart-line-sum]')).toHaveText(formatPrice(350));
    await expect(dialog).not.toContainText('unknown');
    await expect(dialog.locator('[data-cart-total]')).toHaveText(formatPrice(790));

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('при недоступном localStorage Корзина продолжает работать в памяти', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        configurable: true,
        get() {
          throw new DOMException('localStorage недоступен', 'SecurityError');
        },
      });
    });

    const issues = await openHome(page);
    await expectHeaderEmpty(page);

    await hitAddButton(page, 'Шаурма классическая', 'Большая').click();
    await expectHeaderSummary(page, 1, 300);

    await headerCart(page).click();
    const dialog = cartDialog(page);
    await expect(dialog).toBeVisible();
    const line = cartLine(page, 'Шаурма классическая', 'Большая');
    await expect(line).toHaveCount(1);
    await expect(line.locator('[data-cart-qty]')).toHaveText('1');

    await line.getByRole('button', { name: /Увеличить/ }).click();
    await expect(line.locator('[data-cart-qty]')).toHaveText('2');
    await expect(line.locator('[data-cart-line-sum]')).toHaveText(formatPrice(600));
    await expect(dialog.locator('[data-cart-total]')).toHaveText(formatPrice(600));
    await expectHeaderSummary(page, 2, 600);

    await reloadHome(page);
    await expectHeaderEmpty(page);

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });
});

test.describe('Доступность и закрытие Корзины', () => {
  test('клавиатурный путь добавить → открыть Корзину → Esc, фокус и прокрутка', async ({
    page,
  }) => {
    const issues = await openHome(page);

    let focusedAddButton = false;
    for (let step = 0; step < 40; step += 1) {
      await page.keyboard.press('Tab');
      const info = await page.evaluate(() => {
        const element = document.activeElement;
        if (!element) return null;
        return {
          isAdd: element.hasAttribute('data-add-to-cart'),
          inHits: Boolean(element.closest('#hits')),
          itemId: element.dataset ? element.dataset.itemId : null,
          variantId: element.dataset ? element.dataset.variantId : null,
        };
      });
      if (
        info &&
        info.isAdd &&
        info.inHits &&
        info.itemId === 'shawarma-classic' &&
        info.variantId === 'large'
      ) {
        focusedAddButton = true;
        break;
      }
    }
    expect(focusedAddButton, 'кнопка добавления хита должна достигаться клавиатурой').toBe(true);

    await page.keyboard.press('Enter');
    await expectHeaderSummary(page, 1, 300);
    await expect(cartDialog(page)).toBeHidden();
    await expect(page.getByRole('status')).toHaveText('Добавлено в корзину');

    let focusedHeaderCart = false;
    for (let step = 0; step < 40; step += 1) {
      await page.keyboard.press('Shift+Tab');
      const isHeaderCart = await page.evaluate(() => {
        const element = document.activeElement;
        return Boolean(
          element &&
            element.hasAttribute('data-cart-open') &&
            element.closest('body > header'),
        );
      });
      if (isHeaderCart) {
        focusedHeaderCart = true;
        break;
      }
    }
    expect(focusedHeaderCart, 'кнопка Корзины в шапке должна достигаться клавиатурой').toBe(true);

    await page.evaluate(() => window.scrollTo(0, 200));
    await page.keyboard.press('Enter');

    const dialog = cartDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('aria-modal', 'true');
    await expect(dialog).toHaveAttribute('role', 'dialog');
    await expect(dialog.locator('#cart-title')).toHaveText('Корзина');

    expect(
      await page.evaluate(() => {
        const drawer = document.getElementById('cart-drawer');
        return drawer.contains(document.activeElement);
      }),
      'фокус при открытии должен находиться внутри диалога',
    ).toBe(true);

    const closeButton = dialog.getByRole('button', { name: 'Закрыть корзину' });
    const clearButton = dialog.getByRole('button', { name: 'Очистить корзину' });
    await expect(closeButton).toBeFocused();

    await page.keyboard.press('Shift+Tab');
    await expect(clearButton).toBeFocused();

    await page.keyboard.press('Tab');
    await expect(closeButton).toBeFocused();

    for (let step = 0; step < 8; step += 1) {
      await page.keyboard.press('Tab');
      const insideDialog = await page.evaluate(() =>
        document.getElementById('cart-drawer').contains(document.activeElement),
      );
      expect(insideDialog, `фокус должен удерживаться в диалоге (шаг ${step + 1})`).toBe(true);
    }

    const scrollBeforeWheel = await page.evaluate(() => window.scrollY);
    await page.mouse.wheel(0, 600);
    await page.waitForTimeout(150);
    expect(
      await page.evaluate(() => window.scrollY),
      'прокрутка страницы под открытым диалогом должна быть заблокирована',
    ).toBe(scrollBeforeWheel);

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(headerCart(page)).toBeFocused();

    await page.mouse.wheel(0, 400);
    await expect
      .poll(() => page.evaluate(() => window.scrollY))
      .toBeGreaterThan(scrollBeforeWheel);

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('закрывается кнопкой закрытия и кликом по затемнению, возвращая фокус открывателю', async ({
    page,
  }) => {
    const issues = await openHome(page);

    const heroOrder = page.locator('#hero').getByRole('button', { name: 'Заказать' });
    await heroOrder.click();
    const dialog = cartDialog(page);
    await expect(dialog).toBeVisible();

    await dialog.getByRole('button', { name: 'Закрыть корзину' }).click();
    await expect(dialog).toBeHidden();
    await expect(heroOrder).toBeFocused();

    const cartButton = headerCart(page);
    await cartButton.click();
    await expect(dialog).toBeVisible();

    await dialog.locator('#cart-title').click();
    await expect(dialog, 'клик по содержимому панели не должен закрывать её').toBeVisible();

    if (!isMobileProject(page)) {
      await page.mouse.click(20, 200);
      await expect(dialog).toBeHidden();
      await expect(cartButton).toBeFocused();
    } else {
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(cartButton).toBeFocused();
    }

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('при prefers-reduced-motion анимации и переходы Корзины отключены', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const issues = await openHome(page);

    await expect
      .poll(() =>
        page.evaluate(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches),
      )
      .toBe(true);

    await hitAddButton(page, 'Шаурма классическая', 'Большая').click();
    await headerCart(page).click();
    await expect(cartDialog(page)).toBeVisible();

    const durations = await page.evaluate(() => {
      const toMilliseconds = (value) =>
        Math.max(
          ...value.split(',').map((part) => {
            const trimmed = part.trim();
            const number = Number.parseFloat(trimmed);
            return trimmed.endsWith('ms') ? number : number * 1000;
          }),
        );
      const drawer = document.querySelector('[data-cart-drawer]');
      const overlay = document.querySelector('[data-cart-overlay]');
      const toast = document.querySelector('[data-toast]');
      return {
        scrollBehavior: getComputedStyle(document.documentElement).scrollBehavior,
        drawerAnimation: toMilliseconds(getComputedStyle(drawer).animationDuration),
        overlayAnimation: toMilliseconds(getComputedStyle(overlay).animationDuration),
        toastTransition: toMilliseconds(getComputedStyle(toast).transitionDuration),
      };
    });

    expect(durations.scrollBehavior).toBe('auto');
    expect(durations.drawerAnimation).toBeLessThanOrEqual(1);
    expect(durations.overlayAnimation).toBeLessThanOrEqual(1);
    expect(durations.toastTransition).toBeLessThanOrEqual(1);

    await page.keyboard.press('Escape');
    await expect(cartDialog(page)).toBeHidden();

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });
});

test.describe('Мобильная панель Корзины', () => {
  test('на 360 px панель занимает всю ширину, не переполняется, кнопки доступны', async ({
    page,
  }) => {
    test.skip(!isMobileProject(page), 'сценарий проверяется на мобильной ширине');

    const issues = await openHome(page);

    const addClassicLarge = hitAddButton(page, 'Шаурма классическая', 'Большая');
    await addClassicLarge.click();
    await addClassicLarge.click();
    await hitAddButton(page, 'Шаурма классическая', 'Маленькая').click();
    await hitAddButton(page, 'Гиро').click();
    await expectHeaderSummary(page, 4, 1200);
    await checkHorizontalOverflow(page);

    await headerCart(page).click();
    const dialog = cartDialog(page);
    await expect(dialog).toBeVisible();

    const viewport = page.viewportSize();
    await expect
      .poll(async () => {
        const current = await dialog.boundingBox();
        return current ? Math.abs(current.x) : Number.POSITIVE_INFINITY;
      })
      .toBeLessThanOrEqual(1);
    const box = await dialog.boundingBox();
    expect(box).not.toBeNull();
    expect(box.width, 'панель должна занимать всю ширину экрана').toBeGreaterThanOrEqual(
      viewport.width - 1,
    );
    expect(box.x).toBeLessThanOrEqual(1);
    expect(box.height, 'панель должна занимать почти всю высоту экрана').toBeGreaterThanOrEqual(
      viewport.height * 0.9,
    );

    const overflow = await dialog.evaluate((drawer) => {
      const body = drawer.querySelector('.cart-drawer__body');
      return {
        drawerScrollWidth: drawer.scrollWidth,
        drawerClientWidth: drawer.clientWidth,
        bodyScrollWidth: body.scrollWidth,
        bodyClientWidth: body.clientWidth,
      };
    });
    expect(overflow.drawerScrollWidth).toBeLessThanOrEqual(overflow.drawerClientWidth + 1);
    expect(overflow.bodyScrollWidth).toBeLessThanOrEqual(overflow.bodyClientWidth + 1);
    await checkHorizontalOverflow(page);

    const lines = dialog.locator('.cart-line');
    await expect(lines).toHaveCount(3);
    const lineCount = await lines.count();
    for (let index = 0; index < lineCount; index += 1) {
      const lineBox = await lines.nth(index).boundingBox();
      expect(lineBox.x, 'строка не должна выходить за левый край').toBeGreaterThanOrEqual(-1);
      expect(
        lineBox.x + lineBox.width,
        'строка не должна выходить за правый край',
      ).toBeLessThanOrEqual(viewport.width + 1);
    }

    const classicLine = cartLine(page, 'Шаурма классическая', 'Большая');
    await openAddonsPanel(classicLine);
    const cheeseLabel = classicLine.locator('.cart-addon').filter({ hasText: 'Сыр' });
    const cheeseLabelBox = await cheeseLabel.boundingBox();
    expect(cheeseLabelBox, 'строка добавки «Сыр» должна иметь размеры').not.toBeNull();
    expect(cheeseLabelBox.height, 'строка добавки должна быть доступна для нажатия').toBeGreaterThanOrEqual(
      36,
    );
    expect(cheeseLabelBox.x).toBeGreaterThanOrEqual(0);
    expect(cheeseLabelBox.x + cheeseLabelBox.width).toBeLessThanOrEqual(viewport.width + 1);
    await addonCheckbox(classicLine, 'Сыр').click();
    await expectHeaderSummary(page, 4, 1280);
    await expect(classicLine.locator('[data-cart-line-unit-price]')).toHaveText(
      `340${NBSP}₽ / шт.`,
    );
    await expect(classicLine.locator('[data-cart-line-sum]')).toHaveText(formatPrice(680));
    await expect(dialog.locator('[data-cart-total]')).toHaveText(formatPrice(1280));
    await expect(lines).toHaveCount(3);
    await checkHorizontalOverflow(page);
    const overflowWithPanel = await dialog.evaluate((drawer) => {
      const body = drawer.querySelector('.cart-drawer__body');
      return {
        drawerScrollWidth: drawer.scrollWidth,
        drawerClientWidth: drawer.clientWidth,
        bodyScrollWidth: body.scrollWidth,
        bodyClientWidth: body.clientWidth,
      };
    });
    expect(overflowWithPanel.drawerScrollWidth).toBeLessThanOrEqual(
      overflowWithPanel.drawerClientWidth + 1,
    );
    expect(overflowWithPanel.bodyScrollWidth).toBeLessThanOrEqual(
      overflowWithPanel.bodyClientWidth + 1,
    );

    const plus = classicLine.getByRole('button', { name: /Увеличить/ });
    const minus = classicLine.getByRole('button', { name: /Уменьшить/ });
    const remove = classicLine.getByRole('button', { name: /Удалить/ });
    const addonsButton = addonsToggle(classicLine);

    for (const [label, button] of [
      ['плюс', plus],
      ['минус', minus],
      ['удалить', remove],
      ['добавки', addonsButton],
    ]) {
      const buttonBox = await button.boundingBox();
      expect(buttonBox, `кнопка «${label}» должна иметь размеры`).not.toBeNull();
      expect(buttonBox.width, `кнопка «${label}» должна быть доступна`).toBeGreaterThanOrEqual(36);
      expect(buttonBox.height, `кнопка «${label}» должна быть доступна`).toBeGreaterThanOrEqual(36);
      expect(buttonBox.x).toBeGreaterThanOrEqual(0);
      expect(buttonBox.x + buttonBox.width).toBeLessThanOrEqual(viewport.width + 1);
    }

    await plus.click();
    await expect(classicLine.locator('[data-cart-qty]')).toHaveText('3');
    await expect(classicLine.locator('[data-cart-line-sum]')).toHaveText(formatPrice(1020));
    await expectHeaderSummary(page, 5, 1620);
    await minus.click();
    await expect(classicLine.locator('[data-cart-qty]')).toHaveText('2');
    await expect(classicLine.locator('[data-cart-line-sum]')).toHaveText(formatPrice(680));
    await expectHeaderSummary(page, 4, 1280);

    const gyroLine = cartLine(page, 'Гиро');
    await gyroLine.getByRole('button', { name: /Удалить/ }).click();
    await expect(gyroLine).toHaveCount(0);
    await expect(lines).toHaveCount(2);
    await expect(dialog.locator('[data-cart-total]')).toHaveText(formatPrice(930));
    await expectHeaderSummary(page, 3, 930);
    await checkHorizontalOverflow(page);

    await dialog.getByRole('button', { name: 'Закрыть корзину' }).click();
    await expect(dialog).toBeHidden();
    await expect(headerCart(page)).toBeFocused();

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });
});

test.describe('Корзина при открытии с диска', () => {
  test('со страницы file:// Позиция меню добавляется в Корзину и она открывается', async ({
    page,
  }) => {
    const issues = watchPage(page);
    await page.goto(INDEX_FILE_URL);
    await page.waitForLoadState('load');
    await waitForFonts(page);

    await expect(page).toHaveTitle(EXPECTED.title);
    await expectHeaderEmpty(page);

    await hitAddButton(page, 'Шаурма классическая', 'Большая').click();
    await expectHeaderSummary(page, 1, 300);
    await expect(page.getByRole('status')).toHaveText('Добавлено в корзину');

    await headerCart(page).click();
    const dialog = cartDialog(page);
    await expect(dialog).toBeVisible();

    const line = cartLine(page, 'Шаурма классическая', 'Большая');
    await expect(line).toHaveCount(1);
    await line.getByRole('button', { name: /Увеличить/ }).click();
    await expect(line.locator('[data-cart-qty]')).toHaveText('2');
    await expect(dialog.locator('[data-cart-total]')).toHaveText(formatPrice(600));

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    for (const url of issues.requests) {
      expect(url.startsWith('file://'), `запрос со страницы с диска должен быть локальным: ${url}`).toBe(
        true,
      );
    }
    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });
});
