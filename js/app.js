'use strict';

(function () {
  const dataResult = window.STAMBUL_DATA_RESULT;
  const dataErrors =
    dataResult && Array.isArray(dataResult.errors) ? dataResult.errors : [];
  const hasUsableData = Boolean(
    dataResult && dataResult.data && dataErrors.length === 0,
  );
  const config = hasUsableData ? dataResult.data.config || {} : {};
  const catalog = hasUsableData
    ? dataResult.data.catalog || window.STAMBUL_CATALOG || null
    : null;

  const FALLBACK_DATA_ERRORS = [
    {
      line: 1,
      message: 'Не удалось прочитать Файл данных',
      hint: 'Убедитесь, что файл js/data.js не повреждён и сохранён в UTF-8. Если не получается исправить самостоятельно, обратитесь к разработчику.',
    },
  ];

  function normalizeDisplayError(error) {
    const line = error && Number.isInteger(error.line) && error.line > 0 ? error.line : 1;
    const message =
      error && typeof error.message === 'string' && error.message.trim()
        ? error.message.trim()
        : 'Ошибка в Файле данных';
    const hint =
      error && typeof error.hint === 'string' && error.hint.trim()
        ? error.hint.trim()
        : 'Проверьте строку с ошибкой в файле js/data.js и обновите страницу. Если сомневаетесь, обратитесь к разработчику.';
    return { line, message, hint };
  }

  function appendCode(parent, text) {
    const code = document.createElement('code');
    code.className = 'data-error__code';
    code.textContent = text;
    parent.append(code);
  }

  function renderDataError(errors) {
    document.body.classList.add('has-data-error');
    const main = document.getElementById('main');
    if (!main) return;
    main.classList.remove('privacy-page');

    const list = Array.isArray(errors) && errors.length ? errors : FALLBACK_DATA_ERRORS;

    const section = document.createElement('section');
    section.className = 'data-error';
    section.dataset.dataError = '';
    section.setAttribute('aria-labelledby', 'data-error-title');
    section.tabIndex = -1;

    const inner = document.createElement('div');
    inner.className = 'container data-error__inner';

    const kicker = document.createElement('p');
    kicker.className = 'section-script data-error__kicker';
    kicker.textContent = 'Файл данных';

    const title = document.createElement('h1');
    title.className = 'data-error__title';
    title.id = 'data-error-title';
    title.textContent = 'В файле данных есть ошибки';

    const lead = document.createElement('p');
    lead.className = 'data-error__lead';
    lead.append(
      document.createTextNode('Страница не может показать меню и контакты, пока в файле '),
    );
    appendCode(lead, 'js/data.js');
    lead.append(
      document.createTextNode(
        ' есть ошибки. Исправьте их в текстовом редакторе и обновите страницу.',
      ),
    );

    const listElement = document.createElement('ol');
    listElement.className = 'data-error__list';
    listElement.dataset.dataErrorList = '';

    list.forEach((rawError) => {
      const error = normalizeDisplayError(rawError);

      const item = document.createElement('li');
      item.className = 'data-error__item';
      item.dataset.errorLine = String(error.line);

      const message = document.createElement('p');
      message.className = 'data-error__message';
      const lineLabel = document.createElement('strong');
      lineLabel.className = 'data-error__line';
      lineLabel.textContent = `Строка ${error.line}:`;
      message.append(lineLabel, document.createTextNode(` ${error.message}`));

      const hint = document.createElement('p');
      hint.className = 'data-error__hint';
      hint.textContent = `Как исправить: ${error.hint}`;

      item.append(message, hint);
      listElement.append(item);
    });

    const advice = document.createElement('p');
    advice.className = 'data-error__advice';
    advice.append(
      document.createTextNode(
        'Если не уверены, как исправить ошибку, обратитесь к разработчику — пришлите файл ',
      ),
    );
    appendCode(advice, 'js/data.js');
    advice.append(
      document.createTextNode(', он проверит правки и поможет опубликовать изменения.'),
    );

    inner.append(kicker, title, lead, listElement, advice);
    section.append(inner);
    main.replaceChildren(section);
  }

  function normalizePhone(value) {
    const text = String(value || '').trim();
    const digits = text.replace(/\D/g, '');
    if (!digits) return '';
    return text.startsWith('+') ? `+${digits}` : digits;
  }

  function applyMeta(name) {
    if (!name) return;

    const isPrivacy = document.body && document.body.dataset.page === 'privacy';
    const title = isPrivacy
      ? `Политика обработки персональных данных — ${name}`
      : `${name} — шаурма в Адыгейске`;
    const description = isPrivacy
      ? `Политика обработки персональных данных заведения «${name}»: какие данные используются при оформлении Заказа, зачем и как они обрабатываются без сервера, cookie и трекеров.`
      : `Шаурмечная «${name}» в Адыгейске: шаурма, гиро, данар, сендвичи, снеки и напитки. Заказ без звонка через мессенджер.`;
    const logoLabel = isPrivacy
      ? `${name} — на главную страницу`
      : `${name} — в начало страницы`;

    document.title = title;

    [
      ['meta[name="description"]', description],
      ['meta[property="og:description"]', description],
      ['meta[name="twitter:description"]', description],
      ['meta[property="og:title"]', title],
      ['meta[name="twitter:title"]', title],
      ['meta[property="og:site_name"]', name],
    ].forEach(([selector, content]) => {
      const element = document.querySelector(selector);
      if (element) element.setAttribute('content', content);
    });

    document.querySelectorAll('.logo').forEach((logo) => {
      logo.setAttribute('aria-label', logoLabel);
    });
  }

  function applyConfig() {
    const values = {
      name: config.name || '',
      phone: config.phone || '',
      address: config.address || '',
      hours: config.hours || '',
    };

    applyMeta(values.name);

    document.querySelectorAll('[data-config]').forEach((element) => {
      const key = element.getAttribute('data-config');

      if (key === 'phoneLink') {
        const normalized = normalizePhone(values.phone);
        element.setAttribute('href', normalized ? `tel:${normalized}` : '#contacts');
        return;
      }

      if (!Object.prototype.hasOwnProperty.call(values, key)) return;

      const value = values[key];
      element.textContent = element.hasAttribute('data-config-uppercase')
        ? value.toLocaleUpperCase('ru-RU')
        : value;
    });

    document.querySelectorAll('[data-year]').forEach((element) => {
      element.textContent = String(new Date().getFullYear());
    });
  }

  function variantButtonText(variant) {
    if (variant.label) return `${variant.label} · ${catalog.formatPrice(variant.price)}`;
    return `Добавить · ${catalog.formatPrice(variant.price)}`;
  }

  function addButtonLabel(item, variant) {
    const variantText = variant.label ? ` (${variant.label})` : '';
    return `Добавить в корзину: ${item.name}${variantText}, ${catalog.formatPrice(variant.price)}`;
  }

  function createAddButton(className, item, variant) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    button.dataset.addToCart = '';
    button.dataset.itemId = item.id;
    button.dataset.variantId = variant.id;
    button.setAttribute('aria-label', addButtonLabel(item, variant));
    button.textContent = variantButtonText(variant);
    return button;
  }

  function initAccordionKeyboard(accordion) {
    const triggers = Array.from(accordion.querySelectorAll('.menu-accordion__trigger'));

    accordion.addEventListener('keydown', (event) => {
      const index = triggers.indexOf(event.target);
      if (index === -1) return;

      let nextIndex = null;
      if (event.key === 'ArrowDown') nextIndex = (index + 1) % triggers.length;
      else if (event.key === 'ArrowUp') nextIndex = (index - 1 + triggers.length) % triggers.length;
      else if (event.key === 'Home') nextIndex = 0;
      else if (event.key === 'End') nextIndex = triggers.length - 1;

      if (nextIndex === null) return;
      event.preventDefault();
      triggers[nextIndex].focus();
    });
  }

  function initMenu() {
    if (!catalog) return;

    function renderHits() {
      const list = document.querySelector('[data-hits-list]');
      if (!list) return;

      const cards = catalog.hits().map((item) => {
        const prices = item.variants.map((variant) => variant.price);
        const minPrice = Math.min(...prices);
        const priceText =
          item.variants.length > 1
            ? `от\u00A0${catalog.formatPrice(minPrice)}`
            : catalog.formatPrice(minPrice);
        const image = item.image || {};

        const article = document.createElement('article');
        article.className = 'hit-card';
        article.dataset.itemId = item.id;

        const media = document.createElement('div');
        media.className = 'hit-card__media';
        if (image.src) {
          const img = document.createElement('img');
          img.className = 'hit-card__photo';
          img.src = image.src;
          img.width = image.width;
          img.height = image.height;
          img.loading = 'lazy';
          img.decoding = 'async';
          img.alt = image.alt || item.name;
          media.append(img);
        }

        const body = document.createElement('div');
        body.className = 'hit-card__body';

        const title = document.createElement('h3');
        title.className = 'hit-card__title';
        title.textContent = item.name;

        const description = document.createElement('p');
        description.className = 'hit-card__description';
        description.dataset.hitDescription = '';
        description.textContent = item.description || '';

        const price = document.createElement('p');
        price.className = 'hit-card__price';
        price.dataset.hitPrice = '';
        price.textContent = priceText;

        const actions = document.createElement('div');
        actions.className = 'hit-card__actions';
        item.variants.forEach((variant) => {
          actions.append(createAddButton('hit-card__add', item, variant));
        });

        body.append(title, description, price, actions);
        article.append(media, body);
        return article;
      });

      list.replaceChildren(...cards);
    }

    function renderMenu() {
      const root = document.querySelector('[data-menu-accordion]');
      if (!root) return;

      const accordion = document.createElement('div');
      accordion.className = 'menu-accordion__list';

      catalog.categories().forEach((category) => {
        const categoryItems = catalog.itemsInCategory(category.id);
        const triggerId = `menu-category-${category.id}`;
        const panelId = `menu-panel-${category.id}`;
        const expanded = category.id === 'shawarma';

        const wrapper = document.createElement('div');
        wrapper.className = 'menu-accordion__item';

        const heading = document.createElement('h3');
        heading.className = 'menu-accordion__heading';

        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'menu-accordion__trigger';
        button.id = triggerId;
        button.setAttribute('aria-expanded', String(expanded));
        button.setAttribute('aria-controls', panelId);

        const label = document.createElement('span');
        label.className = 'menu-accordion__label';
        label.textContent = category.name;

        const icon = document.createElement('span');
        icon.className = 'menu-accordion__icon';
        icon.setAttribute('aria-hidden', 'true');
        icon.innerHTML =
          '<svg viewBox="0 0 20 20" width="18" height="18" focusable="false"><path d="m4 7 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

        button.append(label, icon);

        const panel = document.createElement('div');
        panel.className = 'menu-accordion__panel';
        panel.id = panelId;
        panel.setAttribute('role', 'region');
        panel.setAttribute('aria-labelledby', triggerId);
        panel.hidden = !expanded;

        const list = document.createElement('ul');
        list.className = 'menu-list';

        categoryItems.forEach((menuItem) => {
          const row = document.createElement('li');
          row.className = 'menu-item';
          row.dataset.itemId = menuItem.id;

          const info = document.createElement('div');
          info.className = 'menu-item__info';

          const name = document.createElement('span');
          name.className = 'menu-item__name';
          name.textContent = menuItem.name;
          info.append(name);

          if (menuItem.description) {
            const description = document.createElement('p');
            description.className = 'menu-item__description';
            description.dataset.menuDescription = '';
            description.textContent = menuItem.description;
            info.append(description);
          }

          const actions = document.createElement('div');
          actions.className = 'menu-item__actions';

          const isAddon = catalog.isAddon(menuItem);
          menuItem.variants.forEach((variant) => {
            if (isAddon) {
              const price = document.createElement('span');
              price.className = 'menu-item__price';
              price.textContent = catalog.formatPrice(variant.price);
              actions.append(price);
            } else {
              actions.append(createAddButton('menu-item__add', menuItem, variant));
            }
          });

          row.append(info, actions);
          list.append(row);
        });

        panel.append(list);

        if (category.id === 'addons') {
          const note = document.createElement('p');
          note.className = 'menu-addons-note';
          note.textContent = 'Добавки выбираются в корзине — отдельно для каждого блюда.';
          panel.append(note);
        }

        heading.append(button);
        wrapper.append(heading, panel);
        accordion.append(wrapper);

        button.addEventListener('click', () => {
          const next = button.getAttribute('aria-expanded') !== 'true';
          button.setAttribute('aria-expanded', String(next));
          panel.hidden = !next;
        });
      });

      root.replaceChildren(accordion);
      initAccordionKeyboard(accordion);
    }

    function renderAddons() {
      const list = document.querySelector('[data-addons-list]');
      if (!list) return;

      const rows = catalog.addons().map((addon) => {
        const row = document.createElement('li');
        row.className = 'addons__item';
        row.dataset.itemId = addon.id;

        const name = document.createElement('span');
        name.className = 'addons__item-name';
        name.textContent = addon.name;

        const price = document.createElement('span');
        price.className = 'addons__price';
        price.textContent = catalog.formatPrice(addon.price);

        row.append(name, price);
        return row;
      });

      list.replaceChildren(...rows);
    }

    renderHits();
    renderMenu();
    renderAddons();
  }

  function initNav() {
    const toggle = document.querySelector('[data-nav-toggle]');
    const nav = toggle ? document.getElementById(toggle.getAttribute('aria-controls')) : null;
    if (!toggle || !nav) return;

    const header = toggle.closest('.site-header');
    const navParent = nav.parentElement;
    const desktopQuery = window.matchMedia('(min-width: 769px)');

    function isOpen() {
      return toggle.getAttribute('aria-expanded') === 'true';
    }

    function setOpen(open) {
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? 'Закрыть меню' : 'Открыть меню');
      nav.classList.toggle('is-open', open);
    }

    function placeNav() {
      // В мобильной разметке меню идёт сразу после бургера, чтобы Tab попадал в него.
      if (desktopQuery.matches) navParent.prepend(nav);
      else toggle.after(nav);
    }

    toggle.addEventListener('click', () => {
      setOpen(!isOpen());
    });

    nav.addEventListener('click', (event) => {
      const link = event.target instanceof Element ? event.target.closest('a') : null;
      if (!link) return;
      setOpen(false);
      const href = link.getAttribute('href') || '';
      if (!href.startsWith('#') || href.length < 2) return;
      const target = document.getElementById(href.slice(1));
      if (!target) return;
      if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
      target.focus({ preventScroll: true });
    });

    if (header) {
      header.addEventListener('focusout', (event) => {
        if (!isOpen()) return;
        const next = event.relatedTarget;
        if (next instanceof Node && !header.contains(next)) setOpen(false);
      });
    }

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !event.defaultPrevented && isOpen()) {
        setOpen(false);
        toggle.focus();
      }
    });

    document.addEventListener('click', (event) => {
      if (isOpen() && event.target instanceof Element && !event.target.closest('.site-header')) {
        setOpen(false);
      }
    });

    desktopQuery.addEventListener('change', (event) => {
      if (event.matches) setOpen(false);
      placeNav();
    });

    placeNav();
  }

  function initFonts() {
    const root = document.documentElement;
    if (!root.classList.contains('fonts-loading')) return;

    const reveal = () => root.classList.remove('fonts-loading');
    if (!document.fonts || typeof document.fonts.load !== 'function') {
      reveal();
      return;
    }

    const sample = 'Стамбул Aa 0 ₽';
    Promise.all([
      document.fonts.load('700 16px Oswald', sample),
      document.fonts.load('600 16px Caveat', sample),
      document.fonts.load('400 16px Manrope', sample),
    ])
      .then(() => document.fonts.ready)
      .then(reveal, reveal);
  }

  if (!hasUsableData) {
    renderDataError(dataErrors);
    initFonts();
    return;
  }

  applyConfig();
  initMenu();
  initNav();
  initFonts();
})();
