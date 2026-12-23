'use strict';

(function () {
  const config = window.STAMBUL_CONFIG || {};

  function normalizePhone(value) {
    const text = String(value || '').trim();
    const digits = text.replace(/\D/g, '');
    if (!digits) return '';
    return text.startsWith('+') ? `+${digits}` : digits;
  }

  function applyMeta(name) {
    if (!name) return;

    const title = `${name} — шаурма в Адыгейске`;
    const description = `Шаурмечная «${name}» в Адыгейске: шаурма, гиро, данар, сендвичи, снеки и напитки. Заказ без звонка через мессенджер.`;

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
      logo.setAttribute('aria-label', `${name} — в начало страницы`);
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

  function initNav() {
    const toggle = document.querySelector('[data-nav-toggle]');
    const nav = toggle ? document.getElementById(toggle.getAttribute('aria-controls')) : null;
    if (!toggle || !nav) return;

    const desktopQuery = window.matchMedia('(min-width: 769px)');

    function isOpen() {
      return toggle.getAttribute('aria-expanded') === 'true';
    }

    function setOpen(open) {
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? 'Закрыть меню' : 'Открыть меню');
      nav.classList.toggle('is-open', open);
    }

    toggle.addEventListener('click', () => {
      setOpen(!isOpen());
    });

    nav.addEventListener('click', (event) => {
      if (event.target.closest('a')) setOpen(false);
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && isOpen()) {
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
    });
  }

  applyConfig();
  initNav();
})();
