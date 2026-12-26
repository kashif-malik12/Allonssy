// Growth Suite Admin Panels:
// - Menu Merchandising (Featured, Upsell, Item Badges)
// - Extra Storefront Pages (About, Allergens, Catering, Legal)
// - Custom Domain Mapping Requests
// - Email Broadcasts Queue (Resend-backed)
// - Loyalty Stamp Cards + Google Reviews + Weekly Digest Email
// - Google / Meta Catalog Product Feed CSV Export

const BADGES = [
  ['', '—'],
  ['best_seller', '★ Best-seller'],
  ['new', 'NEW'],
  ['popular', '🔥 Populaire'],
  ['spicy', '🌶️ Épicé'],
  ['veg', '🌿 Végé'],
  ['halal', 'Halal'],
];

const PAGE_SLUGS = [
  ['about', 'À propos / About'],
  ['allergens', 'Allergènes / Allergens'],
  ['catering', 'Traiteur / Catering'],
  ['privacy', say('Confidentialité (RGPD)', 'Privacy (GDPR)')], ['terms', say('CGV', 'Terms')], ['legal', 'Mentions légales / Legal'],
];

export function exportProductFeedCsv(store, items) {
  const baseUrl = `https://${store.slug}.allonssy.com/`;
  const rows = [['id', 'title', 'description', 'availability', 'condition', 'price', 'link', 'image_link', 'brand']];
  for (const it of items || []) {
    if (it.is_available === false) continue;
    const price = Array.isArray(it.sizes) && it.sizes.length ? Math.min(...it.sizes.map(s => Number(s.price))) : Number(it.price || 0);
    rows.push([
      it.id,
      it.name || '',
      (it.description || it.name || '').replace(/\s+/g, ' '),
      'in stock',
      'new',
      `${price.toFixed(2)} ${store.currency || 'EUR'}`,
      baseUrl,
      it.image_url || store.banner_url || '',
      store.name || '',
    ]);
  }
  const csv = rows.map(r => r.map(v => `"${String(v).replaceAll('"', '""')}"`).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${store.slug || 'store'}-product-feed.csv`;
  a.click();
}

export function createGrowthPanels({ store, items, supabase, getLang, escapeHtml, demo = false, onStoreUpdated }) {
  const say = (fr, en) => (getLang() === 'en' ? en : fr);
  let pages = [];
  let domains = [];
  let broadcasts = [];
  let loyaltyCards = [];
  let loaded = { pages: false, domains: false, broadcasts: false, loyalty: false };
  let msg = null;
  let newDomain = '';
  let bcast = { subject: '', body_text: '', target_source: 'all', promo_code: '' };
  let stampForm = { contact: '', name: '' };
  let pageEdit = { slug: 'allergens', title: 'Allergènes', content: '', enabled: true };
  let bulkMenuText = '';
  let opsDraft = {
    pickup_slots_enabled: store.pickup_slots_enabled !== false,
    pickup_slot_interval_min: Number(store.pickup_slot_interval_min || 15),
    pickup_max_orders_per_slot: Number(store.pickup_max_orders_per_slot || 6),
    whatsapp_number: store.whatsapp_number || '',
    online_payments_enabled: Boolean(store.online_payments_enabled),
  };

  const mc = () => (store.marketing_config && typeof store.marketing_config === 'object' ? store.marketing_config : {});

  async function ensureLoaded(key, rerender) {
    if (loaded[key] || demo) return;
    loaded[key] = true;
    try {
      if (key === 'pages') {
        const { data } = await supabase.from('restaurant_pages').select('*').eq('store_id', store.id);
        pages = data || [];
        const match = pages.find(p => p.slug === pageEdit.slug);
        if (match) pageEdit = { ...match };
      } else if (key === 'domains') {
        const { data } = await supabase.from('restaurant_custom_domains').select('*').eq('store_id', store.id).order('created_at', { ascending: false });
        domains = data || [];
      } else if (key === 'broadcasts') {
        const { data } = await supabase.from('restaurant_email_broadcasts').select('*').eq('store_id', store.id).order('created_at', { ascending: false }).limit(20);
        broadcasts = data || [];
      } else if (key === 'loyalty') {
        const { data } = await supabase.rpc('restaurant_owner_loyalty_list', { p_store_id: store.id });
        loyaltyCards = Array.isArray(data) ? data : [];
      }
    } catch {}
    rerender();
  }

  function statusBanner() {
    if (!msg) return '';
    return `<div role="status" class="rounded-xl px-4 py-2 text-xs font-bold border mb-3 ${msg.ok ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-800'}">${escapeHtml(msg.text)}</div>`;
  }

  return {
    renderMerchandising() {
      const list = (items || []).filter(i => i.is_available !== false);
      return `<section class="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
        ${statusBanner()}
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 class="text-sm font-black text-slate-900 uppercase">⭐ ${say('Merchandising, Badges & Upsells', 'Merchandising, Badges & Upsells')}</h3>
            <p class="text-xs text-slate-500">${say('Choisissez les plats vedettes, les badges promo et les suggestions d’ajout panier.', 'Pin featured dishes, apply visual badges, and choose cart upsell suggestions.')}</p>
          </div>
          <button type="button" id="gt-export-feed" class="px-3 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold">⬇ ${say('Feed Google / Meta CSV', 'Google / Meta Feed CSV')}</button>
        </div>
        <div class="overflow-x-auto"><table class="w-full text-xs text-left">
          <thead><tr class="border-b border-slate-200 text-slate-500 uppercase text-[10px]"><th class="py-2">${say('Article', 'Item')}</th><th class="py-2">Badge</th><th class="py-2 text-center">${say('Vedette', 'Featured')}</th><th class="py-2 text-center">Upsell</th></tr></thead>
          <tbody class="divide-y divide-slate-100">
            ${list.map(it => `<tr>
              <td class="py-2 font-bold text-slate-900">${escapeHtml(it.name)}</td>
              <td class="py-2"><select data-gt-badge="${it.id}" class="rounded-lg border border-slate-300 px-2 py-1 text-[11px] bg-white">${BADGES.map(([v, l]) => `<option value="${v}" ${(it.badge || '') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
              <td class="py-2 text-center"><input type="checkbox" data-gt-feat="${it.id}" ${it.is_featured ? 'checked' : ''} class="w-4 h-4 accent-teal-600"></td>
              <td class="py-2 text-center"><input type="checkbox" data-gt-upsell="${it.id}" ${it.is_upsell ? 'checked' : ''} class="w-4 h-4 accent-orange-600"></td>
            </tr>`).join('')}
          </tbody>
        </table></div>
      </section>`;
    },
    bindMerchandising(container, rerender) {
      container.querySelector('#gt-export-feed')?.addEventListener('click', () => exportProductFeedCsv(store, items));
      const saveFlag = async (id, patch) => {
        const it = (items || []).find(x => x.id === id);
        if (!it) return;
        Object.assign(it, patch);
        if (demo) { msg = { ok: true, text: 'Updated (demo)' }; rerender(); return; }
        const { error } = await supabase.rpc('restaurant_owner_update_item_flags', {
          p_store_id: store.id, p_item_id: id,
          p_badge: patch.badge !== undefined ? (patch.badge || '') : null,
          p_is_featured: patch.is_featured ?? null,
          p_is_upsell: patch.is_upsell ?? null,
        });
        msg = error ? { ok: false, text: error.message } : { ok: true, text: say('Enregistré !', 'Saved!') };
        rerender();
      };
      container.querySelectorAll('[data-gt-badge]').forEach(el => el.onchange = () => saveFlag(el.dataset.gtBadge, { badge: el.value }));
      container.querySelectorAll('[data-gt-feat]').forEach(el => el.onchange = () => saveFlag(el.dataset.gtFeat, { is_featured: el.checked }));
      container.querySelectorAll('[data-gt-upsell]').forEach(el => el.onchange = () => saveFlag(el.dataset.gtUpsell, { is_upsell: el.checked }));
    },

    renderPages() {
      return `<section class="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
        ${statusBanner()}
        <h3 class="text-sm font-black text-slate-900 uppercase">📄 ${say('Pages supplémentaires', 'Extra Storefront Pages')}</h3>
        <div class="flex flex-wrap gap-1.5">
          ${PAGE_SLUGS.map(([slug, label]) => `<button type="button" data-gt-page-tab="${slug}" class="px-3 py-1.5 rounded-lg text-xs font-bold ${pageEdit.slug === slug ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700'}">${label}</button>`).join('')}
        </div>
        <label class="flex items-center gap-2 text-xs font-bold"><input type="checkbox" id="gt-pg-enabled" ${pageEdit.enabled ? 'checked' : ''} class="w-4 h-4 accent-teal-600"> ${say('Afficher le lien dans le pied de page', 'Show link in footer')}</label>
        <input id="gt-pg-title" value="${escapeHtml(pageEdit.title)}" placeholder="Title" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-bold">
        <textarea id="gt-pg-content" rows="7" placeholder="${say('Contenu de la page…', 'Page content…')}" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm">${escapeHtml(pageEdit.content)}</textarea>
        <button type="button" id="gt-pg-save" class="px-5 py-2.5 rounded-xl bg-teal-700 text-white text-xs font-extrabold">${say('💾 Enregistrer la page', '💾 Save page')}</button>
      </section>`;
    },
    bindPages(container, rerender) {
      ensureLoaded('pages', rerender);
      container.querySelectorAll('[data-gt-page-tab]').forEach(b => b.onclick = () => {
        const slug = b.dataset.gtPageTab;
        const found = pages.find(p => p.slug === slug);
        const defTitle = PAGE_SLUGS.find(x => x[0] === slug)?.[1] || slug;
        pageEdit = found ? { ...found } : { slug, title: defTitle, content: '', enabled: false };
        msg = null; rerender();
      });
      container.querySelector('#gt-pg-enabled')?.addEventListener('change', e => { pageEdit.enabled = e.target.checked; });
      container.querySelector('#gt-pg-title')?.addEventListener('input', e => { pageEdit.title = e.target.value; });
      container.querySelector('#gt-pg-content')?.addEventListener('input', e => { pageEdit.content = e.target.value; });
      container.querySelector('#gt-pg-save')?.addEventListener('click', async () => {
        if (demo) { msg = { ok: true, text: 'Saved (demo)' }; rerender(); return; }
        const { error } = await supabase.from('restaurant_pages').upsert({
          store_id: store.id, slug: pageEdit.slug, title: pageEdit.title.trim(), content: pageEdit.content, enabled: pageEdit.enabled, updated_at: new Date().toISOString(),
        }, { onConflict: 'store_id,slug' });
        msg = error ? { ok: false, text: error.message } : { ok: true, text: say('Page enregistrée !', 'Page saved!') };
        loaded.pages = false;
        rerender();
      });
    },

    renderDomains() {
      return `<section class="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 max-w-2xl">
        ${statusBanner()}
        <h3 class="text-sm font-black text-slate-900 uppercase">🌍 ${say('Nom de domaine personnalisé', 'Custom Domain')}</h3>
        <p class="text-xs text-slate-500">${say('Connectez votre propre domaine (ex: www.monrestaurant.fr). Pointez un enregistrement CNAME vers app.allonssy.com. Les domaines ajoutés sont validés et activés manuellement sous 24h (HTTPS automatique).', 'Connect your own domain (e.g. www.myrestaurant.com). Point a CNAME record to app.allonssy.com. Requested domains are verified and activated within 24h (auto HTTPS).')}</p>
        <div class="flex gap-2">
          <input id="gt-dom-input" value="${escapeHtml(newDomain)}" placeholder="www.monrestaurant.fr" class="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm">
          <button type="button" id="gt-dom-add" class="px-4 py-2 rounded-xl bg-teal-700 text-white text-xs font-extrabold">+ ${say('Ajouter', 'Add')}</button>
        </div>
        <div class="divide-y divide-slate-100">
          ${domains.length ? domains.map(d => `<div class="py-3 flex items-center justify-between gap-2 text-xs">
            <div><div class="font-bold text-slate-900">${escapeHtml(d.hostname)} <span class="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold uppercase">${escapeHtml(d.status)}</span></div>
            <div class="font-mono text-[10px] text-slate-500 mt-0.5">TXT _allonssy → ${escapeHtml(d.verification_token)} · CNAME → ${escapeHtml(store.slug)}.allonssy.com</div></div>
            <button type="button" data-gt-dom-del="${d.id}" class="px-2 py-1 rounded bg-red-50 text-red-700 font-bold">✕</button>
          </div>`).join('') : `<p class="text-xs text-slate-500">${say('Aucun domaine personnalisé configuré.', 'No custom domains added yet.')}</p>`}
        </div>
      </section>`;
    },
    bindDomains(container, rerender) {
      ensureLoaded('domains', rerender);
      container.querySelector('#gt-dom-input')?.addEventListener('input', e => { newDomain = e.target.value; });
      container.querySelector('#gt-dom-add')?.addEventListener('click', async () => {
        const h = newDomain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
        if (!h || demo) return;
        const { error } = await supabase.from('restaurant_custom_domains').insert({ store_id: store.id, hostname: h });
        msg = error ? { ok: false, text: error.message } : { ok: true, text: say('Domaine ajouté — configurez le DNS puis demandez l’activation.', 'Domain requested — set DNS records above.') };
        newDomain = ''; loaded.domains = false; rerender();
      });
      container.querySelectorAll('[data-gt-dom-del]').forEach(b => b.onclick = async () => {
        if (demo) return;
        await supabase.from('restaurant_custom_domains').delete().eq('id', b.dataset.gtDomDel).eq('store_id', store.id);
        loaded.domains = false; rerender();
      });
    },

    renderOperations() {
      return `<div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section class="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          ${statusBanner()}
          <h3 class="text-sm font-black text-slate-900">⚙️ ${say('Commandes, Créneaux & Paiement', 'Ordering, Slots & Payments')}</h3>
          <label class="flex items-center justify-between gap-2 text-xs font-bold text-slate-700 py-1">
            <span>${say('Activer les créneaux de retrait', 'Enable pickup time slots')}</span>
            <input type="checkbox" id="gt-ops-slots" ${opsDraft.pickup_slots_enabled ? 'checked' : ''} class="w-4 h-4 accent-teal-700">
          </label>
          <div class="grid grid-cols-2 gap-2">
            <label class="text-xs font-bold text-slate-700">${say('Intervalle (min)', 'Slot interval (min)')}
              <input id="gt-ops-interval" type="number" min="5" max="60" value="${opsDraft.pickup_slot_interval_min}" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm">
            </label>
            <label class="text-xs font-bold text-slate-700">${say('Max commandes / créneau', 'Max orders / slot')}
              <input id="gt-ops-max" type="number" min="1" max="100" value="${opsDraft.pickup_max_orders_per_slot}" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm">
            </label>
          </div>
          <label class="block text-xs font-bold text-slate-700">${say('Numéro WhatsApp (pour confirmation client)', 'WhatsApp number (customer confirmation)')}
            <input id="gt-ops-wa" value="${escapeHtml(opsDraft.whatsapp_number)}" placeholder="+33612345678" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm">
          </label>
          <div class="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-1.5">
            <label class="flex items-center justify-between gap-2 text-xs font-bold text-slate-800">
              <span>💳 ${say('Paiement carte en ligne (Stripe)', 'Online card payment (Stripe)')}</span>
              <input type="checkbox" id="gt-ops-pay" ${opsDraft.online_payments_enabled ? 'checked' : ''} class="w-4 h-4 accent-teal-700">
            </label>
            <p class="text-[11px] text-slate-500">${say('Nécessite la configuration serveur STRIPE_SECRET_KEY. En attendant, le paiement au retrait reste actif sans interruption.', 'Requires server STRIPE_SECRET_KEY configuration. Until connected, pay-at-pickup remains active seamlessly.')}</p>
          </div>
          <button type="button" id="gt-ops-save" class="w-full py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-extrabold">${say('💾 Enregistrer les paramètres', '💾 Save settings')}</button>
        </section>

        <section class="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h3 class="text-sm font-black text-slate-900">📥 ${say('Import rapide de carte (2 min)', 'Quick Bulk Menu Import (2 min)')}</h3>
          <p class="text-xs text-slate-500">${say('Collez une ligne par plat : Nom | Prix | Catégorie | Description (optionnel). Les catégories manquantes sont créées automatiquement.', 'Paste one item per line: Name | Price | Category | Description (optional). Missing categories are auto-created.')}</p>
          <textarea id="gt-bulk-text" rows="7" placeholder="Classic Burger | 9.50 | Burgers | Steak, cheddar, sauce maison&#10;Tacos M | 8.00 | Tacos | 1 viande au choix&#10;Coca-Cola 33cl | 2.00 | Boissons |" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono">${escapeHtml(bulkMenuText)}</textarea>
          <div class="flex gap-2">
            <label class="flex-1 text-center cursor-pointer px-3 py-2 rounded-xl border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50">
              📄 ${say('Charger CSV/TXT', 'Upload CSV/TXT')}
              <input id="gt-bulk-file" type="file" accept=".csv,.txt" class="hidden">
            </label>
            <button type="button" id="gt-bulk-import" class="flex-1 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold">${say('Importer les plats', 'Import items')}</button>
          </div>
        </section>
      </div>`;
    },
    bindOperations(container, rerender) {
      container.querySelector('#gt-ops-slots')?.addEventListener('change', e => { opsDraft.pickup_slots_enabled = e.target.checked; });
      container.querySelector('#gt-ops-interval')?.addEventListener('input', e => { opsDraft.pickup_slot_interval_min = Number(e.target.value || 15); });
      container.querySelector('#gt-ops-max')?.addEventListener('input', e => { opsDraft.pickup_max_orders_per_slot = Number(e.target.value || 6); });
      container.querySelector('#gt-ops-wa')?.addEventListener('input', e => { opsDraft.whatsapp_number = e.target.value; });
      container.querySelector('#gt-ops-pay')?.addEventListener('change', e => { opsDraft.online_payments_enabled = e.target.checked; });
      container.querySelector('#gt-ops-save')?.addEventListener('click', async () => {
        if (demo) { msg = { ok: true, text: say('Mode démo : paramètres non enregistrés.', 'Demo mode: settings not saved.') }; rerender(); return; }
        const { data, error } = await supabase.rpc('restaurant_owner_update_operations', { p_store_id: store.id, p_payload: opsDraft });
        if (error) msg = { ok: false, text: error.message };
        else { Object.assign(store, data); onStoreUpdated?.(store); msg = { ok: true, text: say('Paramètres enregistrés.', 'Operations settings saved.') }; }
        rerender();
      });
      container.querySelector('#gt-bulk-text')?.addEventListener('input', e => { bulkMenuText = e.target.value; });
      container.querySelector('#gt-bulk-file')?.addEventListener('change', async e => {
        const f = e.target.files?.[0]; if (!f) return;
        bulkMenuText = await f.text();
        rerender();
      });
      container.querySelector('#gt-bulk-import')?.addEventListener('click', async () => {
        if (demo) { msg = { ok: true, text: say('Mode démo : import simulé.', 'Demo mode: import simulated.') }; rerender(); return; }
        const parsed = bulkMenuText.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(line => {
          const sep = line.includes('|') ? '|' : (line.includes(';') ? ';' : ',');
          const [name, price, category, description] = line.split(sep).map(s => (s || '').trim());
          return { name, price: price || '0', category: category || 'Menu', description: description || '' };
        }).filter(x => x.name && x.name.toLowerCase() !== 'name' && x.name.toLowerCase() !== 'nom');
        if (!parsed.length) { msg = { ok: false, text: say('Aucune ligne valide détectée.', 'No valid lines detected.') }; rerender(); return; }
        const { data, error } = await supabase.rpc('restaurant_owner_bulk_import_menu', { p_store_id: store.id, p_items: parsed.slice(0, 150) });
        if (error) msg = { ok: false, text: error.message };
        else {
          msg = { ok: true, text: say(`${data.inserted} plat(s) importé(s), ${data.categories_created} catégorie(s) créée(s). Actualisez la caisse pour voir la carte.`, `${data.inserted} item(s) imported, ${data.categories_created} category(s) created.`) };
          bulkMenuText = '';
        }
        rerender();
      });
    },

    renderBroadcasts() {
      return `<div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section class="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          ${statusBanner()}
          <h3 class="text-sm font-black text-slate-900">✉️ ${say('Campagne E-mail (Resend)', 'Email Broadcast (Resend)')}</h3>
          <p class="text-xs text-slate-500">${say('Envoyé à vos abonnés consentants avec lien de désinscription automatique.', 'Sent to your opted-in VIP subscribers with automatic 1-click unsubscribe links.')}</p>
          <input id="gt-bc-subject" value="${escapeHtml(bcast.subject)}" placeholder="${say('Objet de l’e-mail', 'Email subject')}" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold">
          <div class="grid grid-cols-2 gap-2">
            <select id="gt-bc-target" class="rounded-xl border border-slate-300 px-2.5 py-2 text-xs bg-white"><option value="all">${say('Tous les abonnés', 'All subscribers')}</option><option value="newsletter">Newsletter</option><option value="popup">Popup</option></select>
            <input id="gt-bc-promo" value="${escapeHtml(bcast.promo_code)}" placeholder="${say('Code promo (opt.)', 'Promo code (opt.)')}" class="rounded-xl border border-slate-300 px-3 py-2 text-xs uppercase">
          </div>
          <textarea id="gt-bc-body" rows="5" placeholder="${say('Écrivez votre message promotionnel…', 'Write your promotional message…')}" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm">${escapeHtml(bcast.body_text)}</textarea>
          <button type="button" id="gt-bc-send" class="w-full py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-extrabold">🚀 ${say('Mettre en file d’envoi', 'Queue & Send Broadcast')}</button>
        </section>

        <section class="bg-white rounded-2xl border border-slate-200 p-5 space-y-2">
          <h3 class="text-sm font-black text-slate-900">${say('Historique des envois', 'Broadcast History')}</h3>
          ${broadcasts.length ? broadcasts.map(b => `<div class="rounded-xl border border-slate-200 p-3 text-xs space-y-1">
            <div class="flex items-center justify-between gap-2"><strong class="truncate">${escapeHtml(b.subject)}</strong><span class="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${b.status === 'sent' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}">${escapeHtml(b.status)}</span></div>
            <div class="text-slate-500">${b.sent_count || 0}/${b.recipient_count || 0} ${say('envoyés', 'sent')} · ${new Date(b.created_at).toLocaleString()}</div>
          </div>`).join('') : `<p class="text-xs text-slate-500">${say('Aucun e-mail envoyé pour le moment.', 'No broadcasts sent yet.')}</p>`}
        </section>
      </div>`;
    },
    bindBroadcasts(container, rerender) {
      ensureLoaded('broadcasts', rerender);
      container.querySelector('#gt-bc-subject')?.addEventListener('input', e => { bcast.subject = e.target.value; });
      container.querySelector('#gt-bc-target')?.addEventListener('change', e => { bcast.target_source = e.target.value; });
      container.querySelector('#gt-bc-promo')?.addEventListener('input', e => { bcast.promo_code = e.target.value; });
      container.querySelector('#gt-bc-body')?.addEventListener('input', e => { bcast.body_text = e.target.value; });
      container.querySelector('#gt-bc-send')?.addEventListener('click', async () => {
        if (!bcast.subject.trim() || !bcast.body_text.trim()) return;
        if (demo) { msg = { ok: true, text: 'Queued (demo)' }; rerender(); return; }
        const { error } = await supabase.from('restaurant_email_broadcasts').insert({
          store_id: store.id, subject: bcast.subject.trim(), body_text: bcast.body_text.trim(),
          target_source: bcast.target_source, promo_code: bcast.promo_code.trim().toUpperCase() || null, status: 'queued',
        });
        msg = error ? { ok: false, text: error.message } : { ok: true, text: say('Campagne e-mail ajoutée à la file d’envoi !', 'Email broadcast queued for delivery!') };
        if (!error) bcast = { subject: '', body_text: '', target_source: 'all', promo_code: '' };
        loaded.broadcasts = false; rerender();
      });
    },

    renderLoyalty() {
      const loy = mc().loyalty || {};
      const rev = mc().reviews || {};
      const dig = mc().digest || {};
      return `<div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section class="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          ${statusBanner()}
          <h3 class="text-sm font-black text-slate-900">🎁 ${say('Carte Fidélité, Avis Google & Digest', 'Loyalty Card, Google Reviews & Digest')}</h3>
          <div class="p-3 rounded-xl border border-slate-200 space-y-2">
            <label class="flex items-center justify-between text-xs font-bold"><span>${say('Activer la carte à tampons', 'Enable Stamp Card')}</span><input type="checkbox" id="gt-loy-on" ${loy.enabled ? 'checked' : ''} class="w-4 h-4 accent-teal-600"></label>
            <div class="grid grid-cols-3 gap-2">
              <input id="gt-loy-req" type="number" min="2" max="30" value="${escapeHtml(loy.stamps_required || 9)}" class="rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs">
              <input id="gt-loy-reward" value="${escapeHtml(loy.reward_text || '1 plat offert')}" class="col-span-2 rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs">
            </div>
          </div>
          <div class="p-3 rounded-xl border border-slate-200 space-y-2">
            <label class="flex items-center justify-between text-xs font-bold"><span>⭐ ${say('Demande d’avis Google après retrait', 'Post-order Google Review link')}</span><input type="checkbox" id="gt-rev-on" ${rev.enabled ? 'checked' : ''} class="w-4 h-4 accent-teal-600"></label>
            <input id="gt-rev-url" value="${escapeHtml(rev.google_review_url || '')}" placeholder="https://g.page/r/..." class="w-full rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs">
          </div>
          <div class="p-3 rounded-xl border border-slate-200 space-y-2">
            <label class="flex items-center justify-between text-xs font-bold"><span>📬 ${say('Résumé hebdo par e-mail (Lundi)', 'Weekly owner digest email')}</span><input type="checkbox" id="gt-dig-on" ${dig.enabled ? 'checked' : ''} class="w-4 h-4 accent-teal-600"></label>
            <input id="gt-dig-email" type="email" value="${escapeHtml(dig.email || '')}" placeholder="patron@restaurant.fr" class="w-full rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs">
          </div>
          <button type="button" id="gt-loy-save-cfg" class="w-full py-2.5 rounded-xl bg-teal-700 text-white text-xs font-extrabold">${say('💾 Enregistrer la configuration', '💾 Save settings')}</button>
        </section>

        <section class="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h3 class="text-sm font-black text-slate-900">🔖 ${say('Tamponner un client', 'Issue / Redeem Stamps')}</h3>
          <div class="grid grid-cols-2 gap-2">
            <input id="gt-st-contact" value="${escapeHtml(stampForm.contact)}" placeholder="${say('Téléphone ou e-mail', 'Phone or email')}" class="rounded-xl border border-slate-300 px-3 py-2 text-xs">
            <input id="gt-st-name" value="${escapeHtml(stampForm.name)}" placeholder="${say('Nom (opt.)', 'Name (opt.)')}" class="rounded-xl border border-slate-300 px-3 py-2 text-xs">
          </div>
          <div class="flex gap-2">
            <button type="button" id="gt-st-add" class="flex-1 py-2 rounded-xl bg-teal-700 text-white text-xs font-bold">+1 ${say('Tampon', 'Stamp')}</button>
            <button type="button" id="gt-st-redeem" class="flex-1 py-2 rounded-xl bg-orange-600 text-white text-xs font-bold">🎁 ${say('Utiliser récompense', 'Redeem reward')}</button>
          </div>
          <div class="divide-y divide-slate-100 pt-2">
            ${loyaltyCards.length ? loyaltyCards.map(c => `<div class="py-2 flex items-center justify-between text-xs">
              <div><strong class="text-slate-900">${escapeHtml(c.customer_name || c.customer_phone || c.customer_email)}</strong><div class="text-[10px] text-slate-500">${escapeHtml(c.customer_phone || c.customer_email || '')}</div></div>
              <span class="font-black text-teal-700">${c.stamps} ★ (${c.total_redeemed} ✓)</span>
            </div>`).join('') : `<p class="text-xs text-slate-500">${say('Aucune carte fidélité active.', 'No stamp cards issued yet.')}</p>`}
          </div>
        </section>
      </div>`;
    },
    bindLoyalty(container, rerender) {
      ensureLoaded('loyalty', rerender);
      container.querySelector('#gt-loy-save-cfg')?.addEventListener('click', async () => {
        const nextConfig = {
          ...mc(),
          loyalty: { enabled: container.querySelector('#gt-loy-on').checked, stamps_required: Number(container.querySelector('#gt-loy-req').value) || 9, reward_text: container.querySelector('#gt-loy-reward').value.trim() },
          reviews: { enabled: container.querySelector('#gt-rev-on').checked, google_review_url: container.querySelector('#gt-rev-url').value.trim() },
          digest: { enabled: container.querySelector('#gt-dig-on').checked, email: container.querySelector('#gt-dig-email').value.trim() },
        };
        if (demo) { store.marketing_config = nextConfig; msg = { ok: true, text: 'Saved (demo)' }; rerender(); return; }
        const { data, error } = await supabase.rpc('restaurant_owner_save_design', { p_store_id: store.id, p_payload: { marketing_config: nextConfig }, p_mode: 'publish' });
        msg = error ? { ok: false, text: error.message } : { ok: true, text: say('Paramètres fidélité & avis enregistrés !', 'Loyalty & review settings saved!') };
        if (!error) { store.marketing_config = data?.marketing_config || nextConfig; onStoreUpdated?.(store); }
        rerender();
      });
      container.querySelector('#gt-st-contact')?.addEventListener('input', e => { stampForm.contact = e.target.value; });
      container.querySelector('#gt-st-name')?.addEventListener('input', e => { stampForm.name = e.target.value; });
      const applyStamp = async (delta) => {
        if (!stampForm.contact.trim() || demo) return;
        const { error } = await supabase.rpc('restaurant_owner_loyalty_stamp', { p_store_id: store.id, p_contact: stampForm.contact.trim(), p_name: stampForm.name.trim() || null, p_delta: delta });
        msg = error ? { ok: false, text: error.message } : { ok: true, text: delta < 0 ? say('Récompense appliquée !', 'Reward redeemed!') : say('+1 tampon ajouté !', '+1 stamp added!') };
        loaded.loyalty = false; rerender();
      };
      container.querySelector('#gt-st-add')?.addEventListener('click', () => applyStamp(1));
      container.querySelector('#gt-st-redeem')?.addEventListener('click', () => applyStamp(-999));
    },
  };
}
