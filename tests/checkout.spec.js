'use strict';

const { test, expect } = require('@playwright/test');
const {
  formatPrice,
  loadStoreData,
  routeDataFile,
  escapeRegExp,
  headerCart,
  cartDialog,
  hitAddButton,
  menuRow,
  expandCategory,
  checkHorizontalOverflow,
  openHome,
  expectVisibleFocus,
} = require('./helpers');

const { config: CONFIG, menu: MENU } = loadStoreData();
const WHATSAPP_NUMBER = String(CONFIG.whatsapp || '').replace(/\D/g, '');
const TELEGRAM_USERNAME = String(CONFIG.telegramUsername || '')
  .trim()
  .replace(/^@+/, '');

function menuItem(id) {
  const item = MENU.items.find((entry) => entry.id === id);
  if (!item) throw new Error(`В каталоге меню нет позиции ${id}`);
  return item;
}

function variantOf(item, variantId) {
  const variant = item.variants.find((entry) => entry.id === variantId);
  if (!variant) throw new Error(`У позиции ${item.id} нет варианта ${variantId}`);
  return variant;
}

function categoryName(id) {
  const category = MENU.categories.find((entry) => entry.id === id);
  if (!category) throw new Error(`В каталоге меню нет категории ${id}`);
  return category.name;
}

const CLASSIC = menuItem('shawarma-classic');
const CLASSIC_LARGE = variantOf(CLASSIC, 'large');
const GYRO = menuItem('gyro');
const GYRO_STANDARD = GYRO.variants[0];
const TEA = menuItem('tea');
const TEA_STANDARD = TEA.variants[0];
const CUCUMBERS = menuItem('addon-cucumbers');
const CUCUMBERS_STANDARD = CUCUMBERS.variants[0];
const DRINKS_CATEGORY = categoryName('drinks');

const EXAMPLE_COUNT = 4;
const EXAMPLE_TOTAL =
  CLASSIC_LARGE.price * 2 + GYRO_STANDARD.price + TEA_STANDARD.price;
const GYRO_WITH_CUCUMBERS_TOTAL = GYRO_STANDARD.price + CUCUMBERS_STANDARD.price;

function orderField(dialog, label) {
  return dialog.getByLabel(label, { exact: true });
}

function fieldError(dialog, field) {
  return dialog.locator(`[data-error-for="${field}"]`);
}

async function openCartWithExampleOrder(page) {
  await hitAddButton(page, CLASSIC.name, CLASSIC_LARGE.label).click();
  await hitAddButton(page, CLASSIC.name, CLASSIC_LARGE.label).click();
  await hitAddButton(page, GYRO.name).click();
  await expandCategory(page, DRINKS_CATEGORY);
  await menuRow(page, TEA.name).getByRole('button', { name: /Добавить/ }).click();
  await expect(headerCart(page).locator('[data-cart-count]')).toHaveText(String(EXAMPLE_COUNT));
  await expect(headerCart(page).locator('[data-cart-sum]')).toHaveText(formatPrice(EXAMPLE_TOTAL));
  await headerCart(page).click();
  const dialog = cartDialog(page);
  await expect(dialog).toBeVisible();
  return dialog;
}

function expectedOrderText({ delivery = false, comment = '' } = {}) {
  const lines = [
    `Заказ с сайта «${CONFIG.name || 'Стамбул'}»`,
    '',
    'Состав:',
    `1. ${CLASSIC.name} (${CLASSIC_LARGE.label}) × 2 — ${formatPrice(CLASSIC_LARGE.price * 2)}`,
    `2. ${GYRO.name} × 1 — ${formatPrice(GYRO_STANDARD.price)}`,
    `3. ${TEA.name} × 1 — ${formatPrice(TEA_STANDARD.price)}`,
    '',
    `Итого: ${formatPrice(EXAMPLE_TOTAL)}`,
    '',
    `Получение: ${delivery ? 'доставка' : 'самовывоз'}`,
    'Имя: Иван',
    'Телефон: +7 900 123-45-67',
  ];
  if (delivery) lines.push('Адрес: Адыгейск, ул. Примерная, 1');
  if (comment) lines.push(`Комментарий: ${comment}`);
  return lines.join('\n');
}

async function stubMessenger(context, pattern, title) {
  await context.route(pattern, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/html; charset=utf-8',
      body: `<!doctype html><title>${title} stub</title>`,
    }),
  );
}

async function stubWhatsApp(context) {
  await stubMessenger(context, 'https://wa.me/**', 'WhatsApp');
}

async function stubTelegram(context) {
  await stubMessenger(context, 'https://t.me/**', 'Telegram');
}

async function stubMax(context) {
  await stubMessenger(context, 'https://max.ru/**', 'MAX');
}

async function blockClipboard(page) {
  await page.addInitScript(() => {
    if (navigator.clipboard) {
      Object.defineProperty(navigator.clipboard, 'writeText', {
        configurable: true,
        value: () => Promise.reject(new Error('Clipboard unavailable')),
      });
    }
    Document.prototype.execCommand = () => false;
  });
}

async function overrideContacts(context, overrides) {
  await routeDataFile(context, overrides);
}

async function fillOrderForm(dialog, { delivery = false, comment = '' } = {}) {
  await orderField(dialog, 'Имя').fill('Иван');
  await orderField(dialog, 'Телефон').fill('+7 900 123-45-67');
  if (delivery) {
    await dialog.getByRole('radio', { name: 'Доставка' }).check();
    await orderField(dialog, 'Адрес').fill('Адыгейск, ул. Примерная, 1');
  }
  if (comment) await orderField(dialog, 'Комментарий').fill(comment);
}

async function submitAndCapturePopup(page, submitButton) {
  const popupPromise = page.waitForEvent('popup');
  await submitButton.click();
  const popup = await popupPromise;
  await popup.waitForLoadState('domcontentloaded');
  return popup;
}

// Буфер обмена Windows может вернуть переводы строк как CRLF — сравниваем с \n.
async function readClipboard(page) {
  return page.evaluate(async () => (await navigator.clipboard.readText()).replace(/\r\n/g, '\n'));
}

function countPopups(context) {
  const counter = { count: 0 };
  context.on('page', () => {
    counter.count += 1;
  });
  return counter;
}

const MAX_PROFILE_URL = 'https://max.ru/u/stambul_demo';

function expectedWhatsAppUrl(text) {
  return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`;
}

function expectedTelegramUrl(text, username = TELEGRAM_USERNAME) {
  return `https://t.me/${username}?text=${encodeURIComponent(text)}`;
}

function expectedMaxShareUrl(text) {
  return `https://max.ru/:share?text=${encodeURIComponent(text)}`;
}

const MAX_OPENED_STATUS =
  'Чат в MAX открыт. Текст заказа скопирован — вставьте его в сообщение';

const CHANNEL_MATRIX = [
  {
    name: 'все каналы',
    config: {},
    visible: [
      'Отправить в Telegram',
      'Отправить в MAX',
      'Отправить в WhatsApp',
      'Скопировать заказ',
    ],
    primary: 'Отправить в Telegram',
  },
  {
    name: 'MAX + WhatsApp',
    config: { telegramUsername: '' },
    visible: ['Отправить в MAX', 'Отправить в WhatsApp', 'Скопировать заказ'],
    primary: 'Отправить в MAX',
  },
  {
    name: 'только MAX',
    config: { telegramUsername: '', whatsapp: '' },
    visible: ['Отправить в MAX', 'Скопировать заказ'],
    primary: 'Отправить в MAX',
  },
  {
    name: 'Telegram + MAX',
    config: { whatsapp: '' },
    visible: ['Отправить в Telegram', 'Отправить в MAX', 'Скопировать заказ'],
    primary: 'Отправить в Telegram',
  },
  {
    name: 'Telegram + WhatsApp с пустым профилем MAX',
    config: { maxProfileUrl: '' },
    visible: [
      'Отправить в Telegram',
      'Отправить в MAX',
      'Отправить в WhatsApp',
      'Скопировать заказ',
    ],
    primary: 'Отправить в Telegram',
  },
  {
    name: 'только MAX с пустым профилем MAX',
    config: { telegramUsername: '', whatsapp: '', maxProfileUrl: '' },
    visible: ['Отправить в MAX', 'Скопировать заказ'],
    primary: 'Отправить в MAX',
  },
];

async function visibleActionButtons(dialog) {
  return dialog.locator('.order-form__actions button:visible').evaluateAll((buttons) =>
    buttons.map((button) => ({
      label: button.textContent.trim(),
      type: button.getAttribute('type'),
      primary: button.classList.contains('btn--primary'),
    })),
  );
}

test.describe('Каналы Заказа и главная кнопка', () => {
  for (const matrixCase of CHANNEL_MATRIX) {
    test(`матрица конфигурации «${matrixCase.name}»: видимые кнопки, порядок и главная кнопка`, async ({
      page,
      context,
    }) => {
      if (Object.keys(matrixCase.config).length) {
        await overrideContacts(context, matrixCase.config);
      }
      const issues = await openHome(page);
      const dialog = await openCartWithExampleOrder(page);
      const buttons = await visibleActionButtons(dialog);

      expect(buttons.map((button) => button.label)).toEqual(matrixCase.visible);
      const primaryButtons = buttons.filter((button) => button.primary);
      expect(primaryButtons).toHaveLength(1);
      expect(primaryButtons[0].label).toBe(matrixCase.primary);
      expect(primaryButtons[0].type).toBe('submit');
      for (const button of buttons) {
        if (button.label === matrixCase.primary) continue;
        expect(button.primary, `«${button.label}» должна быть вторичной`).toBe(false);
        expect(button.type, `«${button.label}» не должна отправлять форму`).toBe('button');
      }

      await expect(dialog.locator('[data-order-status]')).toHaveAttribute('aria-live', 'polite');
      expect(issues.consoleErrors).toEqual([]);
      expect(issues.failedRequests).toEqual([]);
    });
  }

  test('Enter в поле формы отправляет Заказ в Telegram, когда Telegram настроен', async ({
    page,
    context,
  }) => {
    await stubTelegram(context);
    const issues = await openHome(page);
    const dialog = await openCartWithExampleOrder(page);
    await fillOrderForm(dialog);

    const popupPromise = page.waitForEvent('popup');
    await orderField(dialog, 'Телефон').press('Enter');
    const popup = await popupPromise;
    await popup.waitForLoadState('domcontentloaded');
    expect(popup.url()).toBe(expectedTelegramUrl(expectedOrderText()));
    await popup.close();

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('без Telegram главная кнопка и Enter отправляют Заказ в MAX', async ({ page, context }) => {
    await overrideContacts(context, { telegramUsername: '', maxProfileUrl: '' });
    await stubMax(context);
    const popups = countPopups(context);
    const issues = await openHome(page);
    const dialog = await openCartWithExampleOrder(page);

    const primary = dialog.locator('.order-form__actions button[type="submit"]');
    await expect(primary).toHaveText('Отправить в MAX');
    await expect(dialog.getByRole('button', { name: 'Отправить в Telegram' })).toHaveCount(0);
    await fillOrderForm(dialog);
    expect(popups.count, 'до явного нажатия вкладки не открываются').toBe(0);

    const expected = expectedOrderText();
    const enterPopupPromise = page.waitForEvent('popup');
    await orderField(dialog, 'Имя').press('Enter');
    const enterPopup = await enterPopupPromise;
    await enterPopup.waitForLoadState('domcontentloaded');
    expect(enterPopup.url()).toBe(expectedMaxShareUrl(expected));
    await enterPopup.close();

    const clickPopupPromise = page.waitForEvent('popup');
    await primary.click();
    const clickPopup = await clickPopupPromise;
    await clickPopup.waitForLoadState('domcontentloaded');
    expect(clickPopup.url()).toBe(expectedMaxShareUrl(expected));
    await clickPopup.close();

    expect(popups.count).toBe(2);
    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('MAX с пустым maxProfileUrl открывает официальный шеринг с эталонным Текстом заказа при доставке и комментарии', async ({
    page,
    context,
  }) => {
    await overrideContacts(context, { maxProfileUrl: '' });
    await stubMax(context);
    const issues = await openHome(page);
    const dialog = await openCartWithExampleOrder(page);
    await fillOrderForm(dialog, { delivery: true, comment: 'без лука' });

    const popup = await submitAndCapturePopup(
      page,
      dialog.getByRole('button', { name: 'Отправить в MAX' }),
    );
    const expected = expectedOrderText({ delivery: true, comment: 'без лука' });
    expect(popup.url()).toBe(expectedMaxShareUrl(expected));
    const url = new URL(popup.url());
    expect(url.origin).toBe('https://max.ru');
    expect(url.pathname).toBe('/:share');
    expect(url.searchParams.get('text')).toBe(expected);
    await popup.close();

    await expect(dialog.locator('[data-order-status]')).toHaveText('');
    await expect(dialog.locator('[data-manual-copy]')).toBeHidden();
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.cart-line')).toHaveCount(3);
    await expect(orderField(dialog, 'Имя')).toHaveValue('Иван');
    await expect(orderField(dialog, 'Телефон')).toHaveValue('+7 900 123-45-67');
    await expect(orderField(dialog, 'Адрес')).toHaveValue('Адыгейск, ул. Примерная, 1');
    await expect(orderField(dialog, 'Комментарий')).toHaveValue('без лука');
    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('MAX-шеринг при самовывозе с добавками передаёт эталонный Текст заказа', async ({
    page,
    context,
  }) => {
    await overrideContacts(context, { maxProfileUrl: '' });
    await stubMax(context);
    const issues = await openHome(page);
    await hitAddButton(page, GYRO.name).click();
    await headerCart(page).click();
    const dialog = cartDialog(page);
    const gyroLine = dialog.locator('.cart-line').filter({ hasText: GYRO.name });
    await gyroLine.locator('[data-cart-addons-toggle]').click();
    await gyroLine
      .getByRole('checkbox', { name: new RegExp(escapeRegExp(CUCUMBERS.name)) })
      .click();
    await orderField(dialog, 'Имя').fill('Иван');
    await orderField(dialog, 'Телефон').fill('9001234567');

    const expectedLine = `1. ${GYRO.name} (добавки: ${CUCUMBERS.name}) × 1 — ${formatPrice(
      GYRO_WITH_CUCUMBERS_TOTAL,
    )}`;
    const expected = [
      `Заказ с сайта «${CONFIG.name}»`,
      '',
      'Состав:',
      expectedLine,
      '',
      `Итого: ${formatPrice(GYRO_WITH_CUCUMBERS_TOTAL)}`,
      '',
      'Получение: самовывоз',
      'Имя: Иван',
      'Телефон: 9001234567',
    ].join('\n');

    const popup = await submitAndCapturePopup(
      page,
      dialog.getByRole('button', { name: 'Отправить в MAX' }),
    );
    const text = new URL(popup.url()).searchParams.get('text');
    expect(popup.url()).toBe(expectedMaxShareUrl(expected));
    expect(text).toBe(expected);
    expect(text).not.toContain('Адрес:');
    expect(text).not.toContain('Комментарий:');
    await popup.close();

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('MAX с заполненным maxProfileUrl открывает чат, копирует Текст заказа и показывает статус', async ({
    page,
    context,
  }) => {
    await overrideContacts(context, { maxProfileUrl: MAX_PROFILE_URL });
    await stubMax(context);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const issues = await openHome(page);
    const dialog = await openCartWithExampleOrder(page);
    await fillOrderForm(dialog, { delivery: true, comment: 'без лука' });

    const popup = await submitAndCapturePopup(
      page,
      dialog.getByRole('button', { name: 'Отправить в MAX' }),
    );
    expect(popup.url()).toBe(MAX_PROFILE_URL);
    await popup.close();

    const expected = expectedOrderText({ delivery: true, comment: 'без лука' });
    await expect.poll(() => readClipboard(page)).toBe(expected);
    const status = dialog.locator('[data-order-status]');
    await expect(status).toHaveAttribute('aria-live', 'polite');
    await expect(status).toHaveText(MAX_OPENED_STATUS);
    await expect(dialog.locator('[data-manual-copy]')).toBeHidden();
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.cart-line')).toHaveCount(3);
    await expect(orderField(dialog, 'Имя')).toHaveValue('Иван');
    await expect(orderField(dialog, 'Комментарий')).toHaveValue('без лука');

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('MAX с заполненным maxProfileUrl при отказе копирования всё равно открывает вкладку и показывает выделенный текст', async ({
    page,
    context,
  }) => {
    await overrideContacts(context, { maxProfileUrl: MAX_PROFILE_URL });
    await stubMax(context);
    await blockClipboard(page);
    const issues = await openHome(page);
    const dialog = await openCartWithExampleOrder(page);
    await fillOrderForm(dialog, { delivery: true, comment: 'без лука' });

    const popup = await submitAndCapturePopup(
      page,
      dialog.getByRole('button', { name: 'Отправить в MAX' }),
    );
    expect(popup.url()).toBe(MAX_PROFILE_URL);
    await popup.close();

    const expected = expectedOrderText({ delivery: true, comment: 'без лука' });
    const manual = dialog.locator('[data-manual-copy]');
    await expect(manual).toBeVisible();
    const manualText = manual.getByLabel('Текст заказа', { exact: true });
    await expect(manualText).toHaveValue(expected);
    const selection = await manualText.evaluate((element) => ({
      start: element.selectionStart,
      end: element.selectionEnd,
      length: element.value.length,
      focused: document.activeElement === element,
    }));
    expect(selection.start).toBe(0);
    expect(selection.end).toBe(selection.length);
    expect(selection.focused, 'поле ручного копирования должно быть в фокусе').toBe(true);

    const status = dialog.locator('[data-order-status]');
    await expect(status).toHaveAttribute('aria-live', 'polite');
    await expect(status).toHaveText(/вручную/i);
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.cart-line')).toHaveCount(3);
    await expect(orderField(dialog, 'Имя')).toHaveValue('Иван');

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('загрузка и подготовка формы не обращаются к мессенджерам; переход в MAX только по кнопке', async ({
    page,
    context,
  }) => {
    await overrideContacts(context, { maxProfileUrl: MAX_PROFILE_URL });
    await stubMax(context);
    await stubTelegram(context);
    await stubWhatsApp(context);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const popups = countPopups(context);
    const issues = await openHome(page);
    const messengerRequests = () =>
      issues.requests.filter((url) => /(?:t\.me|wa\.me|max\.ru)/i.test(url));

    expect(messengerRequests(), 'при загрузке нет запросов к мессенджерам').toEqual([]);
    const dialog = await openCartWithExampleOrder(page);
    await fillOrderForm(dialog);
    await page.waitForLoadState('networkidle');
    expect(messengerRequests(), 'до клика нет запросов к мессенджерам').toEqual([]);
    expect(popups.count, 'до явного нажатия вкладки не открываются').toBe(0);

    const popup = await submitAndCapturePopup(
      page,
      dialog.getByRole('button', { name: 'Отправить в MAX' }),
    );
    expect(popup.url()).toBe(MAX_PROFILE_URL);
    await popup.close();
    expect(messengerRequests(), 'переход выполняется только в новой вкладке').toEqual([]);
    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });
});

test.describe('Оформление заказа и отправка в WhatsApp', () => {
  test('в непустой Корзине видны форма и состав с итогом; способ получения переключает адрес', async ({
    page,
  }) => {
    const issues = await openHome(page);
    await hitAddButton(page, CLASSIC.name, CLASSIC_LARGE.label).click();
    await headerCart(page).click();
    const dialog = cartDialog(page);
    await expect(dialog).toBeVisible();

    const preview = dialog.locator('[data-order-preview]');
    await expect(preview).toBeVisible();
    await expect(preview).toContainText('Состав заказа');
    await expect(preview).toContainText(`${CLASSIC.name} (${CLASSIC_LARGE.label})`);
    await expect(preview).toContainText(formatPrice(CLASSIC_LARGE.price));
    await expect(dialog.locator('form[data-order-form]')).toBeVisible();

    const pickup = dialog.getByRole('radio', { name: 'Самовывоз' });
    const delivery = dialog.getByRole('radio', { name: 'Доставка' });
    const address = orderField(dialog, 'Адрес');
    await expect(pickup).toBeChecked();
    await expect(delivery).not.toBeChecked();
    await expect(address).toBeHidden();
    await expect(address).not.toHaveAttribute('required');

    await delivery.check();
    await expect(delivery).toBeChecked();
    await expect(address).toBeVisible();
    await expect(address).toHaveAttribute('required');

    await address.fill('Адыгейск, ул. Примерная, 1');
    await pickup.check();
    await expect(address).toBeHidden();
    await expect(address).not.toHaveAttribute('required');

    await delivery.check();
    await expect(address).toBeVisible();
    await expect(address).toHaveValue('Адыгейск, ул. Примерная, 1');

    await checkHorizontalOverflow(page);
    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('валидация не открывает WhatsApp, показывает сообщения, aria-invalid и ведёт фокус по полям', async ({
    page,
    context,
  }) => {
    await stubWhatsApp(context);
    const issues = await openHome(page);
    const dialog = await openCartWithExampleOrder(page);
    const submit = dialog.getByRole('button', { name: 'Отправить в WhatsApp' });
    const name = orderField(dialog, 'Имя');
    const phone = orderField(dialog, 'Телефон');
    const address = orderField(dialog, 'Адрес');
    const comment = orderField(dialog, 'Комментарий');

    let popupCount = 0;
    context.on('page', () => {
      popupCount += 1;
    });

    await submit.click();
    await expect(fieldError(dialog, 'name')).toHaveText(/имя/i);
    await expect(fieldError(dialog, 'phone')).toHaveText(/телефон/i);
    await expect(name).toHaveAttribute('aria-invalid', 'true');
    await expect(phone).toHaveAttribute('aria-invalid', 'true');
    await expect(fieldError(dialog, 'name')).toHaveAttribute('aria-live', 'polite');
    await expect(fieldError(dialog, 'phone')).toHaveAttribute('aria-live', 'polite');
    await expect(dialog.locator('#order-name-error')).toHaveText(/имя/i);
    await expect(name).toBeFocused();
    expect(popupCount, 'при ошибках вкладка мессенджера не открывается').toBe(0);

    await name.fill('А');
    await submit.click();
    await expect(fieldError(dialog, 'name')).toHaveText(/имя/i);
    await expect(name).toBeFocused();

    await name.fill('  Иван  ');
    await expect(fieldError(dialog, 'name')).toHaveText('');
    await expect(name).toHaveAttribute('aria-invalid', 'false');
    await phone.fill('12345');
    await submit.click();
    await expect(fieldError(dialog, 'phone')).toHaveText(/телефон/i);
    await expect(phone).toBeFocused();

    await phone.fill('1234567890');
    await expect(fieldError(dialog, 'phone')).toHaveText(/телефон/i);
    await submit.click();
    await expect(fieldError(dialog, 'phone')).toHaveText(/телефон/i);
    await expect(phone).toBeFocused();

    await phone.fill('+7 (900) 123-45-67');
    await expect(fieldError(dialog, 'phone')).toHaveText('');
    await expect(phone).toHaveAttribute('aria-invalid', 'false');

    await dialog.getByRole('radio', { name: 'Доставка' }).check();
    await expect(address).toBeVisible();
    await submit.click();
    await expect(fieldError(dialog, 'address')).toHaveText(/адрес/i);
    await expect(address).toHaveAttribute('aria-invalid', 'true');
    await expect(address).toBeFocused();
    await expect(fieldError(dialog, 'address')).toHaveAttribute('aria-live', 'polite');
    expect(popupCount).toBe(0);

    await address.fill('Адыгейск');
    await expect(fieldError(dialog, 'address')).toHaveText('');
    await expect(address).toHaveAttribute('aria-invalid', 'false');

    await dialog.getByRole('radio', { name: 'Самовывоз' }).check();
    await expect(address).toBeHidden();
    await expect(fieldError(dialog, 'address')).toHaveText('');

    await expect(comment).toHaveAttribute('maxlength', '500');
    await comment.evaluate((element) => {
      element.value = 'я'.repeat(501);
      element.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await submit.click();
    await expect(fieldError(dialog, 'comment')).toHaveText(/500/);
    await expect(comment).toHaveAttribute('aria-invalid', 'true');
    await expect(comment).toBeFocused();
    expect(popupCount).toBe(0);

    await comment.fill('без лука');
    await expect(fieldError(dialog, 'comment')).toHaveText('');

    await expect(phone).toHaveValue('+7 (900) 123-45-67');
    expect(popupCount).toBe(0);
    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('WhatsApp открывает новую вкладку с эталонным текстом заказа при доставке и комментарии', async ({
    page,
    context,
  }) => {
    await stubWhatsApp(context);
    const issues = await openHome(page);
    const dialog = await openCartWithExampleOrder(page);

    await orderField(dialog, 'Имя').fill('Иван');
    await orderField(dialog, 'Телефон').fill('+7 900 123-45-67');
    await dialog.getByRole('radio', { name: 'Доставка' }).check();
    await orderField(dialog, 'Адрес').fill('Адыгейск, ул. Примерная, 1');
    await orderField(dialog, 'Комментарий').fill('без лука');

    const popup = await submitAndCapturePopup(
      page,
      dialog.getByRole('button', { name: 'Отправить в WhatsApp' }),
    );

    expect(popup.url()).toBe(expectedWhatsAppUrl(expectedOrderText({ delivery: true, comment: 'без лука' })));
    const url = new URL(popup.url());
    expect(url.origin).toBe('https://wa.me');
    expect(url.pathname).toBe(`/${WHATSAPP_NUMBER}`);
    expect(url.searchParams.get('text')).toBe(
      expectedOrderText({ delivery: true, comment: 'без лука' }),
    );

    await popup.close();
    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('при самовывозе адрес скрыт и не попадает в текст, пустой комментарий не выводится', async ({
    page,
    context,
  }) => {
    await stubWhatsApp(context);
    const issues = await openHome(page);
    const dialog = await openCartWithExampleOrder(page);

    await orderField(dialog, 'Имя').fill('Иван');
    await orderField(dialog, 'Телефон').fill('+7 900 123-45-67');
    await dialog.getByRole('radio', { name: 'Доставка' }).check();
    await orderField(dialog, 'Адрес').fill('Адыгейск, ул. Примерная, 1');
    await orderField(dialog, 'Комментарий').fill('   ');
    await dialog.getByRole('radio', { name: 'Самовывоз' }).check();
    await expect(orderField(dialog, 'Адрес')).toBeHidden();

    const popup = await submitAndCapturePopup(
      page,
      dialog.getByRole('button', { name: 'Отправить в WhatsApp' }),
    );
    const text = new URL(popup.url()).searchParams.get('text');
    expect(text).toBe(expectedOrderText({ delivery: false, comment: '' }));
    expect(text).not.toContain('Адрес:');
    expect(text).not.toContain('Комментарий:');
    await popup.close();

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('после отправки Корзина и форма остаются на месте, повторное нажатие снова открывает вкладку', async ({
    page,
    context,
  }) => {
    await stubWhatsApp(context);
    const issues = await openHome(page);
    const dialog = await openCartWithExampleOrder(page);
    const name = orderField(dialog, 'Имя');
    const phone = orderField(dialog, 'Телефон');
    await name.fill('Иван');
    await phone.fill('8 900 123-45-67');
    const submit = dialog.getByRole('button', { name: 'Отправить в WhatsApp' });

    const firstPopup = await submitAndCapturePopup(page, submit);
    const firstUrl = firstPopup.url();
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.cart-line')).toHaveCount(3);
    await expect(dialog.locator('[data-cart-total]')).toHaveText(formatPrice(EXAMPLE_TOTAL));
    await expect(name).toHaveValue('Иван');
    await expect(phone).toHaveValue('8 900 123-45-67');
    await expect(dialog).toContainText('Очистить корзину');
    expect(JSON.parse(await page.evaluate(() => localStorage.getItem('stambul-cart')))).toHaveLength(3);

    const secondPopup = await submitAndCapturePopup(page, submit);
    expect(secondPopup.url()).toBe(firstUrl);
    expect(new URL(secondPopup.url()).searchParams.get('text')).toBe(
      expectedOrderText({ delivery: false, comment: '' }).replace(
        '+7 900 123-45-67',
        '8 900 123-45-67',
      ),
    );

    await firstPopup.close();
    await secondPopup.close();
    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('действия гостя не порождают сетевых запросов; внешний переход только по кнопке WhatsApp', async ({
    page,
    context,
  }) => {
    await stubWhatsApp(context);
    const issues = await openHome(page);
    await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }));
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    const initialRequests = issues.requests.length;

    await hitAddButton(page, CLASSIC.name, CLASSIC_LARGE.label).click();
    await hitAddButton(page, GYRO.name).click();
    await expandCategory(page, DRINKS_CATEGORY);
    await menuRow(page, TEA.name).getByRole('button', { name: /Добавить/ }).click();
    await headerCart(page).click();
    const dialog = cartDialog(page);
    await expect(dialog).toBeVisible();

    const line = dialog.locator('.cart-line').filter({ hasText: CLASSIC.name });
    await line.getByRole('button', { name: /Увеличить/ }).click();
    await line.getByRole('button', { name: /Уменьшить/ }).click();
    await dialog.getByRole('radio', { name: 'Доставка' }).check();
    await dialog.getByRole('button', { name: 'Отправить в WhatsApp' }).click();
    await dialog.getByRole('radio', { name: 'Самовывоз' }).check();
    await orderField(dialog, 'Имя').fill('Иван');
    await orderField(dialog, 'Телефон').fill('+7 900 123-45-67');

    expect(issues.requests.slice(initialRequests)).toEqual([]);
    expect(issues.failedRequests).toEqual([]);

    const popup = await submitAndCapturePopup(
      page,
      dialog.getByRole('button', { name: 'Отправить в WhatsApp' }),
    );
    expect(popup.url().startsWith(`https://wa.me/${WHATSAPP_NUMBER}?`)).toBe(true);
    await popup.close();
    expect(issues.consoleErrors).toEqual([]);
  });

  test('состав с добавками отражается в предпросмотре и тексте заказа', async ({
    page,
    context,
  }) => {
    await stubWhatsApp(context);
    const issues = await openHome(page);
    await hitAddButton(page, GYRO.name).click();
    await headerCart(page).click();
    const dialog = cartDialog(page);
    const gyroLine = dialog.locator('.cart-line').filter({ hasText: GYRO.name });
    await gyroLine.locator('[data-cart-addons-toggle]').click();
    await gyroLine
      .getByRole('checkbox', { name: new RegExp(escapeRegExp(CUCUMBERS.name)) })
      .click();
    await expect(dialog.locator('[data-cart-total]')).toHaveText(
      formatPrice(GYRO_WITH_CUCUMBERS_TOTAL),
    );
    const expectedLine = `1. ${GYRO.name} (добавки: ${CUCUMBERS.name}) × 1 — ${formatPrice(
      GYRO_WITH_CUCUMBERS_TOTAL,
    )}`;
    await expect(dialog.locator('[data-order-preview]')).toContainText(expectedLine);

    await orderField(dialog, 'Имя').fill('Иван');
    await orderField(dialog, 'Телефон').fill('9001234567');
    const popup = await submitAndCapturePopup(
      page,
      dialog.getByRole('button', { name: 'Отправить в WhatsApp' }),
    );
    const text = new URL(popup.url()).searchParams.get('text');
    expect(text).toContain(expectedLine);
    expect(text).toContain(`Итого: ${formatPrice(GYRO_WITH_CUCUMBERS_TOTAL)}`);
    await popup.close();

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });
});

test.describe('Telegram, копирование и запасные сценарии', () => {
  test('«Скопировать заказ» копирует эталонный Текст заказа для доставки и самовывоза и показывает уведомление', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const issues = await openHome(page);
    const dialog = await openCartWithExampleOrder(page);
    await fillOrderForm(dialog, { delivery: true, comment: 'без лука' });

    const copyButton = dialog.getByRole('button', { name: 'Скопировать заказ' });
    const toast = page.locator('[data-toast]');
    await expect(toast).toHaveAttribute('role', 'status');
    await expect(toast).toHaveAttribute('aria-live', 'polite');

    await copyButton.click();
    const deliveryText = expectedOrderText({ delivery: true, comment: 'без лука' });
    await expect(toast).toHaveText('Заказ скопирован');
    await expect.poll(() => readClipboard(page)).toBe(deliveryText);
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.cart-line')).toHaveCount(3);
    await expect(orderField(dialog, 'Имя')).toHaveValue('Иван');

    await dialog.getByRole('radio', { name: 'Самовывоз' }).check();
    await orderField(dialog, 'Комментарий').fill('   ');
    await expect(orderField(dialog, 'Адрес')).toBeHidden();
    await copyButton.click();
    const pickupText = expectedOrderText({ delivery: false, comment: '' });
    await expect(toast).toHaveText('Заказ скопирован');
    await expect.poll(() => readClipboard(page)).toBe(pickupText);
    expect(pickupText).not.toContain('Адрес:');
    expect(pickupText).not.toContain('Комментарий:');
    expect(pickupText).not.toMatch(/https?:\/\//);
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.cart-line')).toHaveCount(3);

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('если Clipboard API недоступен, «Скопировать заказ» использует запасной способ', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.addInitScript(() => {
      if (navigator.clipboard) {
        Object.defineProperty(navigator.clipboard, 'writeText', {
          configurable: true,
          value: () => Promise.reject(new Error('Clipboard API unavailable')),
        });
      }
    });
    const issues = await openHome(page);
    const dialog = await openCartWithExampleOrder(page);
    await fillOrderForm(dialog, { delivery: true, comment: 'без лука' });

    await dialog.getByRole('button', { name: 'Скопировать заказ' }).click();

    const expected = expectedOrderText({ delivery: true, comment: 'без лука' });
    await expect(page.locator('[data-toast]')).toHaveText('Заказ скопирован');
    await expect.poll(() => readClipboard(page)).toBe(expected);
    await expect(dialog.locator('[data-manual-copy]')).toBeHidden();
    await expect(dialog.locator('[data-order-status]')).toHaveText('');

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('если копирование недоступно, показывается поле с выделенным Текстом заказа и просьбой скопировать вручную', async ({
    page,
  }) => {
    await blockClipboard(page);
    const issues = await openHome(page);
    const dialog = await openCartWithExampleOrder(page);
    await fillOrderForm(dialog, { delivery: true, comment: 'без лука' });

    await dialog.getByRole('button', { name: 'Скопировать заказ' }).click();

    const manual = dialog.locator('[data-manual-copy]');
    await expect(manual).toBeVisible();
    const manualText = manual.getByLabel('Текст заказа', { exact: true });
    await expect(manualText).toBeVisible();
    const expected = expectedOrderText({ delivery: true, comment: 'без лука' });
    await expect(manualText).toHaveValue(expected);
    await expect(manual).toContainText(/вручную/i);

    const selection = await manualText.evaluate((element) => ({
      start: element.selectionStart,
      end: element.selectionEnd,
      length: element.value.length,
      focused: document.activeElement === element,
    }));
    expect(selection.start).toBe(0);
    expect(selection.end).toBe(selection.length);
    expect(selection.focused, 'поле с текстом должно быть в фокусе и выделено').toBe(true);

    const status = dialog.locator('[data-order-status]');
    await expect(status).toHaveAttribute('aria-live', 'polite');
    await expect(status).toHaveText(/вручную/i);
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.cart-line')).toHaveCount(3);

    await orderField(dialog, 'Имя').fill('Пётр');
    await expect(manual).toBeHidden();
    await expect(status).toHaveText('');

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('настроенный Telegram открывает вкладку с эталонным Текстом заказа при доставке и комментарии', async ({
    page,
    context,
  }) => {
    await stubTelegram(context);
    const issues = await openHome(page);
    const dialog = await openCartWithExampleOrder(page);
    await fillOrderForm(dialog, { delivery: true, comment: 'без лука' });

    const popup = await submitAndCapturePopup(
      page,
      dialog.getByRole('button', { name: 'Отправить в Telegram' }),
    );
    const expected = expectedOrderText({ delivery: true, comment: 'без лука' });
    expect(popup.url()).toBe(expectedTelegramUrl(expected));
    const url = new URL(popup.url());
    expect(url.origin).toBe('https://t.me');
    expect(url.pathname).toBe(`/${TELEGRAM_USERNAME}`);
    expect(url.searchParams.get('text')).toBe(expected);
    await popup.close();

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('Telegram и WhatsApp из Файла данных нормализуются (@ и +/пробелы); при самовывозе текст без адреса и комментария', async ({
    page,
    context,
  }) => {
    const customUsername = 'stambul_demo';
    const customWhatsApp = '+7 (900) 000-00-00';
    await overrideContacts(context, {
      telegramUsername: `@${customUsername}`,
      whatsapp: customWhatsApp,
    });
    await stubTelegram(context);
    await stubWhatsApp(context);
    const issues = await openHome(page);
    const dialog = await openCartWithExampleOrder(page);
    await fillOrderForm(dialog);

    const popup = await submitAndCapturePopup(
      page,
      dialog.getByRole('button', { name: 'Отправить в Telegram' }),
    );
    const expected = expectedOrderText({ delivery: false, comment: '' });
    expect(popup.url()).toBe(
      `https://t.me/${customUsername}?text=${encodeURIComponent(expected)}`,
    );
    expect(new URL(popup.url()).searchParams.get('text')).toBe(expected);
    await popup.close();

    const whatsappPopup = await submitAndCapturePopup(
      page,
      dialog.getByRole('button', { name: 'Отправить в WhatsApp' }),
    );
    expect(whatsappPopup.url()).toBe(
      `https://wa.me/79000000000?text=${encodeURIComponent(expected)}`,
    );
    await whatsappPopup.close();

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('все кнопки отправки при ошибках формы не открывают вкладки и не меняют буфер обмена', async ({
    page,
    context,
  }) => {
    await overrideContacts(context, { maxProfileUrl: MAX_PROFILE_URL });
    await stubTelegram(context);
    await stubWhatsApp(context);
    await stubMax(context);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const issues = await openHome(page);
    const dialog = await openCartWithExampleOrder(page);

    const name = orderField(dialog, 'Имя');
    const phone = orderField(dialog, 'Телефон');
    const sentinel = 'не трогать буфер';
    await page.evaluate((value) => navigator.clipboard.writeText(value), sentinel);

    const popups = countPopups(context);

    for (const buttonName of [
      'Отправить в Telegram',
      'Отправить в MAX',
      'Отправить в WhatsApp',
      'Скопировать заказ',
    ]) {
      await dialog.getByRole('button', { name: buttonName }).click();
      await expect(fieldError(dialog, 'name'), `ошибка имени после «${buttonName}»`).toHaveText(/имя/i);
      await expect(fieldError(dialog, 'phone'), `ошибка телефона после «${buttonName}»`).toHaveText(
        /телефон/i,
      );
      await expect(name).toHaveAttribute('aria-invalid', 'true');
      await expect(phone).toHaveAttribute('aria-invalid', 'true');
      await expect(name).toBeFocused();
      expect(popups.count, `вкладка после «${buttonName}» не должна открываться`).toBe(0);
      expect(await readClipboard(page), `буфер после «${buttonName}» не должен меняться`).toBe(
        sentinel,
      );
    }

    await name.fill('Иван');
    await dialog.getByRole('button', { name: 'Скопировать заказ' }).click();
    await expect(fieldError(dialog, 'name')).toHaveText('');
    await expect(fieldError(dialog, 'phone')).toHaveText(/телефон/i);
    await expect(phone).toBeFocused();
    expect(await readClipboard(page)).toBe(sentinel);
    expect(popups.count).toBe(0);

    const status = dialog.locator('[data-order-status]');
    await expect(status).toHaveText('');
    await expect(dialog.locator('[data-manual-copy]')).toBeHidden();
    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('после Telegram Корзина и форма остаются на месте, повторное нажатие снова открывает вкладку', async ({
    page,
    context,
  }) => {
    await stubTelegram(context);
    const issues = await openHome(page);
    const dialog = await openCartWithExampleOrder(page);
    const name = orderField(dialog, 'Имя');
    const phone = orderField(dialog, 'Телефон');
    await name.fill('Иван');
    await phone.fill('8 900 123-45-67');
    const submit = dialog.getByRole('button', { name: 'Отправить в Telegram' });

    const firstPopup = await submitAndCapturePopup(page, submit);
    const firstUrl = firstPopup.url();
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.cart-line')).toHaveCount(3);
    await expect(dialog.locator('[data-cart-total]')).toHaveText(formatPrice(EXAMPLE_TOTAL));
    await expect(name).toHaveValue('Иван');
    await expect(phone).toHaveValue('8 900 123-45-67');
    await expect(dialog).toContainText('Очистить корзину');
    expect(JSON.parse(await page.evaluate(() => localStorage.getItem('stambul-cart')))).toHaveLength(3);

    const secondPopup = await submitAndCapturePopup(page, submit);
    expect(secondPopup.url()).toBe(firstUrl);
    expect(new URL(secondPopup.url()).searchParams.get('text')).toBe(
      expectedOrderText({ delivery: false, comment: '' }).replace(
        '+7 900 123-45-67',
        '8 900 123-45-67',
      ),
    );

    await firstPopup.close();
    await secondPopup.close();
    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('копирование и Telegram не порождают сетевых запросов; внешний переход только по кнопке Telegram', async ({
    page,
    context,
  }) => {
    await stubTelegram(context);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const issues = await openHome(page);
    await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'instant' }));
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    const initialRequests = issues.requests.length;

    await hitAddButton(page, CLASSIC.name, CLASSIC_LARGE.label).click();
    await hitAddButton(page, CLASSIC.name, CLASSIC_LARGE.label).click();
    await hitAddButton(page, GYRO.name).click();
    await expandCategory(page, DRINKS_CATEGORY);
    await menuRow(page, TEA.name).getByRole('button', { name: /Добавить/ }).click();
    await headerCart(page).click();
    const dialog = cartDialog(page);
    await expect(dialog).toBeVisible();

    const line = dialog.locator('.cart-line').filter({ hasText: CLASSIC.name });
    await line.getByRole('button', { name: /Увеличить/ }).click();
    await line.getByRole('button', { name: /Уменьшить/ }).click();
    await dialog.getByRole('button', { name: 'Скопировать заказ' }).click();
    await expect(fieldError(dialog, 'name')).toHaveText(/имя/i);
    await dialog.getByRole('button', { name: 'Отправить в Telegram' }).click();
    await expect(fieldError(dialog, 'name')).toHaveText(/имя/i);

    await orderField(dialog, 'Имя').fill('Иван');
    await orderField(dialog, 'Телефон').fill('+7 900 123-45-67');
    await dialog.getByRole('button', { name: 'Скопировать заказ' }).click();
    const expected = expectedOrderText();
    await expect(page.locator('[data-toast]')).toHaveText('Заказ скопирован');
    await expect.poll(() => readClipboard(page)).toBe(expected);

    expect(issues.requests.slice(initialRequests)).toEqual([]);
    expect(issues.failedRequests).toEqual([]);

    const popup = await submitAndCapturePopup(
      page,
      dialog.getByRole('button', { name: 'Отправить в Telegram' }),
    );
    expect(popup.url()).toBe(expectedTelegramUrl(expected));
    expect(issues.requests.slice(initialRequests)).toEqual([]);
    await popup.close();
    expect(issues.consoleErrors).toEqual([]);
  });
});

test.describe('Строка согласия в форме Заказа', () => {
  test('строка согласия видна под кнопками формы, открывает политику в новой вкладке без потери Корзины и без чекбокса', async ({
    page,
  }) => {
    const issues = await openHome(page);
    const dialog = await openCartWithExampleOrder(page);

    const form = dialog.locator('[data-order-form]');
    const consent = form.locator('.order-form__consent');
    await expect(consent).toBeVisible();
    await expect(consent).toHaveText(
      'Отправляя заказ, вы соглашаетесь с политикой обработки персональных данных.',
    );

    const childOrder = await form.evaluate((element) => {
      const children = Array.from(element.children);
      const actionsIndex = children.findIndex((child) =>
        child.classList.contains('order-form__actions'),
      );
      const consentIndex = children.findIndex((child) =>
        child.classList.contains('order-form__consent'),
      );
      const statusIndex = children.findIndex((child) => child.hasAttribute('data-order-status'));
      const manualIndex = children.findIndex((child) => child.hasAttribute('data-manual-copy'));
      return { actionsIndex, consentIndex, statusIndex, manualIndex };
    });
    expect(childOrder.actionsIndex).toBeGreaterThanOrEqual(0);
    expect(childOrder.consentIndex).toBe(childOrder.actionsIndex + 1);
    expect(childOrder.consentIndex).toBeLessThan(childOrder.statusIndex);
    expect(childOrder.consentIndex).toBeLessThan(childOrder.manualIndex);

    await expect(form.locator('input[type="checkbox"]')).toHaveCount(0);

    const link = consent.getByRole('link', { name: 'политикой обработки персональных данных' });
    await expect(link).toHaveCount(1);
    await expect(link).toHaveAttribute('href', 'privacy.html');
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', 'noopener');

    const copyButton = form.getByRole('button', { name: 'Скопировать заказ' });
    await copyButton.focus();
    await page.keyboard.press('Tab');
    await expect(link).toBeFocused();
    await expectVisibleFocus(link, 'ссылка в строке согласия');

    await fillOrderForm(dialog, { comment: 'Без лука' });

    const [popup] = await Promise.all([page.waitForEvent('popup'), link.click()]);
    await popup.waitForLoadState('load');
    expect(popup.url()).toContain('privacy.html');
    await expect(popup.locator('h1')).toHaveText('Политика обработки персональных данных');
    await popup.close();

    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.cart-line')).toHaveCount(3);
    await expect(orderField(dialog, 'Имя')).toHaveValue('Иван');
    await expect(orderField(dialog, 'Телефон')).toHaveValue('+7 900 123-45-67');
    await expect(orderField(dialog, 'Комментарий')).toHaveValue('Без лука');

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });
});
