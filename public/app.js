// ============================================================
// Shared logic: cart in localStorage, product loading, header
// ============================================================

const CART_KEY = 'supershoop_cart';
const PRODUCTS_CACHE_KEY = 'supershoop_products_cache';

// ---------- CART ----------
function getCart() {
  try {
    return JSON.parse(localStorage.getItem(CART_KEY)) || [];
  } catch (e) {
    return [];
  }
}

function saveCart(cart) {
  localStorage.setItem(CART_KEY, JSON.stringify(cart));
  updateCartCount();
}

function addToCart(productId, qty = 1) {
  const cart = getCart();
  const existing = cart.find((item) => item.id === productId);
  if (existing) {
    existing.qty += qty;
  } else {
    cart.push({ id: productId, qty });
  }
  saveCart(cart);
}

function removeFromCart(productId) {
  const cart = getCart().filter((item) => item.id !== productId);
  saveCart(cart);
}

function updateQty(productId, qty) {
  const cart = getCart();
  const item = cart.find((i) => i.id === productId);
  if (item) {
    item.qty = Math.max(1, qty);
    saveCart(cart);
  }
}

function getCartCount() {
  return getCart().reduce((sum, item) => sum + item.qty, 0);
}

function updateCartCount() {
  const el = document.getElementById('cartCount');
  if (!el) return;
  const count = getCartCount();
  el.textContent = count;
  el.dataset.empty = count === 0 ? 'true' : 'false';
}

// ---------- PRODUCTS ----------
async function fetchProducts() {
  const res = await fetch('/api/products');
  if (!res.ok) throw new Error('Failed to load products');
  const products = await res.json();
  // кэшируем для cart/checkout страниц чтобы не дёргать сервер
  try {
    localStorage.setItem(PRODUCTS_CACHE_KEY, JSON.stringify({
      products,
      ts: Date.now(),
    }));
  } catch (e) {}
  return products;
}

async function getProductsWithCache(maxAgeMs = 60_000) {
  try {
    const raw = localStorage.getItem(PRODUCTS_CACHE_KEY);
    if (raw) {
      const { products, ts } = JSON.parse(raw);
      if (Date.now() - ts < maxAgeMs) return products;
    }
  } catch (e) {}
  return await fetchProducts();
}

function formatPrice(eur) {
  return `€${Number(eur).toFixed(2)}`;
}

function productImage(product) {
  return product.photo_file ? `/photos/${product.photo_file}` : '';
}

// ---------- HOMEPAGE PRODUCTS GRID ----------
async function renderHomepageProducts() {
  const grid = document.getElementById('products');
  const empty = document.getElementById('emptyState');
  const countEl = document.getElementById('productCount');
  if (!grid) return;

  try {
    const products = await fetchProducts();

    if (!products.length) {
      grid.style.display = 'none';
      if (empty) empty.hidden = false;
      if (countEl) countEl.textContent = '— soon —';
      return;
    }

    if (countEl) countEl.textContent = `${products.length} ${products.length === 1 ? 'piece' : 'pieces'}`;

    grid.innerHTML = products.map((p) => `
      <a href="/product.html?id=${encodeURIComponent(p.id)}" class="product-card">
        <div class="product-image">
          <img src="${productImage(p)}" alt="${escapeHtml(p.name)}" loading="lazy" />
        </div>
        <h3 class="product-name">${escapeHtml(p.name)}</h3>
        <p class="product-price">${formatPrice(p.price)}</p>
      </a>
    `).join('');
  } catch (err) {
    console.error(err);
    if (countEl) countEl.textContent = 'Could not load products';
  }
}

// ---------- UTILS ----------
function escapeHtml(str) {
  return String(str || '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[c]);
}

// ---------- INIT ----------
document.addEventListener('DOMContentLoaded', () => {
  updateCartCount();
  // только на главной
  if (document.getElementById('products')) {
    renderHomepageProducts();
  }
});
