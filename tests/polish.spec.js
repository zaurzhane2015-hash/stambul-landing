'use strict';

const path = require('path');
const { pathToFileURL } = require('url');
const { test, expect } = require('@playwright/test');
const {
  EXPECTED,
  formatPrice,
  headerCart,
  cartDialog,
  hitAddButton,
  checkHorizontalOverflow,
  openHome,
  watchPage,
  waitForFonts,
} = require('./helpers');

const ROOT = path.resolve(__dirname, '..');
const INDEX_FILE_URL = pathToFileURL(path.join(ROOT, 'index.html')).href;
const MIN_TOUCH_TARGET = 44;
const MAX_TAB_STEPS = 40;

function isMobile(page) {
  return page.viewportSize().width <= 768;
}

function parseCssColor(value) {
  const match = value.match(/rgba?\(([^)]+)\)/);
  if (!match) return null;
  const parts = match[1]
    .split(/[ ,/]+/)
    .filter(Boolean)
    .map(Number);
  return { r: parts[0], g: parts[1], b: parts[2], a: parts[3] === undefined ? 1 : parts[3] };
}

function blendColor(foreground, background) {
  return {
    r: foreground.r * foreground.a + background.r * (1 - foreground.a),
    g: foreground.g * foreground.a + background.g * (1 - foreground.a),
    b: foreground.b * foreground.a + background.b * (1 - foreground.a),
    a: 1,
  };
}

function relativeLuminance(color) {
  const channel = (value) => {
    const normalized = value / 255;
    return normalized <= 0.03928
      ? normalized / 12.92
      : Math.pow((normalized + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
}

function contrastRatio(first, second) {
  const l1 = relativeLuminance(first);
  const l2 = relativeLuminance(second);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function resolveBackground(layerValues) {
  let background = { r: 11, g: 11, b: 12, a: 1 };
  const layers = layerValues.map(parseCssColor).filter(Boolean);
  for (let index = layers.length - 1; index >= 0; index -= 1) {
    background = blendColor(layers[index], background);
  }
  return background;
}

async function expectWithinViewport(locator, label, minSize) {
  const viewport = locator.page().viewportSize();
  const box = await locator.boundingBox();
  expect(box, `${label}: должен иметь размеры`).not.toBeNull();
  expect(box.x, `${label}: не должен выходить за левый край`).toBeGreaterThanOrEqual(-1);
  expect(box.x + box.width, `${label}: не должен выходить за правый край`).toBeLessThanOrEqual(
    viewport.width + 1,
  );
  expect(box.width, `${label}: ширина для нажатия`).toBeGreaterThanOrEqual(minSize);
  expect(box.height, `${label}: высота для нажатия`).toBeGreaterThanOrEqual(minSize);
}

async function readFocusIndicator(locator) {
  const raw = await locator.evaluate((element) => {
    const backgroundLayers = [];
    let ancestor = element.parentElement;
    while (ancestor) {
      const color = getComputedStyle(ancestor).backgroundColor;
      if (color !== 'rgba(0, 0, 0, 0)' && color !== 'transparent') backgroundLayers.push(color);
      ancestor = ancestor.parentElement;
    }

    const style = getComputedStyle(element);
    const outlineWidth = Number.parseFloat(style.outlineWidth) || 0;
    const outlineOffset = Number.parseFloat(style.outlineOffset) || 0;
    const rect = element.getBoundingClientRect();
    const outer = {
      left: rect.left - outlineOffset - outlineWidth,
      right: rect.right + outlineOffset + outlineWidth,
      top: rect.top - outlineOffset - outlineWidth,
      bottom: rect.bottom + outlineOffset + outlineWidth,
    };
    let clippedBy = null;
    let clipAncestor = element.parentElement;
    while (clipAncestor && clipAncestor !== document.body) {
      const ancestorStyle = getComputedStyle(clipAncestor);
      const clipsX = ancestorStyle.overflowX !== 'visible';
      const clipsY = ancestorStyle.overflowY !== 'visible';
      if (clipsX || clipsY) {
        const clipRect = clipAncestor.getBoundingClientRect();
        if (
          (clipsX && (outer.left < clipRect.left - 0.5 || outer.right > clipRect.right + 0.5)) ||
          (clipsY && (outer.top < clipRect.top - 0.5 || outer.bottom > clipRect.bottom + 0.5))
        ) {
          clippedBy =
            typeof clipAncestor.className === 'string'
              ? clipAncestor.className
              : clipAncestor.tagName;
          break;
        }
      }
      clipAncestor = clipAncestor.parentElement;
    }
    return {
      outlineStyle: style.outlineStyle,
      outlineWidth,
      outlineColor: style.outlineColor,
      backgroundLayers,
      clippedBy,
    };
  });

  const background = resolveBackground(raw.backgroundLayers);
  const outlineColor = parseCssColor(raw.outlineColor) || { r: 0, g: 0, b: 0, a: 0 };
  return {
    outlineStyle: raw.outlineStyle,
    outlineWidth: raw.outlineWidth,
    contrast: contrastRatio(blendColor(outlineColor, background), background),
    clippedBy: raw.clippedBy,
  };
}

async function expectVisibleFocus(locator, label) {
  const indicator = await readFocusIndicator(locator);
  expect(indicator.outlineStyle, `${label}: стиль обводки фокуса`).not.toBe('none');
  expect(indicator.outlineWidth, `${label}: толщина обводки фокуса`).toBeGreaterThanOrEqual(2);
  expect(indicator.contrast, `${label}: контраст обводки фокуса с фоном`).toBeGreaterThanOrEqual(3);
  expect(
    indicator.clippedBy,
    `${label}: обводка фокуса не должна обрезаться контейнером`,
  ).toBeNull();
}

async function focusByTab(page, predicate) {
  for (let step = 0; step < MAX_TAB_STEPS; step += 1) {
    await page.keyboard.press('Tab');
    if (await predicate()) return true;
  }
  return false;
}

async function auditContrast(page) {
  const elements = await page.evaluate(() => {
    const items = [];
    for (const element of document.querySelectorAll('body *')) {
      if (element.closest('svg, script, style, template, noscript')) continue;
      if (element.closest('button:disabled, input:disabled, textarea:disabled, select:disabled')) {
        continue;
      }
      const text = Array.from(element.childNodes)
        .filter((node) => node.nodeType === 3)
        .map((node) => node.textContent.trim())
        .join(' ')
        .trim();
      if (!text) continue;
      const style = getComputedStyle(element);
      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        Number.parseFloat(style.opacity) === 0
      ) {
        continue;
      }
      const rect = element.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;

      const backgroundLayers = [];
      let ancestor = element;
      while (ancestor) {
        const color = getComputedStyle(ancestor).backgroundColor;
        if (color !== 'rgba(0, 0, 0, 0)' && color !== 'transparent') backgroundLayers.push(color);
        ancestor = ancestor.parentElement;
      }
      items.push({
        tag: element.tagName,
        className:
          typeof element.className === 'string' ? element.className : element.className.baseVal,
        text: text.slice(0, 70),
        color: style.color,
        backgroundLayers,
      });
    }
    return items;
  });

  const problems = [];
  for (const item of elements) {
    const foreground = parseCssColor(item.color);
    if (!foreground) continue;
    const background = resolveBackground(item.backgroundLayers);
    const ratio = contrastRatio(blendColor(foreground, background), background);
    if (ratio < 4.5) {
      problems.push({
        tag: item.tag,
        className: item.className,
        text: item.text,
        ratio: Number(ratio.toFixed(2)),
      });
    }
  }
  return problems;
}

test.describe('Адаптивность 360 px', () => {
  test('все блоки и Корзина не переполняются, кнопки добавления, количества и отправки доступны', async ({
    page,
  }) => {
    test.skip(!isMobile(page), 'проверяется на ширине 360 px');

    const issues = await openHome(page);
    const viewport = page.viewportSize();

    const sections = [
      ['шапка', 'body > header'],
      ['hero', '#hero'],
      ['преимущества', '.advantages'],
      ['Хиты меню', '#hits'],
      ['полное меню', '#menu'],
      ['Добавки', '#addons'],
      ['О нас', '#about'],
      ['футер', 'body > footer'],
    ];

    for (const [label, selector] of sections) {
      const section = page.locator(selector);
      await expect(section, label).toBeVisible();
      const metrics = await section.evaluate((element) => {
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
      expect(
        metrics.scrollWidth,
        `${label}: содержимое не должно переполнять блок по горизонтали`,
      ).toBeLessThanOrEqual(metrics.clientWidth + 1);
    }

    await checkHorizontalOverflow(page);

    await expectWithinViewport(headerCart(page), 'кнопка Корзины в шапке (пустая)', MIN_TOUCH_TARGET);

    const addButtons = page.locator('[data-add-to-cart]:visible');
    const addButtonCount = await addButtons.count();
    expect(addButtonCount, 'на 360 px должны быть видимые кнопки добавления').toBeGreaterThan(0);
    for (let index = 0; index < addButtonCount; index += 1) {
      await expectWithinViewport(addButtons.nth(index), `кнопка добавления №${index + 1}`, MIN_TOUCH_TARGET);
    }

    const classicLarge = hitAddButton(page, 'Шаурма классическая', 'Большая');
    await expectWithinViewport(classicLarge, 'кнопка «Шаурма классическая (Большая)»', MIN_TOUCH_TARGET);
    await classicLarge.click();
    await expect(headerCart(page).locator('[data-cart-count]')).toHaveText('1');
    await expect(headerCart(page).locator('[data-cart-sum]')).toHaveText(formatPrice(300));

    await headerCart(page).click();
    const dialog = cartDialog(page);
    await expect(dialog).toBeVisible();

    await expect
      .poll(async () => {
        const box = await dialog.boundingBox();
        return box ? Math.round(box.x + box.width) : Number.POSITIVE_INFINITY;
      })
      .toBeLessThanOrEqual(viewport.width + 1);

    const cartMetrics = await dialog.evaluate((drawer) => {
      const body = drawer.querySelector('.cart-drawer__body');
      const rect = drawer.getBoundingClientRect();
      return {
        left: rect.left,
        right: rect.right,
        drawerScrollWidth: drawer.scrollWidth,
        drawerClientWidth: drawer.clientWidth,
        bodyScrollWidth: body.scrollWidth,
        bodyClientWidth: body.clientWidth,
      };
    });
    expect(cartMetrics.left).toBeGreaterThanOrEqual(-1);
    expect(cartMetrics.right).toBeLessThanOrEqual(viewport.width + 1);
    expect(cartMetrics.drawerScrollWidth).toBeLessThanOrEqual(cartMetrics.drawerClientWidth + 1);
    expect(cartMetrics.bodyScrollWidth).toBeLessThanOrEqual(cartMetrics.bodyClientWidth + 1);

    const line = dialog.locator('.cart-line').filter({ hasText: 'Шаурма классическая' });
    await expect(line).toHaveCount(1);
    const quantityButtons = [
      ['увеличить количество', line.getByRole('button', { name: /Увеличить/ })],
      ['уменьшить количество', line.getByRole('button', { name: /Уменьшить/ })],
    ];
    for (const [label, button] of quantityButtons) {
      await expectWithinViewport(button, label, MIN_TOUCH_TARGET);
    }

    await expectWithinViewport(dialog.getByRole('button', { name: 'Закрыть корзину' }), 'закрытие корзины', MIN_TOUCH_TARGET);
    await expectWithinViewport(line.getByRole('button', { name: /Удалить/ }), 'удаление строки', MIN_TOUCH_TARGET);
    await expectWithinViewport(line.locator('[data-cart-addons-toggle]'), 'выбор добавок', MIN_TOUCH_TARGET);

    const submitButtons = [
      'Отправить в Telegram',
      'Отправить в MAX',
      'Отправить в WhatsApp',
      'Скопировать заказ',
    ];
    const actionBoxes = [];
    for (const name of submitButtons) {
      const button = dialog.getByRole('button', { name });
      await expectWithinViewport(button, `кнопка «${name}»`, MIN_TOUCH_TARGET);
      actionBoxes.push(await button.boundingBox());
    }
    for (let index = 1; index < actionBoxes.length; index += 1) {
      const previous = actionBoxes[index - 1];
      const current = actionBoxes[index];
      expect(
        current.y,
        `кнопка «${submitButtons[index]}» должна идти в столбик под предыдущей`,
      ).toBeGreaterThanOrEqual(previous.y + previous.height - 1);
      expect(
        Math.abs(current.x - previous.x),
        `кнопка «${submitButtons[index]}» должна быть в той же колонке`,
      ).toBeLessThanOrEqual(1);
    }

    const plus = line.getByRole('button', { name: /Увеличить/ });
    const minus = line.getByRole('button', { name: /Уменьшить/ });
    await plus.click();
    await expect(line.locator('[data-cart-qty]')).toHaveText('2');
    await minus.click();
    await expect(line.locator('[data-cart-qty]')).toHaveText('1');

    await expect(dialog.getByLabel('Имя', { exact: true })).toBeVisible();
    await expect(dialog.getByLabel('Телефон', { exact: true })).toBeVisible();
    await expect(dialog.getByLabel('Комментарий', { exact: true })).toBeVisible();
    await expect(dialog.getByRole('group', { name: 'Способ получения' })).toBeVisible();

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });
});

test.describe('Клавиатура и видимый фокус', () => {
  test('на 360 px бургер открывается с клавиатуры, ведёт в меню и возвращает фокус по Esc', async ({
    page,
  }) => {
    test.skip(!isMobile(page), 'поведение бургер-меню проверяется на ширине 360 px');
    const issues = await openHome(page);
    const header = page.locator('body > header');
    const toggle = header.locator('[data-nav-toggle]');
    const navLinks = header.locator('nav a[href^="#"]');

    const reachedToggle = await focusByTab(page, async () =>
      page.evaluate(() => document.activeElement?.hasAttribute('data-nav-toggle')),
    );
    expect(reachedToggle, 'кнопка-бургер должна достигаться клавишей Tab').toBe(true);
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expectVisibleFocus(toggle, 'кнопка-бургер');

    await page.keyboard.press('Enter');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(toggle).toBeFocused();

    await page.keyboard.press('Tab');
    const firstLink = navLinks.first();
    await expect(firstLink, 'Tab из открытого бургера должен вести к первому пункту меню').toBeFocused();
    await expect(firstLink).toHaveAttribute('href', '#hits');
    await expectVisibleFocus(firstLink, 'первый пункт мобильного меню');

    for (let index = 1; index < (await navLinks.count()); index += 1) {
      await page.keyboard.press('Tab');
      await expect(navLinks.nth(index)).toBeFocused();
    }

    const heroOrder = page.locator('#hero').getByRole('button', { name: 'Заказать' });
    await page.keyboard.press('Tab');
    await expect(heroOrder, 'Tab после последнего пункта меню должен выходить из шапки').toBeFocused();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(firstLink).toBeHidden();

    await page.keyboard.press('Shift+Tab');
    await expect(toggle).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Tab');
    await expect(firstLink).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toBeFocused();
    await expectVisibleFocus(toggle, 'кнопка-бургер после закрытия');
    await expect(firstLink).toBeHidden();

    await page.keyboard.press('Space');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Tab');
    await expect(firstLink).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(page).toHaveURL(/#hits$/);
    await expect(page.locator('#hits'), 'фокус переходит к выбранному разделу').toBeFocused();
    await expect(firstLink).toBeHidden();

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('путь «добавить → открыть Корзину → закрыть по Esc» проходится клавиатурой с видимым фокусом', async ({
    page,
  }) => {
    const issues = await openHome(page);

    const reachedAdd = await focusByTab(page, async () =>
      page.evaluate(() => {
        const element = document.activeElement;
        return Boolean(
          element &&
            element.hasAttribute('data-add-to-cart') &&
            element.closest('#hits') &&
            element.dataset.itemId === 'shawarma-classic' &&
            element.dataset.variantId === 'large',
        );
      }),
    );
    expect(reachedAdd, 'кнопка добавления хита должна достигаться клавишей Tab').toBe(true);
    const addButton = page.locator('#hits').getByRole('button', {
      name: /Шаурма классическая.*Большая/,
    });
    await expect(addButton).toBeFocused();
    await expectVisibleFocus(addButton, 'кнопка добавления хита');

    await page.keyboard.press('Enter');
    await expect(headerCart(page).locator('[data-cart-count]')).toHaveText('1');
    await expect(cartDialog(page)).toBeHidden();

    let reachedHeaderCart = false;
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
        reachedHeaderCart = true;
        break;
      }
    }
    expect(reachedHeaderCart, 'кнопка Корзины в шапке должна достигаться клавиатурой').toBe(true);
    await expect(headerCart(page)).toBeFocused();
    await expectVisibleFocus(headerCart(page), 'кнопка Корзины в шапке');

    await page.keyboard.press('Enter');
    const dialog = cartDialog(page);
    await expect(dialog).toBeVisible();
    const closeButton = dialog.getByRole('button', { name: 'Закрыть корзину' });
    await expect(closeButton).toBeFocused();
    await expectVisibleFocus(closeButton, 'кнопка закрытия Корзины');

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(headerCart(page)).toBeFocused();
    await expectVisibleFocus(headerCart(page), 'кнопка Корзины после закрытия');

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('аккордеон меню управляется стрелками, Home/End, Enter и Space с видимым фокусом', async ({
    page,
  }) => {
    const issues = await openHome(page);
    const menu = page.locator('#menu');
    const triggers = menu.locator('.menu-accordion__trigger');
    await expect(triggers).toHaveCount(5);
    const first = triggers.nth(0);
    const second = triggers.nth(1);
    const last = triggers.nth(4);

    await first.focus();
    await expect(first).toBeFocused();
    await expectVisibleFocus(first, 'заголовок категории «Шаурма»');

    await page.keyboard.press('ArrowDown');
    await expect(second).toBeFocused();
    await expectVisibleFocus(second, 'заголовок категории «Блюда»');
    await expect(second).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('Enter');
    await expect(second).toHaveAttribute('aria-expanded', 'true');
    await expect(menu.locator(`#${await second.getAttribute('aria-controls')}`)).toBeVisible();

    await page.keyboard.press('Space');
    await expect(second).toHaveAttribute('aria-expanded', 'false');
    await expect(menu.locator(`#${await second.getAttribute('aria-controls')}`)).toBeHidden();

    await page.keyboard.press('End');
    await expect(last).toBeFocused();
    await page.keyboard.press('Home');
    await expect(first).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(last).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(first).toBeFocused();

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });
});

test.describe('Уважение к настройкам движения', () => {
  test('при prefers-reduced-motion: reduce анимации и плавная прокрутка отключены', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const issues = await openHome(page);

    await expect
      .poll(() => page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches))
      .toBe(true);

    const readMotion = (selectors) =>
      page.evaluate((list) => {
        const parseDurations = (value) =>
          value.split(',').map((part) => {
            const trimmed = part.trim();
            const number = Number.parseFloat(trimmed);
            return trimmed.endsWith('ms') ? number : number * 1000;
          });
        return list.map((selector) => {
          const element = document.querySelector(selector);
          if (!element) return { selector, missing: true };
          const style = getComputedStyle(element);
          return {
            selector,
            scrollBehavior: style.scrollBehavior,
            animationName: style.animationName,
            animationDuration: parseDurations(style.animationDuration),
            transitionProperty: style.transitionProperty,
            transitionDuration: parseDurations(style.transitionDuration),
          };
        });
      }, selectors);

    const expectMotionDisabled = (entries) => {
      for (const entry of entries) {
        expect(entry.missing, `${entry.selector} должен существовать`).not.toBe(true);
        if (entry.selector === 'html' || entry.selector === 'body') {
          expect(entry.scrollBehavior, `${entry.selector}: плавная прокрутка`).toBe('auto');
        }
        for (const name of entry.animationName.split(',').map((value) => value.trim())) {
          expect(name, `${entry.selector}: CSS-анимации`).toBe('none');
        }
        expect(
          Math.max(...entry.animationDuration),
          `${entry.selector}: длительность анимации`,
        ).toBeLessThanOrEqual(0.001);
        expect(
          Math.max(...entry.transitionDuration),
          `${entry.selector}: длительность перехода`,
        ).toBeLessThanOrEqual(0.001);
      }
    };

    expectMotionDisabled(
      await readMotion([
        'html',
        'body',
        '.skip-link',
        '.hero__photo',
        '.btn',
        '.site-nav__link',
        '.hit-card__photo',
        '.hit-card__add',
        '.menu-item__add',
        '.toast',
        '.cart-layer__overlay',
        '.cart-drawer',
      ]),
    );

    await hitAddButton(page, 'Шаурма классическая', 'Большая').click();
    await expect(page.locator('[data-toast]')).toHaveText('Добавлено в корзину');
    expectMotionDisabled(await readMotion(['[data-toast]']));

    await headerCart(page).click();
    const dialog = cartDialog(page);
    await expect(dialog).toBeVisible();
    expectMotionDisabled(
      await readMotion([
        'html',
        'body',
        '.cart-layer__overlay',
        '.cart-drawer',
        '.cart-line__step',
        '.cart-line__addons-toggle',
        '.order-form__input',
        '.order-form__action',
      ]),
    );

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });
});

test.describe('Загрузка ассетов, офлайн и метаданные', () => {
  test('изображения ниже первого экрана ленивые, с явными размерами и локальными источниками', async ({
    page,
  }) => {
    const issues = await openHome(page);
    const origin = new URL(page.url()).origin;
    const viewport = page.viewportSize();

    const images = await page.locator('img').evaluateAll((elements) =>
      elements.map((image) => {
        const rect = image.getBoundingClientRect();
        return {
          src: image.getAttribute('src'),
          alt: image.getAttribute('alt'),
          width: image.getAttribute('width'),
          height: image.getAttribute('height'),
          loading: image.getAttribute('loading'),
          decoding: image.getAttribute('decoding'),
          top: rect.top,
        };
      }),
    );
    expect(images.length).toBeGreaterThanOrEqual(5);

    let lazyBelowFold = 0;
    for (const image of images) {
      expect(image.src, 'у изображения должен быть src').toBeTruthy();
      expect(image.src, `источник ${image.src} должен быть локальным`).not.toMatch(
        /^(?:https?:)?\/\//,
      );
      expect(image.alt, `alt у ${image.src}`).toMatch(/[А-Яа-яЁё]/);
      expect(Number(image.width), `width у ${image.src}`).toBeGreaterThan(0);
      expect(Number(image.height), `height у ${image.src}`).toBeGreaterThan(0);
      if (image.top >= viewport.height) {
        lazyBelowFold += 1;
        expect(image.loading, `${image.src} ниже первого экрана должен быть lazy`).toBe('lazy');
        expect(image.decoding, `${image.src} должен декодироваться асинхронно`).toBe('async');
      }
    }
    expect(lazyBelowFold, 'ниже первого экрана должны быть изображения').toBeGreaterThanOrEqual(4);

    const count = await page.locator('img').count();
    for (let index = 0; index < count; index += 1) {
      const image = page.locator('img').nth(index);
      await image.scrollIntoViewIfNeeded();
      await expect
        .poll(() =>
          image.evaluate(
            (element) => element.complete && element.naturalWidth > 0 && element.naturalHeight > 0,
          ),
        )
        .toBe(true);
      const loaded = await image.evaluate((element) => ({
        src: element.getAttribute('src'),
        width: Number(element.getAttribute('width')),
        height: Number(element.getAttribute('height')),
        naturalWidth: element.naturalWidth,
        naturalHeight: element.naturalHeight,
      }));
      expect(loaded.naturalWidth, `${loaded.src}: ширина должна совпадать с атрибутом width`).toBe(
        loaded.width,
      );
      expect(loaded.naturalHeight, `${loaded.src}: высота должна совпадать с атрибутом height`).toBe(
        loaded.height,
      );
    }

    const externalLinks = await page.evaluate(() =>
      Array.from(document.querySelectorAll('script[src], link[href], img[src]'))
        .map((element) => element.getAttribute('src') || element.getAttribute('href'))
        .filter((value) => /^(?:https?:)?\/\//.test(value || '')),
    );
    expect(externalLinks, 'в разметке не должно быть внешних ассетов').toEqual([]);

    for (const url of issues.requests) {
      expect(url.startsWith(origin), `внешний запрос: ${url}`).toBe(true);
    }
    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('сайт работает офлайн при открытии с диска', async ({ page, context }) => {
    const issues = watchPage(page);
    await context.setOffline(true);
    await page.goto(INDEX_FILE_URL);
    await page.waitForLoadState('load');
    await waitForFonts(page);

    await expect(page).toHaveTitle(EXPECTED.title);
    await expect(page.locator('h1')).toBeVisible();
    expect(await page.evaluate(() => document.fonts.status)).toBe('loaded');

    await hitAddButton(page, 'Шаурма классическая', 'Большая').click();
    await expect(headerCart(page).locator('[data-cart-count]')).toHaveText('1');
    await headerCart(page).click();
    const dialog = cartDialog(page);
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.cart-line')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(headerCart(page)).toBeFocused();

    for (const url of issues.requests) {
      expect(url.startsWith('file://'), `офлайн-страница не должна обращаться в сеть: ${url}`).toBe(
        true,
      );
    }
    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('title, description, favicon и Open Graph/Twitter согласованы между собой', async ({
    page,
  }) => {
    const issues = await openHome(page);
    const meta = await page.evaluate(async () => {
      const read = (selector, attribute = 'content') => {
        const element = document.querySelector(selector);
        return element ? element.getAttribute(attribute) : null;
      };
      const imageSrc = read('meta[property="og:image"]');
      const image = new Image();
      image.src = imageSrc;
      await image.decode().catch(() => {});
      return {
        title: document.title,
        description: read('meta[name="description"]'),
        favicon: read('link[rel~="icon"]', 'href'),
        faviconType: read('link[rel~="icon"]', 'type'),
        ogTitle: read('meta[property="og:title"]'),
        ogDescription: read('meta[property="og:description"]'),
        ogImage: imageSrc,
        ogImageWidth: read('meta[property="og:image:width"]'),
        ogImageHeight: read('meta[property="og:image:height"]'),
        ogImageAlt: read('meta[property="og:image:alt"]'),
        twitterCard: read('meta[name="twitter:card"]'),
        twitterTitle: read('meta[name="twitter:title"]'),
        twitterDescription: read('meta[name="twitter:description"]'),
        twitterImage: read('meta[name="twitter:image"]'),
        twitterImageAlt: read('meta[name="twitter:image:alt"]'),
        imageNaturalWidth: image.naturalWidth,
        imageNaturalHeight: image.naturalHeight,
      };
    });

    expect(meta.title).toBe(EXPECTED.title);
    expect(meta.ogTitle).toBe(meta.title);
    expect(meta.twitterTitle).toBe(meta.title);
    expect(meta.description).toBeTruthy();
    expect(meta.ogDescription).toBe(meta.description);
    expect(meta.twitterDescription).toBe(meta.description);
    expect(meta.favicon).toBe('favicon.svg');
    expect(meta.faviconType).toBe('image/svg+xml');
    expect(meta.ogImage).toBe('assets/img/og-cover.jpg');
    expect(meta.twitterImage).toBe(meta.ogImage);
    expect(Number(meta.ogImageWidth)).toBe(meta.imageNaturalWidth);
    expect(Number(meta.ogImageHeight)).toBe(meta.imageNaturalHeight);
    expect(meta.imageNaturalWidth).toBe(1200);
    expect(meta.imageNaturalHeight).toBe(630);
    expect(meta.ogImageAlt).toMatch(/[А-Яа-яЁё]/);
    expect(meta.twitterImageAlt).toBe(meta.ogImageAlt);
    expect(meta.twitterCard).toBe('summary_large_image');

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });
});

test.describe('Семантика, доступность и контент', () => {
  test('семантические области, иерархия заголовков, alt и подписи полей корректны', async ({
    page,
  }) => {
    const issues = await openHome(page);

    const structure = await page.evaluate(() => {
      const headings = Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6')).map(
        (element) => ({
          level: Number(element.tagName.slice(1)),
          text: (element.innerText || element.textContent).trim().replace(/\s+/g, ' '),
        }),
      );
      const mainSections = Array.from(document.querySelectorAll('main section')).map(
        (section) => {
          const labelledBy = section.getAttribute('aria-labelledby');
          const label = labelledBy ? document.getElementById(labelledBy) : null;
          return label
            ? (label.innerText || label.textContent)
                .trim()
                .replace(/\s+/g, ' ')
                .toLocaleLowerCase('ru-RU')
            : '';
        },
      );
      const images = Array.from(document.images).map((image) => ({
        src: image.getAttribute('src'),
        alt: image.getAttribute('alt'),
      }));
      const landingRegions = {
        header: document.querySelectorAll('body > header').length,
        nav: document.querySelectorAll('body > header nav').length,
        main: document.querySelectorAll('body > main').length,
        footer: document.querySelectorAll('body > footer').length,
      };
      return {
        lang: document.documentElement.lang,
        headings,
        mainSections,
        images,
        landingRegions,
      };
    });

    expect(structure.lang).toBe('ru');
    expect(structure.landingRegions).toEqual({ header: 1, nav: 1, main: 1, footer: 1 });
    expect(structure.headings[0].level, 'первый заголовок страницы — h1').toBe(1);
    expect(structure.headings.filter((heading) => heading.level === 1)).toHaveLength(1);
    let previousLevel = 0;
    for (const heading of structure.headings) {
      expect(heading.text, 'заголовок не должен быть пустым').toBeTruthy();
      expect(
        heading.level,
        `пропуск уровня заголовков перед «${heading.text}»`,
      ).toBeLessThanOrEqual(previousLevel + 1);
      previousLevel = heading.level;
    }
    expect(structure.mainSections).toEqual([
      'шаурма в адыгейске',
      'преимущества',
      'хиты меню',
      'полное меню',
      'сделай по-своему',
      'о нас',
    ]);
    for (const image of structure.images) {
      expect(image.alt, `alt у ${image.src}`).toMatch(/[А-Яа-яЁё]/);
      expect(image.alt.trim().length, `осмысленный alt у ${image.src}`).toBeGreaterThan(2);
    }

    await hitAddButton(page, 'Шаурма классическая', 'Большая').click();
    await headerCart(page).click();
    const dialog = cartDialog(page);
    await expect(dialog).toBeVisible();

    for (const label of ['Имя', 'Телефон', 'Адрес', 'Комментарий', 'Текст заказа']) {
      await expect(dialog.getByLabel(label, { exact: true }), `поле «${label}»`).toHaveCount(1);
    }
    await expect(dialog.getByRole('radio', { name: 'Самовывоз' })).toBeVisible();
    await expect(dialog.getByRole('radio', { name: 'Доставка' })).toBeVisible();

    const line = dialog.locator('.cart-line').first();
    await line.locator('[data-cart-addons-toggle]').click();
    const addonCheckbox = line.getByRole('checkbox', { name: /Сыр/ });
    await expect(addonCheckbox).toHaveCount(1);
    await expect(addonCheckbox).toHaveAccessibleName(/40/);

    const unlabeled = await dialog.evaluate((drawer) =>
      Array.from(drawer.querySelectorAll('input, textarea, select'))
        .filter((control) => control.type !== 'hidden')
        .filter((control) => {
          if (control.closest('label')) return false;
          if (control.getAttribute('aria-label') || control.getAttribute('aria-labelledby')) {
            return false;
          }
          if (control.id) {
            return document.querySelectorAll(`label[for="${CSS.escape(control.id)}"]`).length === 0;
          }
          return true;
        })
        .map((control) => control.id || control.name || control.outerHTML.slice(0, 80)),
    );
    expect(unlabeled, 'у каждого поля должна быть подпись').toEqual([]);

    await dialog.getByRole('button', { name: 'Скопировать заказ' }).click();
    await expect(dialog.getByLabel('Имя', { exact: true })).toHaveAttribute('aria-invalid', 'true');
    for (const field of ['name', 'phone', 'address', 'comment']) {
      await expect(
        dialog.locator(`[data-error-for="${field}"]`),
        `сообщение об ошибке поля ${field}`,
      ).toHaveAttribute('aria-live', 'polite');
    }
    const status = dialog.locator('[data-order-status]');
    await expect(status).toHaveAttribute('aria-live', 'polite');
    await expect(status).toHaveText('');
    const toast = page.locator('[data-toast]');
    await expect(toast).toHaveAttribute('role', 'status');
    await expect(toast).toHaveAttribute('aria-live', 'polite');

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('контраст основного текста не ниже 4.5:1 на странице и в Корзине', async ({ page }) => {
    const issues = await openHome(page);

    const pageProblems = await auditContrast(page);
    expect(pageProblems, `низкий контраст на странице: ${JSON.stringify(pageProblems)}`).toEqual([]);

    await hitAddButton(page, 'Шаурма классическая', 'Большая').click();
    await expect(page.locator('[data-toast]')).toHaveText('Добавлено в корзину');
    await page.mouse.move(0, 0);
    await page.waitForTimeout(250);
    const toastProblems = await auditContrast(page);
    expect(toastProblems, `низкий контраст уведомления: ${JSON.stringify(toastProblems)}`).toEqual(
      [],
    );

    await headerCart(page).click();
    const dialog = cartDialog(page);
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Скопировать заказ' }).click();
    await expect(dialog.locator('[data-error-for="name"]')).toHaveText(/имя/i);
    const cartProblems = await auditContrast(page);
    expect(cartProblems, `низкий контраст в Корзине: ${JSON.stringify(cartProblems)}`).toEqual([]);

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('телефон, адрес и часы берутся из конфигурации и совпадают во всех местах страницы', async ({
    page,
  }) => {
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

    const issues = await openHome(page);
    const contacts = await page.evaluate(() => ({
      address: Array.from(document.querySelectorAll('[data-config="address"]')).map((element) =>
        element.textContent.trim(),
      ),
      hours: Array.from(document.querySelectorAll('[data-config="hours"]')).map((element) =>
        element.textContent.trim(),
      ),
      phone: Array.from(document.querySelectorAll('[data-config="phone"]')).map((element) =>
        element.textContent.trim(),
      ),
      telHrefs: Array.from(document.querySelectorAll('a[href^="tel:"]')).map((element) =>
        element.getAttribute('href'),
      ),
      visibleText: document.body.innerText,
      title: document.title,
      ogTitle: document.querySelector('meta[property="og:title"]').content,
      twitterTitle: document.querySelector('meta[name="twitter:title"]').content,
      ogSiteName: document.querySelector('meta[property="og:site_name"]').content,
    }));

    expect(contacts.address).toEqual([customConfig.address, customConfig.address]);
    expect(contacts.hours).toEqual([customConfig.hours, customConfig.hours]);
    expect(contacts.phone).toEqual([customConfig.phone, customConfig.phone]);
    expect(contacts.telHrefs).toEqual(['tel:+79000000000', 'tel:+79000000000']);
    expect(contacts.title).toBe('Босфор — шаурма в Адыгейске');
    expect(contacts.ogTitle).toBe(contacts.title);
    expect(contacts.twitterTitle).toBe(contacts.title);
    expect(contacts.ogSiteName).toBe(customConfig.name);

    await expect(page.locator('#about')).toContainText(customConfig.address);
    await expect(page.locator('#about')).toContainText(customConfig.hours);
    await expect(page.locator('#about').locator('a[href^="tel:"]')).toHaveText(customConfig.phone);
    await expect(page.locator('footer#contacts')).toContainText(customConfig.address);
    await expect(page.locator('footer#contacts')).toContainText(customConfig.hours);
    await expect(page.locator('footer#contacts').locator('a[href^="tel:"]')).toHaveText(
      customConfig.phone,
    );

    for (const stale of [
      EXPECTED.phoneDisplay,
      EXPECTED.address,
      EXPECTED.hours,
      'проспект Ленина',
      'проспекте Ленина',
      'Ленина',
      'Республика Адыгея',
      'пн–пт',
      'Стамбул',
      'СТАМБУЛ',
    ]) {
      expect(contacts.visibleText, `устаревшие данные из разметки: ${stale}`).not.toContain(stale);
    }

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });

  test('нет ссылок на соцсети и запрещённых утверждений, рейтингов, отзывов и скидок', async ({
    page,
  }) => {
    const issues = await openHome(page);

    const links = await page.locator('a[href]').evaluateAll((elements) =>
      elements.map((element) => ({
        href: element.getAttribute('href') || '',
        text: element.textContent.trim(),
      })),
    );
    const socialPattern =
      /(t\.me|telegram\.me|wa\.me|whatsapp\.com|max\.ru|vk\.com|vk\.ru|instagram\.com|facebook\.com|ok\.ru|tiktok\.com|youtube\.com|twitter\.com|x\.com)/i;
    for (const link of links) {
      expect(link.href, `ссылка на соцсеть или мессенджер в разметке: ${link.text}`).not.toMatch(
        socialPattern,
      );
    }

    const text = await page.locator('body').innerText();
    const description = await page.locator('meta[name="description"]').getAttribute('content');
    const combined = `${text}\n${description}`;
    const forbidden = [
      ['рейтинг', /рейтинг/i],
      ['отзывы', /отзыв/i],
      ['скидки', /скидк/i],
      ['акции', /акци[яиюей]/i],
      ['халяль', /халял/i],
      ['100%', /100\s*%/i],
      ['лучший', /лучш/i],
      ['самый вкусный', /сам(?:ый|ая|ое|ые)\s+вкусн/i],
      ['бесплатно', /бесплатн/i],
      ['количество клиентов', /клиент/i],
      ['годы работы', /лет\s+на\s+рынке/i],
      ['сроки работы', /за\s+\d+\s+(?:минут|час)/i],
      ['гарантии', /гарант/i],
      ['хит продаж', /хит\s+продаж/i],
      ['соцсети', /соцсет/i],
    ];
    for (const [label, pattern] of forbidden) {
      expect(combined, `запрещённый текст (${label})`).not.toMatch(pattern);
    }

    const jsonLd = await page.locator('script[type="application/ld+json"]').allTextContents();
    expect(jsonLd.join('\n'), 'выдуманная микроразметка рейтингов и отзывов').not.toMatch(
      /aggregateRating|review|ratingValue/i,
    );

    expect(issues.consoleErrors).toEqual([]);
    expect(issues.failedRequests).toEqual([]);
  });
});
