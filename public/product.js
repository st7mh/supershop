// Product detail page
(async () => {
  const params = new URLSearchParams(location.search);
  const id = params.get('id');
  const wrap = document.getElementById('productPage');
  if (!id) {
    wrap.innerHTML = '<p class="loading">Product not found.</p>';
    return;
  }

  try {
    const products = await getProductsWithCache(0);
    const p = products.find((x) => x.id === id);
    if (!p) {
      wrap.innerHTML = `
        <a href="/" class="back-link">← Back to shop</a>
        <p class="loading">Product not found or no longer available.</p>
      `;
      return;
    }

    wrap.innerHTML = `
      <a href="/" class="back-link">← Back to shop</a>
      <div class="product-detail">
        <div class="product-detail-image">
          <img src="${productImage(p)}" alt="${escapeHtml(p.name)}" />
        </div>
        <div class="product-detail-info">
          <h1 class="product-detail-name">${escapeHtml(p.name)}</h1>
          <p class="product-detail-price">${formatPrice(p.price)}</p>
          ${p.description ? `<p class="product-detail-description">${escapeHtml(p.description)}</p>` : ''}

          <button class="btn-primary add-to-cart" id="addBtn">Add to cart</button>
          <p class="added-feedback" id="feedback">✓ Added to your cart</p>

          <div class="product-detail-meta">
            <p><strong>Shipping</strong> — Free across Europe</p>
            <p><strong>Delivery</strong> — Up to 30 days</p>
            <p><strong>Payment</strong> — Secure checkout via Dodo Payments</p>
          </div>
        </div>
      </div>
    `;

    document.getElementById('addBtn').addEventListener('click', () => {
      addToCart(p.id, 1);
      const fb = document.getElementById('feedback');
      fb.classList.add('show');
      setTimeout(() => fb.classList.remove('show'), 2000);
    });
  } catch (err) {
    console.error(err);
    wrap.innerHTML = '<p class="loading">Could not load product.</p>';
  }
})();
