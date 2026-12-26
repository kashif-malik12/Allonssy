import { createGrowthPanels } from './growth_tools.js?v=market1';
// Shopify-grade Owner Marketing Suite:
// Funnel analytics, UTM sources, daily SVG trend, VIP Subscribers CRM (+ CSV export),
// Welcome Offer Popup builder, Pixels (GA4 / Meta / TikTok), Playbooks, Campaigns, UTM Builder & QR Flyer.

import qrcode from 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/+esm';

function makeQrSvg(url) {
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  return qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
}

export function createMarketingPortal({
  store,
  items = [],
  supabase,
  getLang,
  escapeHtml,
  demo = false,
  onDiscountsChanged,
  onStoreUpdated,
  onOpenSiteAdmin,
}) {
  let section = 'overview'; // overview | audience | promos | campaigns | utm | pixels
  let days = 30;
  let loading = false;
  let loaded = false;
  let busy = false;
  let statusMsg = null;
  let subFilter = '';
  let data = {
    is_test: Boolean(store.is_test_mode),
    stats: {},
    top_items: [],
    recent_customers: [],
    campaigns: [],
    discounts: [],
  };
  let suite = {
    funnel: { page_views: 0, add_to_cart: 0, begin_checkout: 0, order_complete: 0, promo_clicks: 0, popup_views: 0, popup_converts: 0, newsletter_signups: 0 },
    utm_sources: [],
    trend: [],
    subscriber_count: 0,
    subscribers: [],
  };
  let editingCampaign = null;
  let promoForm = { name: '', code: '', discount_type: 'percentage', value: '10', min_order: '0', max_uses: '', expires_at: '', first_order_only: false };
  let bannerText = store.announcement_bar || '';
  let bannerActive = Boolean(store.announcement_active);
  const mc = () => (store.marketing_config && typeof store.marketing_config === 'object' ? store.marketing_config : {});
  let popupCfg = {
    enabled: Boolean(mc().popup?.enabled),
    delay_seconds: Number(mc().popup?.delay_seconds) || 6,
    title: mc().popup?.title || '',
    subtitle: mc().popup?.subtitle || '',
    promo_code: mc().popup?.promo_code || '',
  };
  let pixelCfg = {
    ga4: mc().pixels?.ga4 || '',
    meta: mc().pixels?.meta || '',
    tiktok: mc().pixels?.tiktok || '',
  };
  let utmBuilder = { source: 'instagram', medium: 'social', campaign: 'weekend-offer', promo: '' };
  let copyTemplateIdx = 0;
  const growth = createGrowthPanels({ store, items, supabase, getLang, escapeHtml, demo, onStoreUpdated });

  function say(fr, en) { return getLang() === 'en' ? en : fr; }
  function money(v) {
    return new Intl.NumberFormat(getLang() === 'en' ? 'en-IE' : 'fr-FR', {
      style: 'currency', currency: store.currency || 'EUR',
    }).format(Number(v || 0));
  }
  function baseUrl() {
    return store.slug ? `https://${store.slug}.allonssy.com/` : new URL('./', window.location.href).href;
  }
  function trackedUrl() {
    const u = new URL(baseUrl());
    if (utmBuilder.source) u.searchParams.set('utm_source', utmBuilder.source.trim().toLowerCase());
    if (utmBuilder.medium) u.searchParams.set('utm_medium', utmBuilder.medium.trim().toLowerCase());
    if (utmBuilder.campaign) u.searchParams.set('utm_campaign', utmBuilder.campaign.trim().toLowerCase().replace(/\s+/g, '-'));
    if (utmBuilder.promo) u.searchParams.set('promo', utmBuilder.promo.trim().toUpperCase());
    return u.href;
  }

  function socialTemplates() {
    const url = trackedUrl();
    const activePromo = (data.discounts || []).find(d => d.is_active !== false);
    const pFr = activePromo ? `🎁 ${activePromo.name} (${activePromo.discount_type === 'percentage' ? `-${activePromo.value}%` : `-${activePromo.value}€`})` : '🔥 Commande directe en ligne';
    const pEn = activePromo ? `🎁 ${activePromo.name} (${activePromo.discount_type === 'percentage' ? `-${activePromo.value}%` : `-${activePromo.value}€`})` : '🔥 Direct online ordering';
    return [
      { label: say('Reel / Post', 'Reel / Post'), text: say(`🍽️ ${store.name}${store.city ? ` · ${store.city}` : ''}\n${pFr}\n👉 Commandez en 30s : ${url}`, `🍽️ ${store.name}${store.city ? ` · ${store.city}` : ''}\n${pEn}\n👉 Order in 30s: ${url}`) },
      { label: say('WhatsApp VIP', 'WhatsApp VIP'), text: say(`Bonjour ! 🎉 Offre spéciale chez ${store.name} :\n${pFr}\nCliquez ici pour commander sans attente : ${url}`, `Hi! 🎉 Special deal at ${store.name}:\n${pEn}\nTap to skip the line: ${url}`) },
      { label: say('E-mail Promo', 'Email Blast'), text: say(`Objet : ${pFr} chez ${store.name}\n\nNous vous préparons vos plats préférés tout chauds !\nCommandez directement sur notre site (0% commission) : ${url}`, `Subject: ${pEn} at ${store.name}\n\nYour favorite dishes are ready fresh!\nOrder direct with 0% commission: ${url}`) },
    ];
  }

  async function load(rerender) {
    if (loading) return;
    loaded = true;
    if (demo) {
      data.stats = { orders_30d: 48, revenue_30d: 1094.5, online_orders_30d: 26, unique_customers: 32, repeat_customers: 14, discount_uses_30d: 9, discount_total_30d: 48.2 };
      suite = {
        funnel: { page_views: 420, add_to_cart: 112, begin_checkout: 54, order_complete: 26, promo_clicks: 38, popup_views: 190, popup_converts: 24, newsletter_signups: 19 },
        utm_sources: [{ source: 'instagram', campaign: 'weekend-offer', visits: 180, orders: 12, revenue: 312.4 }, { source: 'qr_flyer', campaign: 'table-menu', visits: 95, orders: 9, revenue: 218 }],
        trend: Array.from({ length: 14 }, (_, i) => ({ day: `J-${13 - i}`, visits: 18 + (i * 3) % 24, orders: 1 + i % 5 })),
        subscriber_count: 24,
        subscribers: [{ id: '1', name: 'Samira D.', email: 'samira@example.com', phone: '06 12 34 56 78', source: 'popup', tags: ['web', 'popup'], created_at: new Date().toISOString() }],
      };
      rerender(); return;
    }
    loading = true;
    try {
      const [ov, st] = await Promise.all([
        supabase.rpc('restaurant_owner_marketing_overview', { p_store_id: store.id }),
        supabase.rpc('restaurant_owner_marketing_suite', { p_store_id: store.id, p_days: days }),
      ]);
      if (ov.error) throw ov.error;
      if (ov.data) data = ov.data;
      if (!st.error && st.data) suite = st.data;
    } catch (e) {
      statusMsg = { type: 'err', text: e?.message || say('Erreur de chargement marketing.', 'Could not load marketing data.') };
    } finally {
      loading = false;
      rerender();
    }
  }

  async function saveMarketingConfig(rerender, okText) {
    if (busy) return;
    const nextConfig = {
      ...mc(),
      popup: {
        enabled: Boolean(popupCfg.enabled),
        delay_seconds: Math.max(2, Math.min(60, Number(popupCfg.delay_seconds) || 6)),
        title: popupCfg.title.trim(),
        subtitle: popupCfg.subtitle.trim(),
        promo_code: popupCfg.promo_code.trim().toUpperCase(),
      },
      pixels: {
        ga4: pixelCfg.ga4.trim().toUpperCase(),
        meta: pixelCfg.meta.trim(),
        tiktok: pixelCfg.tiktok.trim().toUpperCase(),
      },
    };
    if (demo) {
      store.marketing_config = nextConfig;
      statusMsg = { type: 'ok', text: okText };
      rerender(); return;
    }
    busy = true; statusMsg = null; rerender();
    try {
      const { data: res, error } = await supabase.rpc('restaurant_owner_save_design', {
        p_store_id: store.id,
        p_payload: { marketing_config: nextConfig },
        p_mode: 'publish',
      });
      if (error) throw error;
      store.marketing_config = res?.marketing_config || nextConfig;
      onStoreUpdated?.(store);
      statusMsg = { type: 'ok', text: okText };
    } catch (e) {
      statusMsg = { type: 'err', text: e?.message || say('Erreur.', 'Validation failed.') };
    } finally { busy = false; rerender(); }
  }

  function renderFunnel() {
    const f = suite.funnel || {};
    const steps = [
      [say('Visites site', 'Storefront Visits'), Number(f.page_views || 0), '#0f766e'],
      [say('Ajouts panier', 'Added to Cart'), Number(f.add_to_cart || 0), '#0284c7'],
      [say('Paiement démarré', 'Checkout Started'), Number(f.begin_checkout || 0), '#d97706'],
      [say('Commandes', 'Orders Completed'), Number(f.order_complete || 0), '#16a34a'],
    ];
    const maxV = Math.max(1, steps[0][1]);
    return `<div class="space-y-2.5">
      ${steps.map(([label, val, color], i) => {
        const pct = Math.round((val / maxV) * 100);
        const stepRate = i > 0 && steps[i - 1][1] > 0 ? Math.round((val / steps[i - 1][1]) * 100) + '%' : '';
        return `<div>
          <div class="flex items-center justify-between text-xs font-bold mb-1">
            <span class="text-slate-700">${label}</span>
            <span class="text-slate-900">${val} ${stepRate ? `<span class="text-[10px] font-semibold text-teal-700">(${stepRate})</span>` : ''}</span>
          </div>
          <div class="h-3 rounded-full bg-slate-100 overflow-hidden">
            <div class="h-full rounded-full transition-all" style="width:${Math.max(val > 0 ? 5 : 0, pct)}%;background:${color}"></div>
          </div>
        </div>`;
      }).join('')}
    </div>`;
  }

  function renderTrendChart() {
    const rows = Array.isArray(suite.trend) ? suite.trend : [];
    if (!rows.length) return `<p class="text-xs text-slate-500">${say('Aucune donnée de tendance.', 'No trend data yet.')}</p>`;
    const maxV = Math.max(1, ...rows.map(r => Number(r.visits || 0)));
    return `<div class="flex items-end gap-1 h-28 pt-2">
      ${rows.map(r => {
        const vh = Math.max(4, Math.round((Number(r.visits || 0) / maxV) * 100));
        const oh = Number(r.orders || 0) > 0 ? Math.max(6, Math.round((Number(r.orders || 0) / maxV) * 100)) : 0;
        const shortDay = String(r.day || '').slice(-5);
        return `<div class="flex-1 flex flex-col items-center justify-end h-full gap-0.5" title="${escapeHtml(r.day)}: ${r.visits} visits / ${r.orders} orders">
          <div class="w-full flex items-end justify-center gap-0.5 flex-1">
            <div class="w-1/2 rounded-t bg-teal-200" style="height:${vh}%"></div>
            ${oh ? `<div class="w-1/2 rounded-t bg-orange-500" style="height:${oh}%"></div>` : ''}
          </div>
          <span class="text-[8px] text-slate-400 truncate max-w-full">${escapeHtml(shortDay)}</span>
        </div>`;
      }).join('')}
    </div>
    <div class="flex items-center gap-3 mt-2 text-[10px] font-bold text-slate-500">
      <span><i class="inline-block w-2 h-2 rounded bg-teal-200 mr-1"></i>${say('Visites', 'Visits')}</span>
      <span><i class="inline-block w-2 h-2 rounded bg-orange-500 mr-1"></i>${say('Commandes', 'Orders')}</span>
    </div>`;
  }

  function renderHtml() {
    const s = data.stats || {};
    const url = trackedUrl();
    const tpls = socialTemplates();
    const activeCopy = tpls[copyTemplateIdx] || tpls[0];
    let qrSvg = '';
    try { qrSvg = makeQrSvg(url); } catch { qrSvg = ''; }
    const filteredSubs = (suite.subscribers || []).filter(sub => {
      if (!subFilter.trim()) return true;
      const q = subFilter.toLowerCase();
      return `${sub.name || ''} ${sub.email || ''} ${sub.phone || ''} ${sub.source || ''}`.toLowerCase().includes(q);
    });

    return `
      <div class="flex-1 overflow-y-auto">
        <div class="max-w-[1320px] mx-auto space-y-4 pb-10">
          <!-- Header -->
          <div class="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <div class="flex items-center flex-wrap gap-2">
                <h2 class="text-lg sm:text-xl font-black text-slate-900">📣 ${say('Suite Marketing Pro', 'Marketing Suite')}</h2>
                <span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200">Shopify-Style</span>
                ${data.is_test ? `<span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">${say('Mode test', 'Test metrics')}</span>` : ''}
              </div>
              <p class="text-xs text-slate-500 mt-1">${say('Funnel de conversion, CRM VIP, popup de bienvenue, campagnes UTM, QR Flyers et Pixels GA4/Meta.', 'Conversion funnel, VIP audience CRM, welcome popups, UTM links, QR flyers & GA4/Meta pixels.')}</p>
            </div>
            <div class="flex items-center flex-wrap gap-2">
              <select id="mk-days" class="rounded-xl border border-slate-300 px-2.5 py-2 text-xs font-bold bg-white">
                ${[7, 30, 90].map(d => `<option value="${d}" ${days === d ? 'selected' : ''}>${d} ${say('jours', 'days')}</option>`).join('')}
              </select>
              <button type="button" id="mk-refresh" class="px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold">↻ ${say('Actualiser', 'Refresh')}</button>
              <button type="button" id="mk-open-design" class="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold">🎨 ${say('Theme Studio', 'Theme Studio')}</button>
            </div>
          </div>

          ${statusMsg ? `<div role="status" class="rounded-xl px-4 py-2 text-sm font-semibold border ${statusMsg.type === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-800'}">${escapeHtml(statusMsg.text)}</div>` : ''}

          <!-- Navigation -->
          <div class="inline-flex flex-wrap bg-white border border-slate-200 p-1 rounded-xl gap-1">
            ${[
              ['overview', `📊 ${say('Funnel & Stats', 'Funnel & Stats')}`],
              ['audience', `👥 ${say('Audience VIP', 'Audience CRM')} (${suite.subscriber_count || 0})`],
              ['promos', `🎁 ${say('Promos & Popup', 'Promos & Popup')}`],
              ['campaigns', `⚡ ${say('Playbooks & Campagnes', 'Playbooks & Campaigns')}`],
              ['utm', `🔗 ${say('Liens UTM & QR', 'UTM Links & QR')}`],
              ['broadcasts', `✉️ ${say('E-mails VIP', 'Email Broadcasts')}`],
              ['loyalty', `🎁 ${say('Fidélité & Avis', 'Loyalty & Reviews')}`],
              ['pixels', `📡 ${say('Pixels & GA4', 'Pixels & Tracking')}`],
            ].map(([id, label]) => `<button type="button" data-mk-section="${id}" class="px-3 py-2 rounded-lg text-xs font-extrabold transition ${section === id ? 'bg-teal-700 text-white shadow' : 'text-slate-600 hover:bg-slate-100'}">${label}</button>`).join('')}
          </div>

          ${section === 'overview' ? `
            <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div class="bg-white rounded-2xl border border-slate-200 p-4"><div class="text-[11px] font-bold uppercase text-slate-500">${say('Chiffre d’affaires', 'Revenue')}</div><div class="text-2xl font-black text-slate-900 mt-1">${money(s.revenue_30d)}</div><div class="text-[11px] text-slate-500">${Number(s.orders_30d || 0)} ${say('commandes', 'orders')}</div></div>
              <div class="bg-white rounded-2xl border border-slate-200 p-4"><div class="text-[11px] font-bold uppercase text-slate-500">${say('Conversion visite → cmd', 'Conversion rate')}</div><div class="text-2xl font-black text-teal-700 mt-1">${suite.funnel?.page_views ? ((Number(suite.funnel.order_complete || 0) / Number(suite.funnel.page_views)) * 100).toFixed(1) : '0.0'}%</div><div class="text-[11px] text-slate-500">${Number(suite.funnel?.page_views || 0)} ${say('visites', 'visits')}</div></div>
              <div class="bg-white rounded-2xl border border-slate-200 p-4"><div class="text-[11px] font-bold uppercase text-slate-500">${say('Abonnés VIP', 'VIP Subscribers')}</div><div class="text-2xl font-black text-indigo-700 mt-1">${Number(suite.subscriber_count || 0)}</div><div class="text-[11px] text-slate-500">${Number(suite.funnel?.popup_converts || 0)} ${say('via popup', 'from popup')}</div></div>
              <div class="bg-white rounded-2xl border border-slate-200 p-4"><div class="text-[11px] font-bold uppercase text-slate-500">${say('Clients fidèles', 'Repeat buyers')}</div><div class="text-2xl font-black text-orange-600 mt-1">${Number(s.repeat_customers || 0)}</div><div class="text-[11px] text-slate-500">${Number(s.discount_uses_30d || 0)} ${say('promos utilisées', 'promos used')}</div></div>
            </div>

            <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <section class="bg-white rounded-2xl border border-slate-200 p-5"><h3 class="text-sm font-black text-slate-900 mb-3">Conversion Funnel (${days}j)</h3>${renderFunnel()}</section>
              <section class="bg-white rounded-2xl border border-slate-200 p-5"><h3 class="text-sm font-black text-slate-900 mb-3">${say('Tendance quotidienne (14j)', 'Daily trend (14d)')}</h3>${renderTrendChart()}</section>
            </div>

            <section class="bg-white rounded-2xl border border-slate-200 p-5">
              <h3 class="text-sm font-black text-slate-900 mb-3">🌐 ${say('Sources de trafic & Campagnes UTM', 'Traffic sources & UTM attribution')}</h3>
              ${(suite.utm_sources || []).length ? `<div class="overflow-x-auto"><table class="w-full text-xs text-left">
                <thead><tr class="border-b border-slate-200 text-slate-500 uppercase text-[10px]"><th class="py-2">${say('Source', 'Source')}</th><th class="py-2">${say('Campagne', 'Campaign')}</th><th class="py-2 text-right">${say('Visites', 'Visits')}</th><th class="py-2 text-right">${say('Commandes', 'Orders')}</th><th class="py-2 text-right">${say('Revenus', 'Revenue')}</th></tr></thead>
                <tbody class="divide-y divide-slate-100">${suite.utm_sources.map(u => `<tr><td class="py-2 font-bold">${escapeHtml(u.source)}</td><td class="py-2 text-slate-600">${escapeHtml(u.campaign)}</td><td class="py-2 text-right">${u.visits}</td><td class="py-2 text-right font-bold text-teal-700">${u.orders}</td><td class="py-2 text-right font-bold">${money(u.revenue)}</td></tr>`).join('')}</tbody>
              </table></div>` : `<p class="text-xs text-slate-500">${say('Partagez un lien UTM ou QR Flyer pour voir quelles campagnes génèrent le plus de commandes.', 'Share a tracked UTM link or QR flyer to see which channels drive real orders.')}</p>`}
            </section>
          ` : section === 'audience' ? `
            <section class="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 class="text-sm font-black text-slate-900">${say('Audience & Abonnés VIP', 'Audience & VIP Subscribers')} (${suite.subscriber_count || 0})</h3>
                  <p class="text-xs text-slate-500">${say('Collectés via votre section Club VIP et votre popup de bienvenue.', 'Collected from your storefront VIP section and welcome popup.')}</p>
                </div>
                <div class="flex items-center gap-2">
                  <input id="mk-sub-search" value="${escapeHtml(subFilter)}" placeholder="${say('Rechercher…', 'Search…')}" class="rounded-xl border border-slate-300 px-3 py-1.5 text-xs">
                  <button type="button" id="mk-export-csv" class="px-3 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold">⬇ CSV</button>
                </div>
              </div>
              ${filteredSubs.length ? `<div class="overflow-x-auto"><table class="w-full text-xs text-left">
                <thead><tr class="border-b border-slate-200 text-slate-500 uppercase text-[10px]"><th class="py-2">${say('Nom', 'Name')}</th><th class="py-2">Email</th><th class="py-2">${say('Tél', 'Phone')}</th><th class="py-2">${say('Source', 'Source')}</th><th class="py-2">${say('Date', 'Joined')}</th></tr></thead>
                <tbody class="divide-y divide-slate-100">${filteredSubs.map(sub => `<tr>
                  <td class="py-2 font-bold">${escapeHtml(sub.name || '—')}</td>
                  <td class="py-2">${escapeHtml(sub.email || '—')}</td>
                  <td class="py-2">${escapeHtml(sub.phone || '—')}</td>
                  <td class="py-2"><span class="px-2 py-0.5 rounded-full bg-slate-100 text-[10px] font-bold uppercase">${escapeHtml(sub.source || 'web')}</span></td>
                  <td class="py-2 text-slate-500">${sub.created_at ? new Date(sub.created_at).toLocaleDateString() : ''}</td>
                </tr>`).join('')}</tbody>
              </table></div>` : `<p class="text-xs text-slate-500">${say('Aucun abonné pour le moment. Activez le Popup de bienvenue ou la section Club VIP !', 'No subscribers yet. Enable the Welcome Popup or VIP Newsletter section!')}</p>`}
            </section>
          ` : section === 'promos' ? `
            <div class="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <section class="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                <h3 class="text-sm font-black text-slate-900">📣 ${say('Bandeau d’annonce', 'Announcement Bar')}</h3>
                <label class="flex items-center justify-between text-xs font-bold rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                  <span>${say('Activer', 'Active')}</span>
                  <input type="checkbox" id="mk-banner-active" ${bannerActive ? 'checked' : ''} class="w-4 h-4 accent-teal-600">
                </label>
                <input id="mk-banner-text" maxlength="180" value="${escapeHtml(bannerText)}" placeholder="-10% avec le code BIENVENUE" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm">
                <button type="button" id="mk-save-banner" class="w-full py-2 rounded-xl bg-teal-700 text-white text-xs font-extrabold">${say('Publier le bandeau', 'Save banner')}</button>
              </section>

              <section class="bg-white rounded-2xl border border-slate-200 p-5 space-y-2.5">
                <h3 class="text-sm font-black text-slate-900">🎉 ${say('Popup Offre de Bienvenue', 'Welcome Offer Popup')}</h3>
                <label class="flex items-center justify-between text-xs font-bold rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                  <span>${say('Afficher le popup', 'Enable popup')}</span>
                  <input type="checkbox" id="mk-pop-enabled" ${popupCfg.enabled ? 'checked' : ''} class="w-4 h-4 accent-teal-600">
                </label>
                <input id="mk-pop-title" value="${escapeHtml(popupCfg.title)}" placeholder="${say('-10% sur votre 1re commande', '10% off your first order')}" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">
                <input id="mk-pop-sub" value="${escapeHtml(popupCfg.subtitle)}" placeholder="${say('Inscrivez-vous au Club VIP', 'Join our VIP list')}" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">
                <div class="grid grid-cols-2 gap-2">
                  <input id="mk-pop-code" value="${escapeHtml(popupCfg.promo_code)}" placeholder="WELCOME10" class="rounded-xl border border-slate-300 px-3 py-2 text-xs uppercase">
                  <input id="mk-pop-delay" type="number" min="2" max="60" value="${escapeHtml(popupCfg.delay_seconds)}" placeholder="6s" class="rounded-xl border border-slate-300 px-3 py-2 text-xs">
                </div>
                <button type="button" id="mk-save-popup" class="w-full py-2 rounded-xl bg-indigo-700 text-white text-xs font-extrabold">${say('Enregistrer le popup', 'Save popup')}</button>
              </section>

              <section class="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                <h3 class="text-sm font-black text-slate-900">🏷️ ${say('Remises POS synchronisées', 'POS-Synced Discounts')}</h3>
                <input id="mk-promo-name" value="${escapeHtml(promoForm.name)}" placeholder="${say('Nom (ex: Offre Week-end)', 'Name (e.g. Weekend Deal)')}" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">
                <div class="grid grid-cols-2 gap-1.5">
                  <input id="mk-promo-code" value="${escapeHtml(promoForm.code)}" placeholder="CODE: WEEK10" class="rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs uppercase font-mono">
                  <input id="mk-promo-min" type="number" min="0" step="1" value="${escapeHtml(promoForm.min_order)}" placeholder="${say('Min €', 'Min €')}" class="rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs">
                  <input id="mk-promo-max" type="number" min="1" value="${escapeHtml(promoForm.max_uses)}" placeholder="${say('Max utilisations', 'Max uses')}" class="rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs">
                  <input id="mk-promo-exp" type="date" value="${escapeHtml(promoForm.expires_at)}" class="rounded-xl border border-slate-300 px-2 py-1.5 text-xs">
                </div>
                <label class="flex items-center gap-2 text-[11px] font-bold text-slate-600"><input type="checkbox" id="mk-promo-first" ${promoForm.first_order_only ? 'checked' : ''}> ${say('1re commande uniquement', 'First order only')}</label>
                <div class="grid grid-cols-3 gap-1.5">
                  <select id="mk-promo-type" class="rounded-xl border border-slate-300 px-2 py-2 text-xs bg-white"><option value="percentage">%</option><option value="fixed">€</option></select>
                  <input id="mk-promo-val" type="number" step="0.5" value="${escapeHtml(promoForm.value)}" class="rounded-xl border border-slate-300 px-2 py-2 text-xs">
                  <button type="button" id="mk-add-promo" class="rounded-xl bg-orange-600 text-white text-xs font-extrabold">+ ${say('Créer', 'Add')}</button>
                </div>
                <div class="divide-y divide-slate-100">
                  ${(data.discounts || []).map(d => `<div class="py-2 flex items-center justify-between text-xs">
                    <span class="font-bold truncate">${escapeHtml(d.name)} · ${d.discount_type === 'percentage' ? `-${d.value}%` : `-${Number(d.value).toFixed(2)}€`}</span>
                    <div class="flex gap-1">
                      <button type="button" data-mk-toggle-promo="${d.id}" data-active="${d.is_active !== false ? '1' : '0'}" class="px-2 py-0.5 rounded text-[10px] font-bold ${d.is_active !== false ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-500'}">${d.is_active !== false ? 'ON' : 'OFF'}</button>
                      <button type="button" data-mk-del-promo="${d.id}" class="px-1.5 py-0.5 rounded bg-red-50 text-red-700 text-[10px] font-bold">✕</button>
                    </div>
                  </div>`).join('')}
                </div>
              </section>
            </div>
          ` : section === 'campaigns' ? `
            <div class="space-y-4">
              <div class="grid grid-cols-1 md:grid-cols-4 gap-3">
                ${[
                  ['🎉', say('Popup Bienvenue', 'Welcome Popup'), popupCfg.enabled, 'promos'],
                  ['📣', say('Bandeau Flash', 'Flash Banner'), bannerActive, 'promos'],
                  ['📱', say('QR Tracké', 'Tracked QR Flyer'), true, 'utm'],
                  ['📡', say('Pixels GA4/Meta', 'Pixels & Retargeting'), Boolean(pixelCfg.ga4 || pixelCfg.meta), 'pixels'],
                ].map(([ic, title, on, target]) => `<button type="button" data-mk-jump="${target}" class="text-left bg-white rounded-2xl border border-slate-200 p-4 hover:border-teal-500 transition">
                  <div class="flex items-center justify-between mb-1"><span class="text-xl">${ic}</span><span class="text-[10px] font-extrabold px-2 py-0.5 rounded-full ${on ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-500'}">${on ? say('ACTIF', 'ACTIVE') : say('CONFIGURER', 'SET UP')}</span></div>
                  <div class="text-xs font-black text-slate-900">${title}</div>
                </button>`).join('')}
              </div>

              <div class="grid grid-cols-1 lg:grid-cols-5 gap-4">
                <section class="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-5 space-y-2.5 h-fit">
                  <h3 class="text-sm font-black text-slate-900">${editingCampaign?.id ? say('Modifier la campagne', 'Edit campaign') : say('Nouvelle campagne', 'New campaign')}</h3>
                  <input id="mk-camp-title" placeholder="${say('Titre', 'Title')}" value="${escapeHtml(editingCampaign?.title || '')}" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">
                  <div class="grid grid-cols-2 gap-2">
                    <select id="mk-camp-channel" class="rounded-xl border border-slate-300 px-2 py-2 text-xs bg-white">${[['social','Social'],['promo','Promo'],['banner','Banner'],['qr','QR Flyer'],['email','Email']].map(([v,l]) => `<option value="${v}" ${(editingCampaign?.channel || 'social') === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
                    <select id="mk-camp-status" class="rounded-xl border border-slate-300 px-2 py-2 text-xs bg-white">${[['active','Active'],['draft','Draft'],['paused','Paused'],['ended','Ended']].map(([v,l]) => `<option value="${v}" ${(editingCampaign?.status || 'active') === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
                  </div>
                  <input id="mk-camp-code" placeholder="PROMO CODE" value="${escapeHtml(editingCampaign?.promo_code || '')}" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs uppercase">
                  <textarea id="mk-camp-msg" rows="3" placeholder="Message" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">${escapeHtml(editingCampaign?.message || '')}</textarea>
                  <button type="button" id="mk-save-camp" class="w-full py-2.5 rounded-xl bg-teal-700 text-white text-xs font-extrabold">${say('Enregistrer', 'Save')}</button>
                </section>
                <section class="lg:col-span-3 bg-white rounded-2xl border border-slate-200 p-5 space-y-2.5">
                  <h3 class="text-sm font-black text-slate-900">${say('Campagnes', 'Campaigns')} (${(data.campaigns || []).length})</h3>
                  ${(data.campaigns || []).map(c => `<div class="rounded-xl border border-slate-200 p-3 flex items-start justify-between gap-2">
                    <div class="min-w-0"><div class="text-xs font-black">${escapeHtml(c.title)} <span class="text-[10px] font-bold text-teal-700 uppercase">· ${escapeHtml(c.channel)} · ${escapeHtml(c.status)}</span></div><p class="text-xs text-slate-600 mt-0.5">${escapeHtml(c.message || '')}</p></div>
                    <div class="flex gap-1 shrink-0"><button type="button" data-mk-edit-camp="${c.id}" class="px-2 py-1 rounded bg-slate-100 text-[11px] font-bold">Edit</button><button type="button" data-mk-del-camp="${c.id}" class="px-2 py-1 rounded bg-red-50 text-red-700 text-[11px] font-bold">✕</button></div>
                  </div>`).join('')}
                </section>
              </div>
            </div>
          ` : section === 'broadcasts' ? growth.renderBroadcasts() : section === 'loyalty' ? growth.renderLoyalty() : section === 'utm' ? `
            <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <section class="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                <h3 class="text-sm font-black text-slate-900">🔗 ${say('Générateur de lien UTM & Messages', 'UTM Link & Social Copy Builder')}</h3>
                <div class="grid grid-cols-2 gap-2">
                  <label class="text-[11px] font-bold">Source<select id="mk-utm-source" class="mt-1 w-full rounded-xl border border-slate-300 px-2 py-2 text-xs bg-white">${['instagram','tiktok','facebook','whatsapp','qr_flyer','email','google'].map(x => `<option value="${x}" ${utmBuilder.source === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
                  <label class="text-[11px] font-bold">Campaign<input id="mk-utm-camp" value="${escapeHtml(utmBuilder.campaign)}" class="mt-1 w-full rounded-xl border border-slate-300 px-2.5 py-2 text-xs"></label>
                </div>
                <input id="mk-utm-promo" value="${escapeHtml(utmBuilder.promo)}" placeholder="${say('Code promo auto (opt.)', 'Promo tag (optional)')}" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs uppercase">
                <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs font-mono break-all">${escapeHtml(url)}</div>
                <button type="button" id="mk-copy-utm" class="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold">📋 ${say('Copier le lien tracké', 'Copy tracked link')}</button>

                <div class="pt-3 border-t border-slate-100 space-y-2">
                  <div class="flex flex-wrap gap-1">${tpls.map((t, i) => `<button type="button" data-mk-copy-tpl="${i}" class="px-2.5 py-1 rounded-lg text-[11px] font-bold ${i === copyTemplateIdx ? 'bg-teal-700 text-white' : 'bg-slate-100 text-slate-700'}">${escapeHtml(t.label)}</button>`).join('')}</div>
                  <textarea id="mk-copy-box" rows="4" class="w-full rounded-xl border border-slate-300 p-2.5 text-xs">${escapeHtml(activeCopy.text)}</textarea>
                  <div class="flex gap-2">
                    <button type="button" id="mk-copy-post" class="px-3 py-2 rounded-xl bg-teal-700 text-white text-xs font-bold">Copy</button>
                    <a target="_blank" rel="noopener noreferrer" href="https://wa.me/?text=${encodeURIComponent(activeCopy.text)}" class="px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold">WhatsApp ↗</a>
                  </div>
                </div>
              </section>

              <section class="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col items-center text-center space-y-3">
                <h3 class="text-sm font-black text-slate-900 self-start">📱 ${say('QR Code Tracké (imprimable)', 'Tracked Printable QR Flyer')}</h3>
                <div class="w-full max-w-xs rounded-2xl border-2 border-slate-900 p-5 space-y-2">
                  <div class="text-lg font-black">${escapeHtml(store.name)}</div>
                  <div class="text-xs text-slate-500">${escapeHtml(say('Scannez pour commander en ligne', 'Scan to order online'))}</div>
                  <div class="w-44 h-44 mx-auto">${qrSvg}</div>
                  <div class="text-[10px] font-mono text-slate-600 break-all">${escapeHtml(utmBuilder.source)} · ${escapeHtml(utmBuilder.campaign)}</div>
                </div>
                <button type="button" id="mk-print-qr" class="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-extrabold">🖨️ ${say('Imprimer l’affiche', 'Print flyer')}</button>
              </section>
            </div>
          ` : `
            <section class="bg-white rounded-2xl border border-slate-200 p-5 max-w-2xl space-y-3">
              <h3 class="text-sm font-black text-slate-900">📡 ${say('Pixels publicitaires & Google Analytics', 'Ad Pixels & Google Analytics')}</h3>
              <p class="text-xs text-slate-500">${say('Connectez vos outils sans coder. Seuls les identifiants validés sont injectés sur le site public.', 'Zero-code integrations. Only strictly validated IDs are injected on your live storefront.')}</p>
              <label class="block text-xs font-bold text-slate-700">Google Analytics 4 Measurement ID<input id="mk-px-ga4" value="${escapeHtml(pixelCfg.ga4)}" placeholder="G-XXXXXXXXXX" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"></label>
              <label class="block text-xs font-bold text-slate-700">Meta (Facebook / Instagram) Pixel ID<input id="mk-px-meta" value="${escapeHtml(pixelCfg.meta)}" placeholder="123456789012345" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"></label>
              <label class="block text-xs font-bold text-slate-700">TikTok Pixel ID<input id="mk-px-tt" value="${escapeHtml(pixelCfg.tiktok)}" placeholder="C1234567890ABC" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono"></label>
              <button type="button" id="mk-save-pixels" class="px-5 py-2.5 rounded-xl bg-teal-700 text-white text-xs font-extrabold">${say('💾 Enregistrer les pixels', '💾 Save tracking pixels')}</button>
            </section>
          `}
        </div>
      </div>
    `;
  }

  function exportCsv() {
    const rows = [['Name', 'Email', 'Phone', 'Source', 'Joined']];
    for (const sub of suite.subscribers || []) {
      rows.push([sub.name || '', sub.email || '', sub.phone || '', sub.source || '', sub.created_at || '']);
    }
    const csv = rows.map(r => r.map(v => `"${String(v).replaceAll('"', '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${store.slug || 'store'}-subscribers.csv`;
    a.click();
  }

  function bind(container, rerender) {
    if (!loaded) load(rerender);
    if (section === 'broadcasts') growth.bindBroadcasts(container, rerender);
    if (section === 'loyalty') growth.bindLoyalty(container, rerender);
    container.querySelectorAll('[data-mk-section]').forEach(b => b.onclick = () => { section = b.dataset.mkSection; statusMsg = null; rerender(); });
    container.querySelectorAll('[data-mk-jump]').forEach(b => b.onclick = () => { section = b.dataset.mkJump; statusMsg = null; rerender(); });
    container.querySelector('#mk-days')?.addEventListener('change', e => { days = Number(e.target.value) || 30; load(rerender); });
    container.querySelector('#mk-refresh')?.addEventListener('click', () => load(rerender));
    container.querySelector('#mk-open-design')?.addEventListener('click', () => onOpenSiteAdmin?.('customizer'));
    container.querySelector('#mk-sub-search')?.addEventListener('input', e => { subFilter = e.target.value; rerender(); });
    container.querySelector('#mk-export-csv')?.addEventListener('click', exportCsv);

    // Banner
    container.querySelector('#mk-banner-active')?.addEventListener('change', e => { bannerActive = e.target.checked; });
    container.querySelector('#mk-banner-text')?.addEventListener('input', e => { bannerText = e.target.value; });
    container.querySelector('#mk-save-banner')?.addEventListener('click', async () => {
      if (demo) { statusMsg = { type: 'ok', text: 'Updated (demo)' }; rerender(); return; }
      const { error } = await supabase.rpc('restaurant_owner_update_site', { p_store_id: store.id, p_updates: { announcement_bar: bannerText.trim() || null, announcement_active: bannerActive } });
      statusMsg = error ? { type: 'err', text: error.message } : { type: 'ok', text: say('Bandeau mis à jour !', 'Banner updated!') };
      if (!error) { store.announcement_bar = bannerText.trim() || null; store.announcement_active = bannerActive; onStoreUpdated?.(store); }
      rerender();
    });

    // Popup
    container.querySelector('#mk-pop-enabled')?.addEventListener('change', e => { popupCfg.enabled = e.target.checked; });
    container.querySelector('#mk-pop-title')?.addEventListener('input', e => { popupCfg.title = e.target.value; });
    container.querySelector('#mk-pop-sub')?.addEventListener('input', e => { popupCfg.subtitle = e.target.value; });
    container.querySelector('#mk-pop-code')?.addEventListener('input', e => { popupCfg.promo_code = e.target.value; });
    container.querySelector('#mk-pop-delay')?.addEventListener('input', e => { popupCfg.delay_seconds = Number(e.target.value); });
    container.querySelector('#mk-save-popup')?.addEventListener('click', () => saveMarketingConfig(rerender, say('Popup enregistré !', 'Welcome popup saved!')));

    // Pixels
    container.querySelector('#mk-px-ga4')?.addEventListener('input', e => { pixelCfg.ga4 = e.target.value; });
    container.querySelector('#mk-px-meta')?.addEventListener('input', e => { pixelCfg.meta = e.target.value; });
    container.querySelector('#mk-px-tt')?.addEventListener('input', e => { pixelCfg.tiktok = e.target.value; });
    container.querySelector('#mk-save-pixels')?.addEventListener('click', () => saveMarketingConfig(rerender, say('Pixels enregistrés !', 'Tracking pixels saved!')));

    // Discounts
    container.querySelector('#mk-promo-name')?.addEventListener('input', e => { promoForm.name = e.target.value; });
    container.querySelector('#mk-promo-type')?.addEventListener('change', e => { promoForm.discount_type = e.target.value; });
    container.querySelector('#mk-promo-val')?.addEventListener('input', e => { promoForm.value = e.target.value; });
    container.querySelector('#mk-promo-code')?.addEventListener('input', e => { promoForm.code = e.target.value; });
    container.querySelector('#mk-promo-min')?.addEventListener('input', e => { promoForm.min_order = e.target.value; });
    container.querySelector('#mk-promo-max')?.addEventListener('input', e => { promoForm.max_uses = e.target.value; });
    container.querySelector('#mk-promo-exp')?.addEventListener('change', e => { promoForm.expires_at = e.target.value; });
    container.querySelector('#mk-promo-first')?.addEventListener('change', e => { promoForm.first_order_only = e.target.checked; });
    container.querySelector('#mk-add-promo')?.addEventListener('click', async () => {
      if (busy || demo || !promoForm.name.trim()) return;
      const { error } = await supabase.from('restaurant_discounts').insert({ store_id: store.id, name: promoForm.name.trim(), code: promoForm.code.trim().toUpperCase() || null, discount_type: promoForm.discount_type, value: Number(promoForm.value), min_order: Number(promoForm.min_order) || 0, max_uses: promoForm.max_uses ? Number(promoForm.max_uses) : null, expires_at: promoForm.expires_at || null, first_order_only: Boolean(promoForm.first_order_only), is_active: true });
      if (error) { statusMsg = { type: 'err', text: error.message }; rerender(); return; }
      promoForm.name = '';
      await onDiscountsChanged?.();
      await load(rerender);
    });
    container.querySelectorAll('[data-mk-toggle-promo]').forEach(b => b.onclick = async () => {
      if (demo) return;
      await supabase.from('restaurant_discounts').update({ is_active: b.dataset.active !== '1' }).eq('id', b.dataset.mkTogglePromo).eq('store_id', store.id);
      await onDiscountsChanged?.(); await load(rerender);
    });
    container.querySelectorAll('[data-mk-del-promo]').forEach(b => b.onclick = async () => {
      if (demo || !confirm('Delete?')) return;
      await supabase.from('restaurant_discounts').delete().eq('id', b.dataset.mkDelPromo).eq('store_id', store.id);
      await onDiscountsChanged?.(); await load(rerender);
    });

    // Campaigns
    container.querySelector('#mk-save-camp')?.addEventListener('click', async () => {
      const payload = {
        id: editingCampaign?.id || null,
        title: container.querySelector('#mk-camp-title')?.value.trim() || '',
        channel: container.querySelector('#mk-camp-channel')?.value || 'social',
        status: container.querySelector('#mk-camp-status')?.value || 'active',
        promo_code: container.querySelector('#mk-camp-code')?.value.trim() || null,
        message: container.querySelector('#mk-camp-msg')?.value || '',
      };
      if (!payload.title || demo) return;
      const { error } = await supabase.rpc('restaurant_owner_save_campaign', { p_store_id: store.id, p_campaign: payload });
      if (!error) { editingCampaign = null; await load(rerender); }
    });
    container.querySelectorAll('[data-mk-edit-camp]').forEach(b => b.onclick = () => { editingCampaign = (data.campaigns || []).find(c => c.id === b.dataset.mkEditCamp); rerender(); });
    container.querySelectorAll('[data-mk-del-camp]').forEach(b => b.onclick = async () => {
      if (demo || !confirm('Delete?')) return;
      await supabase.rpc('restaurant_owner_delete_campaign', { p_store_id: store.id, p_campaign_id: b.dataset.mkDelCamp });
      await load(rerender);
    });

    // UTM & QR
    container.querySelector('#mk-utm-source')?.addEventListener('change', e => { utmBuilder.source = e.target.value; rerender(); });
    container.querySelector('#mk-utm-camp')?.addEventListener('input', e => { utmBuilder.campaign = e.target.value; });
    container.querySelector('#mk-utm-promo')?.addEventListener('input', e => { utmBuilder.promo = e.target.value; });
    container.querySelector('#mk-copy-utm')?.addEventListener('click', async () => { try { await navigator.clipboard.writeText(trackedUrl()); statusMsg = { type: 'ok', text: say('Lien UTM copié !', 'UTM link copied!') }; rerender(); } catch {} });
    container.querySelectorAll('[data-mk-copy-tpl]').forEach(b => b.onclick = () => { copyTemplateIdx = Number(b.dataset.mkCopyTpl); rerender(); });
    container.querySelector('#mk-copy-post')?.addEventListener('click', async () => { try { await navigator.clipboard.writeText(container.querySelector('#mk-copy-box').value); statusMsg = { type: 'ok', text: say('Copié !', 'Copied!') }; rerender(); } catch {} });
    container.querySelector('#mk-print-qr')?.addEventListener('click', () => {
      const w = window.open('', '_blank', 'width=640,height=820');
      if (!w) return;
      const qr = makeQrSvg(trackedUrl());
      w.document.write(`<!doctype html><html><head><meta charset="utf-8"><style>body{font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0}.c{border:6px solid #0f172a;border-radius:28px;padding:44px;text-align:center}svg{width:280px;height:280px}</style></head><body><div class="c"><h1>${escapeHtml(store.name)}</h1><p>${escapeHtml(say('Scannez pour commander !', 'Scan to order!'))}</p>${qr}<p><code>${escapeHtml(utmBuilder.source)} · ${escapeHtml(utmBuilder.campaign)}</code></p></div><script>setTimeout(()=>window.print(),250);</script></body></html>`);
      w.document.close();
    });
  }

  return {
    renderHtml,
    bind,
    reload(rerender) { loaded = false; load(rerender); },
    syncFromStore() {
      bannerText = store.announcement_bar || '';
      bannerActive = Boolean(store.announcement_active);
    },
  };
}
