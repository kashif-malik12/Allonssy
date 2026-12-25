// Owner Website Admin & Design Selector for Restaurant Storefronts.
// All mutations go through restaurant_owner_update_site() (tenant-scoped SECURITY DEFINER RPC).

const FALLBACK_TEMPLATES = [
  {
    id: 1,
    name: 'Standard #1',
    design_key: 'classic',
    description_fr: 'Éditorial chaleureux · Police serif classique et papier crème',
    description_en: 'Warm editorial · Classic serif typography on cream paper',
    preview_accent: '#993721',
    preview_paper: '#f9f5eb',
    preview_ink: '#25241c',
  },
  {
    id: 2,
    name: 'Noir & Or',
    design_key: 'noir',
    description_fr: 'Moderne sombre · Contraste élevé et finitions dorées',
    description_en: 'Modern dark · High contrast charcoal with warm gold accents',
    preview_accent: '#d4a24c',
    preview_paper: '#121210',
    preview_ink: '#f6f2e8',
  },
  {
    id: 3,
    name: 'Fresh Market',
    design_key: 'fresh',
    description_fr: 'Frais et lumineux · Vert émeraude et cartes épurées',
    description_en: 'Crisp and bright · Botanical emerald with clean rounded cards',
    preview_accent: '#0f766e',
    preview_paper: '#f5fbf9',
    preview_ink: '#102926',
  },
  {
    id: 4,
    name: 'Street Flame',
    design_key: 'terracotta',
    description_fr: 'Dynamique · Ambiance street-food audacieuse et chaleureuse',
    description_en: 'Bold street food · Energetic saffron and terracotta layout',
    preview_accent: '#ea580c',
    preview_paper: '#fffaf3',
    preview_ink: '#1c1410',
  },
];

const DAYS_FR = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
const DAYS_EN = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export function createSiteAdmin({
  store,
  supabase,
  getLang,
  escapeHtml,
  uploadImageFile,
  demo = false,
  initialSection = 'basics',
  onStoreUpdated,
  onOpenMarketing,
  onOpenPos,
}) {
  let section = ['basics', 'design', 'hours'].includes(initialSection) ? initialSection : 'basics';
  let templates = FALLBACK_TEMPLATES;
  let loadedTemplates = false;
  let saving = false;
  let statusMsg = null; // { type: 'ok' | 'err', text: string }
  let draft = makeDraft(store);

  function makeDraft(s) {
    const rawHours = Array.isArray(s.opening_hours) ? s.opening_hours : [];
    const hours = Array.from({ length: 7 }, (_, i) => String(rawHours[i] || ''));
    const rawSocial = s.social_links && typeof s.social_links === 'object' ? s.social_links : {};
    return {
      name: s.name || '',
      tagline: s.tagline || '',
      description: s.description || '',
      seo_description: s.seo_description || '',
      address: s.address || '',
      postal_code: s.postal_code || '',
      city: s.city || '',
      phone: s.phone || '',
      banner_url: s.banner_url || '',
      logo_url: s.logo_url || '',
      estimated_pickup_minutes: Number(s.estimated_pickup_minutes) || 20,
      accepting_orders: s.accepting_orders !== false,
      website_template_id: Number(s.website_template_id) || 1,
      accent_color: s.accent_color || '',
      announcement_bar: s.announcement_bar || '',
      announcement_active: Boolean(s.announcement_active),
      opening_hours: hours,
      social_links: {
        instagram: rawSocial.instagram || '',
        facebook: rawSocial.facebook || '',
        tiktok: rawSocial.tiktok || '',
        whatsapp: rawSocial.whatsapp || '',
        website: rawSocial.website || '',
        google_maps: rawSocial.google_maps || '',
      },
    };
  }

  function say(fr, en) {
    return getLang() === 'en' ? en : fr;
  }

  function liveSiteUrl() {
    if (store.slug) return `https://${store.slug}.allonssy.com/`;
    return new URL('./', window.location.href).href;
  }

  function previewTemplateCard(tpl, selected) {
    const en = getLang() === 'en';
    const desc = en ? (tpl.description_en || tpl.description_fr) : (tpl.description_fr || tpl.description_en);
    const paper = tpl.preview_paper || '#f9f5eb';
    const ink = tpl.preview_ink || '#25241c';
    const accent = tpl.preview_accent || '#993721';
    const effectiveAccent = selected && draft.accent_color ? draft.accent_color : accent;
    return `
      <button type="button" data-select-tpl="${tpl.id}"
        class="text-left rounded-2xl border-2 transition-all overflow-hidden bg-white shadow-sm hover:shadow-md ${selected ? 'border-teal-600 ring-2 ring-teal-500/30' : 'border-slate-200 hover:border-slate-300'}">
        <div class="p-3.5 border-b border-slate-100" style="background:${escapeHtml(paper)};color:${escapeHtml(ink)}">
          <div class="flex items-center justify-between mb-2">
            <span class="text-[11px] font-black tracking-tight truncate">${escapeHtml(draft.name || store.name)}</span>
            <span class="w-3 h-3 rounded-full shrink-0" style="background:${escapeHtml(effectiveAccent)}"></span>
          </div>
          <div class="rounded-xl p-2.5 text-white flex items-center justify-between gap-2" style="background:${escapeHtml(effectiveAccent)}">
            <div class="space-y-1 flex-1 min-w-0">
              <div class="h-2 rounded-full bg-white/90 w-3/4"></div>
              <div class="h-1.5 rounded-full bg-white/60 w-1/2"></div>
            </div>
            <div class="w-10 h-8 rounded-lg bg-white/25 shrink-0"></div>
          </div>
          <div class="grid grid-cols-3 gap-1.5 mt-2">
            <div class="h-6 rounded-md border" style="border-color:${escapeHtml(ink)}22;background:${escapeHtml(ink)}0b"></div>
            <div class="h-6 rounded-md border" style="border-color:${escapeHtml(ink)}22;background:${escapeHtml(ink)}0b"></div>
            <div class="h-6 rounded-md border" style="border-color:${escapeHtml(ink)}22;background:${escapeHtml(ink)}0b"></div>
          </div>
        </div>
        <div class="p-3 flex items-start justify-between gap-2">
          <div class="min-w-0">
            <div class="font-extrabold text-sm text-slate-900 flex items-center gap-1.5">
              <span>${escapeHtml(tpl.name)}</span>
              ${tpl.id === 1 ? `<span class="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">${say('Défaut', 'Default')}</span>` : ''}
            </div>
            <p class="text-xs text-slate-500 mt-0.5 leading-snug">${escapeHtml(desc || '')}</p>
          </div>
          <span class="shrink-0 w-6 h-6 rounded-full flex items-center justify-center text-xs font-black ${selected ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-400'}">
            ${selected ? '✓' : '+'}
          </span>
        </div>
      </button>
    `;
  }

  async function ensureTemplatesLoaded() {
    if (loadedTemplates || demo) return;
    loadedTemplates = true;
    try {
      const { data, error } = await supabase.rpc('restaurant_owner_website_templates');
      if (!error && Array.isArray(data) && data.length > 0) {
        templates = data;
      }
    } catch {
      // Keep fallback presets so editor remains usable.
    }
  }

  function renderHtml() {
    const en = getLang() === 'en';
    const days = en ? DAYS_EN : DAYS_FR;
    const siteUrl = liveSiteUrl();
    const activeTpl = templates.find(t => Number(t.id) === Number(draft.website_template_id)) || templates[0];

    return `
      <div class="flex-1 overflow-y-auto">
        <div class="max-w-5xl mx-auto space-y-4 pb-10">
          <!-- Portal Header -->
          <div class="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div class="min-w-0">
              <div class="flex items-center flex-wrap gap-2">
                <h2 class="text-lg sm:text-xl font-black text-slate-900">${say('Administration du site web', 'Website Admin Portal')}</h2>
                <span class="text-[11px] font-bold px-2 py-0.5 rounded-full ${store.website_test_mode ? 'bg-amber-100 text-amber-800 border border-amber-300' : 'bg-emerald-100 text-emerald-800 border border-emerald-200'}">
                  ${store.website_test_mode ? say('Mode test', 'Test mode') : say('En ligne', 'Live')}
                </span>
                <span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                  🎨 ${escapeHtml(activeTpl.name)}
                </span>
              </div>
              <p class="text-xs text-slate-500 mt-1 truncate">
                <a href="${escapeHtml(siteUrl)}" target="_blank" rel="noopener noreferrer" class="underline hover:text-teal-700 font-semibold">${escapeHtml(siteUrl)}</a>
                · ${say('Modifiez vos infos, changez de design et gérez votre marketing.', 'Edit basic info, switch website design, and run marketing.')}
              </p>
            </div>
            <div class="flex items-center flex-wrap gap-2 shrink-0">
              <button type="button" id="sa-copy-url" class="px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700">
                ${say('Copier le lien', 'Copy link')}
              </button>
              <a href="${escapeHtml(siteUrl)}" target="_blank" rel="noopener noreferrer" class="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold">
                ${say('Voir le site ↗', 'View site ↗')}
              </a>
              <button type="button" id="sa-open-marketing" class="px-3 py-2 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 text-xs font-bold">
                📣 ${say('Marketing', 'Marketing')}
              </button>
              <button type="button" id="sa-open-pos" class="px-3 py-2 rounded-xl bg-orange-50 hover:bg-orange-100 text-orange-800 border border-orange-200 text-xs font-bold">
                🧾 ${say('Caisse POS', 'POS')}
              </button>
            </div>
          </div>

          ${statusMsg ? `
            <div role="status" class="rounded-xl px-4 py-2.5 text-sm font-semibold border ${statusMsg.type === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-800'}">
              ${escapeHtml(statusMsg.text)}
            </div>
          ` : ''}

          <!-- Section Switcher -->
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="inline-flex bg-white border border-slate-200 p-1 rounded-xl gap-1">
              <button type="button" data-sa-section="basics" class="px-3.5 py-2 rounded-lg text-xs font-extrabold transition ${section === 'basics' ? 'bg-slate-900 text-white shadow' : 'text-slate-600 hover:bg-slate-100'}">
                ✏️ ${say('Infos de base', 'Basic Info')}
              </button>
              <button type="button" data-sa-section="design" class="px-3.5 py-2 rounded-lg text-xs font-extrabold transition ${section === 'design' ? 'bg-slate-900 text-white shadow' : 'text-slate-600 hover:bg-slate-100'}">
                🎨 ${say('Design & Thème', 'Design & Theme')}
              </button>
              <button type="button" data-sa-section="hours" class="px-3.5 py-2 rounded-lg text-xs font-extrabold transition ${section === 'hours' ? 'bg-slate-900 text-white shadow' : 'text-slate-600 hover:bg-slate-100'}">
                🕒 ${say('Horaires & Réseaux', 'Hours & Social')}
              </button>
            </div>
            <button type="button" id="sa-save-btn" ${saving ? 'disabled' : ''} class="px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs sm:text-sm font-extrabold shadow-sm">
              ${saving ? say('Enregistrement...', 'Saving...') : say('💾 Enregistrer les modifications', '💾 Save changes')}
            </button>
          </div>

          ${section === 'basics' ? `
            <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <section class="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3.5">
                <h3 class="text-sm font-black text-slate-900 uppercase tracking-wide">${say('Identité & Présentation', 'Identity & Hero')}</h3>
                <label class="block text-xs font-bold text-slate-700">
                  ${say('Nom du restaurant', 'Restaurant name')}
                  <input type="text" maxlength="80" data-sa-field="name" value="${escapeHtml(draft.name)}" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm font-semibold text-slate-900">
                </label>
                <label class="block text-xs font-bold text-slate-700">
                  ${say('Accroche (sous-titre)', 'Hero tagline')}
                  <input type="text" maxlength="140" data-sa-field="tagline" value="${escapeHtml(draft.tagline)}" placeholder="${say('Ex : Pizzas artisanales au feu de bois', 'e.g. Wood-fired artisan pizzas')}" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900">
                </label>
                <label class="block text-xs font-bold text-slate-700">
                  ${say('Description du site', 'Website description')}
                  <textarea rows="3" maxlength="1000" data-sa-field="description" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900">${escapeHtml(draft.description)}</textarea>
                </label>
                <label class="block text-xs font-bold text-slate-700">
                  ${say('Description Google / SEO', 'SEO meta description')}
                  <input type="text" maxlength="300" data-sa-field="seo_description" value="${escapeHtml(draft.seo_description)}" placeholder="${say('Résumé affiché dans les moteurs de recherche', 'Short summary shown on search engines')}" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900">
                </label>
              </section>

              <section class="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3.5">
                <h3 class="text-sm font-black text-slate-900 uppercase tracking-wide">${say('Contact & Commande en ligne', 'Contact & Ordering')}</h3>
                <label class="block text-xs font-bold text-slate-700">
                  ${say('Adresse', 'Street address')}
                  <input type="text" maxlength="180" data-sa-field="address" value="${escapeHtml(draft.address)}" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900">
                </label>
                <div class="grid grid-cols-2 gap-3">
                  <label class="block text-xs font-bold text-slate-700">
                    ${say('Code postal', 'Postal code')}
                    <input type="text" maxlength="20" data-sa-field="postal_code" value="${escapeHtml(draft.postal_code)}" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900">
                  </label>
                  <label class="block text-xs font-bold text-slate-700">
                    ${say('Ville', 'City')}
                    <input type="text" maxlength="80" data-sa-field="city" value="${escapeHtml(draft.city)}" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900">
                  </label>
                </div>
                <div class="grid grid-cols-2 gap-3">
                  <label class="block text-xs font-bold text-slate-700">
                    ${say('Téléphone', 'Phone')}
                    <input type="tel" maxlength="32" data-sa-field="phone" value="${escapeHtml(draft.phone)}" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900">
                  </label>
                  <label class="block text-xs font-bold text-slate-700">
                    ${say('Retrait estimé (min)', 'Pickup time (min)')}
                    <input type="number" min="5" max="180" data-sa-field="estimated_pickup_minutes" value="${escapeHtml(draft.estimated_pickup_minutes)}" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900">
                  </label>
                </div>
                <label class="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 cursor-pointer">
                  <div>
                    <div class="text-xs font-extrabold text-slate-900">${say('Accepter les commandes en ligne', 'Accept online orders')}</div>
                    <div class="text-[11px] text-slate-500">${say('Désactivez pour passer le site en mode carte uniquement.', 'Turn off to show menu only without online checkout.')}</div>
                  </div>
                  <input type="checkbox" data-sa-bool="accepting_orders" ${draft.accepting_orders ? 'checked' : ''} class="w-5 h-5 accent-teal-600">
                </label>

                <div class="pt-2 border-t border-slate-100 space-y-2.5">
                  <label class="flex items-center justify-between gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                    <span>📣 ${say('Bandeau d’annonce en haut du site', 'Top announcement banner')}</span>
                    <input type="checkbox" data-sa-bool="announcement_active" ${draft.announcement_active ? 'checked' : ''} class="w-4 h-4 accent-orange-600">
                  </label>
                  <input type="text" maxlength="180" data-sa-field="announcement_bar" value="${escapeHtml(draft.announcement_bar)}" placeholder="${say('Ex : -10% sur votre 1re commande en ligne !', 'e.g. 10% off your first online order!')}" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900">
                </div>
              </section>

              <section class="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 lg:col-span-2">
                <h3 class="text-sm font-black text-slate-900 uppercase tracking-wide mb-3">${say('Logo & Image de bannière', 'Logo & Hero Banner')}</h3>
                <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div class="rounded-xl border border-dashed border-slate-300 p-3.5 flex items-center gap-4">
                    <div class="w-16 h-16 rounded-xl bg-slate-100 overflow-hidden flex items-center justify-center shrink-0 border border-slate-200">
                      ${draft.logo_url ? `<img src="${escapeHtml(draft.logo_url)}" alt="" class="w-full h-full object-contain">` : '<span class="text-2xl">🏪</span>'}
                    </div>
                    <div class="flex-1 min-w-0 space-y-1.5">
                      <div class="text-xs font-bold text-slate-800">${say('Logo du restaurant', 'Restaurant logo')}</div>
                      <div class="flex flex-wrap items-center gap-2">
                        <label class="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-bold cursor-pointer hover:bg-slate-800">
                          ${say('Choisir', 'Upload')}
                          <input type="file" accept="image/*" data-sa-upload="logo_url" class="hidden">
                        </label>
                        ${draft.logo_url ? `<button type="button" data-sa-clear="logo_url" class="px-2.5 py-1.5 rounded-lg bg-red-50 text-red-700 text-xs font-bold hover:bg-red-100">${say('Retirer', 'Remove')}</button>` : ''}
                      </div>
                    </div>
                  </div>
                  <div class="rounded-xl border border-dashed border-slate-300 p-3.5 flex items-center gap-4">
                    <div class="w-24 h-16 rounded-xl bg-slate-100 overflow-hidden flex items-center justify-center shrink-0 border border-slate-200">
                      ${draft.banner_url ? `<img src="${escapeHtml(draft.banner_url)}" alt="" class="w-full h-full object-cover">` : '<span class="text-2xl">🖼️</span>'}
                    </div>
                    <div class="flex-1 min-w-0 space-y-1.5">
                      <div class="text-xs font-bold text-slate-800">${say('Image de bannière (Hero)', 'Hero banner photo')}</div>
                      <div class="flex flex-wrap items-center gap-2">
                        <label class="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-bold cursor-pointer hover:bg-slate-800">
                          ${say('Choisir', 'Upload')}
                          <input type="file" accept="image/*" data-sa-upload="banner_url" class="hidden">
                        </label>
                        ${draft.banner_url ? `<button type="button" data-sa-clear="banner_url" class="px-2.5 py-1.5 rounded-lg bg-red-50 text-red-700 text-xs font-bold hover:bg-red-100">${say('Retirer', 'Remove')}</button>` : ''}
                      </div>
                    </div>
                  </div>
                </div>
              </section>
            </div>
          ` : section === 'design' ? `
            <div class="space-y-4">
              <section class="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5">
                <div class="flex flex-wrap items-center justify-between gap-2 mb-4">
                  <div>
                    <h3 class="text-sm font-black text-slate-900 uppercase tracking-wide">${say('Choisissez votre modèle de site', 'Choose your website design')}</h3>
                    <p class="text-xs text-slate-500 mt-0.5">${say('Votre menu, vos prix et vos commandes restent identiques lorsque vous changez de design.', 'Your menu, prices, and orders stay untouched when you switch designs.')}</p>
                  </div>
                </div>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  ${templates.map(tpl => previewTemplateCard(tpl, Number(tpl.id) === Number(draft.website_template_id))).join('')}
                </div>
              </section>

              <section class="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5">
                <h3 class="text-sm font-black text-slate-900 uppercase tracking-wide mb-1">${say('Couleur d’accent personnalisée', 'Custom accent color')}</h3>
                <p class="text-xs text-slate-500 mb-3">${say('Optionnel : remplacez la couleur principale du thème choisi par celle de votre marque.', 'Optional: override the selected theme’s main color with your brand color.')}</p>
                <div class="flex flex-wrap items-center gap-3">
                  <input type="color" id="sa-accent-picker" value="${escapeHtml(draft.accent_color || activeTpl.preview_accent || '#993721')}" class="w-12 h-10 rounded-lg border border-slate-300 cursor-pointer bg-white p-0.5">
                  <input type="text" id="sa-accent-hex" maxlength="7" value="${escapeHtml(draft.accent_color)}" placeholder="${escapeHtml(activeTpl.preview_accent || '#993721')}" class="w-32 rounded-xl border border-slate-300 px-3 py-2 text-sm font-mono font-bold">
                  <button type="button" id="sa-accent-reset" class="px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700">
                    ${say('Couleur du thème', 'Reset to theme default')}
                  </button>
                  <div class="flex items-center gap-1.5 ml-auto">
                    ${['#993721', '#0f766e', '#ea580c', '#1d4ed8', '#7c2d12', '#d4a24c', '#be123c'].map(hex => `
                      <button type="button" data-sa-swatch="${hex}" title="${hex}" class="w-6 h-6 rounded-full border border-slate-300 shadow-sm hover:scale-110 transition" style="background:${hex}"></button>
                    `).join('')}
                  </div>
                </div>
              </section>
            </div>
          ` : `
            <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <section class="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-2.5">
                <h3 class="text-sm font-black text-slate-900 uppercase tracking-wide mb-1">${say('Horaires d’ouverture', 'Opening hours')}</h3>
                <p class="text-xs text-slate-500 mb-2">${say('Ex : 11h30–14h30 · 18h00–23h00 ou Fermé', 'e.g. 11:30–14:30 · 18:00–23:00 or Closed')}</p>
                ${days.map((day, idx) => `
                  <label class="grid grid-cols-3 items-center gap-2 text-xs font-bold text-slate-700">
                    <span>${day}</span>
                    <input type="text" maxlength="60" data-sa-hour="${idx}" value="${escapeHtml(draft.opening_hours[idx] || '')}" placeholder="${say('Ex : 11h30–23h00', 'e.g. 11:30–23:00')}" class="col-span-2 rounded-xl border border-slate-300 px-3 py-1.5 text-sm font-normal text-slate-900">
                  </label>
                `).join('')}
              </section>

              <section class="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3">
                <h3 class="text-sm font-black text-slate-900 uppercase tracking-wide mb-1">${say('Réseaux sociaux & Liens', 'Social links')}</h3>
                ${[
                  ['instagram', 'Instagram', 'https://instagram.com/...'],
                  ['facebook', 'Facebook', 'https://facebook.com/...'],
                  ['tiktok', 'TikTok', 'https://tiktok.com/@...'],
                  ['whatsapp', 'WhatsApp', '+33612345678'],
                  ['google_maps', 'Google Maps', 'https://maps.google.com/...'],
                  ['website', say('Autre site web', 'External website'), 'https://...'],
                ].map(([key, label, ph]) => `
                  <label class="block text-xs font-bold text-slate-700">
                    ${label}
                    <input type="text" maxlength="300" data-sa-social="${key}" value="${escapeHtml(draft.social_links[key] || '')}" placeholder="${ph}" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 font-normal">
                  </label>
                `).join('')}
              </section>
            </div>
          `}
        </div>
      </div>
    `;
  }

  async function save(rerender) {
    if (saving) return;
    if (demo) {
      statusMsg = { type: 'ok', text: say('Mode démo : modifications simulées localement.', 'Demo mode: changes simulated locally.') };
      Object.assign(store, draft);
      onStoreUpdated?.(store);
      rerender();
      return;
    }
    const accent = draft.accent_color.trim();
    if (accent && !/^#[0-9a-fA-F]{6}$/.test(accent)) {
      statusMsg = { type: 'err', text: say('Couleur invalide (format #RRGGBB).', 'Invalid hex color (#RRGGBB).') };
      rerender();
      return;
    }
    saving = true;
    statusMsg = null;
    rerender();
    try {
      const payload = {
        name: draft.name.trim(),
        tagline: draft.tagline.trim() || null,
        description: draft.description.trim() || null,
        seo_description: draft.seo_description.trim() || null,
        address: draft.address.trim() || null,
        postal_code: draft.postal_code.trim() || null,
        city: draft.city.trim() || null,
        phone: draft.phone.trim() || null,
        banner_url: draft.banner_url.trim() || null,
        logo_url: draft.logo_url.trim() || null,
        estimated_pickup_minutes: Number(draft.estimated_pickup_minutes) || 20,
        accepting_orders: Boolean(draft.accepting_orders),
        website_template_id: Number(draft.website_template_id) || 1,
        accent_color: accent || null,
        announcement_bar: draft.announcement_bar.trim() || null,
        announcement_active: Boolean(draft.announcement_active),
        opening_hours: draft.opening_hours.map(h => h.trim()),
        social_links: Object.fromEntries(
          Object.entries(draft.social_links).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v)
        ),
      };
      const { data, error } = await supabase.rpc('restaurant_owner_update_site', {
        p_store_id: store.id,
        p_updates: payload,
      });
      if (error) throw error;
      if (data && typeof data === 'object') {
        Object.assign(store, data);
        draft = makeDraft(store);
      } else {
        Object.assign(store, payload);
      }
      onStoreUpdated?.(store);
      statusMsg = { type: 'ok', text: say('Site web mis à jour et publié.', 'Website saved and published.') };
    } catch (e) {
      statusMsg = { type: 'err', text: e?.message || say('Erreur lors de l’enregistrement.', 'Could not save changes.') };
    } finally {
      saving = false;
      rerender();
    }
  }

  function bind(container, rerender) {
    if (!loadedTemplates && !demo) {
      ensureTemplatesLoaded().then(() => rerender());
    }
    container.querySelectorAll('[data-sa-section]').forEach(btn => {
      btn.onclick = () => {
        section = btn.dataset.saSection;
        statusMsg = null;
        rerender();
      };
    });
    container.querySelector('#sa-open-marketing')?.addEventListener('click', () => onOpenMarketing?.());
    container.querySelector('#sa-open-pos')?.addEventListener('click', () => onOpenPos?.());
    container.querySelector('#sa-copy-url')?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(liveSiteUrl());
        statusMsg = { type: 'ok', text: say('Lien copié !', 'Link copied!') };
        rerender();
      } catch {}
    });
    container.querySelector('#sa-save-btn')?.addEventListener('click', () => save(rerender));

    container.querySelectorAll('[data-sa-field]').forEach(el => {
      el.oninput = () => {
        const key = el.dataset.saField;
        draft[key] = el.type === 'number' ? Number(el.value) : el.value;
      };
    });
    container.querySelectorAll('[data-sa-bool]').forEach(el => {
      el.onchange = () => {
        draft[el.dataset.saBool] = el.checked;
      };
    });
    container.querySelectorAll('[data-sa-hour]').forEach(el => {
      el.oninput = () => {
        draft.opening_hours[Number(el.dataset.saHour)] = el.value;
      };
    });
    container.querySelectorAll('[data-sa-social]').forEach(el => {
      el.oninput = () => {
        draft.social_links[el.dataset.saSocial] = el.value;
      };
    });
    container.querySelectorAll('[data-select-tpl]').forEach(btn => {
      btn.onclick = () => {
        draft.website_template_id = Number(btn.dataset.selectTpl);
        statusMsg = null;
        rerender();
      };
    });
    const picker = container.querySelector('#sa-accent-picker');
    const hexInput = container.querySelector('#sa-accent-hex');
    if (picker && hexInput) {
      picker.oninput = () => {
        draft.accent_color = picker.value;
        hexInput.value = picker.value;
      };
      hexInput.oninput = () => {
        draft.accent_color = hexInput.value.trim();
        if (/^#[0-9a-fA-F]{6}$/.test(draft.accent_color)) {
          picker.value = draft.accent_color;
        }
      };
    }
    container.querySelector('#sa-accent-reset')?.addEventListener('click', () => {
      draft.accent_color = '';
      rerender();
    });
    container.querySelectorAll('[data-sa-swatch]').forEach(btn => {
      btn.onclick = () => {
        draft.accent_color = btn.dataset.saSwatch;
        rerender();
      };
    });
    container.querySelectorAll('[data-sa-clear]').forEach(btn => {
      btn.onclick = () => {
        draft[btn.dataset.saClear] = '';
        rerender();
      };
    });
    container.querySelectorAll('[data-sa-upload]').forEach(input => {
      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) return;
        const field = input.dataset.saUpload;
        if (demo) {
          draft[field] = URL.createObjectURL(file);
          rerender();
          return;
        }
        try {
          saving = true;
          rerender();
          const url = await uploadImageFile(file, 'branding');
          draft[field] = url;
          statusMsg = { type: 'ok', text: say('Image importée — cliquez sur Enregistrer.', 'Image uploaded — click Save to publish.') };
        } catch (e) {
          statusMsg = { type: 'err', text: e?.message || say('Échec de l’import.', 'Upload failed.') };
        } finally {
          saving = false;
          rerender();
        }
      };
    });
  }

  return {
    renderHtml,
    bind,
    setSection(next) {
      if (['basics', 'design', 'hours'].includes(next)) section = next;
    },
    syncFromStore() {
      draft = makeDraft(store);
    },
  };
}
