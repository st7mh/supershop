// ============================================================
// SUPERSHOOP - Server with Frontend, Backend, Telegram Bot
// ============================================================
// Все в одном файле для простоты.
// Запуск: node server.js
// Нужны переменные окружения (.env или Railway Variables):
//   DODO_API_KEY      - ключ от Dodo Payments
//   DODO_PRODUCT_ID   - id продукта-обертки в Dodo (PWYW)
//   TELEGRAM_TOKEN    - токен бота от BotFather
//   ADMIN_CHAT_ID     - твой Telegram chat_id (только ты управляешь ботом)
//   PUBLIC_URL        - публичный URL твоего сайта (например https://xxx.up.railway.app)
//   PORT              - порт (Railway сам ставит)
// ============================================================

import express from 'express';
import TelegramBot from 'node-telegram-bot-api';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { nanoid } from 'nanoid';
import fetch from 'node-fetch';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ---------- ENV ----------
const {
  DODO_API_KEY,
  DODO_PRODUCT_ID,
  TELEGRAM_TOKEN,
  ADMIN_CHAT_ID,
  PUBLIC_URL = '',
  PORT = 3000,
} = process.env;

if (!DODO_API_KEY || !DODO_PRODUCT_ID || !TELEGRAM_TOKEN || !ADMIN_CHAT_ID) {
  console.error('❌ Missing env vars. Set DODO_API_KEY, DODO_PRODUCT_ID, TELEGRAM_TOKEN, ADMIN_CHAT_ID');
  process.exit(1);
}

const ADMIN_ID = String(ADMIN_CHAT_ID);

// Dodo API base. Use test mode by default; switch to live by setting DODO_MODE=live
const DODO_BASE = process.env.DODO_MODE === 'live'
  ? 'https://live.dodopayments.com'
  : 'https://test.dodopayments.com';

// ---------- DATA STORE (JSON файлы) ----------
const DATA_DIR = path.join(__dirname, 'data');
const PRODUCTS_FILE = path.join(DATA_DIR, 'products.json');
const ORDERS_FILE = path.join(DATA_DIR, 'orders.json');
const PHOTOS_DIR = path.join(DATA_DIR, 'photos');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
if (!fs.existsSync(PHOTOS_DIR)) fs.mkdirSync(PHOTOS_DIR, { recursive: true });
if (!fs.existsSync(PRODUCTS_FILE)) fs.writeFileSync(PRODUCTS_FILE, '[]');
if (!fs.existsSync(ORDERS_FILE)) fs.writeFileSync(ORDERS_FILE, '[]');

const readJSON = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const writeJSON = (file, data) => fs.writeFileSync(file, JSON.stringify(data, null, 2));

const getProducts = () => readJSON(PRODUCTS_FILE);
const saveProducts = (p) => writeJSON(PRODUCTS_FILE, p);
const getOrders = () => readJSON(ORDERS_FILE);
const saveOrders = (o) => writeJSON(ORDERS_FILE, o);

// ---------- EXPRESS ----------
const app = express();

// Webhook от Dodo должен получить raw body (для будущей верификации подписи).
// Поэтому регистрируем его ДО express.json().
app.post('/api/webhook/dodo', express.raw({ type: '*/*' }), async (req, res) => {
  try {
    const raw = req.body?.toString ? req.body.toString('utf8') : '';
    const payload = JSON.parse(raw || '{}');
    const eventType = payload.type || payload.event_type;
    const data = payload.data || payload;
    const internalOrderId = data?.metadata?.internal_order_id;

    if (!internalOrderId) return res.status(200).send('ok');

    const orders = getOrders();
    const order = orders.find((o) => o.id === internalOrderId);
    if (!order) return res.status(200).send('ok');

    if (eventType?.includes('succeeded') || eventType?.includes('completed') || data?.status === 'succeeded') {
      if (order.status !== 'paid') {
        order.status = 'paid';
        order.paid_at = new Date().toISOString();
        saveOrders(orders);
        notifyAdminOrder(order);
      }
    } else if (eventType?.includes('failed')) {
      order.status = 'failed';
      saveOrders(orders);
    }

    res.status(200).send('ok');
  } catch (err) {
    console.error('Webhook error:', err);
    res.status(200).send('ok'); // Не возвращаем 500, чтобы Dodo не ретраил без конца
  }
});

app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(__dirname, 'public')));
app.use('/photos', express.static(PHOTOS_DIR));

// GET /api/products - список товаров для фронта
app.get('/api/products', (req, res) => {
  res.json(getProducts());
});

// POST /api/checkout - создать платеж в Dodo
app.post('/api/checkout', async (req, res) => {
  try {
    const { items, customer, shipping } = req.body;
    if (!items?.length || !customer || !shipping) {
      return res.status(400).json({ error: 'Missing data' });
    }

    const products = getProducts();
    let total = 0;
    const orderItems = [];

    for (const item of items) {
      const product = products.find((p) => p.id === item.id);
      if (!product) return res.status(400).json({ error: `Product ${item.id} not found` });
      const qty = Math.max(1, parseInt(item.qty) || 1);
      total += product.price * qty;
      orderItems.push({
        product_id: product.id,
        name: product.name,
        price: product.price,
        qty,
      });
    }

    // amount в центах
    const amountCents = Math.round(total * 100);

    // Внутренний order_id для отслеживания через webhook metadata
    const internalOrderId = nanoid(10);

    // Сохраняем заказ как pending
    const orders = getOrders();
    const order = {
      id: internalOrderId,
      created_at: new Date().toISOString(),
      status: 'pending',
      items: orderItems,
      total_eur: total,
      customer,
      shipping,
      dodo_payment_id: null,
    };
    orders.unshift(order);
    saveOrders(orders);

    // Создаем checkout session в Dodo
    const dodoBody = {
      product_cart: [
        {
          product_id: DODO_PRODUCT_ID,
          quantity: 1,
          amount: amountCents,
        },
      ],
      customer: {
        email: customer.email,
        name: `${shipping.first_name} ${shipping.last_name}`.trim(),
      },
      billing_address: {
        country: shipping.country,
        state: shipping.state || shipping.city,
        city: shipping.city,
        street: shipping.address,
        zipcode: shipping.zip,
      },
      return_url: `${PUBLIC_URL || `http://localhost:${PORT}`}/success.html?order=${internalOrderId}`,
      metadata: {
        internal_order_id: internalOrderId,
      },
    };

    const dodoRes = await fetch(`${DODO_BASE}/checkouts`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${DODO_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(dodoBody),
    });

    const dodoData = await dodoRes.json();
    if (!dodoRes.ok) {
      console.error('Dodo error:', dodoData);
      // Fallback: попробовать старый эндпоинт /payments с payment_link=true
      const fallbackBody = {
        payment_link: true,
        product_cart: [{ product_id: DODO_PRODUCT_ID, quantity: 1, amount: amountCents }],
        customer: { email: customer.email, name: `${shipping.first_name} ${shipping.last_name}`.trim() },
        billing: {
          country: shipping.country,
          state: shipping.state || shipping.city,
          city: shipping.city,
          street: shipping.address,
          zipcode: shipping.zip,
        },
        return_url: `${PUBLIC_URL || `http://localhost:${PORT}`}/success.html?order=${internalOrderId}`,
        metadata: { internal_order_id: internalOrderId },
      };
      const fbRes = await fetch(`${DODO_BASE}/payments`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${DODO_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(fallbackBody),
      });
      const fbData = await fbRes.json();
      if (!fbRes.ok) {
        console.error('Dodo fallback error:', fbData);
        return res.status(500).json({ error: 'Payment provider error', details: fbData });
      }
      order.dodo_payment_id = fbData.payment_id;
      saveOrders(orders);
      return res.json({ checkout_url: fbData.payment_link });
    }

    order.dodo_payment_id = dodoData.session_id || dodoData.payment_id;
    saveOrders(orders);

    res.json({ checkout_url: dodoData.checkout_url || dodoData.payment_link });
  } catch (err) {
    console.error('Checkout error:', err);
    res.status(500).json({ error: 'Server error' });
  }
});

// Health
app.get('/health', (req, res) => res.send('ok'));

// SPA fallback - на случай если кто-то ввёл /cart напрямую
app.get('/cart', (req, res) => res.sendFile(path.join(__dirname, 'public', 'cart.html')));
app.get('/checkout', (req, res) => res.sendFile(path.join(__dirname, 'public', 'checkout.html')));

app.listen(PORT, () => {
  console.log(`✅ Server running on port ${PORT}`);
  console.log(`   Public URL: ${PUBLIC_URL || `http://localhost:${PORT}`}`);
});

// ============================================================
// TELEGRAM BOT
// ============================================================

const bot = new TelegramBot(TELEGRAM_TOKEN, { polling: true });

// State machine для добавления товара
const addState = new Map(); // chatId -> { step, data }

const isAdmin = (msg) => String(msg.chat.id) === ADMIN_ID;

bot.onText(/\/start/, (msg) => {
  if (!isAdmin(msg)) return bot.sendMessage(msg.chat.id, 'This bot is private.');
  bot.sendMessage(msg.chat.id,
    `👋 Welcome to SuperShoop admin bot!\n\n` +
    `Commands:\n` +
    `/add - add product (photo → name → price)\n` +
    `/list - list all products\n` +
    `/delete <number> - delete product\n` +
    `/orders - last 10 orders\n` +
    `/cancel - cancel current action`
  );
});

bot.onText(/\/cancel/, (msg) => {
  if (!isAdmin(msg)) return;
  addState.delete(msg.chat.id);
  bot.sendMessage(msg.chat.id, '✅ Cancelled.');
});

bot.onText(/\/add/, (msg) => {
  if (!isAdmin(msg)) return;
  addState.set(msg.chat.id, { step: 'photo', data: {} });
  bot.sendMessage(msg.chat.id, '📷 Send a photo of the product.');
});

bot.onText(/\/list/, (msg) => {
  if (!isAdmin(msg)) return;
  const products = getProducts();
  if (!products.length) return bot.sendMessage(msg.chat.id, 'No products yet. Use /add');
  const lines = products.map((p, i) => `${i + 1}. ${p.name} — €${p.price.toFixed(2)}`);
  bot.sendMessage(msg.chat.id, '📦 Products:\n\n' + lines.join('\n'));
});

bot.onText(/\/delete (\d+)/, (msg, match) => {
  if (!isAdmin(msg)) return;
  const idx = parseInt(match[1]) - 1;
  const products = getProducts();
  if (idx < 0 || idx >= products.length) return bot.sendMessage(msg.chat.id, '❌ Wrong number');
  const removed = products.splice(idx, 1)[0];
  saveProducts(products);
  // удалить фото
  if (removed.photo_file) {
    const fp = path.join(PHOTOS_DIR, removed.photo_file);
    if (fs.existsSync(fp)) fs.unlinkSync(fp);
  }
  bot.sendMessage(msg.chat.id, `🗑 Deleted: ${removed.name}`);
});

bot.onText(/\/orders/, (msg) => {
  if (!isAdmin(msg)) return;
  const orders = getOrders().slice(0, 10);
  if (!orders.length) return bot.sendMessage(msg.chat.id, 'No orders yet.');
  const lines = orders.map((o) => {
    const itemsStr = o.items.map((it) => `${it.name} x${it.qty}`).join(', ');
    const status = o.status === 'paid' ? '✅' : o.status === 'failed' ? '❌' : '⏳';
    return `${status} ${o.id} — €${o.total_eur.toFixed(2)}\n   ${itemsStr}\n   ${o.shipping.first_name} ${o.shipping.last_name}, ${o.shipping.city}`;
  });
  bot.sendMessage(msg.chat.id, '📋 Last orders:\n\n' + lines.join('\n\n'));
});

// Прием фото и текста для добавления товара
bot.on('photo', async (msg) => {
  if (!isAdmin(msg)) return;
  const state = addState.get(msg.chat.id);
  if (!state || state.step !== 'photo') return;

  try {
    // Берём фото самого высокого разрешения
    const photo = msg.photo[msg.photo.length - 1];
    const fileLink = await bot.getFileLink(photo.file_id);
    const ext = '.jpg';
    const filename = `${Date.now()}_${nanoid(6)}${ext}`;
    const fp = path.join(PHOTOS_DIR, filename);

    // Скачиваем фото
    const resp = await fetch(fileLink);
    const buf = Buffer.from(await resp.arrayBuffer());
    fs.writeFileSync(fp, buf);

    state.data.photo_file = filename;
    state.step = 'name';
    bot.sendMessage(msg.chat.id, '✅ Photo saved.\n\n📝 Now send the product name.');
  } catch (err) {
    console.error(err);
    bot.sendMessage(msg.chat.id, '❌ Error saving photo. Try /add again.');
    addState.delete(msg.chat.id);
  }
});

bot.on('message', (msg) => {
  if (!isAdmin(msg)) return;
  if (msg.text?.startsWith('/')) return; // команды обрабатываются выше
  const state = addState.get(msg.chat.id);
  if (!state) return;

  if (state.step === 'name') {
    if (!msg.text || msg.text.length < 2) return bot.sendMessage(msg.chat.id, 'Name too short');
    state.data.name = msg.text.trim();
    state.step = 'price';
    bot.sendMessage(msg.chat.id, '💶 Now send the price in EUR (e.g. 29.99)');
    return;
  }

  if (state.step === 'price') {
    const price = parseFloat((msg.text || '').replace(',', '.'));
    if (!price || price <= 0) return bot.sendMessage(msg.chat.id, '❌ Invalid price. Send a number (e.g. 29.99)');
    state.data.price = price;
    state.step = 'description';
    bot.sendMessage(msg.chat.id, '📄 Optional: send a short description (or send "-" to skip).');
    return;
  }

  if (state.step === 'description') {
    const desc = (msg.text || '').trim();
    state.data.description = desc === '-' ? '' : desc;

    // Сохраняем продукт
    const products = getProducts();
    const newProduct = {
      id: nanoid(10),
      name: state.data.name,
      price: state.data.price,
      description: state.data.description,
      photo_file: state.data.photo_file,
      created_at: new Date().toISOString(),
    };
    products.push(newProduct);
    saveProducts(products);
    addState.delete(msg.chat.id);

    bot.sendMessage(msg.chat.id,
      `✅ Product added!\n\n` +
      `📦 ${newProduct.name}\n` +
      `💶 €${newProduct.price.toFixed(2)}\n\n` +
      `It's now live on the site.`
    );
  }
});

// ---------- УВЕДОМЛЕНИЕ О НОВОМ ЗАКАЗЕ ----------
function notifyAdminOrder(order) {
  const itemsStr = order.items.map((it) => `• ${it.name} x${it.qty} — €${(it.price * it.qty).toFixed(2)}`).join('\n');
  const text =
    `🛒 NEW PAID ORDER\n\n` +
    `Order ID: ${order.id}\n` +
    `Total: €${order.total_eur.toFixed(2)}\n\n` +
    `📦 Items:\n${itemsStr}\n\n` +
    `👤 Customer:\n` +
    `${order.shipping.first_name} ${order.shipping.last_name}\n` +
    `📧 ${order.customer.email}\n` +
    `📞 ${order.shipping.phone}\n\n` +
    `📍 Shipping address:\n` +
    `${order.shipping.address}\n` +
    `${order.shipping.city}, ${order.shipping.zip}\n` +
    `${order.shipping.country}`;

  bot.sendMessage(ADMIN_ID, text).catch((e) => console.error('TG notify error', e));
}

console.log('🤖 Telegram bot started');
