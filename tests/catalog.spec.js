'use strict';

const { test, expect } = require('@playwright/test');
const { loadBrowserScripts, NBSP } = require('./helpers');

const browser = loadBrowserScripts(['js/data.js', 'js/catalog.js', 'js/data-parser.js']);
const catalog = browser.STAMBUL_CATALOG;
const rawMenu = browser.STAMBUL_MENU;

test.describe('Каталог меню', () => {
  test('отдаёт категории в порядке меню', () => {
    expect(catalog.categories().map((category) => category.id)).toEqual([
      'shawarma',
      'dishes',
      'snacks',
      'drinks',
      'addons',
    ]);
  });

  test('отдаёт позиции категории и не смешивает категории', () => {
    const shawarma = catalog.itemsInCategory('shawarma');
    expect(shawarma.length).toBeGreaterThan(0);
    expect(shawarma.every((item) => item.category === 'shawarma')).toBe(true);
    expect(catalog.itemsInCategory('drinks').every((item) => item.category === 'drinks')).toBe(
      true,
    );
    expect(catalog.itemsInCategory('unknown')).toEqual([]);
  });

  test('Хиты меню возвращаются в заданном порядке и без лишних позиций', () => {
    expect(catalog.hits().map((item) => item.id)).toEqual([
      'shawarma-classic',
      'shawarma-cheese-lavash',
      'gyro',
      'danar',
    ]);
  });

  test('находит позицию по id и возвращает null для неизвестной', () => {
    expect(catalog.getItem('gyro')).toMatchObject({ id: 'gyro', name: 'Гиро' });
    expect(catalog.getItem('nope')).toBeNull();
  });

  test('Добавки отдаются с ценой и в порядке меню', () => {
    const addons = catalog.addons();
    expect(addons.map((addon) => addon.id)).toEqual([
      'addon-cucumbers',
      'addon-mushrooms',
      'addon-cheese',
      'addon-jalapeno',
    ]);
    expect(addons.map((addon) => addon.price)).toEqual([30, 30, 40, 30]);
    expect(catalog.getAddon('addon-cheese')).toEqual({
      id: 'addon-cheese',
      name: 'Сыр',
      price: 40,
    });
    expect(catalog.getAddon('nope')).toBeNull();
  });

  test('вызов addons() не открывает внутренний список для мутации', () => {
    const addons = catalog.addons();
    addons.pop();
    expect(catalog.addons()).toHaveLength(4);
  });

  test('распознаёт Добавку среди позиций меню', () => {
    expect(catalog.isAddon(catalog.getItem('addon-cheese'))).toBe(true);
    expect(catalog.isAddon(catalog.getItem('gyro'))).toBe(false);
    expect(catalog.isAddon(null)).toBe(false);
  });

  test('resolve находит вариант позиции и отвергает Добавки и неизвестные пары', () => {
    const resolved = catalog.resolve('shawarma-classic', 'large');
    expect(resolved.item.id).toBe('shawarma-classic');
    expect(resolved.variant).toMatchObject({ id: 'large', price: 300 });

    expect(catalog.resolve('addon-cheese', 'standard')).toBeNull();
    expect(catalog.resolve('shawarma-classic', 'nope')).toBeNull();
    expect(catalog.resolve('nope', 'large')).toBeNull();
  });

  test('правило Добавок: только шаурма, блюда и снеки', () => {
    expect(catalog.supportsAddons(catalog.getItem('shawarma-classic'))).toBe(true);
    expect(catalog.supportsAddons(catalog.getItem('gyro'))).toBe(true);
    expect(catalog.supportsAddons(catalog.getItem('fries'))).toBe(true);
    expect(catalog.supportsAddons(catalog.getItem('tea'))).toBe(false);
    expect(catalog.supportsAddons(catalog.getItem('addon-cheese'))).toBe(false);
    expect(catalog.supportsAddons(null)).toBe(false);
  });

  test('normalizeAddonIds чистит, убирает дубли и сортирует по меню', () => {
    expect(
      catalog.normalizeAddonIds([
        'addon-cheese',
        'addon-cucumbers',
        'addon-cheese',
        'nope',
        42,
        'addon-jalapeno',
      ]),
    ).toEqual(['addon-cucumbers', 'addon-cheese', 'addon-jalapeno']);
    expect(catalog.normalizeAddonIds([])).toEqual([]);
    expect(catalog.normalizeAddonIds('addon-cheese')).toEqual([]);
    expect(catalog.normalizeAddonIds(undefined)).toEqual([]);
  });

  test('formatPrice форматирует рубли с неразрывным пробелом', () => {
    expect(catalog.formatPrice(50)).toBe(`50${NBSP}₽`);
    expect(catalog.formatPrice(1250)).toBe(`1${NBSP}250${NBSP}₽`);
  });

  test('сырые данные STAMBUL_MENU остаются доступны', () => {
    expect(rawMenu.hits).toHaveLength(4);
    expect(Array.isArray(rawMenu.items)).toBe(true);
    expect(rawMenu.categories).toHaveLength(5);
  });
});
