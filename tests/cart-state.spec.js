'use strict';

const { test, expect } = require('@playwright/test');
const { loadBrowserScripts } = require('./helpers');

const browser = loadBrowserScripts([
  'js/data.js',
  'js/catalog.js',
  'js/data-parser.js',
  'js/cart-state.js',
]);
const catalog = browser.STAMBUL_CATALOG;
const cartStateModule = browser.STAMBUL_CART_STATE;

function createMemoryStorage(initialValue = null) {
  let value = initialValue;
  return {
    load: () => value,
    save: (text) => {
      value = text;
    },
    clear: () => {
      value = null;
    },
    peek: () => value,
  };
}

function createState(storage) {
  return cartStateModule.create({ catalog, storage });
}

function addClassic(state, variantId = 'large') {
  return state.addItem('shawarma-classic', variantId);
}

test.describe('Состояние Корзины', () => {
  test('добавление создаёт строку, повторное — увеличивает количество', () => {
    const state = createState(createMemoryStorage());

    expect(state.addItem('nope', 'large')).toBe(false);
    expect(state.addItem('addon-cheese', 'standard')).toBe(false);
    expect(state.getLines()).toEqual([]);

    expect(addClassic(state)).toBe(true);
    expect(addClassic(state)).toBe(true);

    const lines = state.getLines();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      itemId: 'shawarma-classic',
      variantId: 'large',
      addonIds: [],
      quantity: 2,
      unitPrice: 300,
    });
    expect(state.getUnitCount()).toBe(2);
    expect(state.getTotal()).toBe(600);
  });

  test('разные варианты и разные наборы Добавок — отдельные строки', () => {
    const state = createState(createMemoryStorage());
    addClassic(state, 'large');
    addClassic(state, 'small');
    expect(state.getLines().map((line) => line.variantId)).toEqual(['large', 'small']);

    state.setAddon('shawarma-classic', 'large', [], 'addon-cheese', true);
    addClassic(state, 'large');
    expect(state.getLines()).toHaveLength(3);
    expect(state.getLines().map((line) => line.addonIds)).toEqual([
      ['addon-cheese'],
      [],
      [],
    ]);
    expect(state.getUnitCount()).toBe(3);
  });

  test('цена за штуку включает Добавки и входит в итог', () => {
    const state = createState(createMemoryStorage());
    addClassic(state);
    state.setAddon('shawarma-classic', 'large', [], 'addon-cheese', true);
    state.setAddon('shawarma-classic', 'large', ['addon-cheese'], 'addon-cucumbers', true);

    const [line] = state.getLines();
    expect(line.addonIds).toEqual(['addon-cucumbers', 'addon-cheese']);
    expect(line.unitPrice).toBe(300 + 30 + 40);
    expect(state.getTotal()).toBe(370);
  });

  test('getLines возвращает копии, а не внутреннее состояние', () => {
    const state = createState(createMemoryStorage());
    addClassic(state);

    const lines = state.getLines();
    lines[0].quantity = 99;
    lines[0].addonIds.push('addon-cheese');
    lines.push({ itemId: 'gyro', variantId: 'standard', addonIds: [], quantity: 1 });

    expect(state.getLines()).toHaveLength(1);
    expect(state.getLines()[0]).toMatchObject({ quantity: 1, addonIds: [] });
  });

  test('changeQuantity увеличивает и уменьшает, но не опускает ниже единицы', () => {
    const state = createState(createMemoryStorage());
    expect(state.changeQuantity('gyro', 'standard', [], 1)).toBeNull();

    addClassic(state);
    expect(state.changeQuantity('shawarma-classic', 'large', [], 1)).toBe(2);
    expect(state.changeQuantity('shawarma-classic', 'large', [], -1)).toBe(1);
    expect(state.changeQuantity('shawarma-classic', 'large', [], -1)).toBeNull();
    expect(state.changeQuantity('shawarma-classic', 'large', [], 5)).toBeNull();
    expect(state.getLines()[0].quantity).toBe(1);
  });

  test('removeLine возвращает индекс удалённой строки', () => {
    const state = createState(createMemoryStorage());
    addClassic(state, 'large');
    addClassic(state, 'small');

    expect(state.removeLine('shawarma-classic', 'small', [])).toBe(1);
    expect(state.removeLine('shawarma-classic', 'small', [])).toBe(-1);
    expect(state.getLines().map((line) => line.variantId)).toEqual(['large']);
  });

  test('setAddon нормализует порядок и отвергает неподходящие позиции', () => {
    const state = createState(createMemoryStorage());
    state.addItem('tea', 'standard');
    expect(state.setAddon('tea', 'standard', [], 'addon-cheese', true)).toBeNull();

    addClassic(state);
    expect(state.setAddon('shawarma-classic', 'large', [], 'nope', true)).toBeNull();
    expect(state.getLines()[0].addonIds).toEqual([]);

    expect(
      state.setAddon('shawarma-classic', 'large', [], 'addon-cheese', true),
    ).toEqual(['addon-cheese']);
    expect(
      state.setAddon('shawarma-classic', 'large', ['addon-cheese'], 'addon-cucumbers', true),
    ).toEqual(['addon-cucumbers', 'addon-cheese']);
    expect(
      state.setAddon(
        'shawarma-classic',
        'large',
        ['addon-cucumbers', 'addon-cheese'],
        'addon-cheese',
        false,
      ),
    ).toEqual(['addon-cucumbers']);
  });

  test('setAddon сливает строку с уже существующей такой же строкой', () => {
    const state = createState(createMemoryStorage());
    addClassic(state);
    state.setAddon('shawarma-classic', 'large', [], 'addon-cheese', true);
    state.setAddon('shawarma-classic', 'large', ['addon-cheese'], 'addon-cucumbers', true);

    addClassic(state);
    addClassic(state);
    state.setAddon('shawarma-classic', 'large', [], 'addon-cheese', true);

    expect(
      state.setAddon('shawarma-classic', 'large', ['addon-cheese'], 'addon-cucumbers', true),
    ).toEqual(['addon-cucumbers', 'addon-cheese']);

    const lines = state.getLines();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      addonIds: ['addon-cucumbers', 'addon-cheese'],
      quantity: 3,
      unitPrice: 370,
    });
    expect(state.getUnitCount()).toBe(3);
    expect(state.getTotal()).toBe(1110);
  });

  test('clear очищает Корзину и сообщает, было ли что удалять', () => {
    const state = createState(createMemoryStorage());
    expect(state.clear()).toBe(false);

    addClassic(state);
    expect(state.clear()).toBe(true);
    expect(state.getLines()).toEqual([]);
    expect(state.getUnitCount()).toBe(0);
    expect(state.getTotal()).toBe(0);
    expect(state.clear()).toBe(false);
  });

  test('сохраняет в хранилище только itemId, variantId, addonIds и quantity', () => {
    const storage = createMemoryStorage();
    const state = createState(storage);
    addClassic(state);
    state.setAddon('shawarma-classic', 'large', [], 'addon-cheese', true);

    expect(JSON.parse(storage.peek())).toEqual([
      {
        itemId: 'shawarma-classic',
        variantId: 'large',
        addonIds: ['addon-cheese'],
        quantity: 1,
      },
    ]);

    state.clear();
    expect(storage.peek()).toBeNull();
  });

  test('восстанавливает состав из хранилища, сливает дубли и чистит записи', () => {
    const storage = createMemoryStorage(
      JSON.stringify([
        { itemId: 'gyro', variantId: 'standard', quantity: 1 },
        { itemId: 'gyro', variantId: 'standard', addonIds: [], quantity: 2 },
        { itemId: 'tea', variantId: 'standard', addonIds: ['addon-cheese'], quantity: 1 },
        { itemId: 'addon-cheese', variantId: 'standard', quantity: 1 },
        { itemId: 'gyro', variantId: 'standard', quantity: 0 },
        { itemId: 'gyro', variantId: 'standard', quantity: 1.5 },
        { itemId: 'gyro', variantId: 'standard', addonIds: 'addon-cheese', quantity: 1 },
        { itemId: 'gyro', variantId: 'nope', quantity: 1 },
        null,
        'строка',
        [],
      ]),
    );
    const state = createState(storage);

    const lines = state.getLines();
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({
      itemId: 'gyro',
      variantId: 'standard',
      addonIds: [],
      quantity: 3,
      unitPrice: 350,
    });
    expect(lines[1]).toMatchObject({
      itemId: 'tea',
      variantId: 'standard',
      addonIds: [],
      quantity: 1,
      unitPrice: 50,
    });
    expect(state.getUnitCount()).toBe(4);
  });

  test('испорченные данные в хранилище дают пустую Корзину и очищают ключ', () => {
    const corrupt = createMemoryStorage('{не json');
    expect(createState(corrupt).getLines()).toEqual([]);
    expect(corrupt.peek()).toBeNull();

    const notArray = createMemoryStorage('{"itemId":"gyro"}');
    expect(createState(notArray).getLines()).toEqual([]);
    expect(notArray.peek()).toBeNull();
  });

  test('недоступное хранилище не ломает Корзину — она работает в памяти', () => {
    const broken = {
      load() {
        throw new Error('storage недоступен');
      },
      save() {
        throw new Error('storage переполнен');
      },
      clear() {
        throw new Error('storage недоступен');
      },
    };
    const state = cartStateModule.create({ catalog, storage: broken });

    expect(state.getLines()).toEqual([]);
    expect(addClassic(state)).toBe(true);
    state.changeQuantity('shawarma-classic', 'large', [], 1);
    expect(state.getUnitCount()).toBe(2);
    expect(state.clear()).toBe(true);
  });

  test('без адаптера хранилища состояние живёт только в памяти', () => {
    const state = cartStateModule.create({ catalog });
    expect(addClassic(state)).toBe(true);
    expect(state.getUnitCount()).toBe(1);
  });
});
