'use strict';

/*
 * Состояние Корзины: строки «позиция + вариант + добавки + количество»,
 * слияние одинаковых строк, цена за штуку с Добавками, итог и количество
 * единиц, загрузка и сохранение состава через адаптер хранилища.
 *
 * Модуль не знает про DOM: cart.js передаёт адаптер хранилища
 * (localStorage в проде, память в тестах) и сам решает, что и как показать.
 * Добавки — часть конкретной строки: хранятся в addonIds и входят в цену
 * за штуку; допустимость и порядок Добавок задаёт модуль каталога.
 *
 * Интерфейс: window.STAMBUL_CART_STATE.create({ catalog, storage }).
 * Адаптер хранилища: { load() -> строка|null, save(строка), clear() }.
 */
(function () {
  function createCartState({ catalog, storage }) {
    function lineKey(itemId, variantId, addonIds) {
      return `${itemId}\u0000${variantId}\u0000${addonIds.join(',')}`;
    }

    function lineKeyOf(line) {
      return lineKey(line.itemId, line.variantId, line.addonIds);
    }

    function mergeIntoMatchingLine(targetLines, line) {
      const existing = targetLines.find((entry) => lineKeyOf(entry) === lineKeyOf(line));
      if (!existing) return false;
      existing.quantity += line.quantity;
      return true;
    }

    function findLineIndex(itemId, variantId, addonIds) {
      const key = lineKey(itemId, variantId, addonIds);
      return lines.findIndex((line) => lineKeyOf(line) === key);
    }

    function removeStoredValue() {
      if (!storage) return;
      try {
        storage.clear();
      } catch {
        // Хранилище недоступно — Корзина продолжает работать в памяти.
      }
    }

    function loadLines() {
      if (!storage) return [];

      let raw;
      try {
        raw = storage.load();
      } catch {
        return [];
      }
      if (!raw) return [];

      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch {
        removeStoredValue();
        return [];
      }
      if (!Array.isArray(parsed)) {
        removeStoredValue();
        return [];
      }

      const merged = [];

      parsed.forEach((entry) => {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return;
        const { itemId, variantId, quantity, addonIds: rawAddonIds } = entry;
        if (typeof itemId !== 'string' || typeof variantId !== 'string') return;
        if (!Number.isSafeInteger(quantity) || quantity < 1) return;

        const resolved = catalog.resolve(itemId, variantId);
        if (!resolved) return;
        if (rawAddonIds !== undefined && !Array.isArray(rawAddonIds)) return;

        const addonIds = catalog.supportsAddons(resolved.item)
          ? catalog.normalizeAddonIds(rawAddonIds)
          : [];
        const line = { itemId, variantId, addonIds, quantity };
        if (!mergeIntoMatchingLine(merged, line)) merged.push(line);
      });

      return merged;
    }

    function saveLines() {
      if (!storage) return;
      try {
        if (lines.length === 0) {
          storage.clear();
        } else {
          storage.save(
            JSON.stringify(
              lines.map((line) => ({
                itemId: line.itemId,
                variantId: line.variantId,
                addonIds: line.addonIds,
                quantity: line.quantity,
              })),
            ),
          );
        }
      } catch {
        // Хранилище недоступно или переполнено — состав остаётся в памяти.
      }
    }

    let lines = loadLines();

    function getUnitPrice(line) {
      const resolved = catalog.resolve(line.itemId, line.variantId);
      if (!resolved) return null;
      const addonsPrice = line.addonIds.reduce((sum, addonId) => {
        const addon = catalog.getAddon(addonId);
        return sum + (addon ? addon.price : 0);
      }, 0);
      return resolved.variant.price + addonsPrice;
    }

    function getLines() {
      return lines.map((line) => ({
        itemId: line.itemId,
        variantId: line.variantId,
        addonIds: [...line.addonIds],
        quantity: line.quantity,
        unitPrice: getUnitPrice(line),
      }));
    }

    function getUnitCount() {
      return lines.reduce((sum, line) => sum + line.quantity, 0);
    }

    function getTotal() {
      return lines.reduce((sum, line) => {
        const unitPrice = getUnitPrice(line);
        if (unitPrice === null) return sum;
        return sum + unitPrice * line.quantity;
      }, 0);
    }

    function addItem(itemId, variantId) {
      if (!catalog.resolve(itemId, variantId)) return false;

      const addonIds = [];
      const index = findLineIndex(itemId, variantId, addonIds);
      if (index >= 0) {
        lines[index].quantity += 1;
      } else {
        lines.push({ itemId, variantId, addonIds, quantity: 1 });
      }

      saveLines();
      return true;
    }

    function changeQuantity(itemId, variantId, addonIds, delta) {
      if (delta !== 1 && delta !== -1) return null;
      const index = findLineIndex(itemId, variantId, addonIds);
      if (index === -1) return null;

      const nextQuantity = lines[index].quantity + delta;
      if (nextQuantity < 1) return null;

      lines[index].quantity = nextQuantity;
      saveLines();
      return nextQuantity;
    }

    function removeLine(itemId, variantId, addonIds) {
      const index = findLineIndex(itemId, variantId, addonIds);
      if (index === -1) return -1;

      lines.splice(index, 1);
      saveLines();
      return index;
    }

    function setAddon(itemId, variantId, addonIds, addonId, selected) {
      const index = findLineIndex(itemId, variantId, addonIds);
      if (index === -1) return null;

      const resolved = catalog.resolve(itemId, variantId);
      if (!resolved || !catalog.supportsAddons(resolved.item)) return null;
      if (!addonId || !catalog.getAddon(addonId)) return null;

      const nextAddonIds = catalog.normalizeAddonIds(
        selected ? [...addonIds, addonId] : addonIds.filter((id) => id !== addonId),
      );
      if (nextAddonIds.join(',') === addonIds.join(',')) return null;

      const currentLine = lines[index];
      const remaining = lines.filter((_, lineIndex) => lineIndex !== index);
      const nextLine = { ...currentLine, addonIds: nextAddonIds };

      if (mergeIntoMatchingLine(remaining, nextLine)) {
        lines = remaining;
      } else {
        currentLine.addonIds = nextAddonIds;
      }

      saveLines();
      return nextAddonIds;
    }

    function clear() {
      if (lines.length === 0) return false;
      lines = [];
      saveLines();
      return true;
    }

    return Object.freeze({
      lineKey,
      getLines,
      getUnitCount,
      getTotal,
      addItem,
      changeQuantity,
      removeLine,
      setAddon,
      clear,
    });
  }

  window.STAMBUL_CART_STATE = Object.freeze({ create: createCartState });
})();
