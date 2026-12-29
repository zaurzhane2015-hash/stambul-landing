'use strict';

/*
 * Единый каталог меню — источник правды для хитов, полного меню,
 * блока «Добавки» и Корзины.
 *
 * STAMBUL_MENU — сырые данные: Позиция (id, category, name, variants
 * с label и ценой в рублях), список хитов и категории. У позиции с одним
 * вариантом label пустой. Фото и описания нужны только карточкам хитов.
 * Позиции категории «Добавки» не заказываются отдельными строками:
 * они выбираются к конкретной позиции Корзины.
 *
 * STAMBUL_CATALOG — глубокий модуль каталога поверх этих данных: индексы,
 * поиск позиции и варианта, Добавки, правило допустимости Добавок
 * и форматирование цены. app.js и cart.js работают только с ним.
 */
window.STAMBUL_MENU = {
  categories: [
    { id: 'shawarma', name: 'Шаурма' },
    { id: 'dishes', name: 'Блюда' },
    { id: 'snacks', name: 'Сендвичи и снеки' },
    { id: 'drinks', name: 'Напитки и соусы' },
    { id: 'addons', name: 'Добавки' },
  ],

  hits: ['shawarma-classic', 'shawarma-cheese-lavash', 'gyro', 'danar'],

  items: [
    {
      id: 'shawarma-classic',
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
    },
    {
      id: 'shawarma-cheese-lavash',
      category: 'shawarma',
      name: 'Шаурма в сырном лаваше',
      description: 'Шаурма в сырном лаваше. Два размера на выбор: Большая и Маленькая.',
      image: {
        src: 'assets/img/hit-cheese.jpg',
        width: 490,
        height: 736,
        alt: 'Шаурма в сырном лаваше, разрезанная пополам, на деревянной доске',
      },
      variants: [
        { id: 'large', label: 'Большая', price: 300 },
        { id: 'small', label: 'Маленькая', price: 250 },
      ],
    },
    {
      id: 'shawarma-three-cheeses',
      category: 'shawarma',
      name: 'Шаурма три сыра',
      variants: [
        { id: 'large', label: 'Большая', price: 350 },
        { id: 'small', label: 'Маленькая', price: 300 },
      ],
    },
    {
      id: 'shawarma-vegetarian',
      category: 'shawarma',
      name: 'Шаурма вегетарианская',
      variants: [{ id: 'standard', label: '', price: 250 }],
    },
    {
      id: 'shawarma-pita',
      category: 'shawarma',
      name: 'Шаурма в пите',
      variants: [{ id: 'standard', label: '', price: 300 }],
    },
    {
      id: 'shawarma-turkish',
      category: 'shawarma',
      name: 'Шаурма турецкая',
      variants: [
        { id: 'large', label: 'Большая', price: 330 },
        { id: 'small', label: 'Маленькая', price: 270 },
      ],
    },
    {
      id: 'gyro',
      category: 'dishes',
      name: 'Гиро',
      description: 'Гиро — самостоятельное блюдо. Одна порция.',
      image: {
        src: 'assets/img/hit-gyro.jpg',
        width: 800,
        height: 800,
        alt: 'Гиро на тарелке крупным планом',
      },
      variants: [{ id: 'standard', label: '', price: 350 }],
    },
    {
      id: 'fajitos',
      category: 'dishes',
      name: 'Фахитос',
      variants: [{ id: 'standard', label: '', price: 300 }],
    },
    {
      id: 'danar',
      category: 'dishes',
      name: 'Данар',
      description: 'Данар — самостоятельное блюдо. Одна порция.',
      image: {
        src: 'assets/img/hit-danar.jpg',
        width: 736,
        height: 552,
        alt: 'Данар, разрезанный пополам, на деревянной доске',
      },
      variants: [{ id: 'standard', label: '', price: 300 }],
    },
    {
      id: 'skepasti',
      category: 'dishes',
      name: '«Скепасти»',
      variants: [{ id: 'standard', label: '', price: 420 }],
    },
    {
      id: 'sandwich-chicken',
      category: 'snacks',
      name: 'Сендвич с курицей',
      variants: [{ id: 'standard', label: '', price: 300 }],
    },
    {
      id: 'sandwich-nuggets',
      category: 'snacks',
      name: 'Сендвич с наггетсами',
      variants: [{ id: 'standard', label: '', price: 300 }],
    },
    {
      id: 'hotdog-lavash',
      category: 'snacks',
      name: 'Хот-дог в лаваше',
      variants: [{ id: 'standard', label: '', price: 220 }],
    },
    {
      id: 'hotdog-bun',
      category: 'snacks',
      name: 'Хот-дог в булочке',
      variants: [{ id: 'standard', label: '', price: 200 }],
    },
    {
      id: 'hotdog-french',
      category: 'snacks',
      name: 'Хот-дог по-французски',
      variants: [{ id: 'standard', label: '', price: 200 }],
    },
    {
      id: 'nuggets',
      category: 'snacks',
      name: 'Наггетсы',
      variants: [
        { id: 'pcs-6', label: '6 шт.', price: 200 },
        { id: 'pcs-9', label: '9 шт.', price: 250 },
      ],
    },
    {
      id: 'fries',
      category: 'snacks',
      name: 'Картофель фри',
      variants: [{ id: 'standard', label: '', price: 150 }],
    },
    {
      id: 'cheese-balls',
      category: 'snacks',
      name: 'Сырные шарики',
      variants: [{ id: 'standard', label: '', price: 250 }],
    },
    {
      id: 'onion-rings',
      category: 'snacks',
      name: 'Луковые кольца',
      variants: [{ id: 'standard', label: '', price: 230 }],
    },
    {
      id: 'tea',
      category: 'drinks',
      name: 'Чай',
      variants: [{ id: 'standard', label: '', price: 50 }],
    },
    {
      id: 'coffee',
      category: 'drinks',
      name: 'Кофе',
      variants: [{ id: 'standard', label: '', price: 50 }],
    },
    {
      id: 'sauces',
      category: 'drinks',
      name: 'Соусы',
      variants: [{ id: 'standard', label: '', price: 40 }],
    },
    {
      id: 'addon-cucumbers',
      category: 'addons',
      name: 'Огурцы',
      variants: [{ id: 'standard', label: '', price: 30 }],
    },
    {
      id: 'addon-mushrooms',
      category: 'addons',
      name: 'Грибы',
      variants: [{ id: 'standard', label: '', price: 30 }],
    },
    {
      id: 'addon-cheese',
      category: 'addons',
      name: 'Сыр',
      variants: [{ id: 'standard', label: '', price: 40 }],
    },
    {
      id: 'addon-jalapeno',
      category: 'addons',
      name: 'Халапеньо',
      variants: [{ id: 'standard', label: '', price: 30 }],
    },
  ],
};

(function () {
  const data = window.STAMBUL_MENU || {};
  const categoryList = Array.isArray(data.categories) ? data.categories : [];
  const itemList = Array.isArray(data.items) ? data.items : [];
  const hitIds = Array.isArray(data.hits) ? data.hits : [];

  const ADDON_CATEGORY_ID = 'addons';
  const ADDON_ELIGIBLE_CATEGORIES = new Set(['shawarma', 'dishes', 'snacks']);

  const itemsById = new Map();
  const variantsByItem = new Map();
  const addonList = [];
  const addonsById = new Map();
  const addonOrder = new Map();

  itemList.forEach((item) => {
    if (!item || typeof item.id !== 'string' || !Array.isArray(item.variants)) return;
    itemsById.set(item.id, item);
    variantsByItem.set(item.id, new Map(item.variants.map((variant) => [variant.id, variant])));
    if (item.category === ADDON_CATEGORY_ID && item.variants.length > 0) {
      const addon = Object.freeze({ id: item.id, name: item.name, price: item.variants[0].price });
      addonsById.set(addon.id, addon);
      addonOrder.set(addon.id, addonList.length);
      addonList.push(addon);
    }
  });

  function categories() {
    return categoryList.slice();
  }

  function itemsInCategory(categoryId) {
    return itemList.filter((item) => item.category === categoryId);
  }

  function hits() {
    return hitIds.map((id) => itemsById.get(id)).filter(Boolean);
  }

  function getItem(itemId) {
    return itemsById.get(itemId) || null;
  }

  function isAddon(item) {
    return Boolean(item) && typeof item.id === 'string' && addonsById.has(item.id);
  }

  function addons() {
    return addonList.slice();
  }

  function getAddon(addonId) {
    return addonsById.get(addonId) || null;
  }

  function resolve(itemId, variantId) {
    if (addonsById.has(itemId)) return null;
    const item = itemsById.get(itemId);
    if (!item) return null;
    const variant = variantsByItem.get(itemId).get(variantId);
    if (!variant) return null;
    return { item, variant };
  }

  function supportsAddons(item) {
    return Boolean(item) && ADDON_ELIGIBLE_CATEGORIES.has(item.category);
  }

  function normalizeAddonIds(raw) {
    if (!Array.isArray(raw)) return [];
    const seen = new Set();
    raw.forEach((id) => {
      if (typeof id === 'string' && addonsById.has(id)) seen.add(id);
    });
    return Array.from(seen).sort((a, b) => addonOrder.get(a) - addonOrder.get(b));
  }

  function formatPrice(amount) {
    const grouped = String(amount).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0');
    return `${grouped}\u00A0₽`;
  }

  window.STAMBUL_CATALOG = Object.freeze({
    categories,
    itemsInCategory,
    hits,
    getItem,
    isAddon,
    addons,
    getAddon,
    resolve,
    supportsAddons,
    normalizeAddonIds,
    formatPrice,
  });
})();
