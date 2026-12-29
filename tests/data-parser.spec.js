'use strict';

const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const {
  lineNumberContaining,
  loadParser,
  loadStoreData,
  withContacts,
} = require('./helpers');

const ROOT = path.resolve(__dirname, '..');

function createParser() {
  return loadParser().parse;
}

function minimalMenu(lines) {
  return withContacts(['=== МЕНЮ ===', ...lines, '# Добавки', 'Огурцы: 30'].join('\n'));
}

test.describe('Файл данных меню и разбор', () => {
  test('файл данных загружает меню по умолчанию в прежние доменные данные и Каталог', () => {
    const { result, config, menu, catalog } = loadStoreData();

    expect(result.errors).toEqual([]);
    expect(result.usable).toBe(true);
    expect(menu.categories.map((category) => category.name)).toEqual([
      'Шаурма',
      'Блюда',
      'Сендвичи и снеки',
      'Напитки и соусы',
      'Добавки',
    ]);
    expect(menu.items).toHaveLength(26);
    expect(menu.hits).toEqual(['shawarma-classic', 'shawarma-cheese-lavash', 'gyro', 'danar']);
    expect(catalog.categories().map((category) => category.id)).toEqual([
      'shawarma',
      'dishes',
      'snacks',
      'drinks',
      'addons',
    ]);
    expect(catalog.hits()).toHaveLength(4);
    expect(catalog.addons().map((addon) => addon.id)).toEqual([
      'addon-cucumbers',
      'addon-mushrooms',
      'addon-cheese',
      'addon-jalapeno',
    ]);
    expect(result.data.menu).toBe(menu);
    expect(result.data.catalog).toBe(catalog);
    expect(result.data.config).toEqual({
      name: 'Стамбул',
      phone: '+7 964 464-00-86',
      whatsapp: '+79891433775',
      telegramUsername: 'chronos1231',
      maxProfileUrl:
        'https://max.ru/u/f9LHodD0cOIZORMWL3Gip7bFRQi_xoWCVIh68i2rW3FRs172U6KRvPlaPCY',
      address: 'Республика Адыгея, Адыгейск, проспект Ленина',
      hours: 'пн–пт 10:00–22:00, сб–вс выходной',
    });
    expect(config).toEqual(result.data.config);
  });
});

test.describe('Идентификаторы, порядок и новые разделы', () => {
  test('сохраняет прежние id и детерминированно строит id новых и переименованных позиций и вариантов', () => {
    const parse = createParser();

    const known = parse(
      minimalMenu([
        '# Шаурма',
        'Шаурма классическая',
        '  Большая: 300',
        '  Маленькая: 250',
        '# Блюда',
        'Гиро: 350',
        '# Сендвичи и снеки',
        'Наггетсы',
        '  6 шт.: 200',
        '  9 шт.: 250',
      ]),
    );
    expect(known.errors).toEqual([]);
    const knownById = new Map(known.data.menu.items.map((item) => [item.id, item]));
    expect(known.data.menu.items.map((item) => item.id)).toContain('shawarma-classic');
    expect(knownById.get('shawarma-classic').variants.map((variant) => variant.id)).toEqual([
      'large',
      'small',
    ]);
    expect(knownById.get('nuggets').variants.map((variant) => variant.id)).toEqual([
      'pcs-6',
      'pcs-9',
    ]);
    expect(known.data.catalog.addons().map((addon) => addon.id)).toEqual(['addon-cucumbers']);

    const customText = withContacts(
      [
        '=== МЕНЮ ===',
        '# Новые салаты',
        'Салат «Цезарь»: 250',
        'Новый суп',
        '  Средняя порция: 200',
        '  Большая порция: 300',
        '# Добавки',
        'Огурцы: 30',
        'Сыр: 40',
        'Новый топпинг: 25',
      ].join('\n'),
    );
    const first = parse(customText);
    const second = parse(customText);
    expect(first.errors).toEqual([]);
    expect(second.errors).toEqual([]);

    const categories = first.data.catalog.categories();
    expect(categories).toEqual([
      { id: 'novye-salaty', name: 'Новые салаты' },
      { id: 'addons', name: 'Добавки' },
    ]);
    const items = first.data.menu.items;
    expect(items.map((item) => item.id)).toEqual([
      'salat-tsezar',
      'novyy-sup',
      'addon-cucumbers',
      'addon-cheese',
      'addon-novyy-topping',
    ]);
    expect(items[0]).toMatchObject({
      category: 'novye-salaty',
      variants: [{ id: 'standard', label: '', price: 250 }],
    });
    expect(items[1].variants.map((variant) => variant.id)).toEqual([
      'srednyaya-portsiya',
      'bolshaya-portsiya',
    ]);
    expect(items.map((item) => item.id)).toEqual(second.data.menu.items.map((item) => item.id));
    expect(first.data.catalog.addons().map((addon) => addon.id)).toEqual([
      'addon-cucumbers',
      'addon-cheese',
      'addon-novyy-topping',
    ]);

    const renamed = parse(minimalMenu(['# Шаурма', 'Шаурма классическая с курицей: 320']));
    expect(renamed.errors).toEqual([]);
    expect(renamed.data.menu.items[0].id).toBe('shaurma-klassicheskaya-s-kuritsey');
    expect(renamed.data.menu.items[0].id).not.toBe('shawarma-classic');
  });

  test('порядок категорий, позиций, Хитов и Добавок определяется порядком в файле', () => {
    const parse = createParser();
    const result = parse(
      withContacts(
        [
          '=== МЕНЮ ===',
          '# Добавки',
          'Халапеньо: 30',
          'Сыр: 40',
          '# Напитки и соусы',
          'Чай: 50',
          '# Блюда',
          'Данар: 300',
          '  Фото: hit-danar.jpg',
          '  Хит: да',
          'Гиро: 350',
          '  Фото: hit-gyro.jpg',
          '  Хит: да',
          '# Шаурма',
          'Шаурма классическая',
          '  Большая: 300',
          '  Маленькая: 250',
          '  Фото: hit-classic.webp',
          '  Хит: да',
          '# Новые блюда',
          'Салат: 200',
        ].join('\n'),
      ),
    );

    expect(result.errors).toEqual([]);
    const { menu, catalog } = result.data;
    expect(menu.categories.map((category) => category.id)).toEqual([
      'addons',
      'drinks',
      'dishes',
      'shawarma',
      'novye-blyuda',
    ]);
    expect(menu.items.map((item) => item.id)).toEqual([
      'addon-jalapeno',
      'addon-cheese',
      'tea',
      'danar',
      'gyro',
      'shawarma-classic',
      'salat',
    ]);
    expect(menu.hits).toEqual(['danar', 'gyro', 'shawarma-classic']);
    expect(catalog.hits().map((item) => item.id)).toEqual([
      'danar',
      'gyro',
      'shawarma-classic',
    ]);
    expect(catalog.addons().map((addon) => addon.id)).toEqual([
      'addon-jalapeno',
      'addon-cheese',
    ]);
    expect(catalog.itemsInCategory('dishes').map((item) => item.id)).toEqual(['danar', 'gyro']);
    expect(catalog.categories().map((category) => category.id)).toEqual([
      'addons',
      'drinks',
      'dishes',
      'shawarma',
      'novye-blyuda',
    ]);
  });

  test('новый раздел строится в Каталоге, но его позиции не считаются Добавками', () => {
    const parse = createParser();
    const result = parse(
      minimalMenu([
        '# Салаты',
        'Салат овощной: 180',
        '# Шаурма',
        'Шаурма классическая: 250',
        '# Напитки и соусы',
        'Чай: 50',
        '# Блюда',
        'Гиро: 350',
        '# Сендвичи и снеки',
        'Картофель фри: 150',
      ]),
    );

    expect(result.errors).toEqual([]);
    const { menu, catalog } = result.data;
    const salad = catalog.getItem('salat-ovoshchnoy');
    expect(salad).toMatchObject({ category: 'salaty', name: 'Салат овощной' });
    expect(catalog.itemsInCategory('salaty').map((item) => item.name)).toEqual([
      'Салат овощной',
    ]);
    expect(catalog.isAddon(salad)).toBe(false);
    expect(catalog.supportsAddons(salad)).toBe(false);
    expect(catalog.supportsAddons(catalog.getItem('shawarma-classic'))).toBe(true);
    expect(catalog.supportsAddons(catalog.getItem('gyro'))).toBe(true);
    expect(catalog.supportsAddons(catalog.getItem('fries'))).toBe(true);
    expect(catalog.supportsAddons(catalog.getItem('tea'))).toBe(false);
    expect(catalog.supportsAddons(catalog.getItem('addon-cucumbers'))).toBe(false);
    expect(catalog.addons().map((addon) => addon.id)).toEqual(['addon-cucumbers']);
    expect(menu.items.map((item) => item.category)).toEqual([
      'salaty',
      'shawarma',
      'drinks',
      'dishes',
      'snacks',
      'addons',
    ]);
  });
});

test.describe('Устойчивость разбора и цены', () => {
  test('устойчив к BOM, CRLF, лишним пробелам, отступам и регистру служебных полей', () => {
    const parse = createParser();
    const lines = [
      '=== МЕНЮ ===',
      '  # Шаурма  ',
      '',
      '    Шаурма классическая   ',
      '\t\tБольшая : 300 ₽  ',
      '        Маленькая:250',
      '      оПИСАНИЕ : Вкус: классический, соус: чесночный  ',
      '   ФОТО : hit-classic.webp  ',
      '\tХИТ : Да',
      '  # Блюда ',
      '  Гиро: 350 ₽',
      '    Описание:',
      '  # Добавки',
      '  Огурцы : 30 ₽ ',
      '=== КОНТАКТЫ ===',
      'Название: Стамбул',
      'Телефон: +7 964 464-00-86',
      'Адрес: Республика Адыгея, Адыгейск, проспект Ленина',
      'Часы: пн–пт 10:00–22:00, сб–вс выходной',
    ];
    const rawSource = `\uFEFFwindow.STAMBUL_DATA = \`=== НАЧАЛО ФАЙЛА ДАННЫХ — НЕ МЕНЯЙТЕ ЭТУ СТРОКУ ===\r\n${lines.join('\r\n')}\r\n=== КОНЕЦ ФАЙЛА ДАННЫХ — НЕ МЕНЯЙТЕ ЭТУ СТРОКУ ===\`;\r\n`;

    const result = parse(rawSource);
    expect(result.errors).toEqual([]);
    const menu = result.data.menu;
    expect(menu.categories.map((category) => category.id)).toEqual([
      'shawarma',
      'dishes',
      'addons',
    ]);

    const classic = result.data.catalog.getItem('shawarma-classic');
    expect(classic).toMatchObject({
      name: 'Шаурма классическая',
      description: 'Вкус: классический, соус: чесночный',
      image: {
        src: 'assets/img/hit-classic.webp',
        width: 1000,
        height: 571,
      },
      variants: [
        { id: 'large', label: 'Большая', price: 300 },
        { id: 'small', label: 'Маленькая', price: 250 },
      ],
    });
    expect(menu.hits).toEqual(['shawarma-classic']);

    const gyro = result.data.catalog.getItem('gyro');
    expect(gyro.variants).toEqual([{ id: 'standard', label: '', price: 350 }]);
    expect(gyro.description).toBeUndefined();

    expect(result.data.catalog.getAddon('addon-cucumbers')).toEqual({
      id: 'addon-cucumbers',
      name: 'Огурцы',
      price: 30,
    });
  });

  test('разбирает меню без отступов, если блоки разделены пустыми строками', () => {
    const parse = createParser();
    const result = parse(
      withContacts(
        [
          '=== МЕНЮ ===',
          '# Шаурма',
          'Шаурма классическая',
          'Большая: 300',
          'Маленькая: 250',
          'Описание: Классическая.',
          'Фото: hit-classic.webp',
          'Хит: да',
          '',
          '  Шаурма вегетарианская: 250',
          '',
          'Новый суп',
          'Средняя порция: 200',
          'Большая порция: 300',
          '',
          'Новый салат: 150',
          '',
          '# Добавки',
          'Огурцы: 30',
        ].join('\n'),
      ),
    );

    expect(result.errors).toEqual([]);
    const classic = result.data.catalog.getItem('shawarma-classic');
    expect(classic.variants).toEqual([
      { id: 'large', label: 'Большая', price: 300 },
      { id: 'small', label: 'Маленькая', price: 250 },
    ]);
    expect(classic.description).toBe('Классическая.');
    expect(classic.image.src).toBe('assets/img/hit-classic.webp');
    expect(result.data.menu.hits).toEqual(['shawarma-classic']);

    const vegetarian = result.data.catalog.getItem('shawarma-vegetarian');
    expect(vegetarian.variants).toEqual([{ id: 'standard', label: '', price: 250 }]);

    const soup = result.data.catalog.getItem('novyy-sup');
    expect(soup.variants.map((variant) => [variant.label, variant.price])).toEqual([
      ['Средняя порция', 200],
      ['Большая порция', 300],
    ]);
    expect(result.data.catalog.getItem('novyy-salat')).toMatchObject({
      name: 'Новый салат',
      variants: [{ id: 'standard', label: '', price: 150 }],
    });
  });

  test('новая позиция с одной ценой после блока вариантов не становится вариантом без пустой строки', () => {
    const parse = createParser();
    const result = parse(
      withContacts(
        [
          '=== МЕНЮ ===',
          '# Блюда',
          'Новый суп',
          '  Средняя порция: 200',
          '  Большая порция: 300',
          'Новый салат: 150',
          '# Добавки',
          'Огурцы: 30',
        ].join('\n'),
      ),
    );

    expect(result.errors).toEqual([]);
    expect(
      result.data.catalog.getItem('novyy-sup').variants.map((variant) => [
        variant.label,
        variant.price,
      ]),
    ).toEqual([
      ['Средняя порция', 200],
      ['Большая порция', 300],
    ]);
    expect(result.data.catalog.getItem('novyy-salat')).toMatchObject({
      name: 'Новый салат',
      variants: [{ id: 'standard', label: '', price: 150 }],
    });
  });

  test('новая позиция с одной ценой после блока вариантов при едином отступе категории и позиций', () => {
    const parse = createParser();
    const result = parse(
      withContacts(
        [
          '=== МЕНЮ ===',
          '  # Блюда',
          '  Новый суп',
          '    Средняя порция: 200',
          '    Большая порция: 300',
          '  Новый салат: 150',
          '  # Добавки',
          '  Огурцы: 30',
        ].join('\n'),
      ),
    );

    expect(result.errors).toEqual([]);
    expect(
      result.data.catalog.getItem('novyy-sup').variants.map((variant) => [
        variant.label,
        variant.price,
      ]),
    ).toEqual([
      ['Средняя порция', 200],
      ['Большая порция', 300],
    ]);
    expect(result.data.catalog.getItem('novyy-salat')).toMatchObject({
      name: 'Новый салат',
      variants: [{ id: 'standard', label: '', price: 150 }],
    });
  });

  test('принимает пробелы и знак ₽ в цене, форматирует рубли и отклоняет неверные цены с номером строки', () => {
    const parse = createParser();
    const valid = parse(
      withContacts(
        [
          '=== МЕНЮ ===',
          '# Блюда',
          'Первое: 0',
          'Второе: 1 050 ₽',
          'Третье: 50₽',
          'Четвёртое: 300\u00A0\u202F₽',
          'Пятое:  200 ₽ ',
          '# Добавки',
          'Огурцы: 30',
        ].join('\n'),
      ),
    );
    expect(valid.errors).toEqual([]);
    expect(valid.data.menu.items.slice(0, 5).map((item) => item.variants[0].price)).toEqual([
      0,
      1050,
      50,
      300,
      200,
    ]);
    expect(valid.data.catalog.formatPrice(50)).toBe(`50\u00A0₽`);
    expect(valid.data.catalog.formatPrice(1050)).toBe(`1\u00A0050\u00A0₽`);

    const invalid = parse(
      withContacts(
        [
          '=== МЕНЮ ===',
          '# Блюда',
          'Минус: -100',
          'Дробь: 300.5',
          'Буквы: сто',
          'Пусто:',
          '# Добавки',
          'Огурцы: 30',
        ].join('\n'),
      ),
    );
    expect(invalid.data).toBeNull();
    expect(invalid.errors.map((error) => error.line)).toEqual([3, 4, 5, 6]);
    for (const error of invalid.errors) {
      expect(error.message).toMatch(/Неверная цена/);
      expect(error.hint).toMatch(/целым неотрицательным/i);
    }
  });

  test('номера строк ошибок совпадают с реальным файлом, включая обёртку, BOM и CRLF', () => {
    const parse = createParser();
    const lines = [
      '=== МЕНЮ ===',
      '# Блюда',
      'Суп: not-a-price',
      '# Добавки',
      'Огурцы: 30',
      '=== КОНТАКТЫ ===',
      'Название: Стамбул',
      'Телефон: +7 964 464-00-86',
      'Адрес: Республика Адыгея, Адыгейск, проспект Ленина',
      'Часы: пн–пт 10:00–22:00, сб–вс выходной',
    ];
    const rawSource = `\uFEFFwindow.STAMBUL_DATA = \`=== НАЧАЛО ФАЙЛА ДАННЫХ — НЕ МЕНЯЙТЕ ЭТУ СТРОКУ ===\r\n${lines.join('\r\n')}\r\n=== КОНЕЦ ФАЙЛА ДАННЫХ — НЕ МЕНЯЙТЕ ЭТУ СТРОКУ ===\`;\r\n`;
    const result = parse(rawSource);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatchObject({ line: 4 });
    expect(result.errors[0].message).toMatch(/Неверная цена «not-a-price»/);

    const dataSource = fs.readFileSync(path.join(ROOT, 'js', 'data.js'), 'utf8');
    const brokenSource = dataSource.replace('Большая: 300', 'Большая: триста');
    const expectedLine = lineNumberContaining(dataSource, 'Большая: 300');
    const broken = parse(brokenSource);
    expect(broken.errors).toHaveLength(1);
    expect(broken.errors[0].line).toBe(expectedLine);
    expect(broken.errors[0].message).toMatch(/Неверная цена «триста»/);

    expect(() => parse(null)).not.toThrow();
    const notString = parse(null);
    expect(notString.data).toBeNull();
    expect(notString.errors.length).toBeGreaterThan(0);
    expect(notString.errors[0].line).toBe(1);
  });
});

test.describe('Ошибки разбора и результат', () => {
  test('Хит: да требует известное фото и подсказывает обратиться к разработчику', () => {
    const parse = createParser();

    const withoutPhoto = parse(
      minimalMenu(['# Блюда', 'Гиро: 350', '  Хит: да']),
    );
    expect(withoutPhoto.data).toBeNull();
    expect(withoutPhoto.errors).toHaveLength(1);
    expect(withoutPhoto.errors[0]).toMatchObject({ line: 4 });
    expect(withoutPhoto.errors[0].message).toMatch(/хит/i);
    expect(withoutPhoto.errors[0].message).toMatch(/фото/i);
    expect(withoutPhoto.errors[0].hint).toMatch(/разработчик/i);

    const unknownPhoto = parse(
      minimalMenu(['# Блюда', 'Гиро: 350', '  Фото: nope.jpg', '  Хит: да']),
    );
    expect(unknownPhoto.data).toBeNull();
    expect(unknownPhoto.errors).toHaveLength(1);
    expect(unknownPhoto.errors[0]).toMatchObject({ line: 4 });
    expect(unknownPhoto.errors[0].message).toMatch(/Неизвестное фото «nope.jpg»/);
    expect(unknownPhoto.errors[0].hint).toMatch(/реестр/i);
    expect(unknownPhoto.errors[0].hint).toMatch(/разработчик/i);

    const badFlag = parse(minimalMenu(['# Блюда', 'Гиро: 350', '  Хит: иногда']));
    expect(badFlag.data).toBeNull();
    expect(badFlag.errors).toHaveLength(1);
    expect(badFlag.errors[0]).toMatchObject({ line: 4 });
    expect(badFlag.errors[0].message).toMatch(/Неверное значение поля «Хит»/);
    expect(badFlag.errors[0].hint).toMatch(/Хит: да/);
    expect(badFlag.errors[0].hint).toMatch(/Хит: нет/);
  });

  test('валидирует обязательный раздел Добавки, дубли, коллизии id, позицию вне раздела и позицию без цены', () => {
    const parse = createParser();

    const noAddons = parse(
      withContacts('=== МЕНЮ ===\n# Шаурма\nШаурма классическая: 250'),
    );
    expect(noAddons.data).toBeNull();
    expect(noAddons.errors).toHaveLength(1);
    expect(noAddons.errors[0].line).toBe(1);
    expect(noAddons.errors[0].message).toMatch(/Добавки/);
    expect(noAddons.errors[0].hint).toMatch(/нельзя переименовывать/i);

    const renamedAddons = parse(
      withContacts('=== МЕНЮ ===\n# Дополнения\nОгурцы: 30'),
    );
    expect(renamedAddons.data).toBeNull();
    expect(renamedAddons.errors.some((error) => /Добавки/.test(error.message))).toBe(true);

    const outside = parse(
      withContacts('=== МЕНЮ ===\nГиро: 350\n# Добавки\nОгурцы: 30'),
    );
    expect(outside.data).toBeNull();
    expect(outside.errors).toHaveLength(1);
    expect(outside.errors[0]).toMatchObject({ line: 2 });
    expect(outside.errors[0].message).toMatch(/вне раздела/);

    const duplicateName = parse(
      minimalMenu(['# Блюда', 'Гиро: 350', 'Гиро: 400']),
    );
    expect(duplicateName.data).toBeNull();
    expect(duplicateName.errors).toHaveLength(1);
    expect(duplicateName.errors[0]).toMatchObject({ line: 4 });
    expect(duplicateName.errors[0].message).toMatch(/уже указана/);

    const collision = parse(
      minimalMenu(['# Блюда', 'Салат «Цезарь»: 250', 'Салат Цезарь: 260']),
    );
    expect(collision.data).toBeNull();
    expect(collision.errors).toHaveLength(1);
    expect(collision.errors[0]).toMatchObject({ line: 4 });
    expect(collision.errors[0].message).toMatch(/Идентификатор позиции «salat-tsezar» уже занят/);

    const duplicateVariant = parse(
      minimalMenu([
        '# Шаурма',
        'Шаурма классическая',
        '  Большая: 300',
        '  Большая: 350',
      ]),
    );
    expect(duplicateVariant.data).toBeNull();
    expect(duplicateVariant.errors).toHaveLength(1);
    expect(duplicateVariant.errors[0]).toMatchObject({ line: 5 });
    expect(duplicateVariant.errors[0].message).toMatch(/Вариант «Большая» уже указан/);

    const noPrice = parse(minimalMenu(['# Блюда', 'Гиро']));
    expect(noPrice.data).toBeNull();
    expect(noPrice.errors).toHaveLength(1);
    expect(noPrice.errors[0]).toMatchObject({ line: 3 });
    expect(noPrice.errors[0].message).toMatch(/не указана цена/);
  });

  test('разбирает раздел контактов, допускает пустые каналы и нормализует Telegram и WhatsApp', () => {
    const parse = createParser();
    const result = parse(
      [
        '=== КОНТАКТЫ ===',
        'Название: Стамбул',
        'Телефон: +7 964 464-00-86',
        'WhatsApp: +7 (989) 143-37-75',
        'Telegram: @chronos1231',
        'MAX:',
        'Адрес: Республика Адыгея, Адыгейск, проспект Ленина',
        'Часы: пн–пт 10:00–22:00, сб–вс выходной',
        '',
        '=== МЕНЮ ===',
        '# Добавки',
        'Огурцы: 30',
      ].join('\n'),
    );

    expect(result.errors).toEqual([]);
    expect(result.data.config).toEqual({
      name: 'Стамбул',
      phone: '+7 964 464-00-86',
      whatsapp: '+79891433775',
      telegramUsername: 'chronos1231',
      maxProfileUrl: '',
      address: 'Республика Адыгея, Адыгейск, проспект Ленина',
      hours: 'пн–пт 10:00–22:00, сб–вс выходной',
    });

    const emptyChannels = parse(
      [
        '=== КОНТАКТЫ ===',
        'название: Стамбул',
        'телефон: +7 964 464-00-86',
        'WhatsApp:',
        'TELEGRAM:',
        'max:',
        'Адрес: Республика Адыгея, Адыгейск, проспект Ленина',
        'часы: пн–пт 10:00–22:00, сб–вс выходной',
        '',
        '=== МЕНЮ ===',
        '# Добавки',
        'Огурцы: 30',
      ].join('\n'),
    );
    expect(emptyChannels.errors).toEqual([]);
    expect(emptyChannels.data.config).toMatchObject({
      whatsapp: '',
      telegramUsername: '',
      maxProfileUrl: '',
    });
  });

  test('требует раздел контактов и обязательные поля с номером строки', () => {
    const { parse } = loadParser();

    const noContacts = parse('=== МЕНЮ ===\n# Добавки\nОгурцы: 30');
    expect(noContacts.data).toBeNull();
    expect(noContacts.usable).toBe(false);
    const missingSection = noContacts.errors.find((error) => /КОНТАКТЫ/.test(error.message));
    expect(missingSection).toMatchObject({ line: 1 });
    expect(missingSection.hint).toMatch(/Название/);
    expect(missingSection.hint).toMatch(/Телефон/);

    const missingFields = parse(
      [
        '=== КОНТАКТЫ ===',
        'Название: Стамбул',
        'Телефон: +7 964 464-00-86',
        'Адрес:',
        '',
        '=== МЕНЮ ===',
        '# Добавки',
        'Огурцы: 30',
      ].join('\n'),
    );
    expect(missingFields.data).toBeNull();
    const addressError = missingFields.errors.find((error) => /Адрес/.test(error.message));
    const hoursError = missingFields.errors.find((error) => /Часы/.test(error.message));
    expect(addressError).toMatchObject({ line: 4 });
    expect(addressError.hint).toMatch(/Адрес/);
    expect(hoursError).toMatchObject({ line: 1 });
    expect(hoursError.hint).toMatch(/Часы/);
  });

  test('валидирует неизвестные поля, строки без двоеточия, дубли и WhatsApp без цифр', () => {
    const parse = createParser();
    const invalid = parse(
      [
        '=== КОНТАКТЫ ===',
        'Название: Стамбул',
        'Телефон: +7 964 464-00-86',
        'WhatsApp: нет номера',
        'Telegram:',
        'MAX:',
        'Адрес: Республика Адыгея, Адыгейск, проспект Ленина',
        'Часы: пн–пт 10:00–22:00, сб–вс выходной',
        'Сайт: https://example.ru',
        'Просто строка',
        'Телефон: +7 000 000-00-00',
        '',
        '=== МЕНЮ ===',
        '# Добавки',
        'Огурцы: 30',
      ].join('\n'),
    );

    expect(invalid.data).toBeNull();
    expect(invalid.errors.map((error) => error.line).sort((a, b) => a - b)).toEqual([4, 9, 10, 11]);
    expect(
      invalid.errors.find((error) => error.line === 4).message,
    ).toMatch(/WhatsApp/);
    expect(invalid.errors.find((error) => error.line === 9).message).toMatch(/Неизвестное поле «Сайт»/);
    expect(invalid.errors.find((error) => error.line === 10).message).toMatch(/Не удалось разобрать/);
    expect(invalid.errors.find((error) => error.line === 11).message).toMatch(/уже указано/i);
  });
});

test.describe('Полнота ошибок разбора', () => {
  test('покрывает отсутствие обязательных разделов, переименование Добавок и неизвестные строки и ключи', () => {
    const parse = createParser();

    const empty = parse('');
    expect(empty.data).toBeNull();
    expect(empty.errors.map((error) => error.line)).toEqual([1, 1]);
    expect(empty.errors.some((error) => /МЕНЮ/.test(error.message))).toBe(true);
    expect(empty.errors.some((error) => /КОНТАКТЫ/.test(error.message))).toBe(true);
    for (const error of empty.errors) {
      expect(error.message).toEqual(expect.any(String));
      expect(error.message.trim().length).toBeGreaterThan(0);
      expect(error.hint).toEqual(expect.any(String));
      expect(error.hint.trim().length).toBeGreaterThan(0);
    }

    const renamedAddons = parse(
      withContacts('=== МЕНЮ ===\n# Дополнения\nОгурцы: 30'),
    );
    expect(renamedAddons.data).toBeNull();
    const addonsError = renamedAddons.errors.find((error) => /Добавки/.test(error.message));
    expect(addonsError).toMatchObject({ line: 1 });
    expect(addonsError.hint).toMatch(/нельзя переименовывать/i);

    const unknownSection = parse(
      withContacts('=== МЕНЮ ===\n# Добавки\nОгурцы: 30\n=== ФОТО ===\nФото: nope.jpg'),
    );
    expect(unknownSection.errors.find((error) => error.line === 4)).toMatchObject({
      message: expect.stringMatching(/Неизвестный раздел «ФОТО»/),
    });
    expect(unknownSection.errors.find((error) => error.line === 5)).toMatchObject({
      message: expect.stringMatching(/вне раздела/),
    });

    const lineOutsideSection = parse(
      withContacts('Просто строка\n=== МЕНЮ ===\n# Добавки\nОгурцы: 30'),
    );
    expect(lineOutsideSection.errors.find((error) => error.line === 1)).toMatchObject({
      message: expect.stringMatching(/вне раздела/),
    });

    const parseMenu = createParser();
    const unknownField = parseMenu(minimalMenu(['# Блюда', 'Гиро: 350', '  Цена: 400']));
    expect(unknownField.data).toBeNull();
    expect(unknownField.errors).toHaveLength(1);
    expect(unknownField.errors[0]).toMatchObject({ line: 4 });
    expect(unknownField.errors[0].message).toMatch(/Неизвестное поле «Цена»/);
    expect(unknownField.errors[0].hint).toMatch(/Описание/);
    expect(unknownField.errors[0].hint).toMatch(/Фото/);
    expect(unknownField.errors[0].hint).toMatch(/Хит/);
  });

  test('покрывает дубли без учёта регистра, коллизии категорий и вариантов и допустимые Хит: нет', () => {
    const parse = createParser();

    const duplicateCase = parse(minimalMenu(['# Блюда', 'Гиро: 350', 'гиро: 400']));
    expect(duplicateCase.data).toBeNull();
    expect(duplicateCase.errors).toHaveLength(1);
    expect(duplicateCase.errors[0]).toMatchObject({ line: 4 });
    expect(duplicateCase.errors[0].message).toMatch(/уже указана/);

    const categoryCollision = parse(
      withContacts(
        [
          '=== МЕНЮ ===',
          '# Салаты А',
          'Салат: 100',
          '# Салаты A',
          '# Добавки',
          'Огурцы: 30',
        ].join('\n'),
      ),
    );
    expect(categoryCollision.data).toBeNull();
    expect(categoryCollision.errors).toHaveLength(1);
    expect(categoryCollision.errors[0]).toMatchObject({ line: 4 });
    expect(categoryCollision.errors[0].message).toMatch(
      /Идентификатор категории «salaty-a» уже занят/,
    );

    const variantCollision = parse(
      minimalMenu([
        '# Шаурма',
        'Шаурма классическая',
        '  Большая: 300',
        '  Large: 350',
      ]),
    );
    expect(variantCollision.data).toBeNull();
    expect(variantCollision.errors).toHaveLength(1);
    expect(variantCollision.errors[0]).toMatchObject({ line: 5 });
    expect(variantCollision.errors[0].message).toMatch(/Вариант «Large» уже указан/);

    const notHit = parse(minimalMenu(['# Блюда', 'Гиро: 350', '  Хит: нет']));
    expect(notHit.errors).toEqual([]);
    expect(notHit.data.menu.hits).toEqual([]);

    const hitPhotoAfterFlag = parse(
      minimalMenu(['# Блюда', 'Гиро: 350', '  Хит: да', '  Фото: hit-gyro.jpg']),
    );
    expect(hitPhotoAfterFlag.errors).toEqual([]);
    expect(hitPhotoAfterFlag.data.menu.hits).toEqual(['gyro']);
  });

  test('разбор никогда не выбрасывает исключение и всегда возвращает структурированные ошибки', () => {
    const parse = createParser();

    for (const input of [undefined, null, 42, {}, [], '', '"window.STAMBUL_DATA"']) {
      let result;
      expect(() => {
        result = parse(input);
      }, `вход: ${String(input)}`).not.toThrow();
      expect(result.data).toBeNull();
      expect(result.usable).toBe(false);
      expect(Array.isArray(result.errors)).toBe(true);
      expect(result.errors.length).toBeGreaterThan(0);
      for (const error of result.errors) {
        expect(Number.isInteger(error.line)).toBe(true);
        expect(error.line).toBeGreaterThanOrEqual(1);
        expect(typeof error.message).toBe('string');
        expect(error.message.trim().length).toBeGreaterThan(0);
        expect(typeof error.hint).toBe('string');
        expect(error.hint.trim().length).toBeGreaterThan(0);
      }
    }

    const { browser, parse: parseWithBrowser } = loadParser();
    browser.STAMBUL_CATALOG_MODULE = {
      create() {
        throw new Error('сбой построения каталога');
      },
    };
    let failed;
    expect(() => {
      failed = parseWithBrowser(minimalMenu(['# Блюда', 'Гиро: 350']));
    }).not.toThrow();
    expect(failed.data).toBeNull();
    expect(failed.usable).toBe(false);
    expect(failed.errors.length).toBeGreaterThan(0);
    expect(failed.errors[0].line).toBeGreaterThanOrEqual(1);
    expect(failed.errors[0].message).toMatch(/Не удалось разобрать/);
    expect(failed.errors[0].hint).toMatch(/разработчик/i);
  });

  test('без загруженного Файла данных сохраняет структурированную ошибку и пустой Каталог', () => {
    const { browser } = loadParser();
    const result = browser.STAMBUL_DATA_RESULT;

    expect(result).toBeTruthy();
    expect(result.data).toBeNull();
    expect(result.usable).toBe(false);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatchObject({ line: 1 });
    expect(result.errors[0].message).toMatch(/Не удалось прочитать Файл данных/);
    expect(result.errors[0].hint).toMatch(/UTF-8/);
    expect(browser.STAMBUL_CONFIG).toBeNull();
    expect(browser.STAMBUL_CATALOG).toBeTruthy();
    expect(browser.STAMBUL_CATALOG.categories()).toEqual([]);
    expect(browser.STAMBUL_CATALOG.hits()).toEqual([]);
  });

  test('сообщает точные номера строк нескольких ошибок с BOM, CRLF и служебной обёрткой', () => {
    const parse = createParser();
    const lines = [
      '=== КОНТАКТЫ ===',
      'Название: Стамбул',
      'Телефон:',
      'WhatsApp:',
      'Telegram:',
      'MAX:',
      'Адрес: Республика Адыгея, Адыгейск, проспект Ленина',
      'Часы: пн–пт 10:00–22:00, сб–вс выходной',
      '',
      '=== МЕНЮ ===',
      '# Блюда',
      'Гиро: 350',
      '  Цена: 400',
      '# Добавки',
      'Огурцы: 30',
    ];
    const rawSource = `\uFEFFwindow.STAMBUL_DATA = \`=== НАЧАЛО ФАЙЛА ДАННЫХ — НЕ МЕНЯЙТЕ ЭТУ СТРОКУ ===\r\n${lines.join('\r\n')}\r\n=== КОНЕЦ ФАЙЛА ДАННЫХ — НЕ МЕНЯЙТЕ ЭТУ СТРОКУ ===\`;\r\n`;
    const rawLines = rawSource.split('\r\n');
    const phoneLine = rawLines.findIndex((line) => line.startsWith('Телефон:')) + 1;
    const unknownFieldLine = rawLines.findIndex((line) => line.includes('Цена: 400')) + 1;

    const result = parse(rawSource);
    expect(result.data).toBeNull();
    expect(result.errors.map((error) => error.line).sort((a, b) => a - b)).toEqual([
      phoneLine,
      unknownFieldLine,
    ]);
    expect(result.errors.find((error) => error.line === phoneLine).message).toMatch(
      /Не заполнено обязательное поле «Телефон»/,
    );
    expect(
      result.errors.find((error) => error.line === unknownFieldLine).message,
    ).toMatch(/Неизвестное поле «Цена»/);
  });
});

test.describe('Данные меню по умолчанию', () => {
  test('совпадают с прежними названиями, ценами, вариантами, описаниями и фото', () => {
    const { menu, catalog: browserCatalog } = loadStoreData();
    const byId = new Map(menu.items.map((item) => [item.id, item]));

    expect(menu.items.map((item) => item.id)).toEqual([
      'shawarma-classic',
      'shawarma-cheese-lavash',
      'shawarma-three-cheeses',
      'shawarma-vegetarian',
      'shawarma-pita',
      'shawarma-turkish',
      'gyro',
      'fajitos',
      'danar',
      'skepasti',
      'sandwich-chicken',
      'sandwich-nuggets',
      'hotdog-lavash',
      'hotdog-bun',
      'hotdog-french',
      'nuggets',
      'fries',
      'cheese-balls',
      'onion-rings',
      'tea',
      'coffee',
      'sauces',
      'addon-cucumbers',
      'addon-mushrooms',
      'addon-cheese',
      'addon-jalapeno',
    ]);

    expect(byId.get('shawarma-classic')).toMatchObject({
      category: 'shawarma',
      name: 'Шаурма классическая',
      description: 'Классическая шаурма. Два размера на выбор: Большая и Маленькая.',
      image: {
        src: 'assets/img/hit-classic.webp',
        width: 1000,
        height: 571,
        alt: 'Шаурма классическая, разрезанная пополам, на деревянной доске',
      },
      variants: [
        { id: 'large', label: 'Большая', price: 300 },
        { id: 'small', label: 'Маленькая', price: 250 },
      ],
    });
    expect(byId.get('shawarma-cheese-lavash')).toMatchObject({
      description: 'Шаурма в сырном лаваше. Два размера на выбор: Большая и Маленькая.',
      image: {
        src: 'assets/img/hit-cheese.jpg',
        width: 490,
        height: 736,
        alt: 'Шаурма в сырном лаваше, разрезанная пополам, на деревянной доске',
      },
    });
    expect(byId.get('gyro')).toMatchObject({
      category: 'dishes',
      description: 'Гиро — самостоятельное блюдо. Одна порция.',
      image: {
        src: 'assets/img/hit-gyro.jpg',
        width: 800,
        height: 800,
        alt: 'Гиро на тарелке крупным планом',
      },
      variants: [{ id: 'standard', label: '', price: 350 }],
    });
    expect(byId.get('danar')).toMatchObject({
      category: 'dishes',
      description: 'Данар — самостоятельное блюдо. Одна порция.',
      image: {
        src: 'assets/img/hit-danar.jpg',
        width: 736,
        height: 552,
        alt: 'Данар, разрезанный пополам, на деревянной доске',
      },
    });
    expect(byId.get('nuggets').variants).toEqual([
      { id: 'pcs-6', label: '6 шт.', price: 200 },
      { id: 'pcs-9', label: '9 шт.', price: 250 },
    ]);
    expect(byId.get('skepasti')).toMatchObject({
      name: '«Скепасти»',
      variants: [{ id: 'standard', label: '', price: 420 }],
    });
    expect(byId.get('sandwich-nuggets')).toMatchObject({
      name: 'Сендвич с наггетсами',
      variants: [{ id: 'standard', label: '', price: 300 }],
    });
    expect(byId.get('hotdog-french')).toMatchObject({
      name: 'Хот-дог по-французски',
      variants: [{ id: 'standard', label: '', price: 200 }],
    });

    const descriptions = menu.items.filter((item) => item.description);
    expect(descriptions.map((item) => item.id)).toEqual([
      'shawarma-classic',
      'shawarma-cheese-lavash',
      'gyro',
      'danar',
    ]);

    expect(browserCatalog.supportsAddons(browserCatalog.getItem('shawarma-classic'))).toBe(true);
    expect(browserCatalog.supportsAddons(browserCatalog.getItem('gyro'))).toBe(true);
    expect(browserCatalog.supportsAddons(browserCatalog.getItem('fries'))).toBe(true);
    expect(browserCatalog.supportsAddons(browserCatalog.getItem('tea'))).toBe(false);
    expect(browserCatalog.supportsAddons(browserCatalog.getItem('addon-cheese'))).toBe(false);
    expect(browserCatalog.formatPrice(1250)).toBe(`1\u00A0250\u00A0₽`);
  });

  test('главная и политика подключают Файл данных, а прежние js/menu.js и js/config.js упразднены', () => {
    const home = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const privacy = fs.readFileSync(path.join(ROOT, 'privacy.html'), 'utf8');
    for (const [label, html] of [
      ['главная', home],
      ['политика', privacy],
    ]) {
      expect(html, `${label}: подключение Файла данных`).toMatch(/<script src="js\/data\.js"><\/script>/);
      expect(html, `${label}: разбор Файла данных`).toMatch(
        /<script src="js\/data-parser\.js"><\/script>/,
      );
      expect(html, `${label}: прежний конфигурационный скрипт`).not.toContain('js/config.js');
      expect(html, `${label}: прежний каталог меню`).not.toContain('js/menu.js');
    }
    expect(home).toMatch(/<script src="js\/catalog\.js"><\/script>/);
    expect(fs.existsSync(path.join(ROOT, 'js', 'menu.js'))).toBe(false);
    expect(fs.existsSync(path.join(ROOT, 'js', 'config.js'))).toBe(false);
  });

  test('в исходном файле данных есть раздел контактов и меню читается как прайс-лист', () => {
    const source = fs.readFileSync(path.join(ROOT, 'js', 'data.js'), 'utf8');
    expect(source).toContain('window.STAMBUL_DATA');
    expect(source).toMatch(/^window\.STAMBUL_DATA\s*=\s*`/);
    expect(source).toMatch(/^=== КОНТАКТЫ ===$/m);
    expect(source).toMatch(/^Название: Стамбул$/m);
    expect(source).toMatch(/^Телефон: \+7 964 464-00-86$/m);
    expect(source).toMatch(/^WhatsApp: \+79891433775$/m);
    expect(source).toMatch(/^Telegram: chronos1231$/m);
    expect(source).toMatch(/^MAX: https:\/\/max\.ru\/u\/[A-Za-z0-9_-]+$/m);
    expect(source).toMatch(/^Адрес: Республика Адыгея, Адыгейск, проспект Ленина$/m);
    expect(source).toMatch(/^Часы: пн–пт 10:00–22:00, сб–вс выходной$/m);
    expect(source).toContain('=== МЕНЮ ===');
    expect(source).toContain('# Шаурма');
    expect(source).toContain('Шаурма классическая');
    expect(source).toContain('  Большая: 300');
    expect(source).toContain('  Фото: hit-classic.webp');
    expect(source).not.toContain('"shawarma-classic"');
    expect(source).not.toContain("'shawarma-classic'");
  });
});
