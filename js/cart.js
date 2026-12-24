'use strict';

/*
 * Корзина: состояние (позиция + вариант + количество), сохранение в localStorage,
 * выдвижная панель-модалка и уведомление о добавлении.
 *
 * Ключ localStorage: 'stambul-cart'. Хранится только состав Корзины;
 * данные формы оформления сюда не попадают.
 */
(function () {
  const STORAGE_KEY = 'stambul-cart';
  const catalog = window.STAMBUL_MENU || {};
  const items = Array.isArray(catalog.items) ? catalog.items : [];

  const itemsById = new Map();
  const variantsByItem = new Map();

  items.forEach((item) => {
    if (!item || typeof item.id !== 'string' || !Array.isArray(item.variants)) return;
    itemsById.set(item.id, item);
    variantsByItem.set(item.id, new Map(item.variants.map((variant) => [variant.id, variant])));
  });

  function resolve(itemId, variantId) {
    const item = itemsById.get(itemId);
    if (!item) return null;
    const variant = variantsByItem.get(itemId).get(variantId);
    if (!variant) return null;
    return { item, variant };
  }

  function formatPrice(amount) {
    const grouped = String(amount).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0');
    return `${grouped}\u00A0₽`;
  }

  function getStorage() {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  }

  function removeStoredValue() {
    const storage = getStorage();
    if (!storage) return;
    try {
      storage.removeItem(STORAGE_KEY);
    } catch {
      // Хранилище недоступно — Корзина продолжает работать в памяти.
    }
  }

  function loadLines() {
    const storage = getStorage();
    if (!storage) return [];

    let raw;
    try {
      raw = storage.getItem(STORAGE_KEY);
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
    const indexByKey = new Map();

    parsed.forEach((entry) => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return;
      const { itemId, variantId, quantity } = entry;
      if (typeof itemId !== 'string' || typeof variantId !== 'string') return;
      if (!Number.isSafeInteger(quantity) || quantity < 1) return;
      if (!resolve(itemId, variantId)) return;

      const key = `${itemId}\u0000${variantId}`;
      if (indexByKey.has(key)) {
        merged[indexByKey.get(key)].quantity += quantity;
      } else {
        indexByKey.set(key, merged.length);
        merged.push({ itemId, variantId, quantity });
      }
    });

    return merged;
  }

  function saveLines() {
    const storage = getStorage();
    if (!storage) return;
    try {
      if (lines.length === 0) {
        storage.removeItem(STORAGE_KEY);
      } else {
        storage.setItem(
          STORAGE_KEY,
          JSON.stringify(
            lines.map((line) => ({
              itemId: line.itemId,
              variantId: line.variantId,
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

  const root = document.querySelector('[data-cart-root]');
  const drawer = root ? root.querySelector('[data-cart-drawer]') : null;
  const itemsList = root ? root.querySelector('[data-cart-items]') : null;
  const emptyState = root ? root.querySelector('[data-cart-empty]') : null;
  const content = root ? root.querySelector('[data-cart-content]') : null;
  const totalValue = root ? root.querySelector('[data-cart-total]') : null;
  const toMenuLink = root ? root.querySelector('[data-cart-to-menu]') : null;
  const closeButton = root ? root.querySelector('[data-cart-close]') : null;
  const countElement = document.querySelector('[data-cart-count]');
  const sumElement = document.querySelector('[data-cart-sum]');
  const toast = document.querySelector('[data-toast]');

  const backgroundElements = Array.from(
    document.querySelectorAll('body > .skip-link, body > header, body > main, body > footer'),
  );

  let isOpen = false;
  let lastOpener = null;
  let toastTimer = null;
  let previousHtmlOverflow = '';
  let previousBodyOverflow = '';
  let previousBodyPaddingRight = '';

  function findLineIndex(itemId, variantId) {
    return lines.findIndex((line) => line.itemId === itemId && line.variantId === variantId);
  }

  function getUnitCount() {
    return lines.reduce((sum, line) => sum + line.quantity, 0);
  }

  function getTotal() {
    return lines.reduce((sum, line) => {
      const resolved = resolve(line.itemId, line.variantId);
      if (!resolved) return sum;
      return sum + resolved.variant.price * line.quantity;
    }, 0);
  }

  function getLines() {
    return lines.map((line) => ({ ...line }));
  }

  function variantLabel(variant) {
    return variant.label ? ` (${variant.label})` : '';
  }

  function createLineElement(line) {
    const resolved = resolve(line.itemId, line.variantId);
    if (!resolved) return null;
    const { item, variant } = resolved;
    const description = `${item.name}${variantLabel(variant)}`;

    const element = document.createElement('li');
    element.className = 'cart-line';
    element.dataset.itemId = line.itemId;
    element.dataset.variantId = line.variantId;

    const top = document.createElement('div');
    top.className = 'cart-line__top';

    const info = document.createElement('div');
    info.className = 'cart-line__info';

    const name = document.createElement('h3');
    name.className = 'cart-line__name';
    name.textContent = item.name;

    const meta = document.createElement('p');
    meta.className = 'cart-line__meta';
    if (variant.label) {
      const variantElement = document.createElement('span');
      variantElement.className = 'cart-line__variant';
      variantElement.textContent = variant.label;
      meta.append(variantElement, document.createTextNode(' · '));
    }
    const unitPrice = document.createElement('span');
    unitPrice.className = 'cart-line__unit-price';
    unitPrice.dataset.cartLineUnitPrice = '';
    unitPrice.textContent = `${formatPrice(variant.price)} / шт.`;
    meta.append(unitPrice);

    info.append(name, meta);

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'cart-line__remove';
    remove.dataset.cartAction = 'remove';
    remove.setAttribute('aria-label', `Удалить «${description}» из корзины`);
    remove.textContent = 'Удалить';

    top.append(info, remove);

    const bottom = document.createElement('div');
    bottom.className = 'cart-line__bottom';

    const stepper = document.createElement('div');
    stepper.className = 'cart-line__stepper';

    const decrement = document.createElement('button');
    decrement.type = 'button';
    decrement.className = 'cart-line__step';
    decrement.dataset.cartAction = 'dec';
    decrement.setAttribute('aria-label', `− Уменьшить количество: ${description}`);
    decrement.textContent = '−';
    decrement.disabled = line.quantity <= 1;

    const quantity = document.createElement('span');
    quantity.className = 'cart-line__qty';
    quantity.dataset.cartQty = '';
    quantity.textContent = String(line.quantity);

    const increment = document.createElement('button');
    increment.type = 'button';
    increment.className = 'cart-line__step';
    increment.dataset.cartAction = 'inc';
    increment.setAttribute('aria-label', `+ Увеличить количество: ${description}`);
    increment.textContent = '+';

    stepper.append(decrement, quantity, increment);

    const lineSum = document.createElement('span');
    lineSum.className = 'cart-line__sum';
    lineSum.dataset.cartLineSum = '';
    lineSum.textContent = formatPrice(variant.price * line.quantity);

    bottom.append(stepper, lineSum);
    element.append(top, bottom);
    return element;
  }

  function render() {
    const unitCount = getUnitCount();
    const total = getTotal();
    const isEmpty = lines.length === 0;

    if (countElement) {
      countElement.textContent = unitCount > 0 ? String(unitCount) : '';
      countElement.hidden = unitCount === 0;
    }
    if (sumElement) {
      sumElement.textContent = unitCount > 0 ? formatPrice(total) : '';
      sumElement.hidden = unitCount === 0;
    }

    if (emptyState) emptyState.hidden = !isEmpty;
    if (content) content.hidden = isEmpty;

    if (itemsList) {
      const lineElements = lines.map(createLineElement).filter(Boolean);
      itemsList.replaceChildren(...lineElements);
    }

    if (totalValue) totalValue.textContent = isEmpty ? '' : formatPrice(total);

    document.dispatchEvent(
      new CustomEvent('stambul:cart-change', {
        detail: { lines: getLines(), unitCount, total },
      }),
    );
  }

  function showToast(message) {
    if (!toast) return;
    window.clearTimeout(toastTimer);

    // Перезапуск анимации и повторное анонсирование для скринридера.
    toast.textContent = '';
    void toast.offsetWidth;
    toast.textContent = message;
    toast.classList.add('is-visible');

    toastTimer = window.setTimeout(() => {
      toast.classList.remove('is-visible');
      toast.textContent = '';
    }, 2800);
  }

  function addItem(itemId, variantId) {
    if (!resolve(itemId, variantId)) return false;

    const index = findLineIndex(itemId, variantId);
    if (index >= 0) {
      lines[index].quantity += 1;
    } else {
      lines.push({ itemId, variantId, quantity: 1 });
    }

    saveLines();
    render();
    showToast('Добавлено в корзину');
    return true;
  }

  function setBackgroundInert(inert) {
    backgroundElements.forEach((element) => {
      if (inert) element.setAttribute('inert', '');
      else element.removeAttribute('inert');
    });
  }

  function getFocusableElements() {
    if (!drawer) return [];
    return Array.from(
      drawer.querySelectorAll('a[href], button, input, select, textarea, [tabindex]'),
    ).filter(
      (element) =>
        !element.disabled &&
        element.tabIndex >= 0 &&
        element.getClientRects().length > 0 &&
        !element.closest('[hidden]'),
    );
  }

  function open(opener) {
    if (!root || !drawer || isOpen) return;
    isOpen = true;
    lastOpener = opener instanceof HTMLElement ? opener : document.activeElement;

    document.dispatchEvent(new CustomEvent('stambul:cart-open'));

    setBackgroundInert(true);
    previousHtmlOverflow = document.documentElement.style.overflow;
    previousBodyOverflow = document.body.style.overflow;
    previousBodyPaddingRight = document.body.style.paddingRight;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
    if (scrollbarWidth > 0) {
      document.body.style.paddingRight = `${scrollbarWidth}px`;
    }

    root.hidden = false;
    render();

    const focusTarget = closeButton || drawer;
    focusTarget.focus({ preventScroll: true });
  }

  function close(options) {
    if (!isOpen || !root) return;
    const restoreFocus = !options || options.restoreFocus !== false;
    isOpen = false;

    root.hidden = true;
    document.documentElement.style.overflow = previousHtmlOverflow;
    document.body.style.overflow = previousBodyOverflow;
    document.body.style.paddingRight = previousBodyPaddingRight;
    setBackgroundInert(false);

    const opener = lastOpener;
    lastOpener = null;

    if (restoreFocus) {
      if (opener && typeof opener.focus === 'function' && document.contains(opener)) {
        opener.focus({ preventScroll: true });
      } else {
        const fallback = document.querySelector('[data-cart-open]');
        if (fallback) fallback.focus({ preventScroll: true });
      }
    }
  }

  function clearCart() {
    if (lines.length === 0) return;
    lines = [];
    saveLines();
    render();
    if (isOpen) {
      const target = toMenuLink || closeButton || drawer;
      if (target) target.focus({ preventScroll: true });
    }
  }

  function applyLineAction(action, itemId, variantId) {
    const index = findLineIndex(itemId, variantId);
    if (index === -1) return;

    let focusAction = action;
    let removedIndex = null;

    if (action === 'dec') {
      if (lines[index].quantity <= 1) return;
      lines[index].quantity -= 1;
      if (lines[index].quantity <= 1) focusAction = 'inc';
    } else if (action === 'inc') {
      lines[index].quantity += 1;
    } else if (action === 'remove') {
      removedIndex = index;
      lines.splice(index, 1);
    } else {
      return;
    }

    saveLines();
    render();

    if (!isOpen) return;

    if (lines.length === 0) {
      const target = toMenuLink || closeButton || drawer;
      if (target) target.focus({ preventScroll: true });
      return;
    }

    if (removedIndex !== null) {
      const lineElements = itemsList ? Array.from(itemsList.querySelectorAll('.cart-line')) : [];
      const nextLine = lineElements[Math.min(removedIndex, lineElements.length - 1)];
      const target =
        (nextLine && nextLine.querySelector('[data-cart-action="remove"]')) ||
        closeButton ||
        drawer;
      if (target) target.focus({ preventScroll: true });
      return;
    }

    const selector =
      `.cart-line[data-item-id="${itemId}"][data-variant-id="${variantId}"] ` +
      `[data-cart-action="${focusAction}"]`;
    const target = (itemsList && itemsList.querySelector(selector)) || closeButton || drawer;
    if (target) target.focus({ preventScroll: true });
  }

  function handleDocumentClick(event) {
    if (!(event.target instanceof Element)) return;

    const opener = event.target.closest('[data-cart-open]');
    if (opener) {
      event.preventDefault();
      open(opener);
      return;
    }

    if (event.target.closest('[data-cart-close]')) {
      close();
      return;
    }

    if (
      event.target.closest('[data-cart-overlay]') ||
      (root && event.target === root)
    ) {
      close();
      return;
    }

    if (event.target.closest('[data-cart-to-menu]')) {
      close();
      return;
    }

    if (event.target.closest('[data-cart-clear]')) {
      clearCart();
      return;
    }

    const addButton = event.target.closest('[data-add-to-cart]');
    if (addButton) {
      event.preventDefault();
      addItem(addButton.dataset.itemId, addButton.dataset.variantId);
      return;
    }

    const actionButton = event.target.closest('[data-cart-action]');
    if (actionButton) {
      const lineElement = actionButton.closest('.cart-line');
      if (!lineElement) return;
      event.preventDefault();
      applyLineAction(
        actionButton.dataset.cartAction,
        lineElement.dataset.itemId,
        lineElement.dataset.variantId,
      );
    }
  }

  function handleKeydown(event) {
    if (!isOpen) return;

    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }

    if (event.key !== 'Tab') return;

    const focusable = getFocusableElements();
    if (!focusable.length) {
      event.preventDefault();
      if (drawer) drawer.focus({ preventScroll: true });
      return;
    }

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;

    if (event.shiftKey) {
      if (active === first || !drawer.contains(active) || active === drawer) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last || !drawer.contains(active) || active === drawer) {
      event.preventDefault();
      first.focus();
    }
  }

  document.addEventListener('click', handleDocumentClick);
  document.addEventListener('keydown', handleKeydown);

  document.addEventListener('stambul:cart-open', () => {
    // Закрыть открытое мобильное меню, если Корзина открыта поверх него.
    const navToggle = document.querySelector('[data-nav-toggle]');
    if (navToggle && navToggle.getAttribute('aria-expanded') === 'true') {
      navToggle.click();
    }
  });

  render();

  window.STAMBUL_CART = {
    storageKey: STORAGE_KEY,
    addItem,
    open: (opener) => open(opener || document.querySelector('[data-cart-open]')),
    close,
    clear: clearCart,
    getLines,
    getTotal,
    getUnitCount,
    resolve,
    formatPrice,
  };
})();
