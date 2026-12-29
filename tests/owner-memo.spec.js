'use strict';

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { test, expect } = require('@playwright/test');

const ROOT = path.resolve(__dirname, '..');
const MEMO_MD = path.join(ROOT, 'docs', 'owner-memo.md');
const MEMO_HTML = path.join(ROOT, 'docs', 'owner-memo.html');
const MEMO_PDF = path.join(ROOT, 'docs', 'owner-memo.pdf');

const REQUIRED_MEMO_CONTENT = [
  'js/data.js',
  '=== КОНТАКТЫ ===',
  '=== МЕНЮ ===',
  'UTF-8',
  'Фото:',
  '# Добавки',
  'Было:',
  'Стало:',
  'Описание:',
  'Скрыто: да',
  'Скрыто: нет',
  'Хит: да',
  'Хит: нет',
  'WhatsApp',
  'Telegram',
  'MAX',
  'index.html',
  'privacy.html',
  'Строка',
  'Как исправить',
  'Сомневаетесь',
  'проверю и опубликую',
  'служебн',
];

function pdfPageCount(buffer) {
  return (buffer.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length;
}

test.describe('Памятка владельцу', () => {
  test('текстовая и печатная версии содержат все обязательные разделы и примеры «было → стало»', () => {
    for (const file of [MEMO_MD, MEMO_HTML]) {
      const content = fs.readFileSync(file, 'utf8');
      for (const expected of REQUIRED_MEMO_CONTENT) {
        expect(content, `${path.basename(file)}: «${expected}»`).toContain(expected);
      }
      expect(content).toMatch(/было/i);
      expect(content).toMatch(/стало/i);
      expect(content).toMatch(/пришл(?:и|ите) файл/i);
      expect(content).toMatch(/→/);
    }
  });

  test('печатная версия A4 занимает ровно одну страницу в PDF', async ({ page }) => {
    await page.goto(pathToFileURL(MEMO_HTML).href);
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
    expect(pdfPageCount(pdf)).toBe(1);
    expect(fs.existsSync(MEMO_PDF)).toBe(true);
    expect(pdfPageCount(fs.readFileSync(MEMO_PDF))).toBe(1);
  });
});
