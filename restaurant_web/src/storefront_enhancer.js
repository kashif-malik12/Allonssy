// Renders Shopify-style storefront sections, welcome promo popup, newsletter opt-in,
// privacy-first UTM/funnel analytics tracking, and strictly validated marketing pixels.

import { FONT_PAIRS, RADIUS_MAP, resolveThemeSettings, resolveSections } from './theme_defaults.js?v=shopify1';

function getSessionId() {
  try {
    let sid = sessionStorage.getItem('allonssy_sf_sid');
    if (!sid) {
      sid = (crypto.randomUUID?.() || String(Date.now()) + Math.random().toString(36).slice(2)).slice(0, 48);
      sessionStorage.setItem('allonssy_sf_sid', sid);
    }
    return sid;
  } catch { return null; }
}

function captureUtm() {
  try {
    const q = new URLSearchParams(location.search);
    const utm = {
      source: q.get('utm_source') || sessionStorage.getItem('allonssy_utm_source') || '',
      medium: q.get('utm_medium') || sessionStorage.getItem('allonssy_utm_medium') || '',
      campaign: q.get('utm_campaign') || sessionStorage.getItem('allonssy_utm_campaign') || '',
      promo: q.get('promo') || sessionStorage.getItem('allonssy_utm_promo') || '',
    };
    if (q.get('utm_source')) sessionStorage.setItem('allonssy_utm_source', utm.source);
    if (q.get('utm_medium')) sessionStorage.setItem('allonssy_utm_medium', utm.medium);
    if (q.get('utm_campaign')) sessionStorage.setItem('allonssy_utm_campaign', utm.campaign);
    if (q.get('promo')) sessionStorage.setItem('allonssy_utm_promo', utm.promo);
    return utm;
  } catch { return { source: '', medium: '', campaign: '', promo: '' }; }
}

export function trackStoreEvent(supabase, store, eventType, value = null) {
  if (!supabase || !store?.id || store.demo) return;
  const utm = captureUtm();
  supabase.rpc('restaurant_public_track', {
    p_store_id: store.id,
    p_event: eventType,
    p_session: getSessionId(),
    p_utm_source: utm.source || null,
    p_utm_medium: utm.medium || null,
    p_utm_campaign: utm.campaign || null,
    p_promo: utm.promo || null,
    p_value: value,
  }).then(() => {}).catch(() => {});
}

export function injectPixels(store) {
  if (store.demo || store.is_test_mode) return;
  const pixels = store.marketing_config?.pixels;
  if (!pixels || typeof pixels !== 'object') return;
  if (pixels.ga4 && /^G-[A-Z0-9]{6,14}$/.test(pixels.ga4) && !window.__allonssyGa4) {
    window.__allonssyGa4 = true;
    const s = document.createElement('script');
    s.async = true;
    s.src = `https://www.googletagmanager.com/gtag/js?id=${pixels.ga4}`;
    document.head.appendChild(s);
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag('js', new Date());
    window.gtag('config', pixels.ga4);
  }
  if (pixels.meta && /^\d{10,20}$/.test(pixels.meta) && !window.__allonssyMeta) {
    window.__allonssyMeta = true;
    /* eslint-disable */
    !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?
    n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;
    n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;
    t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script',
    'https://connect.facebook.net/en_US/fbevents.js');
    window.fbq('init', pixels.meta);
    window.fbq('track', 'PageView');
    /* eslint-enable */
  }
}

export function applyThemeTokens(rootEl, store) {
  if (!rootEl) return;
  const hasCustom = (store.theme_settings && Object.keys(store.theme_settings).length > 0) || store.accent_color;
  const t = resolveThemeSettings(store);
  const fp = FONT_PAIRS.find(f => f.id === t.fontPair) || FONT_PAIRS[0];
  if (hasCustom) {
    rootEl.style.setProperty('--red', t.accent);
    if (t.rawCustomPaper) rootEl.style.setProperty('--paper', t.rawCustomPaper);
    if (t.rawCustomSurface) rootEl.style.setProperty('--surface', t.rawCustomSurface);
    if (t.rawCustomInk) rootEl.style.setProperty('--ink', t.rawCustomInk);
    rootEl.style.setProperty('--display', fp.display);
    rootEl.style.setProperty('--body', fp.body);
    rootEl.style.setProperty('--sf-radius', RADIUS_MAP[t.radius] || '10px');
    rootEl.style.setProperty('--sf-btn-radius', t.buttonStyle === 'pill' ? '999px' : (RADIUS_MAP[t.radius] || '8px'));
    rootEl.dataset.btnStyle = t.buttonStyle;
    rootEl.dataset.headerStyle = t.headerStyle;
    rootEl.dataset.heroLayout = t.heroLayout;
    rootEl.style.setProperty('--sf-hero-overlay', String((t.heroOverlay || 55) / 100));
    if (t.announcementTicker) rootEl.dataset.ticker = '1';
  }
}

export function renderExtraSectionsHtml(store, items, lang, escapeHtml) {
  const en = lang === 'en';
  const text = (fr, e) => (en ? e : fr);
  const sections = resolveSections(store);
  const hasConfigured = Array.isArray(store.sections_config) && store.sections_config.length > 0;
  if (!hasConfigured) return { beforeMenu: '', afterMenu: '' };

  const formatPrice = new Intl.NumberFormat(en ? 'en-IE' : 'fr-FR', { style: 'currency', currency: store.currency || 'EUR' });
  const menuIdx = sections.findIndex(s => s.type === 'menu');
  const before = [];
  const after = [];

  sections.forEach((sec, idx) => {
    if (sec.enabled === false || ['hero', 'menu', 'contact'].includes(sec.type)) return;
    let html = '';
    if (sec.type === 'trust_bar' && Array.isArray(sec.items) && sec.items.length) {
      html = `<section class="sf-shell sf-trust-bar">${sec.items.map(it => `<div class="sf-trust-item"><span class="sf-trust-icon">${escapeHtml(it.icon || '✨')}</span><strong>${escapeHtml(it.title || '')}</strong><small>${escapeHtml(it.text || '')}</small></div>`).join('')}</section>`;
    } else if (sec.type === 'featured' && items.length) {
      const limit = Math.max(2, Math.min(8, Number(sec.limit) || 4));
      const picks = items.filter(i => i.image_url).slice(0, limit);
      const list = picks.length ? picks : items.slice(0, limit);
      html = `<section class="sf-shell sf-featured">
        <div class="sf-sec-head"><h2>${escapeHtml(sec.title || text('Nos best-sellers', 'Best-sellers'))}</h2>${sec.subtitle ? `<p>${escapeHtml(sec.subtitle)}</p>` : ''}</div>
        <div class="sf-featured-grid">${list.map(item => {
          const sizes = Array.isArray(item.sizes) ? item.sizes : [];
          const price = sizes.length ? Math.min(...sizes.map(sz => Number(sz.price))) : Number(item.price);
          return `<article class="sf-card">${item.image_url ? `<div class="sf-card-media"><img src="${escapeHtml(item.image_url)}" alt="" loading="lazy"></div>` : ''}<div class="sf-card-body"><h4>${escapeHtml(item.name)}</h4><div class="sf-card-action"><strong>${formatPrice.format(price)}</strong><button type="button" class="add-item-btn" data-item-id="${escapeHtml(item.id)}">${text('Choisir', 'Choose')} +</button></div></div></article>`;
        }).join('')}</div>
      </section>`;
    } else if (sec.type === 'promo_banner') {
      html = `<section class="sf-shell sf-promo-callout">
        ${sec.badge ? `<span class="sf-promo-badge">${escapeHtml(sec.badge)}</span>` : ''}
        <h2>${escapeHtml(sec.title || '')}</h2>
        ${sec.subtitle ? `<p>${escapeHtml(sec.subtitle)}</p>` : ''}
        ${sec.promo_code ? `<div class="sf-promo-code">Code : <strong>${escapeHtml(sec.promo_code)}</strong></div>` : ''}
        ${sec.cta_label ? `<a class="sf-primary" href="${escapeHtml(sec.cta_url || '#menu')}">${escapeHtml(sec.cta_label)}</a>` : ''}
      </section>`;
    } else if (sec.type === 'about') {
      html = `<section class="sf-shell sf-about"><h2>${escapeHtml(sec.title || '')}</h2><p>${escapeHtml(sec.text || '')}</p></section>`;
    } else if (sec.type === 'testimonials' && Array.isArray(sec.items) && sec.items.length) {
      html = `<section class="sf-shell sf-testimonials"><h2>${escapeHtml(sec.title || text('Avis clients', 'Customer reviews'))}</h2><div class="sf-testi-grid">${sec.items.map(r => `<article class="sf-testi-card"><div class="sf-stars">${'★'.repeat(Math.max(1, Math.min(5, Number(r.rating) || 5)))}</div><p>“${escapeHtml(r.text || '')}”</p><strong>${escapeHtml(r.name || '')}</strong></article>`).join('')}</div></section>`;
    } else if (sec.type === 'faq' && Array.isArray(sec.items) && sec.items.length) {
      html = `<section class="sf-shell sf-faq"><h2>${escapeHtml(sec.title || 'FAQ')}</h2><div class="sf-faq-list">${sec.items.map(f => `<details><summary>${escapeHtml(f.q || '')}</summary><p>${escapeHtml(f.a || '')}</p></details>`).join('')}</div></section>`;
    } else if (sec.type === 'newsletter') {
      html = `<section class="sf-shell sf-newsletter" id="vip-club">
        <h2>${escapeHtml(sec.title || text('Rejoignez le Club VIP', 'Join the VIP Club'))}</h2>
        <p>${escapeHtml(sec.subtitle || '')}</p>
        <form class="sf-news-form" data-sf-subscribe="newsletter">
          <input type="email" name="email" required placeholder="${escapeHtml(sec.placeholder || 'votre@email.com')}">
          <input type="tel" name="phone" placeholder="${text('Téléphone (opt.)', 'Phone (opt.)')}">
          <button type="submit" class="sf-primary">${escapeHtml(sec.cta_label || text('S’inscrire', 'Subscribe'))}</button>
        </form>
        <p class="sf-news-status" role="status" hidden></p>
      </section>`;
    }
    if (!html) return;
    if (menuIdx >= 0 && idx < menuIdx) before.push(html);
    else after.push(html);
  });

  return { beforeMenu: before.join(''), afterMenu: after.join('') };
}

export function mountStorefrontExtras(container, store, supabase, lang) {
  const en = lang === 'en';
  const text = (fr, e) => (en ? e : fr);
  applyThemeTokens(container.querySelector('.storefront'), store);
  injectPixels(store);
  trackStoreEvent(supabase, store, 'page_view');

  // Subscribe form binding
  container.querySelectorAll('[data-sf-subscribe]').forEach(form => {
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const status = form.parentElement.querySelector('.sf-news-status');
      const email = form.elements.email?.value?.trim() || null;
      const phone = form.elements.phone?.value?.trim() || null;
      const btn = form.querySelector('button');
      if (btn) btn.disabled = true;
      try {
        if (!store.demo) {
          const { error } = await supabase.rpc('restaurant_public_subscribe', {
            p_store_id: store.id,
            p_email: email,
            p_phone: phone,
            p_source: form.dataset.sfSubscribe || 'newsletter',
          });
          if (error) throw error;
        }
        if (status) { status.hidden = false; status.textContent = text('Merci ! Vous êtes inscrit(e) aux offres exclusives.', 'Thank you! You are subscribed to exclusive offers.'); }
        form.reset();
      } catch {
        if (status) { status.hidden = false; status.textContent = text('Inscription impossible. Vérifiez votre e-mail.', 'Could not subscribe. Check your email.'); }
      } finally { if (btn) btn.disabled = false; }
    });
  });

  // Track promo clicks
  container.querySelectorAll('.sf-promo-callout a, .sf-announcement').forEach(el => {
    el.addEventListener('click', () => trackStoreEvent(supabase, store, 'promo_click'));
  });

  // Welcome Promo Popup (Shopify-style)
  const popup = store.marketing_config?.popup;
  const popupKey = `allonssy_popup_seen_${store.id}`;
  if (popup?.enabled && !store.demo && !sessionStorage.getItem(popupKey)) {
    const delayMs = Math.max(2, Math.min(60, Number(popup.delay_seconds) || 6)) * 1000;
    setTimeout(() => {
      if (sessionStorage.getItem(popupKey) || document.querySelector('#sf-welcome-popup')) return;
      sessionStorage.setItem(popupKey, '1');
      trackStoreEvent(supabase, store, 'popup_view');
      const modal = document.createElement('div');
      modal.id = 'sf-welcome-popup';
      modal.className = 'sf-popup-backdrop';
      modal.innerHTML = `<div class="sf-popup-card" role="dialog" aria-modal="true">
        <button type="button" class="sf-popup-close" aria-label="Close">×</button>
        <div class="sf-popup-badge">${text('OFFRE DE BIENVENUE', 'WELCOME OFFER')}</div>
        <h3>${popup.title ? String(popup.title).replace(/</g, '&lt;') : text('-10% sur votre 1re commande', '10% off your first order')}</h3>
        <p>${popup.subtitle ? String(popup.subtitle).replace(/</g, '&lt;') : text('Rejoignez notre liste VIP pour recevoir ce code immédiatement.', 'Join our VIP list to receive your exclusive offer.')}</p>
        ${popup.promo_code ? `<div class="sf-promo-code" style="margin-bottom:12px">Code : <strong>${String(popup.promo_code).replace(/</g, '&lt;')}</strong></div>` : ''}
        <form data-sf-popup-form>
          <input type="email" name="email" required placeholder="votre@email.com">
          <button type="submit" class="sf-primary" style="width:100%;justify-content:center">${text('Recevoir mon offre', 'Claim my offer')}</button>
        </form>
        <p class="sf-news-status" role="status" hidden></p>
      </div>`;
      document.body.appendChild(modal);
      modal.querySelector('.sf-popup-close').onclick = () => modal.remove();
      modal.onclick = e => { if (e.target === modal) modal.remove(); };
      modal.querySelector('[data-sf-popup-form]').onsubmit = async e => {
        e.preventDefault();
        const email = e.target.elements.email.value.trim();
        const status = modal.querySelector('.sf-news-status');
        try {
          await supabase.rpc('restaurant_public_subscribe', { p_store_id: store.id, p_email: email, p_source: 'popup' });
          if (status) { status.hidden = false; status.textContent = text('C’est envoyé ! Profitez-en dès maintenant.', 'You’re in! Enjoy your offer.'); }
          setTimeout(() => modal.remove(), 1400);
        } catch {
          if (status) { status.hidden = false; status.textContent = text('E-mail invalide.', 'Invalid email.'); }
        }
      };
    }, delayMs);
  }
}
