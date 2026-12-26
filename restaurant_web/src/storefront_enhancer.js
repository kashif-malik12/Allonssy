// Renders Shopify-style storefront sections, welcome promo popup, newsletter opt-in,
// loyalty stamp card lookup, extra pages, JSON-LD SEO schema, Open Now indicator,
// 1-click unsubscribe handler, privacy-first UTM/funnel tracking, and validated pixels.

import { FONT_PAIRS, RADIUS_MAP, resolveThemeSettings, resolveSections } from './theme_defaults.js?v=shopify1';
import { hasMarketingConsent, mountConsentBanner } from './consent_and_errors.js?v=market2';

const BADGE_LABELS = {
  best_seller: ['★ Best-seller', '#fef3c7', '#92400e'],
  new: ['NEW', '#dbeafe', '#1e40af'],
  spicy: ['🌶️ Épicé', '#fee2e2', '#991b1b'],
  veg: ['🌿 Végé', '#dcfce7', '#166534'],
  halal: ['Halal', '#e0f2fe', '#075985'],
  popular: ['🔥 Populaire', '#ffedd5', '#9a3412'],
};

export function renderBadgeHtml(badge, escapeHtml) {
  const b = BADGE_LABELS[badge];
  if (!b) return '';
  return `<span class="sf-item-badge" style="background:${b[1]};color:${b[2]}">${escapeHtml(b[0])}</span>`;
}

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

export function getSavedUtm() {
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
  const utm = getSavedUtm();
  trackPixelEvent(eventType, value);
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

export function injectSeoSchema(store) {
  if (store.demo || document.getElementById('allonssy-jsonld')) return;
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'Restaurant',
    name: store.name,
    description: store.seo_description || store.description || undefined,
    telephone: store.phone || undefined,
    image: store.banner_url || store.logo_url || undefined,
    url: store.slug ? `https://${store.slug}.allonssy.com/` : location.href,
    address: store.address ? {
      '@type': 'PostalAddress',
      streetAddress: store.address,
      addressLocality: store.city || undefined,
      postalCode: store.postal_code || undefined,
      addressCountry: 'FR',
    } : undefined,
    servesCuisine: 'Restaurant',
    priceRange: '€€',
  };
  const script = document.createElement('script');
  script.id = 'allonssy-jsonld';
  script.type = 'application/ld+json';
  script.textContent = JSON.stringify(schema);
  document.head.appendChild(script);
}

export function getOpenNowStatus(openingHours, lang) {
  if (!Array.isArray(openingHours) || openingHours.length !== 7) return null;
  const en = lang === 'en';
  try {
    const now = new Date();
    const parisParts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Paris', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
    }).formatToParts(now);
    const wdMap = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };
    const dayIdx = wdMap[parisParts.find(p => p.type === 'weekday')?.value];
    const hour = Number(parisParts.find(p => p.type === 'hour')?.value || 0);
    const min = Number(parisParts.find(p => p.type === 'minute')?.value || 0);
    if (dayIdx === undefined) return null;
    const raw = String(openingHours[dayIdx] || '').trim();
    if (!raw) return null;
    if (/ferm|closed/i.test(raw)) return { open: false, label: en ? 'Closed today' : 'Fermé aujourd’hui' };
    const curMin = hour * 60 + min;
    const ranges = [...raw.matchAll(/(\d{1,2})[:h](\d{2})?\s*[-–—]\s*(\d{1,2})[:h](\d{2})?/gi)];
    if (!ranges.length) return null;
    for (const m of ranges) {
      const start = Number(m[1]) * 60 + Number(m[2] || 0);
      let end = Number(m[3]) * 60 + Number(m[4] || 0);
      if (end <= start) end += 1440;
      const check = curMin < start && end > 1440 ? curMin + 1440 : curMin;
      if (check >= start && check < end) {
        const closeStr = `${String(m[3]).padStart(2, '0')}:${String(m[4] || '00').padStart(2, '0')}`;
        return { open: true, label: en ? `Open now · until ${closeStr}` : `Ouvert · jusqu’à ${closeStr}` };
      }
    }
    return { open: false, label: en ? 'Closed now' : 'Fermé actuellement' };
  } catch { return null; }
}

function hasConfiguredPixels(store) {
  const pixels = store?.marketing_config?.pixels;
  if (!pixels || typeof pixels !== 'object') return false;
  return Boolean(
    (pixels.ga4 && /^G-[A-Z0-9]{6,14}$/.test(pixels.ga4)) ||
    (pixels.meta && /^\d{10,20}$/.test(pixels.meta)) ||
    (pixels.tiktok && /^[A-Z0-9]{8,32}$/.test(pixels.tiktok))
  );
}

export function trackPixelEvent(eventType, value = null) {
  if (!hasMarketingConsent()) return;
  try {
    const num = Number(value);
    const val = Number.isFinite(num) && num > 0 ? num : undefined;
    if (window.gtag) {
      const map = { add_to_cart: 'add_to_cart', begin_checkout: 'begin_checkout', order_complete: 'purchase' };
      if (map[eventType]) window.gtag('event', map[eventType], val ? { value: val, currency: 'EUR' } : {});
    }
    if (window.fbq) {
      const map = { add_to_cart: 'AddToCart', begin_checkout: 'InitiateCheckout', order_complete: 'Purchase' };
      if (map[eventType]) window.fbq('track', map[eventType], val ? { value: val, currency: 'EUR' } : {});
    }
    if (window.ttq?.track) {
      const map = { add_to_cart: 'AddToCart', begin_checkout: 'InitiateCheckout', order_complete: 'CompletePayment' };
      if (map[eventType]) window.ttq.track(map[eventType], val ? { value: val, currency: 'EUR' } : {});
    }
  } catch {}
}

export function injectPixels(store) {
  if (store.demo || store.is_test_mode) return;
  if (!hasMarketingConsent()) return;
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
    window.gtag('config', pixels.ga4, { anonymize_ip: true });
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
  if (pixels.tiktok && /^[A-Z0-9]{8,32}$/.test(pixels.tiktok) && !window.__allonssyTikTok) {
    window.__allonssyTikTok = true;
    /* eslint-disable */
    !function (w, d, t) {
      w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];
      ttq.methods=["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie"];
      ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};
      for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);
      ttq.load=function(e,n){var i="https://analytics.tiktok.com/i18n/pixel/events.js";
      ttq._i=ttq._i||{};ttq._i[e]=[];ttq._i[e]._u=i;ttq._t=ttq._t||{};ttq._t[e]=+new Date;
      var o=document.createElement("script");o.type="text/javascript";o.async=!0;o.src=i+"?sdkid="+e+"&lib="+t;
      var a=document.getElementsByTagName("script")[0];a.parentNode.insertBefore(o,a)};
      ttq.load(pixels.tiktok);
      ttq.page();
    }(window, document, 'ttq');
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
  const featuredItems = items.filter(i => i.is_featured);
  if (!hasConfigured && !featuredItems.length) return { beforeMenu: '', afterMenu: '' };

  const formatPrice = new Intl.NumberFormat(en ? 'en-IE' : 'fr-FR', { style: 'currency', currency: store.currency || 'EUR' });
  const menuIdx = sections.findIndex(s => s.type === 'menu');
  const before = [];
  const after = [];

  sections.forEach((sec, idx) => {
    const forceFeatured = sec.type === 'featured' && featuredItems.length > 0 && !hasConfigured;
    if ((!forceFeatured && sec.enabled === false) || ['hero', 'menu', 'contact'].includes(sec.type)) return;
    let html = '';
    if (sec.type === 'trust_bar' && Array.isArray(sec.items) && sec.items.length) {
      html = `<section class="sf-shell sf-trust-bar">${sec.items.map(it => `<div class="sf-trust-item"><span class="sf-trust-icon">${escapeHtml(it.icon || '✨')}</span><strong>${escapeHtml(it.title || '')}</strong><small>${escapeHtml(it.text || '')}</small></div>`).join('')}</section>`;
    } else if (sec.type === 'featured' && items.length) {
      const limit = Math.max(2, Math.min(8, Number(sec.limit) || 4));
      const list = featuredItems.length ? featuredItems.slice(0, limit) : items.filter(i => i.image_url).slice(0, limit);
      if (list.length) {
        html = `<section class="sf-shell sf-featured">
          <div class="sf-sec-head"><h2>${escapeHtml(sec.title || text('Nos best-sellers', 'Best-sellers'))}</h2>${sec.subtitle ? `<p>${escapeHtml(sec.subtitle)}</p>` : ''}</div>
          <div class="sf-featured-grid">${list.map(item => {
            const sizes = Array.isArray(item.sizes) ? item.sizes : [];
            const price = sizes.length ? Math.min(...sizes.map(sz => Number(sz.price))) : Number(item.price);
            return `<article class="sf-card">${item.image_url ? `<div class="sf-card-media"><img src="${escapeHtml(item.image_url)}" alt="" loading="lazy"></div>` : ''}<div class="sf-card-body">${renderBadgeHtml(item.badge, escapeHtml)}<h4>${escapeHtml(item.name)}</h4><div class="sf-card-action"><strong>${formatPrice.format(price)}</strong><button type="button" class="add-item-btn" data-item-id="${escapeHtml(item.id)}">${text('Choisir', 'Choose')} +</button></div></div></article>`;
          }).join('')}</div>
        </section>`;
      }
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

export async function mountStorefrontExtras(container, store, supabase, lang) {
  const en = lang === 'en';
  const text = (fr, e) => (en ? e : fr);
  applyThemeTokens(container.querySelector('.storefront'), store);
  injectSeoSchema(store);
  if (!store.demo && !store.is_test_mode && hasConfiguredPixels(store)) {
    mountConsentBanner(container, {
      lang,
      hasTrackers: true,
      onAccept: () => injectPixels(store),
    });
  }
  injectPixels(store);
  trackStoreEvent(supabase, store, 'page_view');

  // Live order status tracker (?order=<uuid>)
  const orderToken = new URLSearchParams(location.search).get('order');
  const paidFlag = new URLSearchParams(location.search).get('paid');
  if (orderToken && /^[0-9a-f-]{36}$/i.test(orderToken) && !store.demo) {
    mountOrderTrackerModal(supabase, orderToken, lang, paidFlag);
  }

  // Handle 1-click unsubscribe links (?unsub=<uuid>)
  const unsubToken = new URLSearchParams(location.search).get('unsub');
  if (unsubToken && /^[0-9a-f-]{36}$/i.test(unsubToken) && !store.demo) {
    try {
      await supabase.rpc('restaurant_public_unsubscribe', { p_token: unsubToken });
      const banner = document.createElement('div');
      banner.className = 'sf-test';
      banner.textContent = text('Vous êtes bien désinscrit(e) de notre liste.', 'You have been unsubscribed.');
      container.prepend(banner);
    } catch {}
  }

  // Show Open Now badge in details bar if opening_hours configured
  const openStatus = getOpenNowStatus(store.opening_hours, lang);
  const detailsBar = container.querySelector('.sf-details');
  if (openStatus && detailsBar && !detailsBar.querySelector('.sf-open-pill')) {
    const p = document.createElement('p');
    p.innerHTML = `<strong class="sf-open-pill" style="color:${openStatus.open ? '#15803d' : '#b91c1c'}">● ${openStatus.label}</strong>`;
    detailsBar.prepend(p);
  }

  // Extra Pages footer links & modal viewer
  if (!store.demo) {
    supabase.from('restaurant_pages').select('slug,title,content').eq('store_id', store.id).eq('enabled', true).then(({ data: pages }) => {
      if (!pages?.length) return;
      const footerShell = container.querySelector('footer .sf-shell');
      if (!footerShell) return;
      const nav = document.createElement('div');
      nav.className = 'sf-footer-pages';
      nav.innerHTML = pages.map(pg => `<button type="button" data-sf-page="${pg.slug}">${String(pg.title).replace(/</g, '&lt;')}</button>`).join('');
      footerShell.appendChild(nav);
      nav.querySelectorAll('[data-sf-page]').forEach(btn => {
        btn.onclick = () => {
          const pg = pages.find(x => x.slug === btn.dataset.sfPage);
          if (!pg) return;
          const modal = document.createElement('div');
          modal.className = 'sf-popup-backdrop';
          modal.innerHTML = `<div class="sf-popup-card" style="text-align:left;max-width:600px;max-height:80vh;overflow-y:auto">
            <button type="button" class="sf-popup-close">×</button>
            <h3>${String(pg.title).replace(/</g, '&lt;')}</h3>
            <div style="white-space:pre-line;font-size:14px;line-height:1.6;color:#334155">${String(pg.content).replace(/</g, '&lt;')}</div>
          </div>`;
          document.body.appendChild(modal);
          modal.querySelector('.sf-popup-close').onclick = () => modal.remove();
          modal.onclick = e => { if (e.target === modal) modal.remove(); };
        };
      });
    }).catch(() => {});
  }

  // Digital Loyalty Stamp Card lookup button in footer
  if (store.marketing_config?.loyalty?.enabled && !store.demo) {
    const footerShell = container.querySelector('footer .sf-shell');
    if (footerShell && !footerShell.querySelector('#sf-loyalty-btn')) {
      const btn = document.createElement('button');
      btn.id = 'sf-loyalty-btn';
      btn.type = 'button';
      btn.className = 'sf-loyalty-trigger';
      btn.textContent = text('🎁 Ma carte fidélité', '🎁 My Loyalty Card');
      btn.onclick = () => {
        const modal = document.createElement('div');
        modal.className = 'sf-popup-backdrop';
        modal.innerHTML = `<div class="sf-popup-card">
          <button type="button" class="sf-popup-close">×</button>
          <div class="sf-popup-badge">${text('CARTE FIDÉLITÉ', 'LOYALTY STAMPS')}</div>
          <h3>${text('Vérifiez vos tampons', 'Check your stamps')}</h3>
          <form id="sf-loy-form"><input name="contact" required placeholder="${text('Téléphone ou e-mail', 'Phone or email')}"><button type="submit" class="sf-primary" style="width:100%;justify-content:center">${text('Consulter', 'Check')}</button></form>
          <div id="sf-loy-result" style="font-size:14px;font-weight:700;margin-top:8px"></div>
        </div>`;
        document.body.appendChild(modal);
        modal.querySelector('.sf-popup-close').onclick = () => modal.remove();
        modal.onclick = e => { if (e.target === modal) modal.remove(); };
        modal.querySelector('#sf-loy-form').onsubmit = async e => {
          e.preventDefault();
          const out = modal.querySelector('#sf-loy-result');
          const { data } = await supabase.rpc('restaurant_public_loyalty_lookup', { p_store_id: store.id, p_contact: e.target.elements.contact.value.trim() });
          if (data?.enabled) {
            out.innerHTML = `<div style="font-size:28px;color:#0f766e">${data.stamps} / ${data.required}</div><div>${String(data.reward_text || '').replace(/</g, '&lt;')}</div>`;
          } else out.textContent = text('Carte non disponible.', 'Card unavailable.');
        };
      };
      footerShell.appendChild(btn);
    }
  }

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
            p_store_id: store.id, p_email: email, p_phone: phone, p_source: form.dataset.sfSubscribe || 'newsletter',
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

  // Welcome Promo Popup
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


export function mountOrderTrackerModal(supabase, token, lang = 'fr', paidFlag = null) {
  const en = lang === 'en';
  const text = (fr, e) => (en ? e : fr);
  document.getElementById('sf-order-tracker')?.remove();
  const modal = document.createElement('div');
  modal.id = 'sf-order-tracker';
  modal.className = 'sf-popup-backdrop';
  document.body.appendChild(modal);

  let timer = null;
  const close = () => { if (timer) clearInterval(timer); modal.remove(); };

  const statusSteps = [
    ['received', text('Reçue', 'Received')],
    ['preparing', text('En préparation', 'Preparing')],
    ['ready', text('Prête', 'Ready')],
    ['completed', text('Terminée', 'Completed')],
  ];

  async function refresh() {
    const { data, error } = await supabase.rpc('restaurant_get_order_status', { p_token: token });
    if (error || !data) {
      modal.innerHTML = `<div class="sf-popup-card">
        <button type="button" class="sf-popup-close">×</button>
        <h3>${text('Suivi indisponible', 'Tracking unavailable')}</h3>
        <p>${text('Vérifiez le lien de suivi ou contactez le restaurant.', 'Check the tracking link or contact the restaurant.')}</p>
      </div>`;
      modal.querySelector('.sf-popup-close').onclick = close;
      return;
    }
    const idx = Math.max(0, statusSteps.findIndex(([k]) => k === data.status));
    const cancelled = data.status === 'cancelled';
    const paidBadge = data.payment_status === 'paid'
      ? `<span class="sf-trk-badge ok">✓ ${text('Payée en ligne', 'Paid online')}</span>`
      : `<span class="sf-trk-badge warn">${text('Paiement au retrait', 'Pay at pickup')}</span>`;
    const paidNotice = paidFlag === '1'
      ? `<div class="sf-trk-note ok">✓ ${text('Paiement confirmé !', 'Payment confirmed!')}</div>`
      : paidFlag === '0'
        ? `<div class="sf-trk-note warn">${text('Paiement en ligne annulé — vous pourrez régler au retrait.', 'Online payment canceled — you can pay at pickup.')}</div>`
        : '';

    modal.innerHTML = `<div class="sf-popup-card" style="text-align:left;max-width:460px">
      <button type="button" class="sf-popup-close">×</button>
      <div class="sf-popup-badge">${text('SUIVI DE COMMANDE EN DIRECT', 'LIVE ORDER TRACKER')}</div>
      <h3 style="margin:0">${String(data.store_name || '').replace(/</g,'&lt;')} · #${String(data.daily_number || data.order_number || '')}</h3>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">${paidBadge}<span style="font-size:13px;font-weight:800;color:#0f172a">${Number(data.total_price || 0).toFixed(2)} €</span></div>
      ${paidNotice}
      ${cancelled ? `<div class="sf-trk-note warn">${text('Commande annulée.', 'Order canceled.')}</div>` : `
        <ol class="sf-trk-steps">
          ${statusSteps.map(([, label], i) => `<li class="${i <= idx ? 'done' : ''} ${i === idx ? 'current' : ''}"><span>${i + 1}</span><strong>${label}</strong></li>`).join('')}
        </ol>`}
      ${data.pickup_time ? `<p style="font-size:13px;color:#475569;margin:0"><strong>${text('Retrait prévu :', 'Pickup time:')}</strong> ${String(data.pickup_time).replace(/</g,'&lt;')}</p>` : ''}
      ${data.store_address ? `<a class="sf-secondary" style="width:100%;justify-content:center;text-decoration:none" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(data.store_address)}">📍 ${text('Itinéraire vers le restaurant', 'Directions to restaurant')}</a>` : ''}
      <p style="font-size:11px;color:#64748b;margin:0;text-align:center">${text('Actualisation automatique toutes les 15 secondes', 'Auto-refreshes every 15 seconds')}</p>
    </div>`;
    modal.querySelector('.sf-popup-close').onclick = close;
    modal.onclick = e => { if (e.target === modal) close(); };
    if (data.status === 'completed' || data.status === 'cancelled') {
      if (timer) { clearInterval(timer); timer = null; }
    }
  }

  refresh();
  timer = setInterval(refresh, 15000);
}
