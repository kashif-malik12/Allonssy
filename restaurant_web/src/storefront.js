import { renderExtraSectionsHtml, renderBadgeHtml } from './storefront_enhancer.js?v=growth1';
import { byCatalogName } from './catalog_sort.js';
function assetUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
  } catch {
    return '';
  }
}

export function renderStorefront(store, categories, items, lang, escapeHtml) {
  const en = lang === 'en';
  const text = (fr, eng) => en ? eng : fr;
  const royalFood = store.slug === 'royalfood';
  const name = escapeHtml(store.name);
  const city = escapeHtml(store.city);
  const address = [store.address, [store.postal_code, store.city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const phone = String(store.phone || '').replace(/[^\d+]/g, '');
  const ordersOpen = store.accepting_orders !== false;
  const pickupMinutes = Number(store.estimated_pickup_minutes);
  const formatPrice = new Intl.NumberFormat(en ? 'en-IE' : 'fr-FR', { style: 'currency', currency: store.currency || 'EUR' });
  const image = value => escapeHtml(assetUrl(value));
  const mapUrl = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(address);
  const catalog = byCatalogName(categories).map(category => ({
    ...category,
    products: byCatalogName(items.filter(item => item.category_id === category.id))
  })).filter(category => store.demo || category.products.length);
  const heroPhoto = image(store.banner_url) || image(
    (royalFood ? items.find(item => /raclette pizza/i.test(item.name) && item.image_url) : null)?.image_url
    || items.find(item => item.image_url)?.image_url
  );
  const logo = image(store.logo_url);
  const brand = `<a class="sf-brand" href="#accueil">${logo ? `<img src="${logo}" alt="">` : ''}<span>${name}</span></a>`;
  const cards = catalog.map((category, index) => `
    <section class="sf-category" id="category-section-${escapeHtml(category.id)}" aria-labelledby="category-title-${escapeHtml(category.id)}">
      <h3 class="sf-category-title" id="category-title-${escapeHtml(category.id)}">
        <button type="button" class="sf-category-toggle" aria-expanded="${index === 0}" aria-controls="category-items-${escapeHtml(category.id)}">
          <span>${escapeHtml(category.name)}</span><span class="sf-category-chevron" aria-hidden="true"></span>
        </button>
      </h3>
      <div class="sf-grid" id="category-items-${escapeHtml(category.id)}"${index === 0 ? '' : ' hidden'}>
        ${!category.products.length?`<p class="p-4">${text('Aucun produit disponible','No products available yet')}</p>`:''}
        ${category.products.map(item => {
          const sizes = Array.isArray(item.sizes) ? item.sizes : [];
          const price = sizes.length ? Math.min(...sizes.map(size => Number(size.price))) : Number(item.price);
          const photo = image(item.image_url);
          return `<article class="sf-card">
            ${photo ? `<div class="sf-card-media"><img src="${photo}" alt="" loading="lazy" decoding="async"></div>` : ''}
            <div class="sf-card-body">
              ${renderBadgeHtml(item.badge, escapeHtml)}<h4>${escapeHtml(item.name)}</h4>
              ${item.description ? `<p>${escapeHtml(item.description)}</p>` : ''}
              <div class="sf-card-action">
                <span>${sizes.length > 1 ? text('Dès ', 'From ') : ''}<strong>${formatPrice.format(price)}</strong></span>
                ${ordersOpen ? `<button type="button" class="add-item-btn" data-item-id="${escapeHtml(item.id)}" aria-label="${text('Choisir', 'Choose')} ${escapeHtml(item.name)}">${text('Choisir', 'Choose')} <span aria-hidden="true">+</span></button>` : ''}
              </div>
            </div>
          </article>`;
        }).join('')}
      </div>
    </section>
  `).join('');

  const designMap = { 1: 'classic', 2: 'noir', 3: 'fresh', 4: 'terracotta', 5: 'luxe', 6: 'ocean' };
  const extraSections = renderExtraSectionsHtml(store, items, lang, escapeHtml);
  const designKey = store._designKey || designMap[Number(store.website_template_id)] || 'classic';
  const accentOverride = /^#[0-9a-fA-F]{6}$/.test(String(store.accent_color || '').trim()) ? String(store.accent_color).trim() : '';
  const rootStyle = accentOverride ? ` style="--red: ${escapeHtml(accentOverride)};"` : '';
  const announcement = store.announcement_active && String(store.announcement_bar || '').trim()
    ? `<div class="sf-announcement" role="status">${escapeHtml(store.announcement_bar)}</div>` : '';
  const daysList = en ? ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'] : ['Lun','Mar','Mer','Jeu','Ven','Sam','Dim'];
  const hoursList = Array.isArray(store.opening_hours) ? store.opening_hours : [];
  const hoursRows = hoursList.map((h, i) => String(h || '').trim() ? `<div><dt>${daysList[i] || ''}</dt><dd>${escapeHtml(String(h).trim())}</dd></div>` : '').join('');
  const hoursHtml = hoursRows ? `<div class="sf-hours"><h3>${text('Horaires', 'Opening hours')}</h3><dl>${hoursRows}</dl></div>` : '';
  const socialsObj = store.social_links && typeof store.social_links === 'object' ? store.social_links : {};
  const socialItems = [
    ['instagram', 'Instagram', socialsObj.instagram],
    ['facebook', 'Facebook', socialsObj.facebook],
    ['tiktok', 'TikTok', socialsObj.tiktok],
    ['whatsapp', 'WhatsApp', socialsObj.whatsapp ? (String(socialsObj.whatsapp).startsWith('http') ? socialsObj.whatsapp : 'https://wa.me/' + String(socialsObj.whatsapp).replace(/[^\d]/g, '')) : ''],
    ['website', text('Site web', 'Website'), socialsObj.website],
    ['google_maps', 'Google Maps', socialsObj.google_maps],
  ].filter(([, , u]) => assetUrl(u));
  const socialsHtml = socialItems.length ? `<div class="sf-socials">${socialItems.map(([, label, u]) => `<a href="${escapeHtml(assetUrl(u))}" target="_blank" rel="noopener noreferrer">${label} ↗</a>`).join('')}</div>` : '';

  return `<div class="storefront" id="accueil" data-design="${escapeHtml(designKey)}"${rootStyle}>
    <a class="sf-skip" href="#menu">${text('Aller à la carte', 'Skip to the menu')}</a>
    ${announcement}
    ${store.is_test_mode ? `<div class="sf-test">${text('Mode test · Les commandes sont des simulations', 'Test mode · Orders are simulations')}</div>` : ''}
    <header class="sf-header">
      <div class="sf-shell sf-header-inner">
        ${brand}
        <nav class="sf-nav" aria-label="${text('Navigation principale', 'Main navigation')}">
          <a href="#menu">${text('La carte', 'Menu')}</a><a href="#contact">${text('Nous trouver', 'Find us')}</a>
        </nav>
        <div class="sf-header-actions">
          <button type="button" class="sf-lang lang-switch-btn" data-set-lang="${en ? 'fr' : 'en'}" aria-label="${en ? 'Afficher en français' : 'View in English'}">${en ? 'FR' : 'EN'}</button>
          <button type="button" class="sf-cart" id="storefront-cart" aria-label="${text('Voir mon panier', 'View my cart')}">${text('Panier', 'Cart')} <span id="storefront-cart-count" aria-live="polite">0</span></button>
        </div>
      </div>
    </header>

    <main>
      <section class="sf-hero sf-shell${heroPhoto ? '' : ' sf-hero-no-image'}" aria-labelledby="restaurant-title">
        <div class="sf-hero-copy">
          ${city ? `<p class="sf-location">${city}</p>` : ''}
          <h1 id="restaurant-title">${name}</h1>
          ${String(store.tagline || '').trim()
            ? `<p class="sf-hero-description">${escapeHtml(store.tagline)}</p>`
            : royalFood
            ? `<p class="sf-hero-description">${text('Pizzas au feu de bois, burgers et spécialités à emporter.', 'Wood-fired pizzas, burgers and takeaway favourites.')}</p>`
            : store.description ? `<p class="sf-hero-description">${escapeHtml(store.description)}</p>` : ''}
          <a class="sf-primary" href="#menu">${ordersOpen ? text('Voir la carte et commander', 'Browse the menu and order') : text('Voir la carte', 'Browse the menu')} <span aria-hidden="true">↘</span></a>
        </div>
        ${heroPhoto ? `<div class="sf-hero-media"><img src="${heroPhoto}" alt="" fetchpriority="high"></div>` : ''}
      </section>

      <div class="sf-shell sf-details">
        <p><strong>${text('Retrait au restaurant', 'Restaurant pickup')}</strong>${ordersOpen && pickupMinutes > 0 ? `<span>${text('Environ', 'About')} ${pickupMinutes} min</span>` : ''}</p>
        <p><strong>${ordersOpen ? text('Commande en ligne', 'Online ordering') : text('Commandes suspendues', 'Ordering paused')}</strong><span>${ordersOpen ? text('Paiement au retrait', 'Pay at pickup') : text('La carte reste disponible', 'Browse the menu below')}</span></p>
        ${address ? `<a href="#contact"><strong>${text('Nous trouver', 'Find us')}</strong><span>${escapeHtml(store.address || store.city)} <span aria-hidden="true">↗</span></span></a>` : ''}
      </div>

      ${extraSections.beforeMenu}
      <section class="sf-shell sf-menu" id="menu" aria-labelledby="menu-title">
        <div class="sf-menu-heading"><h2 id="menu-title">${text('La carte', 'The menu')}</h2></div>
        ${catalog.length ? `
          <div class="sf-menu-layout">
            <nav class="sf-categories" aria-label="${text('Catégories de la carte', 'Menu categories')}">
              ${catalog.map((category, index) => `<a href="#category-section-${escapeHtml(category.id)}"${index === 0 ? ' aria-current="true"' : ''}>${escapeHtml(category.name)}</a>`).join('')}
            </nav>
            <div class="sf-category-picker">
              <label for="storefront-category">${text('Catégories', 'Categories')}</label>
              <select id="storefront-category">
                <option value="" hidden>${text('Choisir', 'Choose')}</option>
                ${catalog.map((category, index) => `<option value="category-section-${escapeHtml(category.id)}"${index === 0 ? ' selected' : ''}>${escapeHtml(category.name)}</option>`).join('')}
              </select>
            </div>
            <div class="sf-menu-categories">${cards}</div>
          </div>` : `<p>${text('La carte sera bientôt disponible.', 'The menu will be available soon.')}</p>`}
      </section>

      ${address || phone || hoursRows || socialItems.length ? `<section class="sf-contact" id="contact" aria-labelledby="contact-title">
        <div class="sf-shell sf-contact-inner">
          <div><h2 id="contact-title">${text('Nous trouver', 'Find us')}</h2>
          ${address ? `<address>${escapeHtml(address)}</address>` : ''}
          ${phone ? `<a class="sf-phone" href="tel:${escapeHtml(phone)}">${escapeHtml(store.phone)}</a>` : ''}
          ${socialsHtml}
          </div>
          <div class="sf-contact-side">
            ${hoursHtml}
            ${address ? `<a class="sf-primary" href="${escapeHtml(mapUrl)}" target="_blank" rel="noopener noreferrer">${text('Itinéraire', 'Get directions')} <span aria-hidden="true">↗</span></a>` : ''}
          </div>
        </div>
      </section>` : ''}
    ${extraSections.afterMenu}
    </main>
    <footer><div class="sf-shell">${brand}</div></footer>
  </div>`;
}


const categoryListeners = new WeakMap();

export function bindStorefrontCategories(container,preferred) {
  categoryListeners.get(container)?.abort();
  const sections = [...container.querySelectorAll('.sf-category')];
  if (!sections.length) return;

  const listeners = new AbortController();
  const { signal } = listeners;
  categoryListeners.set(container, listeners);

  const links = [...container.querySelectorAll('.sf-categories a')];
  const picker = container.querySelector('#storefront-category');
  const pickerBar = picker.closest('.sf-category-picker');
  const header = container.querySelector('.sf-header');
  const controls = sections.map(section => ({
    button: section.querySelector('.sf-category-toggle'),
    panel: section.querySelector('.sf-grid')
  }));
  let activeIndex = 0;
  let previousScroll = window.scrollY;
  let pendingScrollCheck = false;

  function setExpanded(index) {
    activeIndex = index;
    sections.forEach((section, cardIndex) => {
      const open = cardIndex === index;
      controls[cardIndex].button.setAttribute('aria-expanded', String(open));
      controls[cardIndex].panel.hidden = !open;
      if (open) links[cardIndex].setAttribute('aria-current', 'true');
      else links[cardIndex].removeAttribute('aria-current');
    });
    picker.value = sections[index]?.id || '';
    const link = links[index];
    const list = link?.parentElement;
    if (list?.offsetHeight) {
      const row = link.getBoundingClientRect();
      const bounds = list.getBoundingClientRect();
      if (row.top < bounds.top) list.scrollTop += row.top - bounds.top;
      if (row.bottom > bounds.bottom) list.scrollTop += row.bottom - bounds.bottom;
    }
  }

  function pinnedOffset() {
    return header.offsetHeight + pickerBar.offsetHeight + 8;
  }

  function alignCategory(index) {
    const top = sections[index].getBoundingClientRect().top + window.scrollY - pinnedOffset();
    window.scrollTo({ top, behavior: 'instant' });
    previousScroll = window.scrollY;
  }

  function showCategory(index) {
    setExpanded(index);
    alignCategory(index);
  }

  controls.forEach(({ button }, index) => {
    button.addEventListener('click', () => {
      if (activeIndex === index) {
        setExpanded(-1);
        alignCategory(index);
      } else {
        showCategory(index);
      }
    }, { signal });
    links[index].addEventListener('click', event => {
      event.preventDefault();
      showCategory(index);
    }, { signal });
  });
  picker.addEventListener('change', () => {
    const index = sections.findIndex(section => section.id === picker.value);
    if (index >= 0) showCategory(index);
  }, { signal });

  window.addEventListener('scroll', () => {
    if (pendingScrollCheck) return;
    pendingScrollCheck = true;
    requestAnimationFrame(() => {
      pendingScrollCheck = false;
      if (signal.aborted) return;
      const scroll = window.scrollY;
      const distance = scroll - previousScroll;
      previousScroll = scroll;
      const next = sections[activeIndex + 1];
      if (activeIndex < 0 || !next || distance <= 0) return;

      const nextTop = next.getBoundingClientRect().top;
      const offset = pinnedOffset() + 14;
      if (nextTop <= offset && nextTop + distance >= offset && nextTop >= -120) {
        if (controls[activeIndex].panel.contains(document.activeElement)) {
          controls[activeIndex].button.focus({ preventScroll: true });
        }
        showCategory(activeIndex + 1);
      }
    });
  }, { passive: true, signal });

  const deepLink = sections.findIndex(section => preferred ? section.id===preferred : '#'+section.id===window.location.hash);
  if (deepLink >= 0) setExpanded(deepLink);
}
