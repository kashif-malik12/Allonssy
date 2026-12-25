// Owner Marketing Portal for Restaurant Websites & POS.
// Strictly tenant-scoped via restaurant_owner_marketing_overview(), restaurant_owner_save_campaign(),
// restaurant_owner_delete_campaign(), restaurant_discounts, and restaurant_owner_update_site().

import qrcode from 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/+esm';

function makeQrSvg(url) {
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  return qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
}

export function createMarketingPortal({
  store,
  supabase,
  getLang,
  escapeHtml,
  demo = false,
  onDiscountsChanged,
  onStoreUpdated,
  onOpenSiteAdmin,
}) {
  let section = 'overview'; // overview | promos | campaigns | share
  let loading = false;
  let loaded = false;
  let busy = false;
  let statusMsg = null;
  let data = {
    is_test: Boolean(store.is_test_mode),
    stats: {
      orders_30d: 0,
      revenue_30d: 0,
      online_orders_30d: 0,
      unique_customers: 0,
      repeat_customers: 0,
      discount_uses_30d: 0,
      discount_total_30d: 0,
    },
    top_items: [],
    recent_customers: [],
    campaigns: [],
    discounts: [],
  };
  let editingCampaign = null;
  let promoForm = { name: '', discount_type: 'percentage', value: '10' };
  let bannerText = store.announcement_bar || '';
  let bannerActive = Boolean(store.announcement_active);
  let copyTemplateIdx = 0;

  function say(fr, en) {
    return getLang() === 'en' ? en : fr;
  }

  function formatMoney(v) {
    return new Intl.NumberFormat(getLang() === 'en' ? 'en-IE' : 'fr-FR', {
      style: 'currency',
      currency: store.currency || 'EUR',
    }).format(Number(v || 0));
  }

  function siteUrl() {
    return store.slug ? `https://${store.slug}.allonssy.com/` : new URL('./', window.location.href).href;
  }

  function socialTemplates() {
    const activePromo = (data.discounts || []).find(d => d.is_active !== false);
    const promoLineFr = activePromo
      ? `🎁 Offre du moment : ${activePromo.name} (${activePromo.discount_type === 'percentage' ? `-${activePromo.value}%` : `-${activePromo.value}€`}) !`
      : '🔥 Commandez en ligne et gagnez du temps !';
    const promoLineEn = activePromo
      ? `🎁 Current offer: ${activePromo.name} (${activePromo.discount_type === 'percentage' ? `-${activePromo.value}%` : `-${activePromo.value}€`})!`
      : '🔥 Order online for quick pickup!';
    const url = siteUrl();
    const loc = [store.city].filter(Boolean).join('');
    return [
      {
        label: say('Offre du week-end', 'Weekend Special'),
        text: say(
          `🍽️ Envie de vous régaler${loc ? ` à ${loc}` : ''} ? ${store.name} vous prépare vos plats préférés !\n${promoLineFr}\n👉 Commandez en direct (0% commission) : ${url}`,
          `🍽️ Hungry${loc ? ` in ${loc}` : ''}? ${store.name} has your favorites ready fresh!\n${promoLineEn}\n👉 Order direct (0% commission): ${url}`,
        ),
      },
      {
        label: say('Code Promo', 'Promo Blast'),
        text: say(
          `🎉 Bon plan chez ${store.name} !\n${promoLineFr}\n📍 ${[store.address, store.city].filter(Boolean).join(', ')}\n📲 ${url}`,
          `🎉 Special deal at ${store.name}!\n${promoLineEn}\n📍 ${[store.address, store.city].filter(Boolean).join(', ')}\n📲 ${url}`,
        ),
      },
      {
        label: say('Commande en ligne', 'Online Ordering'),
        text: say(
          `🚀 Évitez l’attente ! Consultez toute la carte de ${store.name} et commandez à emporter en 30 secondes.\n${url}`,
          `🚀 Skip the line! Browse ${store.name}’s full menu and order pickup in 30 seconds.\n${url}`,
        ),
      },
      {
        label: say('Message fidélité', 'Thank You / Loyalty'),
        text: say(
          `❤️ Merci à tous nos clients${loc ? ` de ${loc}` : ''} ! Retrouvez toute notre carte fraîche sur ${url} — à très vite chez ${store.name}.`,
          `❤️ Thank you to all our customers${loc ? ` in ${loc}` : ''}! Browse our fresh menu at ${url} — see you soon at ${store.name}.`,
        ),
      },
    ];
  }

  async function load(rerender) {
    if (loading) return;
    loaded = true;
    if (demo) {
      data.stats = { orders_30d: 42, revenue_30d: 894.5, online_orders_30d: 19, unique_customers: 28, repeat_customers: 11, discount_uses_30d: 6, discount_total_30d: 34.2 };
      data.top_items = [{ name: 'Pizza Margherita', quantity: 18, revenue: 198 }, { name: 'Burger Classic', quantity: 14, revenue: 168 }];
      data.recent_customers = [{ name: 'Samira D.', phone_hint: '••• 4821', orders: 4, spent: 76.5, last_order: new Date().toISOString() }];
      rerender();
      return;
    }
    loading = true;
    try {
      const { data: res, error } = await supabase.rpc('restaurant_owner_marketing_overview', {
        p_store_id: store.id,
      });
      if (error) throw error;
      if (res && typeof res === 'object') data = res;
    } catch (e) {
      statusMsg = { type: 'err', text: e?.message || say('Impossible de charger les données marketing.', 'Could not load marketing overview.') };
    } finally {
      loading = false;
      rerender();
    }
  }

  function channelBadge(ch) {
    const map = {
      social: ['bg-indigo-50 text-indigo-700', say('Réseaux', 'Social')],
      promo: ['bg-orange-50 text-orange-700', say('Promo', 'Promo')],
      banner: ['bg-teal-50 text-teal-700', say('Bandeau', 'Banner')],
      email: ['bg-blue-50 text-blue-700', say('E-mail', 'Email')],
      qr: ['bg-amber-50 text-amber-800', 'QR Flyer'],
    };
    const [cls, label] = map[ch] || map.social;
    return `<span class="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${cls}">${label}</span>`;
  }

  function statusBadge(st) {
    const map = {
      active: ['bg-emerald-100 text-emerald-800', say('Actif', 'Active')],
      paused: ['bg-amber-100 text-amber-800', say('En pause', 'Paused')],
      draft: ['bg-slate-100 text-slate-600', say('Brouillon', 'Draft')],
      ended: ['bg-red-50 text-red-700', say('Terminé', 'Ended')],
    };
    const [cls, label] = map[st] || map.draft;
    return `<span class="text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${cls}">${label}</span>`;
  }

  function renderHtml() {
    const s = data.stats || {};
    const url = siteUrl();
    const templates = socialTemplates();
    const activeCopy = templates[copyTemplateIdx] || templates[0];
    let qrSvg = '';
    try { qrSvg = makeQrSvg(url); } catch { qrSvg = ''; }
    const maxQty = Math.max(1, ...(data.top_items || []).map(i => Number(i.quantity || 0)));

    return `
      <div class="flex-1 overflow-y-auto">
        <div class="max-w-5xl mx-auto space-y-4 pb-10">
          <!-- Header -->
          <div class="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <div class="flex items-center flex-wrap gap-2">
                <h2 class="text-lg sm:text-xl font-black text-slate-900">📣 ${say('Portail Marketing', 'Marketing Portal')}</h2>
                ${data.is_test ? `<span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300">${say('Statistiques test', 'Test metrics')}</span>` : ''}
              </div>
              <p class="text-xs text-slate-500 mt-1">${say('Attirez plus de clients avec vos promos, campagnes, posts prêts à publier et QR Code imprimable.', 'Grow repeat orders with promos, campaigns, ready-to-share posts, and printable QR flyers.')}</p>
            </div>
            <div class="flex items-center gap-2 shrink-0">
              <button type="button" id="mk-refresh" class="px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700">↻ ${say('Actualiser', 'Refresh')}</button>
              <button type="button" id="mk-open-design" class="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold">🎨 ${say('Design du site', 'Site Design')}</button>
            </div>
          </div>

          ${statusMsg ? `
            <div role="status" class="rounded-xl px-4 py-2.5 text-sm font-semibold border ${statusMsg.type === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-800'}">
              ${escapeHtml(statusMsg.text)}
            </div>
          ` : ''}

          <!-- Section Tabs -->
          <div class="inline-flex flex-wrap bg-white border border-slate-200 p-1 rounded-xl gap-1">
            ${[
              ['overview', `📊 ${say('Aperçu', 'Overview')}`],
              ['promos', `🏷️ ${say('Promos & Bandeau', 'Promos & Banner')}`],
              ['campaigns', `🎯 ${say('Campagnes', 'Campaigns')}`],
              ['share', `📲 ${say('Partage & QR', 'Share & QR')}`],
            ].map(([id, label]) => `
              <button type="button" data-mk-section="${id}" class="px-3.5 py-2 rounded-lg text-xs font-extrabold transition ${section === id ? 'bg-teal-700 text-white shadow' : 'text-slate-600 hover:bg-slate-100'}">${label}</button>
            `).join('')}
          </div>

          ${loading && !loaded ? `<div class="p-8 text-center text-sm text-slate-500">${say('Chargement…', 'Loading…')}</div>` : ''}

          ${section === 'overview' ? `
            <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div class="bg-white rounded-2xl border border-slate-200 p-4">
                <div class="text-[11px] font-bold uppercase text-slate-500">${say('CA (30 jours)', 'Revenue (30d)')}</div>
                <div class="text-2xl font-black text-slate-900 mt-1">${formatMoney(s.revenue_30d)}</div>
                <div class="text-[11px] text-slate-500 mt-0.5">${Number(s.orders_30d || 0)} ${say('commandes', 'orders')}</div>
              </div>
              <div class="bg-white rounded-2xl border border-slate-200 p-4">
                <div class="text-[11px] font-bold uppercase text-slate-500">${say('Commandes en ligne', 'Online orders')}</div>
                <div class="text-2xl font-black text-teal-700 mt-1">${Number(s.online_orders_30d || 0)}</div>
                <div class="text-[11px] text-slate-500 mt-0.5">${s.orders_30d ? Math.round((Number(s.online_orders_30d || 0) / Number(s.orders_30d)) * 100) : 0}% ${say('du total', 'of total')}</div>
              </div>
              <div class="bg-white rounded-2xl border border-slate-200 p-4">
                <div class="text-[11px] font-bold uppercase text-slate-500">${say('Clients fidèles', 'Repeat customers')}</div>
                <div class="text-2xl font-black text-orange-600 mt-1">${Number(s.repeat_customers || 0)}</div>
                <div class="text-[11px] text-slate-500 mt-0.5">${Number(s.unique_customers || 0)} ${say('clients identifiés', 'identified')}</div>
              </div>
              <div class="bg-white rounded-2xl border border-slate-200 p-4">
                <div class="text-[11px] font-bold uppercase text-slate-500">${say('Remises utilisées', 'Discounts used')}</div>
                <div class="text-2xl font-black text-slate-900 mt-1">${Number(s.discount_uses_30d || 0)}</div>
                <div class="text-[11px] text-slate-500 mt-0.5">${formatMoney(s.discount_total_30d)} ${say('offerts', 'given')}</div>
              </div>
            </div>

            <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <section class="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5">
                <h3 class="text-sm font-black text-slate-900 mb-3">🔥 ${say('Meilleures ventes (30j)', 'Top selling items (30d)')}</h3>
                ${(data.top_items || []).length ? `
                  <div class="space-y-3">
                    ${data.top_items.map(item => `
                      <div>
                        <div class="flex items-center justify-between text-xs font-bold text-slate-800 mb-1">
                          <span class="truncate">${escapeHtml(item.name)}</span>
                          <span class="shrink-0 ml-2">${Number(item.quantity)}× · ${formatMoney(item.revenue)}</span>
                        </div>
                        <div class="h-2 rounded-full bg-slate-100 overflow-hidden">
                          <div class="h-full rounded-full bg-teal-600" style="width:${Math.max(8, Math.round((Number(item.quantity) / maxQty) * 100))}%"></div>
                        </div>
                      </div>
                    `).join('')}
                  </div>
                ` : `<p class="text-xs text-slate-500">${say('Pas encore de ventes sur les 30 derniers jours.', 'No sales recorded in the last 30 days yet.')}</p>`}
              </section>

              <section class="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5">
                <h3 class="text-sm font-black text-slate-900 mb-3">👥 ${say('Clients récents', 'Recent customers')}</h3>
                ${(data.recent_customers || []).length ? `
                  <div class="divide-y divide-slate-100">
                    ${data.recent_customers.map(c => `
                      <div class="py-2 flex items-center justify-between gap-2 text-xs">
                        <div class="min-w-0">
                          <div class="font-bold text-slate-900 truncate">${escapeHtml(c.name)} ${c.phone_hint ? `<span class="text-slate-400 font-normal">${escapeHtml(c.phone_hint)}</span>` : ''}</div>
                          <div class="text-[11px] text-slate-500">${Number(c.orders)} ${say('cmd', 'orders')} · ${formatMoney(c.spent)}</div>
                        </div>
                        <span class="text-[11px] font-semibold text-slate-400 shrink-0">${c.last_order ? new Date(c.last_order).toLocaleDateString(getLang() === 'en' ? 'en-GB' : 'fr-FR') : ''}</span>
                      </div>
                    `).join('')}
                  </div>
                ` : `<p class="text-xs text-slate-500">${say('Les clients apparaîtront ici dès les premières commandes nommées.', 'Customers appear here once named orders arrive.')}</p>`}
              </section>
            </div>
          ` : section === 'promos' ? `
            <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <section class="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3">
                <h3 class="text-sm font-black text-slate-900">📣 ${say('Bandeau d’annonce en direct', 'Live storefront banner')}</h3>
                <p class="text-xs text-slate-500">${say('Affiché tout en haut de votre site client pour mettre en avant une offre.', 'Shown right at the top of your customer website to highlight a deal.')}</p>
                <label class="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-bold cursor-pointer">
                  <span>${say('Activer le bandeau', 'Show banner on website')}</span>
                  <input type="checkbox" id="mk-banner-active" ${bannerActive ? 'checked' : ''} class="w-4 h-4 accent-teal-600">
                </label>
                <input type="text" id="mk-banner-text" maxlength="180" value="${escapeHtml(bannerText)}" placeholder="${say('Ex : 1 pizza achetée = 1 boisson offerte ce soir !', 'e.g. Free drink with any large pizza tonight!')}" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm">
                <button type="button" id="mk-save-banner" ${busy ? 'disabled' : ''} class="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-extrabold">${say('Mettre à jour le bandeau', 'Save banner')}</button>
              </section>

              <section class="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3">
                <h3 class="text-sm font-black text-slate-900">🏷️ ${say('Créer une remise (synchronisée POS)', 'Create discount (synced to POS)')}</h3>
                <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input type="text" id="mk-promo-name" value="${escapeHtml(promoForm.name)}" placeholder="${say('Nom (ex: MIDI10)', 'Name (e.g. LUNCH10)')}" class="sm:col-span-3 rounded-xl border border-slate-300 px-3 py-2 text-sm">
                  <select id="mk-promo-type" class="rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white">
                    <option value="percentage" ${promoForm.discount_type === 'percentage' ? 'selected' : ''}>% ${say('Pourcentage', 'Percent')}</option>
                    <option value="fixed" ${promoForm.discount_type === 'fixed' ? 'selected' : ''}>€ ${say('Montant fixe', 'Fixed amount')}</option>
                  </select>
                  <input type="number" step="0.5" min="0.5" max="100" id="mk-promo-val" value="${escapeHtml(promoForm.value)}" class="rounded-xl border border-slate-300 px-3 py-2 text-sm">
                  <button type="button" id="mk-add-promo" ${busy ? 'disabled' : ''} class="rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-extrabold px-3 py-2">+ ${say('Ajouter', 'Add')}</button>
                </div>

                <div class="divide-y divide-slate-100 pt-2">
                  ${(data.discounts || []).length ? data.discounts.map(d => `
                    <div class="py-2 flex items-center justify-between gap-2 text-xs">
                      <div class="min-w-0">
                        <div class="font-bold text-slate-900 truncate">${escapeHtml(d.name)}</div>
                        <div class="text-slate-500 font-semibold">${d.discount_type === 'percentage' ? `-${d.value}%` : `-${Number(d.value).toFixed(2)}€`}</div>
                      </div>
                      <div class="flex items-center gap-1.5 shrink-0">
                        <button type="button" data-mk-toggle-promo="${d.id}" data-active="${d.is_active !== false ? '1' : '0'}" class="px-2.5 py-1 rounded-lg text-[11px] font-bold ${d.is_active !== false ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}">
                          ${d.is_active !== false ? say('Actif', 'Active') : say('Pause', 'Off')}
                        </button>
                        <button type="button" data-mk-del-promo="${d.id}" class="px-2 py-1 rounded-lg bg-red-50 text-red-700 hover:bg-red-100 text-[11px] font-bold">✕</button>
                      </div>
                    </div>
                  `).join('') : `<p class="text-xs text-slate-500 py-2">${say('Aucune remise créée pour le moment.', 'No discounts created yet.')}</p>`}
                </div>
              </section>
            </div>
          ` : section === 'campaigns' ? `
            <div class="grid grid-cols-1 lg:grid-cols-5 gap-4">
              <section class="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3 h-fit">
                <h3 class="text-sm font-black text-slate-900">${editingCampaign?.id ? say('Modifier la campagne', 'Edit campaign') : say('Nouvelle campagne', 'New campaign')}</h3>
                <label class="block text-xs font-bold text-slate-700">${say('Titre', 'Title')}
                  <input type="text" id="mk-camp-title" maxlength="100" value="${escapeHtml(editingCampaign?.title || '')}" placeholder="${say('Ex : Promo Vendredi soir', 'e.g. Friday Night Deal')}" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-normal">
                </label>
                <div class="grid grid-cols-2 gap-2">
                  <label class="block text-xs font-bold text-slate-700">${say('Canal', 'Channel')}
                    <select id="mk-camp-channel" class="mt-1 w-full rounded-xl border border-slate-300 px-2.5 py-2 text-sm bg-white font-normal">
                      ${[['social', say('Réseaux', 'Social')], ['promo', 'Promo'], ['banner', say('Bandeau', 'Banner')], ['qr', 'QR Flyer'], ['email', 'E-mail']].map(([v, l]) => `<option value="${v}" ${(editingCampaign?.channel || 'social') === v ? 'selected' : ''}>${l}</option>`).join('')}
                    </select>
                  </label>
                  <label class="block text-xs font-bold text-slate-700">${say('Statut', 'Status')}
                    <select id="mk-camp-status" class="mt-1 w-full rounded-xl border border-slate-300 px-2.5 py-2 text-sm bg-white font-normal">
                      ${[['draft', say('Brouillon', 'Draft')], ['active', say('Actif', 'Active')], ['paused', say('Pause', 'Paused')], ['ended', say('Terminé', 'Ended')]].map(([v, l]) => `<option value="${v}" ${(editingCampaign?.status || 'active') === v ? 'selected' : ''}>${l}</option>`).join('')}
                    </select>
                  </label>
                </div>
                <label class="block text-xs font-bold text-slate-700">${say('Code promo (optionnel)', 'Promo code (optional)')}
                  <input type="text" id="mk-camp-code" maxlength="32" value="${escapeHtml(editingCampaign?.promo_code || '')}" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm uppercase font-normal">
                </label>
                <label class="block text-xs font-bold text-slate-700">${say('Message / Notes', 'Message / Notes')}
                  <textarea id="mk-camp-msg" rows="3" maxlength="600" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-normal">${escapeHtml(editingCampaign?.message || '')}</textarea>
                </label>
                <div class="grid grid-cols-2 gap-2">
                  <label class="block text-xs font-bold text-slate-700">${say('Début', 'Start')}
                    <input type="date" id="mk-camp-start" value="${escapeHtml(editingCampaign?.starts_at || '')}" class="mt-1 w-full rounded-xl border border-slate-300 px-2 py-1.5 text-xs font-normal">
                  </label>
                  <label class="block text-xs font-bold text-slate-700">${say('Fin', 'End')}
                    <input type="date" id="mk-camp-end" value="${escapeHtml(editingCampaign?.ends_at || '')}" class="mt-1 w-full rounded-xl border border-slate-300 px-2 py-1.5 text-xs font-normal">
                  </label>
                </div>
                <div class="flex gap-2 pt-1">
                  <button type="button" id="mk-save-camp" ${busy ? 'disabled' : ''} class="flex-1 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-extrabold py-2.5">${say('Enregistrer', 'Save campaign')}</button>
                  ${editingCampaign?.id ? `<button type="button" id="mk-cancel-camp" class="rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold">${say('Annuler', 'Cancel')}</button>` : ''}
                </div>
              </section>

              <section class="lg:col-span-3 bg-white rounded-2xl border border-slate-200 p-4 sm:p-5">
                <h3 class="text-sm font-black text-slate-900 mb-3">${say('Vos campagnes', 'Your campaigns')} (${(data.campaigns || []).length})</h3>
                ${(data.campaigns || []).length ? `
                  <div class="space-y-3">
                    ${data.campaigns.map(c => `
                      <article class="rounded-xl border border-slate-200 p-3.5 space-y-2">
                        <div class="flex items-start justify-between gap-2">
                          <div class="min-w-0">
                            <div class="flex items-center flex-wrap gap-1.5 mb-1">
                              ${channelBadge(c.channel)} ${statusBadge(c.status)}
                              ${c.promo_code ? `<span class="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-slate-900 text-white">${escapeHtml(c.promo_code)}</span>` : ''}
                            </div>
                            <h4 class="font-extrabold text-sm text-slate-900 truncate">${escapeHtml(c.title)}</h4>
                          </div>
                          <div class="flex items-center gap-1 shrink-0">
                            <button type="button" data-mk-edit-camp="${c.id}" class="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-bold">${say('Éditer', 'Edit')}</button>
                            <button type="button" data-mk-del-camp="${c.id}" class="px-2 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold">✕</button>
                          </div>
                        </div>
                        ${c.message ? `<p class="text-xs text-slate-600 whitespace-pre-line">${escapeHtml(c.message)}</p>` : ''}
                        ${c.starts_at || c.ends_at ? `<div class="text-[11px] text-slate-400 font-semibold">${escapeHtml(c.starts_at || '…')} → ${escapeHtml(c.ends_at || '…')}</div>` : ''}
                      </article>
                    `).join('')}
                  </div>
                ` : `<p class="text-xs text-slate-500">${say('Créez votre première campagne pour planifier vos promotions et posts.', 'Create your first campaign to plan promotions and social posts.')}</p>`}
              </section>
            </div>
          ` : `
            <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <section class="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3">
                <h3 class="text-sm font-black text-slate-900">✍️ ${say('Textes prêts à publier', 'Ready-to-post copy')}</h3>
                <div class="flex flex-wrap gap-1.5">
                  ${templates.map((tpl, i) => `
                    <button type="button" data-mk-copy-tpl="${i}" class="px-2.5 py-1.5 rounded-lg text-xs font-bold ${i === copyTemplateIdx ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}">${escapeHtml(tpl.label)}</button>
                  `).join('')}
                </div>
                <textarea id="mk-copy-box" rows="5" class="w-full rounded-xl border border-slate-300 p-3 text-sm text-slate-800">${escapeHtml(activeCopy.text)}</textarea>
                <div class="flex flex-wrap gap-2">
                  <button type="button" id="mk-copy-post" class="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-extrabold">📋 ${say('Copier le texte', 'Copy text')}</button>
                  <a target="_blank" rel="noopener noreferrer" href="https://wa.me/?text=${encodeURIComponent(activeCopy.text)}" class="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold">WhatsApp ↗</a>
                  <a target="_blank" rel="noopener noreferrer" href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}" class="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold">Facebook ↗</a>
                </div>
              </section>

              <section class="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-col items-center text-center space-y-3">
                <h3 class="text-sm font-black text-slate-900 self-start">📱 ${say('Affiche QR Code imprimable', 'Printable QR Code Flyer')}</h3>
                <div id="mk-qr-preview" class="w-full max-w-xs rounded-2xl border-2 border-slate-900 bg-white p-5 space-y-2.5 shadow-sm">
                  <div class="text-lg font-black text-slate-900">${escapeHtml(store.name)}</div>
                  <div class="text-xs font-semibold text-slate-500">${say('Scannez pour voir la carte et commander', 'Scan to browse the menu & order')}</div>
                  <div class="w-44 h-44 mx-auto bg-white p-1">${qrSvg}</div>
                  <div class="text-[11px] font-mono font-bold text-slate-700 break-all">${escapeHtml(url)}</div>
                </div>
                <div class="flex flex-wrap gap-2 justify-center">
                  <button type="button" id="mk-print-qr" class="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold">🖨️ ${say('Imprimer l’affiche', 'Print flyer')}</button>
                  <button type="button" id="mk-copy-link" class="px-4 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 text-xs font-bold">${say('Copier l’URL', 'Copy URL')}</button>
                </div>
              </section>
            </div>
          `}
        </div>
      </div>
    `;
  }

  function printQrFlyer() {
    const url = siteUrl();
    let qrSvg = '';
    try { qrSvg = makeQrSvg(url); } catch { return; }
    const win = window.open('', '_blank', 'width=640,height=820');
    if (!win) return;
    win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(store.name)} QR</title>
      <style>body{font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#fff}
      .card{border:6px solid #0f172a;border-radius:28px;padding:44px;text-align:center;max-width:420px}
      h1{font-size:36px;margin:0 0 10px}p{font-size:18px;color:#475569;margin:0 0 24px}
      .qr svg{width:280px;height:280px;display:block;margin:0 auto}.url{margin-top:20px;font-family:monospace;font-size:15px;font-weight:700;word-break:break-all}</style></head>
      <body><div class="card"><h1>${escapeHtml(store.name)}</h1><p>${escapeHtml(say('Scannez pour voir notre carte et commander en ligne !', 'Scan to view our menu and order online!'))}</p>
      <div class="qr">${qrSvg}</div><div class="url">${escapeHtml(url)}</div></div><script>setTimeout(()=>window.print(),250);</script></body></html>`);
    win.document.close();
  }

  function bind(container, rerender) {
    if (!loaded) load(rerender);
    container.querySelectorAll('[data-mk-section]').forEach(btn => {
      btn.onclick = () => {
        section = btn.dataset.mkSection;
        statusMsg = null;
        rerender();
      };
    });
    container.querySelector('#mk-refresh')?.addEventListener('click', () => {
      statusMsg = null;
      load(rerender);
    });
    container.querySelector('#mk-open-design')?.addEventListener('click', () => onOpenSiteAdmin?.('design'));

    // Banner save
    container.querySelector('#mk-banner-active')?.addEventListener('change', e => { bannerActive = e.target.checked; });
    container.querySelector('#mk-banner-text')?.addEventListener('input', e => { bannerText = e.target.value; });
    container.querySelector('#mk-save-banner')?.addEventListener('click', async () => {
      if (busy) return;
      if (demo) {
        statusMsg = { type: 'ok', text: say('Bandeau simulé en mode démo.', 'Banner updated in demo mode.') };
        rerender(); return;
      }
      busy = true; rerender();
      try {
        const { data: res, error } = await supabase.rpc('restaurant_owner_update_site', {
          p_store_id: store.id,
          p_updates: { announcement_bar: bannerText.trim() || null, announcement_active: bannerActive },
        });
        if (error) throw error;
        Object.assign(store, res || { announcement_bar: bannerText.trim() || null, announcement_active: bannerActive });
        onStoreUpdated?.(store);
        statusMsg = { type: 'ok', text: say('Bandeau mis à jour !', 'Banner updated!') };
      } catch (e) {
        statusMsg = { type: 'err', text: e?.message || say('Erreur.', 'Failed.') };
      } finally { busy = false; rerender(); }
    });

    // Promos / discounts
    container.querySelector('#mk-promo-name')?.addEventListener('input', e => { promoForm.name = e.target.value; });
    container.querySelector('#mk-promo-type')?.addEventListener('change', e => { promoForm.discount_type = e.target.value; });
    container.querySelector('#mk-promo-val')?.addEventListener('input', e => { promoForm.value = e.target.value; });
    container.querySelector('#mk-add-promo')?.addEventListener('click', async () => {
      if (busy) return;
      const name = promoForm.name.trim();
      const val = Number(promoForm.value);
      if (!name || !Number.isFinite(val) || val <= 0) {
        statusMsg = { type: 'err', text: say('Indiquez un nom et une valeur positive.', 'Enter a name and positive value.') };
        rerender(); return;
      }
      if (demo) {
        data.discounts.unshift({ id: crypto.randomUUID(), name, discount_type: promoForm.discount_type, value: val, is_active: true });
        promoForm.name = '';
        statusMsg = { type: 'ok', text: say('Remise ajoutée (démo).', 'Discount added (demo).') };
        rerender(); return;
      }
      busy = true; rerender();
      try {
        const { error } = await supabase.from('restaurant_discounts').insert({
          store_id: store.id, name, discount_type: promoForm.discount_type, value: val, is_active: true,
        });
        if (error) throw error;
        promoForm.name = '';
        await onDiscountsChanged?.();
        await load(rerender);
        statusMsg = { type: 'ok', text: say('Remise créée et active sur la caisse !', 'Discount created and live on POS!') };
      } catch (e) {
        statusMsg = { type: 'err', text: e?.message || say('Erreur.', 'Failed.') };
      } finally { busy = false; rerender(); }
    });

    container.querySelectorAll('[data-mk-toggle-promo]').forEach(btn => {
      btn.onclick = async () => {
        if (busy || demo) return;
        const id = btn.dataset.mkTogglePromo;
        const nextActive = btn.dataset.active !== '1';
        busy = true; rerender();
        try {
          const { error } = await supabase.from('restaurant_discounts').update({ is_active: nextActive }).eq('id', id).eq('store_id', store.id);
          if (error) throw error;
          await onDiscountsChanged?.();
          await load(rerender);
        } catch (e) {
          statusMsg = { type: 'err', text: e?.message || say('Erreur.', 'Failed.') };
        } finally { busy = false; rerender(); }
      };
    });

    container.querySelectorAll('[data-mk-del-promo]').forEach(btn => {
      btn.onclick = async () => {
        if (busy || demo) return;
        const id = btn.dataset.mkDelPromo;
        if (!confirm(say('Supprimer cette remise ?', 'Delete this discount?'))) return;
        busy = true; rerender();
        try {
          const { error } = await supabase.from('restaurant_discounts').delete().eq('id', id).eq('store_id', store.id);
          if (error) throw error;
          await onDiscountsChanged?.();
          await load(rerender);
        } catch (e) {
          statusMsg = { type: 'err', text: e?.message || say('Erreur.', 'Failed.') };
        } finally { busy = false; rerender(); }
      };
    });

    // Campaigns
    container.querySelector('#mk-save-camp')?.addEventListener('click', async () => {
      if (busy) return;
      const payload = {
        id: editingCampaign?.id || null,
        title: container.querySelector('#mk-camp-title')?.value.trim() || '',
        channel: container.querySelector('#mk-camp-channel')?.value || 'social',
        status: container.querySelector('#mk-camp-status')?.value || 'active',
        promo_code: container.querySelector('#mk-camp-code')?.value.trim() || null,
        message: container.querySelector('#mk-camp-msg')?.value || '',
        starts_at: container.querySelector('#mk-camp-start')?.value || null,
        ends_at: container.querySelector('#mk-camp-end')?.value || null,
      };
      if (!payload.title) {
        statusMsg = { type: 'err', text: say('Le titre est obligatoire.', 'Title is required.') };
        rerender(); return;
      }
      if (demo) {
        data.campaigns.unshift({ ...payload, id: crypto.randomUUID() });
        editingCampaign = null;
        statusMsg = { type: 'ok', text: say('Campagne ajoutée (démo).', 'Campaign saved (demo).') };
        rerender(); return;
      }
      busy = true; rerender();
      try {
        const { error } = await supabase.rpc('restaurant_owner_save_campaign', {
          p_store_id: store.id,
          p_campaign: payload,
        });
        if (error) throw error;
        editingCampaign = null;
        await load(rerender);
        statusMsg = { type: 'ok', text: say('Campagne enregistrée !', 'Campaign saved!') };
      } catch (e) {
        statusMsg = { type: 'err', text: e?.message || say('Erreur.', 'Failed.') };
      } finally { busy = false; rerender(); }
    });
    container.querySelector('#mk-cancel-camp')?.addEventListener('click', () => {
      editingCampaign = null; rerender();
    });
    container.querySelectorAll('[data-mk-edit-camp]').forEach(btn => {
      btn.onclick = () => {
        editingCampaign = (data.campaigns || []).find(c => c.id === btn.dataset.mkEditCamp) || null;
        rerender();
      };
    });
    container.querySelectorAll('[data-mk-del-camp]').forEach(btn => {
      btn.onclick = async () => {
        if (busy) return;
        const id = btn.dataset.mkDelCamp;
        if (!confirm(say('Supprimer cette campagne ?', 'Delete this campaign?'))) return;
        if (demo) {
          data.campaigns = data.campaigns.filter(c => c.id !== id);
          rerender(); return;
        }
        busy = true; rerender();
        try {
          const { error } = await supabase.rpc('restaurant_owner_delete_campaign', {
            p_store_id: store.id, p_campaign_id: id,
          });
          if (error) throw error;
          if (editingCampaign?.id === id) editingCampaign = null;
          await load(rerender);
        } catch (e) {
          statusMsg = { type: 'err', text: e?.message || say('Erreur.', 'Failed.') };
        } finally { busy = false; rerender(); }
      };
    });

    // Share & QR
    container.querySelectorAll('[data-mk-copy-tpl]').forEach(btn => {
      btn.onclick = () => { copyTemplateIdx = Number(btn.dataset.mkCopyTpl); rerender(); };
    });
    container.querySelector('#mk-copy-post')?.addEventListener('click', async () => {
      const text = container.querySelector('#mk-copy-box')?.value || '';
      try {
        await navigator.clipboard.writeText(text);
        statusMsg = { type: 'ok', text: say('Texte copié !', 'Post text copied!') };
        rerender();
      } catch {}
    });
    container.querySelector('#mk-copy-link')?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(siteUrl());
        statusMsg = { type: 'ok', text: say('Lien copié !', 'Link copied!') };
        rerender();
      } catch {}
    });
    container.querySelector('#mk-print-qr')?.addEventListener('click', printQrFlyer);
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
