'use strict';

/*
 * Модуль Каталога меню поверх разобранных данных меню.
 *
 * STAMBUL_CATALOG_MODULE.create(menu) возвращает глубокий модуль каталога:
 * индексы, поиск позиции и варианта, Добавки, правило допустимости Добавок
 * и форматирование цены. app.js и cart.js работают только с готовым
 * STAMBUL_CATALOG, который собирает модуль разбора файла данных.
 */
(function () {
  const ADDON_CATEGORY_ID = 'addons';
  const ADDON_ELIGIBLE_CATEGORIES = new Set(['shawarma', 'dishes', 'snacks']);

  function createCatalog(rawData) {
    const data = rawData || {};
    const categoryList = Array.isArray(data.categories) ? data.categories : [];
    const itemList = Array.isArray(data.items) ? data.items : [];
    const hitIds = Array.isArray(data.hits) ? data.hits : [];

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

    return Object.freeze({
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
  }

  window.STAMBUL_CATALOG_MODULE = Object.freeze({ create: createCatalog });
})();
