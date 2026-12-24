'use strict';

/*
 * Корзина и оформление заказа: состояние (позиция + вариант + добавки + количество),
 * сохранение в localStorage, выдвижная панель-модалка, форма оформления,
 * валидация, предпросмотр состава, отправка Текста заказа в Telegram и WhatsApp,
 * копирование в буфер обмена и запасные сценарии.
 *
 * Добавки — часть конкретной строки Корзины: они не добавляются отдельными
 * позициями, хранятся в addonIds строки и входят в цену за штуку.
 * Ключ localStorage: 'stambul-cart'. Хранится только состав Корзины;
 * данные формы оформления сюда не попадают.
 */
(function () {
  const STORAGE_KEY = 'stambul-cart';
  const catalog = window.STAMBUL_MENU || {};
  const items = Array.isArray(catalog.items) ? catalog.items : [];
  const ADDON_CATEGORY_ID = 'addons';
  const ADDON_ELIGIBLE_CATEGORIES = new Set(['shawarma', 'dishes', 'snacks']);

  const itemsById = new Map();
  const variantsByItem = new Map();
  const addonItems = [];
  const addonById = new Map();
  const addonOrder = new Map();

  items.forEach((item) => {
    if (!item || typeof item.id !== 'string' || !Array.isArray(item.variants)) return;
    itemsById.set(item.id, item);
    variantsByItem.set(item.id, new Map(item.variants.map((variant) => [variant.id, variant])));
    if (item.category === ADDON_CATEGORY_ID && item.variants.length > 0) {
      addonById.set(item.id, item);
      addonOrder.set(item.id, addonItems.length);
      addonItems.push(item);
    }
  });

  function isAddon(itemId) {
    return addonById.has(itemId);
  }

  function supportsAddons(item) {
    return Boolean(item) && ADDON_ELIGIBLE_CATEGORIES.has(item.category);
  }

  function resolve(itemId, variantId) {
    if (isAddon(itemId)) return null;
    const item = itemsById.get(itemId);
    if (!item) return null;
    const variant = variantsByItem.get(itemId).get(variantId);
    if (!variant) return null;
    return { item, variant };
  }

  function addonName(addonId) {
    const addon = addonById.get(addonId);
    return addon ? addon.name : '';
  }

  function addonPrice(addonId) {
    const addon = addonById.get(addonId);
    return addon ? addon.variants[0].price : 0;
  }

  function normalizeAddonIds(raw) {
    if (!Array.isArray(raw)) return [];
    const seen = new Set();
    raw.forEach((id) => {
      if (typeof id === 'string' && addonById.has(id)) seen.add(id);
    });
    return Array.from(seen).sort((a, b) => addonOrder.get(a) - addonOrder.get(b));
  }

  function lineKey(itemId, variantId, addonIds) {
    return `${itemId}\u0000${variantId}\u0000${addonIds.join(',')}`;
  }

  function lineKeyOf(line) {
    return lineKey(line.itemId, line.variantId, line.addonIds);
  }

  function addonNamesOf(line) {
    return line.addonIds.map(addonName).filter(Boolean);
  }

  function mergeIntoMatchingLine(targetLines, line) {
    const existing = targetLines.find((entry) => lineKeyOf(entry) === lineKeyOf(line));
    if (!existing) return false;
    existing.quantity += line.quantity;
    return true;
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

    parsed.forEach((entry) => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return;
      const { itemId, variantId, quantity, addonIds: rawAddonIds } = entry;
      if (typeof itemId !== 'string' || typeof variantId !== 'string') return;
      if (!Number.isSafeInteger(quantity) || quantity < 1) return;

      const resolved = resolve(itemId, variantId);
      if (!resolved) return;
      if (rawAddonIds !== undefined && !Array.isArray(rawAddonIds)) return;

      const addonIds = supportsAddons(resolved.item) ? normalizeAddonIds(rawAddonIds) : [];
      const line = { itemId, variantId, addonIds, quantity };
      if (!mergeIntoMatchingLine(merged, line)) merged.push(line);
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
  const formSlot = root ? root.querySelector('[data-cart-form-slot]') : null;
  const previewItems = root ? root.querySelector('[data-order-preview-items]') : null;
  const formTemplate = document.getElementById('order-form-template');
  const templateForm =
    formTemplate && formTemplate.content
      ? formTemplate.content.querySelector('form[data-order-form]')
      : null;
  const orderForm = templateForm ? templateForm.cloneNode(true) : null;
  const fieldInputs = {};
  const fieldErrors = {};
  const ORDER_FIELDS = ['name', 'phone', 'address', 'comment'];
  let addressField = null;
  const statusElement = orderForm ? orderForm.querySelector('[data-order-status]') : null;
  const manualCopyBlock = orderForm ? orderForm.querySelector('[data-manual-copy]') : null;
  const manualCopyText = orderForm ? orderForm.querySelector('[data-manual-copy-text]') : null;

  if (orderForm) {
    ORDER_FIELDS.forEach((field) => {
      fieldInputs[field] = orderForm.querySelector(`[name="${field}"]`);
      fieldErrors[field] = orderForm.querySelector(`[data-error-for="${field}"]`);
    });
    addressField = orderForm.querySelector('[data-address-field]');
  }

  const backgroundElements = Array.from(
    document.querySelectorAll('body > .skip-link, body > header, body > main, body > footer'),
  );

  let isOpen = false;
  let lastOpener = null;
  let toastTimer = null;
  let openAddonKey = null;
  let previousHtmlOverflow = '';
  let previousBodyOverflow = '';
  let previousBodyPaddingRight = '';

  function findLineIndex(itemId, variantId, addonIds) {
    return lines.findIndex(
      (line) => lineKeyOf(line) === lineKey(itemId, variantId, addonIds),
    );
  }

  function getUnitPrice(line) {
    const resolved = resolve(line.itemId, line.variantId);
    if (!resolved) return null;
    const addonsPrice = line.addonIds.reduce((sum, addonId) => sum + addonPrice(addonId), 0);
    return resolved.variant.price + addonsPrice;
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

  function getLines() {
    return lines.map((line) => ({ ...line, addonIds: [...line.addonIds] }));
  }

  function variantLabel(variant) {
    return variant.label ? ` (${variant.label})` : '';
  }

  function normalizePhoneDigits(value) {
    let normalized = String(value).trim().replace(/[\s()\-–—−]/g, '');
    if (normalized.startsWith('+')) normalized = normalized.slice(1);
    return normalized;
  }

  const FIELD_VALIDATORS = {
    name: (value) =>
      value.replace(/\s+/g, '').length < 2 ? 'Укажите имя — не менее 2 символов.' : '',
    phone: (value) => {
      if (!value.trim()) return 'Укажите телефон.';
      const digits = normalizePhoneDigits(value);
      if (!/^(?:9\d{9}|[78]\d{10})$/.test(digits)) {
        return 'Укажите телефон: 10 цифр начиная с 9 или 11 цифр начиная с 7 или 8.';
      }
      return '';
    },
    address: (value) => (value.trim() ? '' : 'Укажите адрес доставки.'),
    comment: (value) => (value.length > 500 ? 'Комментарий не должен превышать 500 символов.' : ''),
  };

  function validateField(field, value) {
    const validator = FIELD_VALIDATORS[field];
    return validator ? validator(value) : '';
  }

  function setFieldError(field, message) {
    const input = fieldInputs[field];
    const errorElement = fieldErrors[field];
    if (!input || !errorElement) return;
    errorElement.textContent = message || '';
    input.setAttribute('aria-invalid', message ? 'true' : 'false');
  }

  function getFulfillment() {
    if (!orderForm) return 'pickup';
    const checked = orderForm.querySelector('input[name="fulfillment"]:checked');
    return checked && checked.value === 'delivery' ? 'delivery' : 'pickup';
  }

  function getFieldValue(field) {
    const input = fieldInputs[field];
    return input ? input.value : '';
  }

  function updateAddressVisibility() {
    const isDelivery = getFulfillment() === 'delivery';
    if (addressField) addressField.hidden = !isDelivery;
    const addressInput = fieldInputs.address;
    if (addressInput) {
      addressInput.required = isDelivery;
      if (isDelivery) addressInput.setAttribute('aria-required', 'true');
      else addressInput.removeAttribute('aria-required');
    }
    if (!isDelivery) setFieldError('address', '');
  }

  function validateOrderForm() {
    const fields = ['name', 'phone'];
    if (getFulfillment() === 'delivery') fields.push('address');
    fields.push('comment');

    let firstInvalid = null;
    fields.forEach((field) => {
      const message = validateField(field, getFieldValue(field));
      setFieldError(field, message);
      if (message && !firstInvalid) firstInvalid = fieldInputs[field];
    });

    if (firstInvalid) {
      firstInvalid.focus();
      return false;
    }
    return true;
  }

  function getOrderLineText(line, index) {
    const resolved = resolve(line.itemId, line.variantId);
    const unitPrice = getUnitPrice(line);
    if (!resolved || unitPrice === null) return '';

    const details = [];
    if (resolved.variant.label) details.push(resolved.variant.label);
    const addonNames = addonNamesOf(line);
    if (addonNames.length) details.push(`добавки: ${addonNames.join(', ')}`);
    const detailsText = details.length ? ` (${details.join('; ')})` : '';

    return `${index + 1}. ${resolved.item.name}${detailsText} × ${line.quantity} — ${formatPrice(
      unitPrice * line.quantity,
    )}`;
  }

  function getConfig() {
    return window.STAMBUL_CONFIG || {};
  }

  function getSiteName() {
    const config = getConfig();
    return typeof config.name === 'string' && config.name.trim() ? config.name.trim() : 'Стамбул';
  }

  function getWhatsAppDigits() {
    return String(getConfig().whatsapp || '').replace(/\D/g, '');
  }

  function getTelegramUsername() {
    return String(getConfig().telegramUsername || '').trim().replace(/^@+/, '');
  }

  function getOrderText() {
    const siteName = getSiteName();
    const isDelivery = getFulfillment() === 'delivery';
    const linesText = lines
      .map((line, index) => getOrderLineText(line, index))
      .filter(Boolean);

    const textLines = [
      `Заказ с сайта «${siteName}»`,
      '',
      'Состав:',
      ...linesText,
      '',
      `Итого: ${formatPrice(getTotal())}`,
      '',
      `Получение: ${isDelivery ? 'доставка' : 'самовывоз'}`,
      `Имя: ${getFieldValue('name').trim()}`,
      `Телефон: ${getFieldValue('phone').trim()}`,
    ];

    if (isDelivery) textLines.push(`Адрес: ${getFieldValue('address').trim()}`);
    const comment = getFieldValue('comment').trim();
    if (comment) textLines.push(`Комментарий: ${comment}`);

    return textLines.join('\n');
  }

  const MANUAL_COPY_MESSAGE =
    'Не удалось скопировать автоматически — выделите текст заказа и скопируйте его вручную (Ctrl+C или ⌘C).';

  const TELEGRAM = {
    label: 'Telegram',
    getRecipient: getTelegramUsername,
    buildUrl: (username, orderText) =>
      `https://t.me/${encodeURIComponent(username)}?text=${encodeURIComponent(orderText)}`,
  };

  const WHATSAPP = {
    label: 'WhatsApp',
    getRecipient: getWhatsAppDigits,
    buildUrl: (digits, orderText) =>
      `https://wa.me/${digits}?text=${encodeURIComponent(orderText)}`,
  };

  function setOrderStatus(message) {
    if (!statusElement) return;
    if (!message && !statusElement.textContent) return;
    if (statusElement.textContent === message) {
      statusElement.textContent = '';
      void statusElement.offsetWidth;
    }
    statusElement.textContent = message;
  }

  function hideManualCopy() {
    if (manualCopyBlock) manualCopyBlock.hidden = true;
    if (manualCopyText) manualCopyText.value = '';
  }

  function resetOrderFeedback() {
    hideManualCopy();
    setOrderStatus('');
  }

  function showManualCopy(orderText) {
    if (!manualCopyBlock || !manualCopyText) return;
    manualCopyBlock.hidden = false;
    manualCopyText.value = orderText;
    manualCopyText.focus({ preventScroll: true });
    manualCopyText.select();
  }

  function showCopyFailure(orderText, message) {
    setOrderStatus(message);
    showManualCopy(orderText);
  }

  function fallbackCopyText(text) {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.tabIndex = -1;
    textarea.style.position = 'fixed';
    textarea.style.top = '0';
    textarea.style.left = '-9999px';
    document.body.append(textarea);

    const previous = document.activeElement;
    textarea.select();
    let copied = false;
    try {
      copied = document.execCommand('copy');
    } catch {
      copied = false;
    }
    textarea.remove();
    if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
    return copied;
  }

  async function copyToClipboard(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        // Clipboard API недоступен — пробуем запасной способ.
      }
    }
    return fallbackCopyText(text);
  }

  async function copyForUnconfiguredMessenger(messenger, orderText) {
    const copied = await copyToClipboard(orderText);
    if (!copied) {
      showCopyFailure(orderText, `${messenger} ещё не подключён. ${MANUAL_COPY_MESSAGE}`);
      return;
    }
    setOrderStatus(
      `${messenger} ещё не подключён. Текст заказа скопирован — отправьте его в чат «${getSiteName()}» в ${messenger}`,
    );
  }

  async function sendOrderToMessenger(messenger, orderText) {
    const recipient = messenger.getRecipient();
    if (!recipient) {
      await copyForUnconfiguredMessenger(messenger.label, orderText);
      return;
    }
    window.open(messenger.buildUrl(recipient, orderText), '_blank', 'noopener');
  }

  function sendTelegram(orderText) {
    return sendOrderToMessenger(TELEGRAM, orderText);
  }

  function sendWhatsApp(orderText) {
    return sendOrderToMessenger(WHATSAPP, orderText);
  }

  async function copyOrder(orderText) {
    const copied = await copyToClipboard(orderText);
    if (!copied) {
      showCopyFailure(orderText, MANUAL_COPY_MESSAGE);
      return;
    }
    setOrderStatus('');
    showToast('Заказ скопирован');
  }

  function runOrderAction(action) {
    if (!orderForm || lines.length === 0) return;
    resetOrderFeedback();
    if (!validateOrderForm()) return;
    return action(getOrderText());
  }

  function createAddonPicker(line, description, index) {
    const resolved = resolve(line.itemId, line.variantId);
    if (!resolved || !supportsAddons(resolved.item)) return null;

    const expanded = openAddonKey === lineKeyOf(line);
    const selectedNames = addonNamesOf(line);

    const wrapper = document.createElement('div');
    wrapper.className = 'cart-line__addons';

    const panelId = `cart-addons-${index}`;
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'cart-line__addons-toggle';
    toggle.dataset.cartAddonsToggle = '';
    toggle.setAttribute('aria-expanded', String(expanded));
    toggle.setAttribute('aria-controls', panelId);
    toggle.setAttribute(
      'aria-label',
      selectedNames.length
        ? `Добавки к позиции «${description}», выбрано: ${selectedNames.join(', ')}`
        : `Добавки к позиции «${description}»`,
    );
    toggle.textContent = selectedNames.length ? `Добавки · ${selectedNames.length}` : 'Добавки';

    const panel = document.createElement('div');
    panel.className = 'cart-line__addons-panel';
    panel.id = panelId;
    panel.hidden = !expanded;
    panel.setAttribute('role', 'group');
    panel.setAttribute('aria-label', `Добавки к позиции «${description}»`);

    addonItems.forEach((addon) => {
      const variant = addon.variants[0];
      const label = document.createElement('label');
      label.className = 'cart-addon';

      const input = document.createElement('input');
      input.type = 'checkbox';
      input.className = 'cart-addon__input';
      input.dataset.cartAddon = addon.id;
      input.checked = line.addonIds.includes(addon.id);

      const name = document.createElement('span');
      name.className = 'cart-addon__name';
      name.textContent = addon.name;

      const price = document.createElement('span');
      price.className = 'cart-addon__price';
      price.textContent = `+${formatPrice(variant.price)}`;

      label.append(input, name, price);
      panel.append(label);
    });

    wrapper.append(toggle, panel);
    return wrapper;
  }

  function createLineElement(line, index) {
    const resolved = resolve(line.itemId, line.variantId);
    const unitPrice = getUnitPrice(line);
    if (!resolved || unitPrice === null) return null;
    const { item, variant } = resolved;
    const description = `${item.name}${variantLabel(variant)}`;

    const element = document.createElement('li');
    element.className = 'cart-line';
    element.dataset.itemId = line.itemId;
    element.dataset.variantId = line.variantId;
    element.dataset.addonIds = line.addonIds.join(' ');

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
    const unitPriceElement = document.createElement('span');
    unitPriceElement.className = 'cart-line__unit-price';
    unitPriceElement.dataset.cartLineUnitPrice = '';
    unitPriceElement.textContent = `${formatPrice(unitPrice)} / шт.`;
    meta.append(unitPriceElement);

    info.append(name, meta);

    const addonNames = addonNamesOf(line);
    if (addonNames.length) {
      const addonsSummary = document.createElement('p');
      addonsSummary.className = 'cart-line__addons-summary';
      addonsSummary.dataset.cartLineAddons = '';
      addonsSummary.textContent = `Добавки: ${addonNames.join(', ')}`;
      info.append(addonsSummary);
    }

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
    lineSum.textContent = formatPrice(unitPrice * line.quantity);

    bottom.append(stepper, lineSum);

    const addonPicker = createAddonPicker(line, description, index);
    element.append(top);
    if (addonPicker) element.append(addonPicker);
    element.append(bottom);
    return element;
  }

  function render() {
    const unitCount = getUnitCount();
    const total = getTotal();
    const isEmpty = lines.length === 0;

    if (openAddonKey && !lines.some((line) => lineKeyOf(line) === openAddonKey)) {
      openAddonKey = null;
    }

    if (isEmpty) resetOrderFeedback();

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
      const lineElements = lines.map((line, index) => createLineElement(line, index)).filter(Boolean);
      itemsList.replaceChildren(...lineElements);
    }

    if (previewItems) {
      const previewElements = lines
        .map((line, index) => {
          const text = getOrderLineText(line, index);
          if (!text) return null;
          const item = document.createElement('li');
          item.className = 'order-preview__item';
          item.textContent = text;
          return item;
        })
        .filter(Boolean);
      previewItems.replaceChildren(...previewElements);
    }

    if (formSlot && orderForm) {
      if (isEmpty) {
        if (orderForm.isConnected) orderForm.remove();
      } else if (orderForm.parentElement !== formSlot) {
        formSlot.replaceChildren(orderForm);
      }
    }

    if (totalValue) totalValue.textContent = isEmpty ? '' : formatPrice(total);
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

    const addonIds = [];
    const index = findLineIndex(itemId, variantId, addonIds);
    if (index >= 0) {
      lines[index].quantity += 1;
    } else {
      lines.push({ itemId, variantId, addonIds, quantity: 1 });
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

  function focusDrawerTarget(preferred) {
    const target = preferred || closeButton || drawer;
    if (target) target.focus({ preventScroll: true });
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

    const navToggle = document.querySelector('[data-nav-toggle]');
    if (navToggle && navToggle.getAttribute('aria-expanded') === 'true') {
      // Закрыть открытое мобильное меню, если Корзина открыта поверх него.
      navToggle.click();
    }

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
    focusDrawerTarget(closeButton);
  }

  function close() {
    if (!isOpen || !root) return;
    isOpen = false;
    openAddonKey = null;

    root.hidden = true;
    document.documentElement.style.overflow = previousHtmlOverflow;
    document.body.style.overflow = previousBodyOverflow;
    document.body.style.paddingRight = previousBodyPaddingRight;
    setBackgroundInert(false);

    const opener = lastOpener;
    lastOpener = null;

    if (opener && typeof opener.focus === 'function' && document.contains(opener)) {
      opener.focus({ preventScroll: true });
    } else {
      const fallback = document.querySelector('[data-cart-open]');
      if (fallback) fallback.focus({ preventScroll: true });
    }
  }

  function clearCart() {
    if (lines.length === 0) return;
    lines = [];
    openAddonKey = null;
    saveLines();
    render();
    if (isOpen) focusDrawerTarget(toMenuLink);
  }

  function getLineData(lineElement) {
    return {
      itemId: lineElement.dataset.itemId || '',
      variantId: lineElement.dataset.variantId || '',
      addonIds: (lineElement.dataset.addonIds || '').split(/\s+/).filter(Boolean),
    };
  }

  function findLineElement(itemId, variantId, addonIds) {
    if (!itemsList) return null;
    const addonAttr = addonIds.join(' ');
    return (
      Array.from(itemsList.querySelectorAll('.cart-line')).find(
        (element) =>
          element.dataset.itemId === itemId &&
          element.dataset.variantId === variantId &&
          (element.dataset.addonIds || '') === addonAttr,
      ) || null
    );
  }

  function applyLineAction(action, itemId, variantId, addonIds) {
    const index = findLineIndex(itemId, variantId, addonIds);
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
      focusDrawerTarget(toMenuLink);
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

    const lineElement = findLineElement(itemId, variantId, addonIds);
    const target = lineElement
      ? lineElement.querySelector(`[data-cart-action="${focusAction}"]`)
      : closeButton || drawer;
    if (target) target.focus({ preventScroll: true });
  }

  function toggleAddons(lineElement) {
    const { itemId, variantId, addonIds } = getLineData(lineElement);
    if (findLineIndex(itemId, variantId, addonIds) === -1) return;

    const key = lineKey(itemId, variantId, addonIds);
    openAddonKey = openAddonKey === key ? null : key;
    render();

    const updatedLine = findLineElement(itemId, variantId, addonIds);
    const toggle = updatedLine ? updatedLine.querySelector('[data-cart-addons-toggle]') : null;
    if (toggle) toggle.focus({ preventScroll: true });
  }

  function applyAddonChange(checkbox) {
    const lineElement = checkbox.closest('.cart-line');
    if (!lineElement) return;

    const { itemId, variantId, addonIds: currentAddonIds } = getLineData(lineElement);
    const index = findLineIndex(itemId, variantId, currentAddonIds);
    if (index === -1) return;

    const resolved = resolve(itemId, variantId);
    if (!resolved || !supportsAddons(resolved.item)) return;

    const addonId = checkbox.dataset.cartAddon;
    if (!addonId || !addonById.has(addonId)) return;

    const nextAddonIds = normalizeAddonIds(
      checkbox.checked
        ? [...currentAddonIds, addonId]
        : currentAddonIds.filter((id) => id !== addonId),
    );
    if (nextAddonIds.join(',') === currentAddonIds.join(',')) return;

    const currentLine = lines[index];
    const remaining = lines.filter((_, lineIndex) => lineIndex !== index);
    const nextLine = { ...currentLine, addonIds: nextAddonIds };

    if (mergeIntoMatchingLine(remaining, nextLine)) {
      lines = remaining;
    } else {
      currentLine.addonIds = nextAddonIds;
    }

    openAddonKey = lineKey(itemId, variantId, nextAddonIds);
    saveLines();
    render();

    const updatedLine = findLineElement(itemId, variantId, nextAddonIds);
    if (!updatedLine) return;
    const targetCheckbox = Array.from(updatedLine.querySelectorAll('[data-cart-addon]')).find(
      (input) => input.dataset.cartAddon === addonId,
    );
    if (targetCheckbox) targetCheckbox.focus({ preventScroll: true });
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

    const addonsToggle = event.target.closest('[data-cart-addons-toggle]');
    if (addonsToggle) {
      const lineElement = addonsToggle.closest('.cart-line');
      if (!lineElement) return;
      event.preventDefault();
      toggleAddons(lineElement);
      return;
    }

    const actionButton = event.target.closest('[data-cart-action]');
    if (actionButton) {
      const lineElement = actionButton.closest('.cart-line');
      if (!lineElement) return;
      event.preventDefault();
      const { itemId, variantId, addonIds } = getLineData(lineElement);
      applyLineAction(actionButton.dataset.cartAction, itemId, variantId, addonIds);
    }
  }

  function handleDocumentChange(event) {
    if (!isOpen) return;
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    if (!target.matches('[data-cart-addon]')) return;
    applyAddonChange(target);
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

  if (orderForm) {
    orderForm.addEventListener('submit', (event) => {
      event.preventDefault();
      void runOrderAction(sendTelegram);
    });

    const whatsappButton = orderForm.querySelector('[data-send-whatsapp]');
    if (whatsappButton) {
      whatsappButton.addEventListener('click', () => {
        void runOrderAction(sendWhatsApp);
      });
    }

    const copyButton = orderForm.querySelector('[data-copy-order]');
    if (copyButton) {
      copyButton.addEventListener('click', () => {
        void runOrderAction(copyOrder);
      });
    }

    orderForm.addEventListener('change', (event) => {
      const target = event.target;
      if (target instanceof HTMLInputElement && target.name === 'fulfillment') {
        resetOrderFeedback();
        updateAddressVisibility();
      }
    });

    orderForm.addEventListener('input', (event) => {
      const target = event.target;
      if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return;
      const field = target.name;
      if (!fieldInputs[field] || fieldInputs[field] !== target) return;
      resetOrderFeedback();
      if (field === 'address' && getFulfillment() !== 'delivery') return;
      if (target.getAttribute('aria-invalid') !== 'true') return;
      if (!validateField(field, target.value)) setFieldError(field, '');
    });

    updateAddressVisibility();
  }

  document.addEventListener('click', handleDocumentClick);
  document.addEventListener('change', handleDocumentChange);
  document.addEventListener('keydown', handleKeydown);

  render();
})();
