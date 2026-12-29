'use strict';

/*
 * Модуль разбора Файла данных заведения.
 *
 * Принимает текст прайс-листа (как есть или в служебной JS-обёртке
 * window.STAMBUL_DATA = `...`;) и возвращает { data, errors, usable }:
 * data — прежние доменные данные (config, menu, catalog) или null,
 * если файл с ошибками; errors — список { line, message, hint } с номерами
 * строк реального файла; usable — true, когда данные пригодны к показу.
 * Разбор никогда не выбрасывает исключение.
 *
 * При загрузке скрипта результат разбора window.STAMBUL_DATA (или ошибка,
 * если текста данных нет) всегда сохраняется в window.STAMBUL_DATA_RESULT,
 * а совместимые публичные данные — в window.STAMBUL_CONFIG, window.STAMBUL_MENU
 * и window.STAMBUL_CATALOG. window.STAMBUL_DATA_PARSER = { parse, contactLabels }.
 */
(function () {
  const IMAGE_REGISTRY = Object.freeze({
    'hit-classic.webp': Object.freeze({
      src: 'assets/img/hit-classic.webp',
      width: 1000,
      height: 571,
      alt: 'Шаурма классическая, разрезанная пополам, на деревянной доске',
    }),
    'hit-cheese.jpg': Object.freeze({
      src: 'assets/img/hit-cheese.jpg',
      width: 490,
      height: 736,
      alt: 'Шаурма в сырном лаваше, разрезанная пополам, на деревянной доске',
    }),
    'hit-gyro.jpg': Object.freeze({
      src: 'assets/img/hit-gyro.jpg',
      width: 800,
      height: 800,
      alt: 'Гиро на тарелке крупным планом',
    }),
    'hit-danar.jpg': Object.freeze({
      src: 'assets/img/hit-danar.jpg',
      width: 736,
      height: 552,
      alt: 'Данар, разрезанный пополам, на деревянной доске',
    }),
  });

  const KNOWN_CATEGORY_IDS = Object.freeze({
    'Шаурма': 'shawarma',
    'Блюда': 'dishes',
    'Сендвичи и снеки': 'snacks',
    'Напитки и соусы': 'drinks',
    'Добавки': 'addons',
  });

  const KNOWN_ITEM_IDS = Object.freeze({
    'Шаурма классическая': 'shawarma-classic',
    'Шаурма в сырном лаваше': 'shawarma-cheese-lavash',
    'Шаурма три сыра': 'shawarma-three-cheeses',
    'Шаурма вегетарианская': 'shawarma-vegetarian',
    'Шаурма в пите': 'shawarma-pita',
    'Шаурма турецкая': 'shawarma-turkish',
    'Гиро': 'gyro',
    'Фахитос': 'fajitos',
    'Данар': 'danar',
    '«Скепасти»': 'skepasti',
    'Сендвич с курицей': 'sandwich-chicken',
    'Сендвич с наггетсами': 'sandwich-nuggets',
    'Хот-дог в лаваше': 'hotdog-lavash',
    'Хот-дог в булочке': 'hotdog-bun',
    'Хот-дог по-французски': 'hotdog-french',
    'Наггетсы': 'nuggets',
    'Картофель фри': 'fries',
    'Сырные шарики': 'cheese-balls',
    'Луковые кольца': 'onion-rings',
    'Чай': 'tea',
    'Кофе': 'coffee',
    'Соусы': 'sauces',
    'Огурцы': 'addon-cucumbers',
    'Грибы': 'addon-mushrooms',
    'Сыр': 'addon-cheese',
    'Халапеньо': 'addon-jalapeno',
  });

  const KNOWN_VARIANT_IDS = Object.freeze({
    'Большая': 'large',
    'Маленькая': 'small',
    '6 шт.': 'pcs-6',
    '9 шт.': 'pcs-9',
  });

  const CONTACT_FIELDS = Object.freeze([
    Object.freeze({ key: 'name', label: 'Название', required: true }),
    Object.freeze({ key: 'phone', label: 'Телефон', required: true }),
    Object.freeze({ key: 'whatsapp', label: 'WhatsApp', required: false }),
    Object.freeze({ key: 'telegramUsername', label: 'Telegram', required: false }),
    Object.freeze({ key: 'maxProfileUrl', label: 'MAX', required: false }),
    Object.freeze({ key: 'address', label: 'Адрес', required: true }),
    Object.freeze({ key: 'hours', label: 'Часы', required: true }),
  ]);

  const CONTACT_FIELDS_BY_NAME = new Map(
    CONTACT_FIELDS.map((field) => [field.label.toLowerCase(), field]),
  );

  const CONTACT_LABELS = Object.freeze(
    Object.fromEntries(CONTACT_FIELDS.map((field) => [field.key, field.label])),
  );

  const CONTACT_FIELD_LIST = CONTACT_FIELDS.map((field) => field.label).join(', ');

  const TRANSLITERATION = Object.freeze({
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh',
    з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o',
    п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts',
    ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu',
    я: 'ya', і: 'i', ї: 'yi', є: 'ye', ґ: 'g',
  });

  function hasOwn(object, key) {
    return Object.prototype.hasOwnProperty.call(object, key);
  }

  function normalizeSpaces(value) {
    return String(value).replace(/\s+/g, ' ').trim();
  }

  function nameKey(value) {
    return normalizeSpaces(value).toLowerCase();
  }

  function slugify(value) {
    const text = normalizeSpaces(value).toLowerCase();
    let result = '';
    for (const char of text) {
      if (hasOwn(TRANSLITERATION, char)) {
        result += TRANSLITERATION[char];
      } else if (/[a-z0-9]/.test(char)) {
        result += char;
      } else {
        result += '-';
      }
    }
    result = result.replace(/-+/g, '-').replace(/^-|-$/g, '');
    if (result) return result;
    const codepoints = Array.from(text)
      .map((char) => char.codePointAt(0).toString(36))
      .join('-');
    return `id-${codepoints || 'empty'}`;
  }

  function knownIdFor(knownIds, value) {
    const normalized = normalizeSpaces(value);
    return hasOwn(knownIds, normalized) ? knownIds[normalized] : null;
  }

  function categoryIdFor(name) {
    const normalized = normalizeSpaces(name);
    const known = knownIdFor(KNOWN_CATEGORY_IDS, normalized);
    if (known !== null) return known;
    if (nameKey(normalized) === 'добавки') return 'addons';
    return slugify(normalized);
  }

  function itemIdFor(name, categoryId) {
    const normalized = normalizeSpaces(name);
    const known = knownIdFor(KNOWN_ITEM_IDS, normalized);
    if (known !== null) return known;
    const slug = slugify(normalized);
    return categoryId === 'addons' ? `addon-${slug}` : slug;
  }

  function variantIdFor(label) {
    const normalized = normalizeSpaces(label);
    const known = knownIdFor(KNOWN_VARIANT_IDS, normalized);
    return known !== null ? known : slugify(normalized);
  }

  function parsePrice(raw) {
    const cleaned = String(raw).replace(/[\s\u00A0\u202F\u2007]/g, '').replace(/₽/g, '');
    if (!/^\d+$/.test(cleaned)) return null;
    const value = Number(cleaned);
    return Number.isSafeInteger(value) ? value : null;
  }

  function isWrapperMarker(trimmed) {
    return /^===\s*(?:НАЧАЛО|КОНЕЦ)\s+ФАЙЛА\s+ДАННЫХ(?:\s|—|$).*===$/i.test(trimmed);
  }

  function indentationOf(raw) {
    const expanded = raw.replace(/\t/g, '    ');
    const match = /^ */.exec(expanded);
    return match ? match[0].length : 0;
  }

  function unwrapInput(input) {
    let source = input;
    if (source.charCodeAt(0) === 0xFEFF) source = source.slice(1);
    const match = /window\.STAMBUL_DATA\s*=\s*`([\s\S]*)`\s*;?/.exec(source);
    if (!match) return { text: source, baseLine: 1 };
    const backtickIndex = source.indexOf('`', match.index);
    const prefix = source.slice(0, backtickIndex);
    let newlines = 0;
    for (let index = 0; index < prefix.length; index += 1) {
      if (prefix[index] === '\n') newlines += 1;
    }
    return { text: match[1], baseLine: newlines + 1 };
  }

  function parseYesNo(value, line, { label, yesHint, noHint, addError }) {
    const normalized = normalizeSpaces(value).toLowerCase();
    if (normalized === 'да') return true;
    if (normalized === 'нет') return false;
    addError(
      line,
      `Неверное значение поля «${label}»: «${String(value).trim()}»`,
      `Напишите «${label}: да», ${yesHint}, или «${label}: нет», ${noHint}.`,
    );
    return null;
  }

  const ITEM_FIELD_HANDLERS = Object.freeze({
    'описание': ({ item, value }) => {
      item.description = String(value).trim();
    },
    'фото': ({ item, value, line, addError }) => {
      item.photoSpecified = true;
      const filename = String(value).trim();
      item.photoError = false;
      if (!filename) {
        item.image = null;
        item.photoError = true;
        addError(
          line,
          'Не указано имя файла фото',
          `Напишите имя файла из внутреннего реестра (${Object.keys(IMAGE_REGISTRY).join(', ')}) или обратитесь к разработчику.`,
        );
        return;
      }
      const registered = IMAGE_REGISTRY[filename];
      if (!registered) {
        item.image = null;
        item.photoError = true;
        addError(
          line,
          `Неизвестное фото «${filename}»`,
          `Используйте имя файла из внутреннего реестра (${Object.keys(IMAGE_REGISTRY).join(', ')}); чтобы добавить новое фото, обратитесь к разработчику.`,
        );
        return;
      }
      item.image = {
        src: registered.src,
        width: registered.width,
        height: registered.height,
        alt: registered.alt,
      };
    },
    'хит': ({ item, value, line, addError }) => {
      const isHit = parseYesNo(value, line, {
        label: 'Хит',
        yesHint: 'чтобы показать позицию в Хитах меню',
        noHint: 'чтобы скрыть её из Хитов меню',
        addError,
      });
      if (isHit === null) return;
      item.isHit = isHit;
      item.hitLine = isHit ? line : null;
    },
    'скрыто': ({ item, value, line, addError }) => {
      const hidden = parseYesNo(value, line, {
        label: 'Скрыто',
        yesHint: 'чтобы временно скрыть позицию',
        noHint: 'чтобы вернуть её в меню',
        addError,
      });
      if (hidden === null) return;
      item.hidden = hidden;
    },
  });

  function handleContactLine(trimmed, line, entries, addError) {
    const colonIndex = trimmed.indexOf(':');
    if (colonIndex === -1) {
      addError(
        line,
        `Не удалось разобрать строку «${trimmed}»`,
        'В разделе контактов каждая строка должна иметь вид «Поле: значение».',
      );
      return;
    }
    const rawKey = normalizeSpaces(trimmed.slice(0, colonIndex));
    const value = trimmed.slice(colonIndex + 1).trim();
    const field = CONTACT_FIELDS_BY_NAME.get(rawKey.toLowerCase());
    if (!field) {
      addError(
        line,
        `Неизвестное поле «${rawKey}» в разделе контактов`,
        `Допустимые поля: ${CONTACT_FIELD_LIST}.`,
      );
      return;
    }
    if (entries.has(field.key)) {
      addError(
        line,
        `Поле «${field.label}» уже указано в разделе контактов`,
        `Оставьте в разделе контактов только одну строку «${field.label}: ...».`,
      );
      return;
    }
    entries.set(field.key, { value, line });
  }

  function parseContactsConfig({ contactsSeen, contactsLine, entries, addError }) {
    if (!contactsSeen) {
      addError(
        1,
        'Не найден раздел «=== КОНТАКТЫ ===»',
        'Добавьте раздел контактов с обязательными полями: Название, Телефон, Адрес, Часы.',
      );
      return null;
    }

    CONTACT_FIELDS.filter((field) => field.required).forEach(({ key, label }) => {
      const entry = entries.get(key);
      if (!entry) {
        addError(
          contactsLine,
          `Не заполнено обязательное поле «${label}» в разделе контактов`,
          `Добавьте строку «${label}: ...» в раздел «=== КОНТАКТЫ ===».`,
        );
      } else if (!normalizeSpaces(entry.value)) {
        addError(
          entry.line,
          `Не заполнено обязательное поле «${label}»`,
          `Впишите значение после двоеточия в строке «${label}: ...».`,
        );
      }
    });

    const rawValue = (field) => {
      const entry = entries.get(field);
      return entry ? String(entry.value).trim() : '';
    };
    const whatsappRaw = rawValue('whatsapp');
    const whatsappDigits = whatsappRaw.replace(/\D/g, '');
    if (whatsappRaw && !whatsappDigits) {
      const entry = entries.get('whatsapp');
      addError(
        entry ? entry.line : contactsLine,
        'В номере WhatsApp нет цифр',
        'Впишите номер, например: +7 989 143-37-75, или оставьте поле пустым.',
      );
    }

    return {
      name: rawValue('name'),
      phone: rawValue('phone'),
      whatsapp: whatsappDigits ? `+${whatsappDigits}` : '',
      telegramUsername: rawValue('telegramUsername').replace(/^@+/, '').trim(),
      maxProfileUrl: rawValue('maxProfileUrl'),
      address: rawValue('address'),
      hours: rawValue('hours'),
    };
  }

  function buildMenuData(categories, itemBuilders) {
    const visibleItemBuilders = itemBuilders.filter((builder) => !builder.hidden);
    return {
      categories,
      hits: visibleItemBuilders
        .filter((builder) => builder.isHit)
        .map((builder) => builder.id),
      items: visibleItemBuilders.map((builder) => {
        const item = {
          id: builder.id,
          category: builder.categoryId,
          name: builder.name,
        };
        if (builder.description) item.description = builder.description;
        if (builder.image) item.image = { ...builder.image };
        item.variants = builder.variants.map((variant) => ({
          id: variant.id,
          label: variant.label,
          price: variant.price,
        }));
        return item;
      }),
    };
  }

  function createMenuParser(addError) {
    const knownItemNameKeys = new Set(Object.keys(KNOWN_ITEM_IDS).map(nameKey));
    const knownVariantLabelKeys = new Set(Object.keys(KNOWN_VARIANT_IDS).map(nameKey));

    const categories = [];
    const categoryIds = new Map();
    const categoryNames = new Map();
    const itemBuilders = [];
    const itemIds = new Map();
    const itemNames = new Map();

    let currentCategory = null;
    let currentItem = null;
    let hasAddonsSection = false;

    function finalizeItem() {
      if (!currentItem) return;
      const item = currentItem;
      currentItem = null;
      if (item.skip) return;
      if (item.variants.length === 0) {
        addError(
          item.line,
          `У позиции «${item.name}» не указана цена`,
          'Добавьте строку «Название: цена» или вложенные строки вариантов «Подпись: цена».',
        );
      }
      if (item.isHit && !item.image) {
        if (!item.photoSpecified) {
          addError(
            item.hitLine || item.line,
            `Позиция «${item.name}» отмечена как хит, но у неё нет фото`,
            `Отметьте хитом только позицию с известным фото из строки «Фото:». Чтобы добавить фото для «${item.name}», обратитесь к разработчику.`,
          );
        } else if (!item.photoError) {
          addError(
            item.hitLine || item.line,
            `Позиция «${item.name}» отмечена как хит, но её фото не найдено`,
            'Отметьте хитом только позицию с известным фото из строки «Фото:» или обратитесь к разработчику, чтобы добавить фото.',
          );
        }
      }
    }

    function createItemBuilder({ name, line, indent, category, multiVariant }) {
      const normalizedName = normalizeSpaces(name);
      const builder = {
        id: itemIdFor(normalizedName, category.id),
        categoryId: category.id,
        name: normalizedName,
        line,
        headerIndent: indent,
        multiVariant,
        hasIndentedVariant: false,
        variants: [],
        variantIds: new Set(),
        description: '',
        isHit: false,
        hitLine: null,
        hidden: false,
        image: null,
        photoSpecified: false,
        photoError: false,
        skip: false,
      };

      const key = nameKey(normalizedName);
      if (!normalizedName) {
        addError(
          line,
          'Не указано название позиции',
          'Напишите название позиции перед двоеточием или на отдельной строке.',
        );
        builder.skip = true;
        return builder;
      }
      if (itemNames.has(key)) {
        addError(
          line,
          `Позиция «${normalizedName}» уже указана в меню`,
          'Удалите повторяющуюся позицию или переименуйте её, чтобы названия не повторялись.',
        );
        builder.skip = true;
        return builder;
      }
      if (itemIds.has(builder.id)) {
        addError(
          line,
          `Идентификатор позиции «${builder.id}» уже занят`,
          `Переименуйте позицию «${normalizedName}», чтобы её идентификатор не совпадал с «${itemIds.get(builder.id)}».`,
        );
        builder.skip = true;
        return builder;
      }

      itemNames.set(key, line);
      itemIds.set(builder.id, normalizedName);
      itemBuilders.push(builder);
      return builder;
    }

    function addVariant(builder, { id, label, price, line }) {
      if (builder.skip) return;
      if (builder.variantIds.has(id)) {
        addError(
          line,
          `Вариант «${label || 'без подписи'}» уже указан у позиции «${builder.name}»`,
          'У каждой позиции подписи вариантов должны быть разными.',
        );
        return;
      }
      builder.variantIds.add(id);
      builder.variants.push({ id, label, price });
    }

    function readPrice(raw, line, context) {
      const price = parsePrice(raw);
      if (price === null) {
        addError(
          line,
          `Неверная цена «${String(raw).trim()}» ${context}`,
          'Цена должна быть целым неотрицательным числом рублей — например, 300 или 300 ₽.',
        );
        return 0;
      }
      return price;
    }

    function applyItemField(fieldName, value, line) {
      if (!currentItem) {
        addError(
          line,
          `Поле «${fieldName}» указано вне позиции`,
          'Сначала напишите название позиции, а затем укажите её описание, фото, отметку хита или скрытие.',
        );
        return;
      }
      ITEM_FIELD_HANDLERS[fieldName]({
        item: currentItem,
        value,
        line,
        addError,
      });
    }

    function handleCategoryLine(trimmed, line) {
      finalizeItem();
      const heading = normalizeSpaces(trimmed.slice(1));
      if (!heading) {
        addError(
          line,
          'Пустое название категории',
          'Напишите название категории после знака «#», например: «# Шаурма».',
        );
        currentCategory = null;
        return;
      }
      const key = nameKey(heading);
      if (categoryNames.has(key)) {
        addError(
          line,
          `Категория «${heading}» уже указана в меню`,
          'Удалите повторяющийся заголовок или переименуйте категорию.',
        );
        currentCategory = null;
        return;
      }
      const id = categoryIdFor(heading);
      if (categoryIds.has(id)) {
        addError(
          line,
          `Идентификатор категории «${id}» уже занят`,
          `Переименуйте категорию «${heading}», чтобы её идентификатор не совпадал с «${categoryIds.get(id)}».`,
        );
        currentCategory = null;
        return;
      }
      const category = { id, name: heading };
      categories.push(category);
      categoryIds.set(id, heading);
      categoryNames.set(key, line);
      if (key === 'добавки') hasAddonsSection = true;
      currentCategory = category;
    }

    function handleLine(trimmed, line, indent, hadBlankBefore) {
      if (trimmed.startsWith('#')) {
        handleCategoryLine(trimmed, line);
        return;
      }

      const colonIndex = trimmed.indexOf(':');
      if (colonIndex === -1) {
        finalizeItem();
        if (!currentCategory) {
          addError(
            line,
            `Позиция «${trimmed}» указана вне раздела`,
            'Добавьте перед позицией заголовок категории, например «# Шаурма».',
          );
          return;
        }
        const builder = createItemBuilder({
          name: trimmed,
          line,
          indent,
          category: currentCategory,
          multiVariant: true,
        });
        currentItem = builder;
        return;
      }

      const rawKey = trimmed.slice(0, colonIndex);
      const rawValue = trimmed.slice(colonIndex + 1);
      const key = normalizeSpaces(rawKey);
      const fieldName = key.toLowerCase();

      if (hasOwn(ITEM_FIELD_HANDLERS, fieldName)) {
        applyItemField(fieldName, rawValue, line);
        return;
      }

      if (!currentCategory) {
        addError(
          line,
          `Позиция «${key || 'без названия'}» указана вне раздела`,
          'Добавьте перед позицией заголовок категории, например «# Шаурма».',
        );
        return;
      }

      if (
        currentItem &&
        !currentItem.multiVariant &&
        indent > currentItem.headerIndent &&
        !hadBlankBefore
      ) {
        const keyLookup = nameKey(key);
        const isKnownNextItem =
          knownItemNameKeys.has(keyLookup) && keyLookup !== nameKey(currentItem.name);
        if (!isKnownNextItem) {
          addError(
            line,
            `Неизвестное поле «${key || 'без названия'}» у позиции «${currentItem.name}»`,
            'У позиции с одной ценой можно указать только «Описание:», «Фото:», «Хит:» и «Скрыто:». Для вариантов напишите название позиции без цены и вложенные строки «Подпись: цена».',
          );
          return;
        }
      }

      let isVariantLine = false;
      if (currentItem && currentItem.multiVariant) {
        const keyLookup = nameKey(key);
        const isKnownItemName =
          knownItemNameKeys.has(keyLookup) && keyLookup !== nameKey(currentItem.name);
        const isKnownVariantLabel = knownVariantLabelKeys.has(keyLookup);
        if (isKnownItemName) {
          isVariantLine = false;
        } else if (isKnownVariantLabel) {
          isVariantLine = true;
        } else if (indent > currentItem.headerIndent) {
          isVariantLine = true;
        } else if (!currentItem.hasIndentedVariant && !hadBlankBefore) {
          isVariantLine = true;
        }
      }

      if (isVariantLine) {
        const label = normalizeSpaces(key);
        if (!label) {
          addError(
            line,
            'Не указана подпись варианта',
            'Напишите подпись варианта перед двоеточием, например: «Большая: 300».',
          );
          return;
        }
        const price = readPrice(
          rawValue,
          line,
          `у варианта «${label}» позиции «${currentItem.name}»`,
        );
        if (indent > currentItem.headerIndent) currentItem.hasIndentedVariant = true;
        addVariant(currentItem, {
          id: variantIdFor(label),
          label,
          price,
          line,
        });
        return;
      }

      finalizeItem();
      const name = normalizeSpaces(key);
      const price = readPrice(rawValue, line, `у позиции «${name || 'без названия'}»`);
      const builder = createItemBuilder({
        name,
        line,
        indent,
        category: currentCategory,
        multiVariant: false,
      });
      currentItem = builder;
      addVariant(builder, { id: 'standard', label: '', price, line });
    }

    function resetSection() {
      finalizeItem();
      currentCategory = null;
    }

    return {
      handleLine,
      finalizeItem,
      resetSection,
      hasAddonsSection: () => hasAddonsSection,
      buildMenu: () => buildMenuData(categories, itemBuilders),
    };
  }

  function buildCatalog(menu) {
    const catalogModule = window.STAMBUL_CATALOG_MODULE;
    return catalogModule && typeof catalogModule.create === 'function'
      ? catalogModule.create(menu)
      : null;
  }

  function parseDataUnsafe(input) {
    const errors = [];

    function addError(line, message, hint) {
      errors.push({ line, message, hint });
    }

    if (typeof input !== 'string') {
      return {
        data: null,
        errors: [
          {
            line: 1,
            message: 'Не удалось прочитать Файл данных',
            hint: 'Убедитесь, что файл сохранён в UTF-8 и служебные строки не удалены.',
          },
        ],
      };
    }

    const unwrapped = unwrapInput(input);
    const lines = unwrapped.text.replace(/\r\n?/g, '\n').split('\n');
    const baseLine = unwrapped.baseLine;

    let section = null;
    let menuSeen = false;
    let menuLine = 1;
    let contactsSeen = false;
    let contactsLine = 1;
    const contactsRaw = new Map();
    const menuParser = createMenuParser(addError);

    let sawBlankSinceLastContent = false;

    for (let index = 0; index < lines.length; index += 1) {
      const raw = lines[index];
      const line = baseLine + index;
      const trimmed = raw.trim();
      if (!trimmed) {
        sawBlankSinceLastContent = true;
        continue;
      }
      if (isWrapperMarker(trimmed)) continue;
      const hadBlankBefore = sawBlankSinceLastContent;
      sawBlankSinceLastContent = false;

      const sectionMatch = /^===\s*(.+?)\s*===$/.exec(trimmed);
      if (sectionMatch) {
        menuParser.resetSection();
        const sectionName = normalizeSpaces(sectionMatch[1]).toUpperCase();
        if (sectionName === 'МЕНЮ') {
          if (menuSeen) {
            addError(line, 'Раздел «=== МЕНЮ ===» указан повторно', 'Оставьте в файле только один раздел меню.');
            section = null;
          } else {
            menuSeen = true;
            menuLine = line;
            section = 'menu';
          }
        } else if (sectionName === 'КОНТАКТЫ') {
          if (contactsSeen) {
            addError(
              line,
              'Раздел «=== КОНТАКТЫ ===» указан повторно',
              'Оставьте в файле только один раздел контактов.',
            );
            section = null;
          } else {
            contactsSeen = true;
            contactsLine = line;
            section = 'contacts';
          }
        } else {
          addError(
            line,
            `Неизвестный раздел «${normalizeSpaces(sectionMatch[1])}»`,
            'Допустимы только разделы «=== КОНТАКТЫ ===» и «=== МЕНЮ ===».',
          );
          section = null;
        }
        continue;
      }

      if (!section) {
        addError(
          line,
          `Строка «${trimmed}» вне раздела`,
          'Сначала укажите заголовок раздела «=== МЕНЮ ===» (или «=== КОНТАКТЫ ===»).',
        );
        continue;
      }

      if (section === 'contacts') {
        handleContactLine(trimmed, line, contactsRaw, addError);
      } else {
        menuParser.handleLine(trimmed, line, indentationOf(raw), hadBlankBefore);
      }
    }

    menuParser.finalizeItem();

    if (!menuSeen) {
      addError(
        1,
        'Не найден раздел «=== МЕНЮ ===»',
        'Добавьте строку «=== МЕНЮ ===» и обязательный раздел «# Добавки».',
      );
    } else if (!menuParser.hasAddonsSection()) {
      addError(
        menuLine,
        'В меню нет раздела «# Добавки»',
        'Добавьте заголовок «# Добавки» — этот раздел служебный, его нельзя переименовывать или удалять.',
      );
    }

    const config = parseContactsConfig({
      contactsSeen,
      contactsLine,
      entries: contactsRaw,
      addError,
    });

    if (errors.length > 0) {
      errors.sort((first, second) => first.line - second.line);
      return { data: null, errors };
    }

    const menu = menuParser.buildMenu();
    return { data: { config, menu, catalog: buildCatalog(menu) }, errors };
  }

  function normalizeError(error) {
    return {
      line: error && Number.isInteger(error.line) && error.line > 0 ? error.line : 1,
      message:
        error && typeof error.message === 'string' && error.message.trim()
          ? error.message.trim()
          : 'Ошибка в Файле данных',
      hint:
        error && typeof error.hint === 'string' && error.hint.trim()
          ? error.hint.trim()
          : 'Проверьте строку с ошибкой и сохраните файл в UTF-8. Если не получается исправить самостоятельно, обратитесь к разработчику.',
    };
  }

  function parseData(input) {
    try {
      const result = parseDataUnsafe(input);
      const errors = Array.isArray(result && result.errors)
        ? result.errors.map(normalizeError)
        : [];
      const data = result && result.data && errors.length === 0 ? result.data : null;
      return { data, errors, usable: Boolean(data && errors.length === 0) };
    } catch (error) {
      return {
        data: null,
        errors: [
          {
            line: 1,
            message: 'Не удалось разобрать Файл данных',
            hint: 'Проверьте, что файл сохранён в UTF-8, служебные строки не удалены, а текст между ними не содержит лишних символов. Если не получается найти причину, обратитесь к разработчику.',
          },
        ],
        usable: false,
      };
    }
  }

  function initFromWindowData() {
    window.STAMBUL_DATA_PARSER = Object.freeze({
      parse: parseData,
      contactLabels: CONTACT_LABELS,
    });

    const result = parseData(window.STAMBUL_DATA);
    window.STAMBUL_DATA_RESULT = result;

    if (result.data) {
      window.STAMBUL_CONFIG = result.data.config;
      window.STAMBUL_MENU = result.data.menu;
      window.STAMBUL_CATALOG = result.data.catalog;
      return;
    }

    window.STAMBUL_CONFIG = null;
    const emptyMenu = {
      categories: [],
      hits: [],
      items: [],
    };
    window.STAMBUL_MENU = emptyMenu;
    window.STAMBUL_CATALOG = buildCatalog(emptyMenu);
  }

  initFromWindowData();
})();
