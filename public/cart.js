// Cart page logic
(async () => {
  const itemsEl = document.getElementById('cartItems');
  const summaryEl = document.getElementById('cartSummary');
  const emptyEl = document.getElementById('cartEmpty');

  async function render() {
    const cart = getCart();
    if (!cart.length) {
      itemsEl.innerHTML = '';
      summaryEl.hidden = true;
      emptyEl.hidden = false;
      return;
    }

    const products = await getProductsWithCache(0);
    const enriched = cart
      .map((item) => {
        const p = products.find((x) => x.id === item.id);
        return p ? { ...p, qty: item.qty } : null;
      })
      .filter(Boolean);

    // Если какие-то товары пропали — чистим корзину
    if (enriched.length !== cart.length) {
      saveCart(enriched.map((e) => ({ id: e.id, qty: e.qty })));
    }

    if (!enriched.length) {
      itemsEl.innerHTML = '';
      summaryEl.hidden = true;
      emptyEl.hidden = false;
      return;
    }

    emptyEl.hidden = true;
    summaryEl.hidden = false;

    itemsEl.innerHTML = enriched.map((p) => `
      <div class="cart-item" data-id="${p.id}">
        <img src="${productImage(p)}" alt="${escapeHtml(p.name)}" class="cart-item-image" />
        <div class="cart-item-info">
          <h3>${escapeHtml(p.name)}</h3>
          <p class="cart-item-price">${formatPrice(p.price)}</p>
          <div class="qty-controls">
            <button class="qty-btn" data-action="dec" data-id="${p.id}">−</button>
            <span class="qty-value">${p.qty}</span>
            <button class="qty-btn" data-action="inc" data-id="${p.id}">+</button>
          </div>
        </div>
        <div class="cart-item-actions">
          <span class="cart-item-total">${formatPrice(p.price * p.qty)}</span>
          <button class="remove-btn" data-action="remove" data-id="${p.id}">Remove</button>
        </div>
      </div>
    `).join('');

    const subtotal = enriched.reduce((s, p) => s + p.price * p.qty, 0);
    document.getElementById('subtotal').textContent = formatPrice(subtotal);
    document.getElementById('total').textContent = formatPrice(subtotal);
  }

  itemsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const id = btn.dataset.id;
    const action = btn.dataset.action;
    const cart = getCart();
    const item = cart.find((i) => i.id === id);

    if (action === 'inc' && item) updateQty(id, item.qty + 1);
    else if (action === 'dec' && item) {
      if (item.qty <= 1) removeFromCart(id);
      else updateQty(id, item.qty - 1);
    } else if (action === 'remove') removeFromCart(id);

    render();
  });

  render();
})();
