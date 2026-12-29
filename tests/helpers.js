'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { expect } = require('@playwright/test');

const NBSP = '\u00A0';
const MIN_TOUCH_TARGET = 44;

function formatPrice(amount) {
  return `${String(amount).replace(/\B(?=(\d{3})+(?!\d))/g, NBSP)}${NBSP}₽`;
}

function loadBrowserScripts(files) {
  const sandbox = { window: {} };
  files.forEach((file) => {
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), sandbox);
  });
  return sandbox.window;
}

function loadParser() {
  const browser = loadBrowserScripts(['js/catalog.js', 'js/data-parser.js']);
  return {
    browser,
    parse: (text) => browser.STAMBUL_DATA_PARSER.parse(text),
  };
}

const DATA_FILE = path.join(__dirname, '..', 'js', 'data.js');
const CONTACT_LABELS = loadBrowserScripts(['js/data-parser.js']).STAMBUL_DATA_PARSER.contactLabels;

const CONTACTS_SECTION = [
  '=== КОНТАКТЫ ===',
  'Название: Стамбул',
  'Телефон: +7 964 464-00-86',
  'Адрес: Республика Адыгея, Адыгейск, проспект Ленина',
  'Часы: пн–пт 10:00–22:00, сб–вс выходной',
].join('\n');

function withContacts(text) {
  return `${text}\n\n${CONTACTS_SECTION}`;
}

function lineNumberContaining(source, needle) {
  const index = source.split(/\r\n|\r|\n/).findIndex((line) => line.includes(needle));
  if (index === -1) throw new Error(`В Файле данных нет строки с «${needle}»`);
  return index + 1;
}

function readDataSource() {
  return fs.readFileSync(DATA_FILE, 'utf8');
}

/**
 * Подменяет строки раздела контактов в исходном js/data.js, сохраняя
 * остальные разделы и служебную обёртку как есть.
 */
function dataScriptWithContacts(overrides = {}) {
  let source = readDataSource();
  for (const [key, value] of Object.entries(overrides)) {
    const label = CONTACT_LABELS[key];
    if (!label) throw new Error(`Неизвестное поле контактов: ${key}`);
    const pattern = new RegExp(`^${label}:.*$`, 'm');
    if (!pattern.test(source)) {
      throw new Error(`В Файле данных нет строки «${label}:»`);
    }
    source = source.replace(pattern, () => `${label}: ${value == null ? '' : value}`);
  }
  return source;
}

async function routeDataFile(target, overrides = {}) {
  await target.route('**/js/data.js', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/javascript; charset=utf-8',
      body: dataScriptWithContacts(overrides),
    }),
  );
}

async function routeDataScript(target, script) {
  await target.route('**/js/data.js', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/javascript; charset=utf-8',
      body: typeof script === 'function' ? script() : script,
    }),
  );
}

function loadStoreData() {
  const browser = loadBrowserScripts(['js/data.js', 'js/catalog.js', 'js/data-parser.js']);
  return {
    result: browser.STAMBUL_DATA_RESULT,
    config: browser.STAMBUL_CONFIG,
    menu: browser.STAMBUL_MENU,
    catalog: browser.STAMBUL_CATALOG,
  };
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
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
    has: page.locator('.menu-item__name', { hasText: new RegExp(`^${escapeRegExp(name)}$`) }),
  });
}

function menuAddButton(page, itemName, variantLabel) {
  const namePattern = variantLabel ? new RegExp(variantLabel) : /Добавить/;
  return menuRow(page, itemName).getByRole('button', { name: namePattern });
}

async function expandCategory(page, name) {
  const trigger = page.locator('#menu').getByRole('button', { name, exact: true });
  if ((await trigger.getAttribute('aria-expanded')) !== 'true') {
    await trigger.click();
  }
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
}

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

async function openPage(page, url) {
  const issues = watchPage(page);
  await page.goto(url);
  await page.waitForLoadState('load');
  await waitForFonts(page);
  return issues;
}

async function openHome(page) {
  return openPage(page, '/');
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
  NBSP,
  MIN_TOUCH_TARGET,
  formatPrice,
  loadBrowserScripts,
  loadParser,
  loadStoreData,
  lineNumberContaining,
  withContacts,
  readDataSource,
  dataScriptWithContacts,
  routeDataFile,
  routeDataScript,
  escapeRegExp,
  headerCart,
  cartDialog,
  hitCard,
  hitAddButton,
  menuRow,
  menuAddButton,
  expandCategory,
  watchPage,
  waitForFonts,
  readFontState,
  checkHorizontalOverflow,
  openPage,
  openHome,
  expectVisibleFocus,
  auditContrast,
  expectImageLoaded,
};
