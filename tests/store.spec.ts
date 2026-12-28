import { createHash } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, test as base } from '@playwright/test';
import type { APIRequestContext, Page, Response } from '@playwright/test';

const address = 'Учебный адрес, дом 20';
const secondRecipient = 'Тестовый получатель';
const emptyCart = 'В корзине пока пусто';
const orderPath = /^\/orders\/[0-9a-f-]+$/i;
const catalogIds = [
  'product-p01', 'product-p02', 'product-p03', 'product-p04', 'product-p05',
  'product-p06', 'product-p07', 'product-p08', 'product-p09', 'product-p10',
];

async function screenshot(page: Page, name: string) {
  const folder = process.env.LAB5_EVIDENCE_DIR;
  if (!folder || process.env.CI) return;
  await mkdir(folder, { recursive: true });
  await page.screenshot({path: join(folder, name + '.png'), fullPage: true, animations: 'disabled'});
}

function student() {
  const username = process.env.STUDENT_NAME?.trim();
  const group = process.env.STUDENT_GROUP?.trim();
  if (!username || !group) {
    throw new Error('Для запуска нужны STUDENT_NAME и STUDENT_GROUP.');
  }
  return { username, group };
}

function isApi(response: Response, method: string, route: string) {
  return response.request().method() === method &&
    new URL(response.url()).pathname === '/api/v1/' + route;
}

async function cartApi(request: APIRequestContext, identity: ReturnType<typeof student>) {
  const login = await request.post('/api/v1/auth/login', { data: identity });
  expect(login.ok(), 'Вход через API').toBe(true);
  const { access_token } = await login.json();
  const headers = { Authorization: 'Bearer ' + access_token };
  return {
    async read() {
      const response = await request.get('/api/v1/cart', { headers });
      expect(response.ok(), 'Чтение корзины через API').toBe(true);
      return await response.json() as { items: { product_id: string; quantity: number }[]; total: number };
    },
    async remove(id: string) {
      const response = await request.delete('/api/v1/cart/items/' + id, { headers });
      expect(response.ok(), 'Очистка созданной тестом позиции ' + id).toBe(true);
    },
    async logout() {
      await request.post('/api/v1/auth/logout', { headers });
    },
  };
}

async function login(page: Page, identity: ReturnType<typeof student>) {
  await page.goto('/');
  await page.getByRole('textbox', { name: 'ФИО' }).fill(identity.username);
  await page.getByRole('textbox', { name: 'Группа' }).fill(identity.group);
  await page.getByRole('button', { name: 'Войти в магазин' }).click();
  const profile = page.locator('header a[href="/profile"]');
  await expect(profile).toBeVisible();
  const profileText = (await profile.innerText()).replace(/\s+/g, ' ').trim();
  expect(profileText === identity.username + ' ' + identity.group, 'ФИО и группа совпадают с данными входа').toBe(true);
}

async function goCart(page: Page) {
  await page.getByRole('link', { name: 'Корзина', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Корзина', exact: true })).toBeVisible();
}

function quantity(page: Page, name: string) {
  return page.getByRole('spinbutton', { name: 'Количество: ' + name });
}

function money(page: Page, label: string) {
  return page.getByRole('complementary').locator('dt', { hasText: new RegExp('^' + label + '$') }).locator('+ dd');
}

async function history(page: Page) {
  await page.getByRole('link', { name: 'Мои заказы', exact: true }).click();
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Мои заказы', exact: true })).toBeVisible();
  const links = main.locator('a[href^="/orders/"]');
  const emptyHistory = main.getByText(/(?:пока\s+нет\s+заказов|заказов\s+пока\s+нет|нет\s+заказов)/i);
  await expect(links.first().or(emptyHistory.first())).toBeVisible();
  const hrefs = await links.evaluateAll(nodes => nodes.map(node => node.getAttribute('href') || ''));
  return hrefs.filter(value => orderPath.test(value));
}

async function readOrder(page: Page, expectedRecipient: string, otherRecipient?: string) {
  await expect(page.getByRole('heading', { name: 'Состав заказа', exact: true })).toBeVisible();
  const details = await page.locator('main .cart-layout').innerText();
  const items = (await page.locator('.order-item').allTextContents())
    .map(row => row.replace(/\s+/g, ' ').trim()).sort();
  const totals: Record<string, string> = {};
  for (const label of ['Товары', 'Скидка', 'Доставка', 'Итого']) {
    totals[label] = (await money(page, label).innerText()).replace(/\s+/g, ' ').trim();
  }
  return {
    path: new URL(page.url()).pathname,
    recipientMatches: details.includes(expectedRecipient),
    otherRecipientVisible: otherRecipient ? details.includes(otherRecipient) : false,
    addressMatches: details.includes(address),
    items,
    totals,
  };
}

async function purchase(page: Page, recipient: string) {
  await page.getByRole('textbox', { name: 'Имя получателя' }).fill(recipient);
  await page.getByRole('textbox', { name: 'Адрес доставки' }).fill(address);
  const response = page.waitForResponse(item => isApi(item, 'POST', 'orders'));
  await page.getByRole('button', { name: 'Оформить заказ' }).click();
  expect((await response).status(), 'Статус оформления заказа').toBe(201);
  await expect.poll(() => orderPath.test(new URL(page.url()).pathname), {
    message: 'Открылась страница заказа',
  }).toBe(true);
  return await readOrder(page, recipient);
}

function checkOrder(order: Awaited<ReturnType<typeof readOrder>>) {
  expect.soft(order.recipientMatches, 'Получатель совпадает').toBe(true);
  expect.soft(order.addressMatches, 'Адрес совпадает').toBe(true);
  expect.soft(order.items, 'Ровно две строки заказа').toHaveLength(2);
  expect.soft(order.items.find(row => row.includes('Кабель')), 'Цена и количество кабеля').toMatch(/2 шт\..*400,00.*800,00/);
  expect.soft(order.items.find(row => row.includes('Блокнот')), 'Цена и количество блокнота').toMatch(/1 шт\..*90,00.*90,00/);
  expect.soft(order.totals['Товары'], 'Стоимость товаров').toContain('890,00');
  expect.soft(order.totals['Скидка'], 'Скидка отсутствует').toMatch(/^[-−]?0,00/);
  expect.soft(order.totals['Доставка'], 'Стоимость доставки').toContain('300,00');
  expect.soft(order.totals['Итого'], 'Итог из карточки заказа').toContain('1 190,00');
}

function code(path: string) {
  return createHash('sha256').update(path).digest('hex').slice(0, 12);
}

const test = base.extend<{
  shop: { identity: ReturnType<typeof student>; addProducts: () => Promise<void> };
}>({
  shop: async ({ page, request }, use) => {
    const identity = student();
    let prepared = false;
    await use({
      identity,
      async addProducts() {
        await goCart(page);
        await expect(page.getByRole('heading', { name: emptyCart })).toBeVisible();
        prepared = true;
        await page.getByRole('link', { name: 'Каталог', exact: true }).click();
        await page.getByRole('link', { name: 'Кабель', exact: true }).click();
        await page.getByRole('spinbutton', { name: 'Количество', exact: true }).fill('2');
        await page.getByRole('button', { name: 'Добавить в корзину' }).click();
        await expect(page.getByRole('status')).toContainText('добавлено в корзину');
        await page.getByRole('link', { name: 'Каталог', exact: true }).click();
        await page.getByRole('button', { name: 'В корзину: Блокнот', exact: true }).click();
        await expect(page.getByRole('status')).toContainText('Блокнот');
        await goCart(page);
        await expect(quantity(page, 'Кабель')).toHaveValue('2');
        await expect(quantity(page, 'Блокнот')).toHaveValue('1');
      },
    });
    if (prepared) {
      const api = await cartApi(request, identity);
      try {
        const cart = await api.read();
        for (const row of cart.items) {
          if (['p01', 'p09'].includes(row.product_id)) {
            await api.remove(row.product_id);
          }
        }
        expect((await api.read()).items.length, 'Тестовые позиции удалены').toBe(0);
      } finally {
        await api.logout();
      }
    }
    const signOut = page.getByRole('button', {name:'Выйти', exact:true});
    if (await signOut.isVisible()) {
      await signOut.click();
      await expect(page.getByRole('button', {name:'Войти в магазин', exact:true})).toBeVisible();
    }
  },
});

test('T01 Вход, выход и повторный вход', async ({ page, shop }) => {
  await login(page, shop.identity);
  await page.getByRole('button', { name: 'Выйти' }).click();
  await expect(page.getByRole('textbox', { name: 'ФИО' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Войти в магазин' })).toBeVisible();
  await login(page, shop.identity);
  await test.step('Заголовок после повторного входа', async () => {
    await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveText('Учебная ошибка');
  });
  await screenshot(page, 'T01_Повторный_вход');
});

test('T02 Смена запроса без перезагрузки', async ({ page, shop }) => {
  await login(page, shop.identity);
  const cards = page.locator('article.product-card');
  await expect(cards).toHaveCount(10);
  const initial = await cards.evaluateAll(nodes => nodes.map(node => node.getAttribute('data-testid')).sort());
  expect(initial, 'Полный состав исходного каталога').toEqual(catalogIds);
  const origin = await page.evaluate(() => performance.timeOrigin);
  for (const [label, expectedId] of [['Кабель', 'product-p09'], ['Блокнот', 'product-p01']]) {
    await page.getByRole('textbox', { name: 'Поиск по названию' }).fill(label);
    await page.getByRole('button', { name: 'Найти', exact: true }).click();
    await expect(cards).toHaveCount(1);
    await expect(cards.and(page.getByTestId(expectedId))).toBeVisible();
    await screenshot(page, 'T02_' + label);
  }
  expect((await page.evaluate(() => performance.timeOrigin)) === origin, 'Страница не перезагрузилась').toBe(true);
});

test('T03 Две позиции и последовательное удаление', async ({ page, request, shop }) => {
  await login(page, shop.identity);
  await shop.addProducts();
  await expect(page.locator('main article')).toHaveCount(2);
  const cable = page.locator('main article').filter({has: page.getByRole('heading', {name:'Кабель', exact:true})});
  const notebook = page.locator('main article').filter({has: page.getByRole('heading', {name:'Блокнот', exact:true})});
  await expect(cable.getByText(/^800,00/)).toBeVisible();
  await expect(notebook.getByText(/^90,00.*\/ шт\./)).toBeVisible();
  await expect(money(page, 'Товары')).toContainText(/^890,00/);
  await expect(money(page, 'Доставка')).toContainText(/^300,00/);
  await expect(money(page, 'Итого')).toContainText(/1\s190,00/);
  await screenshot(page, 'T03_Корзина_до_удаления');
  await page.getByRole('button', { name: 'Удалить: Кабель', exact: true }).click();
  await expect(quantity(page, 'Кабель')).toHaveCount(0);
  await expect(quantity(page, 'Блокнот')).toHaveValue('1');
  await expect.soft(money(page, 'Товары'), 'Товары после удаления кабеля').toContainText(/^90,00/);
  await expect.soft(money(page, 'Итого'), 'Итог после удаления кабеля').toContainText(/^390,00/);
  await screenshot(page, 'T03_После_удаления_кабеля');
  await page.getByRole('button', { name: 'Удалить: Блокнот', exact: true }).click();
  await expect(page.getByRole('heading', { name: emptyCart })).toBeVisible();
  await screenshot(page, 'T03_Обе_строки_исчезли');
  const api = await cartApi(request, shop.identity);
  try {
    const remaining = await api.read();
    console.log('T03: после удаления UI пуст, на сервере позиций=' + remaining.items.length +
      ', итог в копейках=' + remaining.total);
    expect.soft(remaining.items.length, 'Удаление сохранилось на сервере').toBe(0);
  } finally {
    await api.logout();
  }
  await page.reload();
  await expect(page.getByRole('heading', { name: emptyCart }).or(page.locator('main article').first())).toBeVisible();
  await screenshot(page, 'T03_Корзина_после_перезагрузки');
  await expect(page.getByRole('heading', { name: emptyCart }), 'Корзина осталась пустой после обновления').toBeVisible();
});

test('T04 Отказ при адресе из пробелов', async ({ page, shop }) => {
  await login(page, shop.identity);
  const before = await history(page);
  await shop.addProducts();
  await page.getByRole('textbox', { name: 'Имя получателя' }).fill(shop.identity.username);
  await page.getByRole('textbox', { name: 'Адрес доставки' }).fill('   ');
  const response = page.waitForResponse(item => isApi(item, 'POST', 'orders'));
  await page.getByRole('button', { name: 'Оформить заказ' }).click();
  const status = (await response).status();
  console.log('T04: статус ответа=' + status);
  expect.soft(status, 'Некорректный адрес отклонён').toBe(400);
  await expect.soft(page.getByText(/Укажите получателя и адрес, добавьте товары/), 'Сообщение об отказе').toBeVisible();
  await screenshot(page, 'T04_Отказ_оформления');
  await expect.soft(quantity(page, 'Кабель')).toHaveValue('2');
  await expect.soft(quantity(page, 'Блокнот')).toHaveValue('1');
  const after = await history(page);
  expect(after.length === before.length && after.every(id => before.includes(id)), 'История не изменилась').toBe(true);
});

test('T05 Покупка двух кабелей и блокнота', async ({ page, shop }) => {
  await login(page, shop.identity);
  const before = await history(page);
  await shop.addProducts();
  const order = await purchase(page, shop.identity.username);
  await screenshot(page, 'T05_Открытый_заказ');
  expect.soft(!before.includes(order.path), 'Оформление создало новый идентификатор').toBe(true);
  checkOrder(order);
  await goCart(page);
  await expect(page.getByRole('heading', { name: emptyCart })).toBeVisible();
  await screenshot(page, 'T05_Корзина_после_покупки');
});

test('T06 Две покупки с одинаковым составом', async ({ page, shop }) => {
  await login(page, shop.identity);
  const before = await history(page);
  const first = await test.step('Покупка A и фиксация первой ссылки', async () => {
    await shop.addProducts();
    const order = await purchase(page, shop.identity.username);
    await screenshot(page, 'T06_Покупка_A');
    console.log('T06 A: ID=' + code(order.path) + ', получатель A совпал=' + order.recipientMatches);
    return order;
  });
  const second = await test.step('Покупка B с другим получателем', async () => {
    await shop.addProducts();
    const order = await purchase(page, secondRecipient);
    await screenshot(page, 'T06_Покупка_B');
    console.log('T06 B: ID=' + code(order.path) + ', получатель B совпал=' + order.recipientMatches);
    return order;
  });
  await test.step('Сверка истории по сохранённым ссылкам', async () => {
    const links = await history(page);
    const sameId = first.path === second.path;
    console.log('T06: один ID=' + sameId + ', заказов до=' + before.length + ', после=' + links.length);
    expect.soft(sameId, 'У покупок разные идентификаторы').toBe(false);
    expect.soft(!before.includes(first.path) && !before.includes(second.path), 'Оба идентификатора новые').toBe(true);
    expect.soft(links.length, 'В истории появились две записи').toBe(before.length + 2);
    expect.soft(first.items, 'Состав двух покупок совпадает').toEqual(second.items);
    for (const [alias, snapshot, recipient, other] of [
      ['A', first, shop.identity.username, secondRecipient],
      ['B', second, secondRecipient, shop.identity.username],
    ] as const) {
      const present = links.includes(snapshot.path);
      expect.soft(present, 'Заказ ' + alias + ' найден по своей ссылке').toBe(true);
      if (present) {
        await page.goto(snapshot.path);
        const reopened = await readOrder(page, recipient, other);
        await screenshot(page, 'T06_История_' + alias);
        console.log('T06: заказ ' + alias + ', свой получатель=' + reopened.recipientMatches +
          ', получатель другой покупки=' + reopened.otherRecipientVisible);
        expect.soft(reopened.recipientMatches, 'У заказа ' + alias + ' сохранился получатель').toBe(true);
        expect.soft(reopened.otherRecipientVisible, 'В заказе ' + alias + ' нет получателя второй покупки').toBe(false);
        expect.soft(reopened.items, 'Состав заказа ' + alias + ' сохранился').toEqual(snapshot.items);
        expect.soft(reopened.totals, 'Суммы заказа ' + alias + ' сохранились').toEqual(snapshot.totals);
      }
    }
  });
  checkOrder(first);
  checkOrder(second);
});
