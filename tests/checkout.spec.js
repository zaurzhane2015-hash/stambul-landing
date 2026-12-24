'use strict';

const { test, expect } = require('@playwright/test');
const { checkHorizontalOverflow, openHome } = require('./helpers');

const NBSP = '\u00A0';
const WHATSAPP_NUMBER = '89891433775';

function formatPrice(amount) {
  return `${String(amount).replace(/\B(?=(\d{3})+(?!\d))/g, NBSP)}${NBSP}₽`;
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

function menuRow(page, name) {
  return page.locator('#menu li.menu-item').filter({
    has: page.locator('.menu-item__name', { hasText: new RegExp(`^${name}$`) }),
  });
}

async function expandCategory(page, name) {
  const trigger = page.locator('#menu').getByRole('button', { name, exact: true });
  if ((await trigger.getAttribute('aria-expanded')) !== 'true') {
    await trigger.click();
  }
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
}

function orderField(dialog, label) {
  return dialog.getByLabel(label, { exact: true });
}

function fieldError(dialog, field) {
  return dialog.locator(`[data-error-for="${field}"]`);
}

async function openCartWithExampleOrder(page) {
  await hitAddButton(page, 'Шаурма классическая', 'Большая').click();
  await hitAddButton(page, 'Шаурма классическая', 'Большая').click();
  await hitAddButton(page, 'Гиро').click();
  await expandCategory(page, 'Напитки и соусы');
  await menuRow(page, 'Чай').getByRole('button', { name: /Добавить/ }).click();
  await expect(headerCart(page).locator('[data-cart-count]')).toHaveText('4');
  await expect(headerCart(page).locator('[data-cart-sum]')).toHaveText(formatPrice(1000));
  await headerCart(page).click();
  const dialog = cartDialog(page);
  await expect(dialog).toBeVisible();
  return dialog;
}

function expectedOrderText({ delivery = false, comment = '' } = {}) {
  const lines = [
    'Заказ с сайта «Стамбул»',
    '',
    'Состав:',
    `1. Шаурма классическая (Большая) × 2 — ${formatPrice(600)}`,
    `2. Гиро × 1 — ${formatPrice(350)}`,
    `3. Чай × 1 — ${formatPrice(50)}`,
    '',
    `Итого: ${formatPrice(1000)}`,
    '',
    `Получение: ${delivery ? 'доставка' : 'самовывоз'}`,
    'Имя: Иван',
    'Телефон: +7 900 123-45-67',
  ];
  if (delivery) lines.push('Адрес: Адыгейск, ул. Примерная, 1');
  if (comment) lines.push(`Комментарий: ${comment}`);
  return lines.join('\n');
}

async function stubWhatsApp(context) {
  await context.route('https://wa.me/**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/html; charset=utf-8',
      body: '<!doctype html><title>WhatsApp stub</title>',
    }),
  );
}

async function submitAndCapturePopup(page, submitButton) {
  const popupPromise = page.waitForEvent('popup');
  await submitButton.click();
  const popup = await popupPromise;
  await popup.waitForLoadState('domcontentloaded');
  return popup;
}

function expectedWhatsAppUrl(text) {
  return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(text)}`;
}

test.describe('Оформление заказа и отправка в WhatsApp', () => {
  test('в непустой Корзине видны форма и состав с итогом; способ получения переключает адрес', async ({
    page,
  }) => {
    const issues = await openHome(page);
    await hitAddButton(page, 'Шаурма классическая', 'Большая').click();
    await headerCart(page).click();
    const dialog = cartDialog(page);
    await expect(dialog).toBeVisible();

    const preview = dialog.locator('[data-order-preview]');
    await expect(preview).toBeVisible();
    await expect(preview).toContainText('Состав заказа');
    await expect(preview).toContainText('Шаурма классическая (Большая)');
    await expect(preview).toContainText(formatPrice(300));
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
    await expect(dialog.locator('[data-cart-total]')).toHaveText(formatPrice(1000));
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

    await hitAddButton(page, 'Шаурма классическая', 'Большая').click();
    await hitAddButton(page, 'Гиро').click();
    await expandCategory(page, 'Напитки и соусы');
    await menuRow(page, 'Чай').getByRole('button', { name: /Добавить/ }).click();
    await headerCart(page).click();
    const dialog = cartDialog(page);
    await expect(dialog).toBeVisible();

    const line = dialog.locator('.cart-line').filter({ hasText: 'Шаурма классическая' });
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
    await hitAddButton(page, 'Гиро').click();
    await headerCart(page).click();
    const dialog = cartDialog(page);
    const gyroLine = dialog.locator('.cart-line').filter({ hasText: 'Гиро' });
    await gyroLine.locator('[data-cart-addons-toggle]').click();
    await gyroLine.getByRole('checkbox', { name: /Огурцы/ }).click();
    await expect(dialog.locator('[data-cart-total]')).toHaveText(formatPrice(380));
    await expect(dialog.locator('[data-order-preview]')).toContainText(
      `1. Гиро (добавки: Огурцы) × 1 — ${formatPrice(380)}`,
    );

    await orderField(dialog, 'Имя').fill('Иван');
    await orderField(dialog, 'Телефон').fill('9001234567');
    const popup = await submitAndCapturePopup(
      page,
      dialog.getByRole('button', { name: 'Отправить в WhatsApp' }),
    );
    const text = new URL(popup.url()).searchParams.get('text');
    expect(text).toContain(`1. Гиро (добавки: Огурцы) × 1 — ${formatPrice(380)}`);
    expect(text).toContain(`Итого: ${formatPrice(380)}`);
    await popup.close();

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });
});
