// Checkout page logic
(async () => {
  const products = await getProductsWithCache(0);
  const cart = getCart();

  if (!cart.length) {
    location.href = '/cart.html';
    return;
  }

  const enriched = cart
    .map((item) => {
      const p = products.find((x) => x.id === item.id);
      return p ? { ...p, qty: item.qty } : null;
    })
    .filter(Boolean);

  if (!enriched.length) {
    location.href = '/cart.html';
    return;
  }

  // Render summary
  const summaryEl = document.getElementById('summaryItems');
  summaryEl.innerHTML = enriched.map((p) => `
    <div class="summary-item">
      <img src="${productImage(p)}" alt="${escapeHtml(p.name)}" />
      <div>
        <div class="summary-item-name">${escapeHtml(p.name)}</div>
        <div class="summary-item-qty">Qty ${p.qty}</div>
      </div>
      <div>${formatPrice(p.price * p.qty)}</div>
    </div>
  `).join('');

  const subtotal = enriched.reduce((s, p) => s + p.price * p.qty, 0);
  document.getElementById('ckSubtotal').textContent = formatPrice(subtotal);
  document.getElementById('ckTotal').textContent = formatPrice(subtotal);

  // Form submit
  const form = document.getElementById('shippingForm');
  const errorEl = document.getElementById('formError');
  const submitBtn = document.getElementById('submitBtn');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorEl.hidden = true;

    const fd = new FormData(form);
    const shipping = {
      first_name: (fd.get('first_name') || '').trim(),
      last_name: (fd.get('last_name') || '').trim(),
      phone: (fd.get('phone') || '').trim(),
      country: (fd.get('country') || '').trim(),
      address: (fd.get('address') || '').trim(),
      city: (fd.get('city') || '').trim(),
      zip: (fd.get('zip') || '').trim(),
    };
    const customer = {
      email: (fd.get('email') || '').trim(),
    };

    // Простая валидация
    const missing = [];
    if (!shipping.first_name) missing.push('First name');
    if (!shipping.last_name) missing.push('Last name');
    if (!customer.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email)) missing.push('Valid email');
    if (!shipping.phone) missing.push('Phone');
    if (!shipping.country) missing.push('Country');
    if (!shipping.address) missing.push('Address');
    if (!shipping.city) missing.push('City');
    if (!shipping.zip) missing.push('Postal code');

    if (missing.length) {
      errorEl.hidden = false;
      errorEl.textContent = `Please fill in: ${missing.join(', ')}`;
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Creating payment…';

    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: cart,
          customer,
          shipping,
        }),
      });
      const data = await res.json();

      if (!res.ok || !data.checkout_url) {
        throw new Error(data.error || 'Payment error');
      }

      // Сохраняем данные для пост-оплатной страницы (на всякий)
      sessionStorage.setItem('last_shipping', JSON.stringify(shipping));

      // Редирект на Dodo
      window.location.href = data.checkout_url;
    } catch (err) {
      console.error(err);
      errorEl.hidden = false;
      errorEl.textContent = err.message || 'Could not create payment. Please try again.';
      submitBtn.disabled = false;
      submitBtn.textContent = 'Continue to payment →';
    }
  });
})();
