import { createGrowthPanels } from './growth_tools.js?v=market1';
// Shopify-style Advanced Website Design Builder & Theme Customizer.
// Supports split-screen live preview (Desktop/Tablet/Mobile), reorderable homepage sections,
// global design tokens (colors, fonts, radii, hero/header/button styles), draft/publish/revert,
// and basic storefront info (logo, banner, hours, social links, SEO).

import {
  THEME_PRESETS,
  FONT_PAIRS,
  RADIUS_MAP,
  resolveThemeSettings,
  resolveSections,
} from './theme_defaults.js?v=shopify1';

const DAYS_FR = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
const DAYS_EN = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

const SECTION_LABELS = {
  hero: ['Hero Banner', 'Bannière Hero', '🖼️'],
  trust_bar: ['Trust Badges', 'Points forts', '✨'],
  featured: ['Featured Items', 'Best-sellers', '🔥'],
  menu: ['Menu Catalog', 'La carte', '🍽️'],
  promo_banner: ['Promo Callout', 'Bloc Promo', '🎁'],
  about: ['Our Story', 'Notre histoire', '📖'],
  testimonials: ['Reviews', 'Avis clients', '⭐'],
  faq: ['FAQ', 'Questions fréquentes', '❓'],
  newsletter: ['VIP Newsletter', 'Club VIP', '📬'],
  contact: ['Location & Hours', 'Contact & Horaires', '📍'],
};

export function createSiteAdmin({
  store,
  items = [],
  supabase,
  getLang,
  escapeHtml,
  uploadImageFile,
  demo = false,
  initialSection = 'customizer',
  onStoreUpdated,
  onOpenMarketing,
  onOpenPos,
}) {
  let mode = ['customizer', 'merch', 'ops', 'pages', 'domains', 'basics', 'hours', 'history'].includes(initialSection)
    ? initialSection
    : initialSection === 'design' ? 'customizer' : 'customizer';
  let inspectorTab = 'sections'; // sections | style | presets
  let expandedSectionId = 'hero';
  let viewport = 'desktop'; // desktop | tablet | mobile
  let saving = false;
  let statusMsg = null;
  let draft = makeDraft(store);
  const growth = createGrowthPanels({ store, items, supabase, getLang, escapeHtml, demo, onStoreUpdated });

  function renderLaunchChecklist() {
    const hasLogoOrInfo = Boolean((store.logo_url || store.banner_url) && (store.phone || store.address));
    const hasHours = Array.isArray(store.opening_hours) && store.opening_hours.some(h => String(h || '').trim().length > 2);
    const hasMenu = Array.isArray(items) && items.length >= 5;
    const hasDesign = Boolean(store.website_template_id);
    const isLive = !store.is_test_mode;
    const steps = [
      [hasLogoOrInfo, say('Logo & coordonnées', 'Logo & contact'), 'basics'],
      [hasHours, say('Horaires d’ouverture', 'Opening hours'), 'hours'],
      [hasMenu, say(`Carte (${items.length}/5+ plats)`, `Menu (${items.length}/5+ items)`), 'ops'],
      [hasDesign, say('Design & QR Flyer', 'Design & QR Flyer'), 'customizer'],
      [isLive, say('Mode réel activé', 'Live mode active'), 'ops'],
    ];
    const done = steps.filter(s => s[0]).length;
    if (done === steps.length) return '';
    return `<div id="sa-launch-checklist" class="bg-white border border-teal-200 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 mb-3">
      <div class="min-w-0">
        <div class="text-xs font-black text-teal-900">🚀 ${say('Checklist de lancement', 'Launch checklist')} · ${done}/${steps.length}</div>
        <div class="flex flex-wrap gap-1.5 mt-1.5">
          ${steps.map(([ok, label, target]) => `<button type="button" data-sa-mode="${target}" class="text-[11px] font-bold px-2 py-0.5 rounded-full border ${ok ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-slate-50 border-slate-200 text-slate-600 hover:border-teal-400'}">${ok ? '✓' : '○'} ${label}</button>`).join('')}
        </div>
      </div>
      <div class="w-24 h-2 bg-slate-100 rounded-full overflow-hidden shrink-0"><div class="h-full bg-teal-600" style="width:${Math.round((done / steps.length) * 100)}%"></div></div>
    </div>`;
  }

  function makeDraft(s) {
    const resolved = resolveThemeSettings(s);
    const rawHours = Array.isArray(s.opening_hours) ? s.opening_hours : [];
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
      announcement_bar: s.announcement_bar || '',
      announcement_active: Boolean(s.announcement_active),
      opening_hours: Array.from({ length: 7 }, (_, i) => String(rawHours[i] || '')),
      social_links: {
        instagram: rawSocial.instagram || '',
        facebook: rawSocial.facebook || '',
        tiktok: rawSocial.tiktok || '',
        whatsapp: rawSocial.whatsapp || '',
        website: rawSocial.website || '',
        google_maps: rawSocial.google_maps || '',
      },
      website_template_id: Number(s.website_template_id) || 1,
      accent_color: resolved.customAccent || '',
      theme_settings: {
        accent: resolved.accent,
        paper: resolved.paper,
        surface: resolved.surface,
        ink: resolved.ink,
        font_pair: resolved.fontPair,
        radius: resolved.radius,
        button_style: resolved.buttonStyle,
        header_style: resolved.headerStyle,
        hero_layout: resolved.heroLayout,
        hero_overlay: resolved.heroOverlay,
        announcement_ticker: resolved.announcementTicker,
      },
      sections_config: JSON.parse(JSON.stringify(resolveSections(s))),
    };
  }

  function say(fr, en) {
    return getLang() === 'en' ? en : fr;
  }

  function liveSiteUrl() {
    if (store.slug) return `https://${store.slug}.allonssy.com/`;
    return new URL('./', window.location.href).href;
  }

  function buildPreviewHtml() {
    const ts = draft.theme_settings;
    const fp = FONT_PAIRS.find(f => f.id === ts.font_pair) || FONT_PAIRS[0];
    const rad = RADIUS_MAP[ts.radius] || '10px';
    const accent = draft.accent_color || ts.accent || '#993721';
    const btnRad = ts.button_style === 'pill' ? '999px' : rad;
    const btnStyle = ts.button_style === 'outline'
      ? `background:transparent;color:${accent};border:2px solid ${accent}`
      : `background:${accent};color:#ffffff;border:2px solid ${accent}`;
    const enabledSections = draft.sections_config.filter(s => s.enabled !== false);
    const annHtml = draft.announcement_active && draft.announcement_bar.trim()
      ? `<div style="background:${escapeHtml(accent)};color:#fff;text-align:center;font-size:11px;font-weight:700;padding:7px 12px;letter-spacing:.02em">${escapeHtml(draft.announcement_bar)}</div>`
      : '';
    const headerAlign = ts.header_style === 'centered' ? 'justify-content:center;flex-direction:column;gap:6px' : 'justify-content:space-between';
    const heroImg = draft.banner_url
      ? `<img src="${escapeHtml(draft.banner_url)}" alt="" style="width:100%;height:100%;object-fit:cover;display:block">`
      : `<div style="width:100%;height:100%;background:linear-gradient(135deg,${escapeHtml(accent)},#1e1b18);display:flex;align-items:center;justify-content:center;font-size:38px">🍽️</div>`;

    const blocks = enabledSections.map(sec => {
      if (sec.type === 'hero') {
        const title = sec.title || draft.name || 'Restaurant';
        const sub = sec.subtitle || draft.tagline || draft.description || say('Commandez en ligne rapidement.', 'Order fresh online for quick pickup.');
        const cta = sec.cta_label || say('Voir la carte', 'Browse menu');
        const badge = sec.badge ? `<div style="font-size:10px;text-transform:uppercase;letter-spacing:.12em;font-weight:800;opacity:.9;margin-bottom:6px">${escapeHtml(sec.badge)}</div>` : '';
        if (ts.hero_layout === 'full') {
          return `<div style="position:relative;margin:14px;border-radius:${rad};overflow:hidden;min-height:190px;display:flex;align-items:center;justify-content:center;text-align:center;color:#fff">
            <div style="position:absolute;inset:0">${heroImg}</div>
            <div style="position:absolute;inset:0;background:rgba(0,0,0,${(Number(ts.hero_overlay) || 55) / 100})"></div>
            <div style="position:relative;padding:28px 20px;max-width:440px">
              ${badge}
              <h1 style="font-family:${fp.display};font-size:28px;line-height:1.05;margin:0 0 8px">${escapeHtml(title)}</h1>
              <p style="font-size:12px;opacity:.92;margin:0 0 14px">${escapeHtml(sub)}</p>
              <span style="display:inline-block;padding:9px 18px;font-size:11px;font-weight:800;border-radius:${btnRad};${btnStyle}">${escapeHtml(cta)}</span>
            </div>
          </div>`;
        }
        if (ts.hero_layout === 'centered') {
          return `<div style="padding:28px 20px;text-align:center;max-width:520px;margin:0 auto">
            ${badge}
            <h1 style="font-family:${fp.display};font-size:30px;line-height:1.05;margin:0 0 10px">${escapeHtml(title)}</h1>
            <p style="font-size:12px;opacity:.8;margin:0 0 16px">${escapeHtml(sub)}</p>
            <span style="display:inline-block;padding:9px 18px;font-size:11px;font-weight:800;border-radius:${btnRad};${btnStyle}">${escapeHtml(cta)}</span>
          </div>`;
        }
        return `<div style="margin:14px;border-radius:${rad};overflow:hidden;display:grid;grid-template-columns:1.1fr 1fr;background:${escapeHtml(accent)};color:#fff">
          <div style="padding:24px 18px;display:flex;flex-direction:column;justify-content:center">
            ${badge}
            <h1 style="font-family:${fp.display};font-size:24px;line-height:1.05;margin:0 0 8px">${escapeHtml(title)}</h1>
            <p style="font-size:11px;opacity:.92;margin:0 0 12px">${escapeHtml(sub)}</p>
            <span style="align-self:flex-start;display:inline-block;padding:8px 14px;font-size:10px;font-weight:800;border-radius:${btnRad};background:#fff;color:#111">${escapeHtml(cta)}</span>
          </div>
          <div style="min-height:165px">${heroImg}</div>
        </div>`;
      }
      if (sec.type === 'trust_bar') {
        const items = Array.isArray(sec.items) ? sec.items : [];
        return `<div style="margin:12px 14px;display:grid;grid-template-columns:repeat(${Math.max(1, Math.min(4, items.length))},1fr);gap:8px">
          ${items.map(it => `<div style="background:${escapeHtml(ts.surface)};border:1px solid ${escapeHtml(ts.ink)}18;border-radius:${rad};padding:10px;text-align:center">
            <div style="font-size:16px">${escapeHtml(it.icon || '✨')}</div>
            <div style="font-size:10px;font-weight:800;margin-top:3px">${escapeHtml(it.title || '')}</div>
            <div style="font-size:9px;opacity:.7">${escapeHtml(it.text || '')}</div>
          </div>`).join('')}
        </div>`;
      }
      if (sec.type === 'featured') {
        return `<div style="padding:14px">
          <div style="margin-bottom:8px"><strong style="font-family:${fp.display};font-size:16px">${escapeHtml(sec.title || 'Best-sellers')}</strong><div style="font-size:10px;opacity:.7">${escapeHtml(sec.subtitle || '')}</div></div>
          <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:8px">
            ${((items||[]).filter(i=>i.is_featured).length ? (items||[]).filter(i=>i.is_featured) : (items||[]).slice(0,2)).slice(0,4).map(it => `<div style="background:${escapeHtml(ts.surface)};border:1px solid ${escapeHtml(ts.ink)}18;border-radius:${rad};padding:10px">${it.image_url ? `<img src="${escapeHtml(it.image_url)}" style="width:100%;height:56px;object-fit:cover;border-radius:calc(${rad}*.6);margin-bottom:6px">` : `<div style="height:48px;border-radius:calc(${rad}*.6);background:${escapeHtml(accent)}22;margin-bottom:6px"></div>`}<div style="font-size:11px;font-weight:800">${escapeHtml(it.name)}</div><div style="font-size:10px;color:${escapeHtml(accent)};font-weight:700">${Number(it.price||0).toFixed(2)} €</div></div>`).join('')}
          </div>
        </div>`;
      }
      if (sec.type === 'menu') {
        const listMode = sec.layout === 'list';
        return `<div style="padding:14px">
          <h2 style="font-family:${fp.display};font-size:18px;margin:0 0 8px">${say('La carte', 'The Menu')}</h2>
          <div style="display:grid;grid-template-columns:${listMode ? '1fr' : '1fr 1fr'};gap:8px">
            ${[1, 2, 3, 4].map(n => `<div style="background:${escapeHtml(ts.surface)};border:1px solid ${escapeHtml(ts.ink)}18;border-radius:${rad};padding:9px;display:flex;justify-content:space-between;align-items:center;gap:8px">
              <div><div style="font-size:11px;font-weight:700">${say('Article', 'Item')} ${n}</div>${sec.show_descriptions !== false ? `<div style="font-size:9px;opacity:.65">${say('Recette maison fraîche', 'Fresh house recipe')}</div>` : ''}</div>
              <span style="font-size:10px;font-weight:800;padding:4px 8px;border-radius:${btnRad};${btnStyle}">+</span>
            </div>`).join('')}
          </div>
        </div>`;
      }
      if (sec.type === 'promo_banner') {
        return `<div style="margin:12px 14px;padding:18px;border-radius:${rad};background:${escapeHtml(accent)};color:#fff;text-align:center">
          ${sec.badge ? `<div style="font-size:9px;font-weight:800;text-transform:uppercase;letter-spacing:.1em;opacity:.88">${escapeHtml(sec.badge)}</div>` : ''}
          <div style="font-family:${fp.display};font-size:18px;margin:4px 0">${escapeHtml(sec.title || '')}</div>
          <div style="font-size:10px;opacity:.9;margin-bottom:10px">${escapeHtml(sec.subtitle || '')}</div>
          <span style="display:inline-block;padding:7px 14px;border-radius:${btnRad};background:#fff;color:#111;font-size:10px;font-weight:800">${escapeHtml(sec.cta_label || 'OK')}</span>
        </div>`;
      }
      if (sec.type === 'about') {
        return `<div style="margin:12px 14px;padding:16px;border-radius:${rad};background:${escapeHtml(ts.surface)};border:1px solid ${escapeHtml(ts.ink)}18">
          <h2 style="font-family:${fp.display};font-size:16px;margin:0 0 6px">${escapeHtml(sec.title || '')}</h2>
          <p style="font-size:11px;opacity:.8;margin:0;line-height:1.45">${escapeHtml(sec.text || '')}</p>
        </div>`;
      }
      if (sec.type === 'testimonials') {
        const items = Array.isArray(sec.items) ? sec.items : [];
        return `<div style="padding:14px">
          <h2 style="font-family:${fp.display};font-size:16px;margin:0 0 8px">${escapeHtml(sec.title || '')}</h2>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px">
            ${items.map(r => `<div style="background:${escapeHtml(ts.surface)};border:1px solid ${escapeHtml(ts.ink)}18;border-radius:${rad};padding:10px">
              <div style="font-size:10px;color:#f59e0b">${'★'.repeat(Math.max(1, Math.min(5, Number(r.rating) || 5)))}</div>
              <p style="font-size:10px;margin:4px 0;opacity:.85">“${escapeHtml(r.text || '')}”</p>
              <strong style="font-size:9px">${escapeHtml(r.name || '')}</strong>
            </div>`).join('')}
          </div>
        </div>`;
      }
      if (sec.type === 'faq') {
        const items = Array.isArray(sec.items) ? sec.items : [];
        return `<div style="padding:14px">
          <h2 style="font-family:${fp.display};font-size:16px;margin:0 0 8px">${escapeHtml(sec.title || '')}</h2>
          ${items.map(f => `<div style="background:${escapeHtml(ts.surface)};border:1px solid ${escapeHtml(ts.ink)}18;border-radius:${rad};padding:9px 11px;margin-bottom:6px">
            <div style="font-size:11px;font-weight:800">${escapeHtml(f.q || '')}</div>
            <div style="font-size:10px;opacity:.75;margin-top:2px">${escapeHtml(f.a || '')}</div>
          </div>`).join('')}
        </div>`;
      }
      if (sec.type === 'newsletter') {
        return `<div style="margin:12px 14px;padding:18px;border-radius:${rad};background:${escapeHtml(ts.surface)};border:1px solid ${escapeHtml(ts.ink)}22;text-align:center">
          <h2 style="font-family:${fp.display};font-size:16px;margin:0 0 4px">${escapeHtml(sec.title || '')}</h2>
          <p style="font-size:10px;opacity:.75;margin:0 0 10px">${escapeHtml(sec.subtitle || '')}</p>
          <div style="display:flex;gap:6px;max-width:290px;margin:0 auto">
            <div style="flex:1;border:1px solid ${escapeHtml(ts.ink)}28;border-radius:${btnRad};padding:7px 10px;font-size:10px;opacity:.6;text-align:left">${escapeHtml(sec.placeholder || 'email@example.com')}</div>
            <span style="padding:7px 12px;border-radius:${btnRad};font-size:10px;font-weight:800;${btnStyle}">${escapeHtml(sec.cta_label || 'OK')}</span>
          </div>
        </div>`;
      }
      if (sec.type === 'contact') {
        return `<div style="padding:14px;border-top:1px solid ${escapeHtml(ts.ink)}18;font-size:10px;opacity:.8">
          <strong style="font-family:${fp.display};font-size:14px;display:block;margin-bottom:4px">${say('Nous trouver', 'Find us')}</strong>
          ${escapeHtml([draft.address, draft.postal_code, draft.city].filter(Boolean).join(', ') || 'Adresse du commerce')}
          ${draft.phone ? ` · ${escapeHtml(draft.phone)}` : ''}
        </div>`;
      }
      return '';
    }).join('');

    return `<!doctype html><html><head><meta charset="utf-8">
      <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;700&family=DM+Serif+Display&family=Fraunces:wght@600;800&family=Inter:wght@400;700&family=Lato:wght@400;700&family=Playfair+Display:wght@600;800&family=Plus+Jakarta+Sans:wght@500;700;800&display=swap" rel="stylesheet">
      <style>*{box-sizing:border-box}body{margin:0;background:${escapeHtml(ts.paper)};color:${escapeHtml(ts.ink)};font-family:${fp.body}}</style>
    </head><body>
      ${annHtml}
      <header style="display:flex;align-items:center;${headerAlign};padding:11px 14px;border-bottom:1px solid ${escapeHtml(ts.ink)}18;background:${ts.header_style === 'glass' ? escapeHtml(ts.surface) + 'cc' : escapeHtml(ts.surface)}">
        <strong style="font-family:${fp.display};font-size:15px">${escapeHtml(draft.name || 'Restaurant')}</strong>
        <span style="padding:5px 10px;font-size:10px;font-weight:800;border-radius:${btnRad};${btnStyle}">${say('Panier', 'Cart')} 0</span>
      </header>
      ${blocks}
    </body></html>`;
  }

  function renderSectionEditor(sec) {
    const labelMeta = SECTION_LABELS[sec.type] || [sec.id, sec.id, '🧩'];
    const name = say(labelMeta[1], labelMeta[0]);
    const isOpen = expandedSectionId === sec.id;
    const idx = draft.sections_config.findIndex(s => s.id === sec.id);

    let fieldsHtml = '';
    if (isOpen) {
      if (sec.type === 'hero') {
        fieldsHtml = `
          <input data-sec-field="badge" placeholder="${say('Badge (ex: Nouveau)', 'Badge (e.g. Open Now)')}" value="${escapeHtml(sec.badge || '')}" class="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs">
          <input data-sec-field="title" placeholder="${say('Titre Hero (défaut: nom)', 'Hero title (default: name)')}" value="${escapeHtml(sec.title || '')}" class="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs">
          <textarea data-sec-field="subtitle" rows="2" placeholder="${say('Sous-titre', 'Subtitle')}" class="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs">${escapeHtml(sec.subtitle || '')}</textarea>
          <input data-sec-field="cta_label" placeholder="${say('Texte du bouton CTA', 'CTA button text')}" value="${escapeHtml(sec.cta_label || '')}" class="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs">
        `;
      } else if (sec.type === 'menu') {
        fieldsHtml = `
          <label class="block text-[11px] font-bold text-slate-600">${say('Disposition de la carte', 'Menu layout')}
            <select data-sec-field="layout" class="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white">
              <option value="grid" ${(sec.layout || 'grid') === 'grid' ? 'selected' : ''}>${say('Grille (Cartes)', 'Grid (Cards)')}</option>
              <option value="list" ${sec.layout === 'list' ? 'selected' : ''}>${say('Liste compacte', 'Compact List')}</option>
            </select>
          </label>
          <label class="flex items-center gap-2 text-xs font-semibold"><input type="checkbox" data-sec-bool="show_descriptions" ${sec.show_descriptions !== false ? 'checked' : ''}> ${say('Afficher les descriptions', 'Show descriptions')}</label>
        `;
      } else if (sec.type === 'featured') {
        fieldsHtml = `
          <input data-sec-field="title" placeholder="${say('Titre', 'Heading')}" value="${escapeHtml(sec.title || '')}" class="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs">
          <input data-sec-field="subtitle" placeholder="${say('Sous-titre', 'Subtitle')}" value="${escapeHtml(sec.subtitle || '')}" class="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs">
          <input type="number" min="2" max="8" data-sec-field="limit" value="${escapeHtml(sec.limit || 4)}" class="w-24 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs">
        `;
      } else if (sec.type === 'promo_banner') {
        fieldsHtml = `
          <input data-sec-field="badge" placeholder="${say('Badge', 'Badge')}" value="${escapeHtml(sec.badge || '')}" class="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs">
          <input data-sec-field="title" placeholder="${say('Titre promo', 'Promo headline')}" value="${escapeHtml(sec.title || '')}" class="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs">
          <textarea data-sec-field="subtitle" rows="2" placeholder="${say('Sous-titre', 'Subtitle')}" class="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs">${escapeHtml(sec.subtitle || '')}</textarea>
          <div class="grid grid-cols-2 gap-1.5">
            <input data-sec-field="cta_label" placeholder="${say('Bouton', 'Button')}" value="${escapeHtml(sec.cta_label || '')}" class="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs">
            <input data-sec-field="promo_code" placeholder="PROMO10" value="${escapeHtml(sec.promo_code || '')}" class="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs uppercase">
          </div>
        `;
      } else if (sec.type === 'about') {
        fieldsHtml = `
          <input data-sec-field="title" placeholder="${say('Titre', 'Heading')}" value="${escapeHtml(sec.title || '')}" class="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs">
          <textarea data-sec-field="text" rows="3" class="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs">${escapeHtml(sec.text || '')}</textarea>
        `;
      } else if (sec.type === 'newsletter') {
        fieldsHtml = `
          <input data-sec-field="title" placeholder="${say('Titre', 'Heading')}" value="${escapeHtml(sec.title || '')}" class="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs">
          <textarea data-sec-field="subtitle" rows="2" class="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs">${escapeHtml(sec.subtitle || '')}</textarea>
          <input data-sec-field="cta_label" placeholder="${say('Bouton', 'Button')}" value="${escapeHtml(sec.cta_label || '')}" class="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs">
        `;
      } else if (sec.type === 'trust_bar' || sec.type === 'testimonials' || sec.type === 'faq') {
        const list = Array.isArray(sec.items) ? sec.items : [];
        fieldsHtml = `
          ${sec.type !== 'trust_bar' ? `<input data-sec-field="title" value="${escapeHtml(sec.title || '')}" placeholder="${say('Titre de section', 'Section title')}" class="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs">` : ''}
          <div class="space-y-2">
            ${list.map((it, i) => `
              <div class="p-2 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                ${sec.type === 'faq' ? `
                  <input data-sec-item="${i}" data-key="q" value="${escapeHtml(it.q || '')}" placeholder="Question" class="w-full rounded border border-slate-300 px-2 py-1 text-[11px] bg-white">
                  <textarea data-sec-item="${i}" data-key="a" rows="2" placeholder="Answer" class="w-full rounded border border-slate-300 px-2 py-1 text-[11px] bg-white">${escapeHtml(it.a || '')}</textarea>
                ` : sec.type === 'testimonials' ? `
                  <div class="flex gap-1"><input data-sec-item="${i}" data-key="name" value="${escapeHtml(it.name || '')}" placeholder="Client" class="flex-1 rounded border border-slate-300 px-2 py-1 text-[11px] bg-white"><input type="number" min="1" max="5" data-sec-item="${i}" data-key="rating" value="${escapeHtml(it.rating || 5)}" class="w-12 rounded border border-slate-300 px-1 py-1 text-[11px] bg-white"></div>
                  <textarea data-sec-item="${i}" data-key="text" rows="2" placeholder="Avis" class="w-full rounded border border-slate-300 px-2 py-1 text-[11px] bg-white">${escapeHtml(it.text || '')}</textarea>
                ` : `
                  <div class="flex gap-1"><input data-sec-item="${i}" data-key="icon" value="${escapeHtml(it.icon || '✨')}" class="w-10 rounded border border-slate-300 px-1 py-1 text-[11px] text-center bg-white"><input data-sec-item="${i}" data-key="title" value="${escapeHtml(it.title || '')}" placeholder="Title" class="flex-1 rounded border border-slate-300 px-2 py-1 text-[11px] bg-white"></div>
                  <input data-sec-item="${i}" data-key="text" value="${escapeHtml(it.text || '')}" placeholder="Subtitle" class="w-full rounded border border-slate-300 px-2 py-1 text-[11px] bg-white">
                `}
                <button type="button" data-sec-del-item="${i}" class="text-[10px] font-bold text-red-600 hover:underline">${say('Retirer', 'Remove')}</button>
              </div>
            `).join('')}
            ${list.length < 6 ? `<button type="button" data-sec-add-item="${sec.id}" class="text-[11px] font-bold text-teal-700 hover:underline">+ ${say('Ajouter un élément', 'Add item')}</button>` : ''}
          </div>
        `;
      } else {
        fieldsHtml = `<p class="text-[11px] text-slate-500">${say('Modifiable dans l’onglet Infos & Horaires.', 'Configure details in Basics & Hours.')}</p>`;
      }
    }

    return `
      <div draggable="true" data-sec-drag="${sec.id}" class="rounded-xl border ${isOpen ? 'border-teal-500 ring-1 ring-teal-500/20 bg-white' : 'border-slate-200 bg-white'} overflow-hidden cursor-grab">
        <div class="flex items-center gap-1.5 px-2.5 py-2">
          <button type="button" data-sec-expand="${sec.id}" class="flex-1 flex items-center gap-2 text-left min-w-0">
            <span class="text-sm shrink-0">${labelMeta[2]}</span>
            <span class="text-xs font-extrabold text-slate-800 truncate ${sec.enabled === false ? 'opacity-45 line-through' : ''}">${name}</span>
          </button>
          <button type="button" data-sec-move="${sec.id}" data-dir="-1" ${idx === 0 ? 'disabled' : ''} class="p-1 text-[11px] text-slate-400 hover:text-slate-900 disabled:opacity-25">↑</button>
          <button type="button" data-sec-move="${sec.id}" data-dir="1" ${idx === draft.sections_config.length - 1 ? 'disabled' : ''} class="p-1 text-[11px] text-slate-400 hover:text-slate-900 disabled:opacity-25">↓</button>
          <button type="button" data-sec-toggle="${sec.id}" title="${sec.enabled === false ? say('Afficher', 'Show') : say('Masquer', 'Hide')}" class="px-1.5 py-0.5 rounded text-[11px] font-bold ${sec.enabled === false ? 'bg-slate-100 text-slate-400' : 'bg-emerald-50 text-emerald-700'}">${sec.enabled === false ? 'OFF' : 'ON'}</button>
        </div>
        ${isOpen ? `<div data-sec-box="${sec.id}" class="px-2.5 pb-3 pt-1 border-t border-slate-100 space-y-2">${fieldsHtml}</div>` : ''}
      </div>
    `;
  }

  function renderHtml() {
    const en = getLang() === 'en';
    const days = en ? DAYS_EN : DAYS_FR;
    const siteUrl = liveSiteUrl();
    const ts = draft.theme_settings;
    const history = Array.isArray(store.published_history) ? store.published_history : [];
    const hasDraft = Boolean(store.draft_design);
    const frameW = viewport === 'mobile' ? '375px' : viewport === 'tablet' ? '768px' : '100%';

    return `
      <div class="flex-1 overflow-y-auto">
        <div class="max-w-[1440px] mx-auto space-y-3 pb-8">
          <!-- Top Shopify-style Studio Toolbar -->
          <div class="bg-white rounded-2xl border border-slate-200 shadow-sm px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
            <div class="flex items-center flex-wrap gap-2 min-w-0">
              <span class="text-base font-black text-slate-900">🎨 ${say('Theme Studio', 'Theme Studio')}</span>
              <span class="text-[11px] font-bold px-2 py-0.5 rounded-full ${hasDraft ? 'bg-amber-100 text-amber-800 border border-amber-300' : 'bg-emerald-100 text-emerald-800'}">
                ${hasDraft ? say('Brouillon non publié', 'Unpublished draft') : say('Publié', 'Published')}
              </span>
              <div class="inline-flex bg-slate-100 p-0.5 rounded-lg gap-0.5 ml-1">
                ${[
                  ['customizer', say('Éditeur visuel', 'Theme Builder')],
                  ['basics', say('Infos & Médias', 'Basics & Media')],
                  ['hours', say('Horaires & Réseaux', 'Hours & Social')],
                  ['merch', say('Badges & Upsells', 'Badges & Upsells')],
                  ['ops', say('Créneaux & Import', 'Slots & Import')],
                  ['pages', say('Pages', 'Pages')],
                  ['domains', say('Domaine', 'Domain')],
                  ['history', `${say('Historique', 'History')} (${history.length})`],
                ].map(([id, label]) => `
                  <button type="button" data-sa-mode="${id}" class="px-2.5 py-1.5 rounded-md text-xs font-bold transition ${mode === id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}">${label}</button>
                `).join('')}
              </div>
            </div>

            <div class="flex items-center flex-wrap gap-1.5">
              <button type="button" id="sa-open-marketing" class="px-2.5 py-2 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 text-xs font-bold">📣 ${say('Marketing', 'Marketing')}</button>
              <button type="button" id="sa-open-pos" class="px-2.5 py-2 rounded-xl bg-orange-50 hover:bg-orange-100 text-orange-800 border border-orange-200 text-xs font-bold">🧾 POS</button>
              <a href="${escapeHtml(siteUrl)}" target="_blank" rel="noopener noreferrer" class="px-2.5 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700">${say('Voir le site ↗', 'Live ↗')}</a>
              <button type="button" id="sa-draft-btn" ${saving ? 'disabled' : ''} class="px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-800">${say('Brouillon', 'Save draft')}</button>
              <button type="button" id="sa-publish-btn" ${saving ? 'disabled' : ''} class="px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs font-extrabold shadow-sm">
                ${saving ? say('Publication…', 'Publishing…') : say('🚀 Publier', '🚀 Publish')}
              </button>
            </div>
          </div>

          ${statusMsg ? `
            <div role="status" class="rounded-xl px-4 py-2 text-xs sm:text-sm font-semibold border ${statusMsg.type === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-800'}">${escapeHtml(statusMsg.text)}</div>
          ` : ''}

          ${mode === 'customizer' ? `${renderLaunchChecklist()}` + `
            <div class="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
              <!-- Left Inspector Sidebar -->
              <aside class="lg:col-span-4 bg-slate-50 rounded-2xl border border-slate-200 p-3 space-y-3 lg:max-h-[calc(100vh-205px)] lg:overflow-y-auto">
                <div class="grid grid-cols-3 bg-white border border-slate-200 p-1 rounded-xl gap-1">
                  ${[
                    ['sections', say('Sections', 'Sections')],
                    ['style', say('Style', 'Style')],
                    ['presets', say('Thèmes', 'Themes')],
                  ].map(([id, label]) => `
                    <button type="button" data-sa-itab="${id}" class="py-1.5 rounded-lg text-xs font-extrabold ${inspectorTab === id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}">${label}</button>
                  `).join('')}
                </div>

                ${inspectorTab === 'sections' ? `
                  <p class="text-[11px] text-slate-500 px-1">${say('Cliquez pour modifier, ↑↓ pour réorganiser, ON/OFF pour masquer.', 'Click to edit, ↑↓ to reorder, ON/OFF to toggle visibility.')}</p>
                  <div class="space-y-1.5">${draft.sections_config.map(renderSectionEditor).join('')}</div>
                ` : inspectorTab === 'style' ? `
                  <div class="bg-white rounded-xl border border-slate-200 p-3 space-y-3">
                    <h4 class="text-[11px] font-black uppercase text-slate-500">${say('Couleurs du thème', 'Theme Colors')}</h4>
                    <div class="grid grid-cols-2 gap-2.5">
                      ${[
                        ['accent', say('Accent / CTA', 'Accent / CTA'), draft.accent_color || ts.accent],
                        ['paper', say('Fond page', 'Page BG'), ts.paper],
                        ['surface', say('Cartes', 'Surface'), ts.surface],
                        ['ink', say('Texte', 'Text Ink'), ts.ink],
                      ].map(([k, label, val]) => `
                        <label class="text-[11px] font-bold text-slate-700">${label}
                          <div class="flex items-center gap-1.5 mt-1">
                            <input type="color" data-ts-color="${k}" value="${escapeHtml(val)}" class="w-8 h-8 rounded border border-slate-300 cursor-pointer p-0.5 bg-white">
                            <span class="text-[10px] font-mono text-slate-500">${escapeHtml(val)}</span>
                          </div>
                        </label>
                      `).join('')}
                    </div>
                  </div>

                  <div class="bg-white rounded-xl border border-slate-200 p-3 space-y-2.5">
                    <h4 class="text-[11px] font-black uppercase text-slate-500">${say('Typographie & Formes', 'Typography & Geometry')}</h4>
                    <label class="block text-[11px] font-bold text-slate-700">${say('Police', 'Font pairing')}
                      <select data-ts-sel="font_pair" class="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white">
                        ${FONT_PAIRS.map(f => `<option value="${f.id}" ${ts.font_pair === f.id ? 'selected' : ''}>${f.label}</option>`).join('')}
                      </select>
                    </label>
                    <label class="block text-[11px] font-bold text-slate-700">${say('Arrondis des cartes', 'Corner radius')}
                      <select data-ts-sel="radius" class="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white">
                        <option value="sharp" ${ts.radius === 'sharp' ? 'selected' : ''}>Sharp (6px)</option>
                        <option value="rounded" ${ts.radius === 'rounded' ? 'selected' : ''}>Rounded (14px)</option>
                        <option value="soft" ${ts.radius === 'soft' ? 'selected' : ''}>Soft (24px)</option>
                      </select>
                    </label>
                    <label class="block text-[11px] font-bold text-slate-700">${say('Style des boutons', 'Button style')}
                      <select data-ts-sel="button_style" class="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white">
                        <option value="solid" ${ts.button_style === 'solid' ? 'selected' : ''}>Solid</option>
                        <option value="pill" ${ts.button_style === 'pill' ? 'selected' : ''}>Pill</option>
                        <option value="outline" ${ts.button_style === 'outline' ? 'selected' : ''}>Outline</option>
                      </select>
                    </label>
                    <label class="block text-[11px] font-bold text-slate-700">${say('En-tête', 'Header style')}
                      <select data-ts-sel="header_style" class="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white">
                        <option value="sticky" ${ts.header_style === 'sticky' ? 'selected' : ''}>Sticky Clean</option>
                        <option value="glass" ${ts.header_style === 'glass' ? 'selected' : ''}>Glass Surface</option>
                        <option value="centered" ${ts.header_style === 'centered' ? 'selected' : ''}>Centered Brand</option>
                      </select>
                    </label>
                    <label class="block text-[11px] font-bold text-slate-700">${say('Disposition Hero', 'Hero layout')}
                      <select data-ts-sel="hero_layout" class="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white">
                        <option value="split" ${ts.hero_layout === 'split' ? 'selected' : ''}>Split Photo</option>
                        <option value="full" ${ts.hero_layout === 'full' ? 'selected' : ''}>Full-Bleed Overlay</option>
                        <option value="centered" ${ts.hero_layout === 'centered' ? 'selected' : ''}>Centered Minimal</option>
                      </select>
                    </label>
                    ${ts.hero_layout === 'full' ? `
                      <label class="block text-[11px] font-bold text-slate-700">${say('Opacité du voile', 'Overlay opacity')} (${ts.hero_overlay}%)
                        <input type="range" min="15" max="85" data-ts-range="hero_overlay" value="${ts.hero_overlay}" class="w-full">
                      </label>
                    ` : ''}
                    <label class="flex items-center gap-2 text-xs font-bold pt-1">
                      <input type="checkbox" data-ts-bool="announcement_ticker" ${ts.announcement_ticker ? 'checked' : ''}>
                      ${say('Effet bandeau défilant', 'Scrolling announcement ticker')}
                    </label>
                  </div>
                ` : `
                  <div class="grid grid-cols-1 gap-2">
                    ${THEME_PRESETS.map(p => {
                      const sel = Number(draft.website_template_id) === p.id;
                      return `<button type="button" data-sa-preset="${p.id}" class="text-left rounded-xl border-2 p-2.5 bg-white transition ${sel ? 'border-teal-600 ring-2 ring-teal-500/20' : 'border-slate-200 hover:border-slate-300'}">
                        <div class="flex items-center gap-2.5">
                          <div class="w-12 h-10 rounded-lg border border-black/10 shrink-0 flex items-center justify-center" style="background:${p.paper}">
                            <span class="w-6 h-4 rounded" style="background:${p.accent}"></span>
                          </div>
                          <div class="min-w-0 flex-1">
                            <div class="text-xs font-black text-slate-900">${escapeHtml(p.name)}</div>
                            <div class="text-[10px] text-slate-500 truncate">${escapeHtml(en ? p.en : p.fr)}</div>
                          </div>
                          ${sel ? '<span class="text-teal-700 font-black text-sm">✓</span>' : ''}
                        </div>
                      </button>`;
                    }).join('')}
                  </div>
                `}
              </aside>

              <!-- Right Live Preview Canvas -->
              <section class="lg:col-span-8 bg-slate-200/80 rounded-2xl border border-slate-300 p-3 flex flex-col items-center">
                <div class="w-full flex items-center justify-between gap-2 mb-2.5 px-1">
                  <span class="text-[11px] font-bold text-slate-600 truncate">${escapeHtml(siteUrl)}</span>
                  <div class="inline-flex bg-white border border-slate-300 rounded-lg p-0.5 gap-0.5">
                    ${[['desktop', '💻'], ['tablet', '📱'], ['mobile', '📲']].map(([v, icon]) => `
                      <button type="button" data-sa-vp="${v}" class="px-2 py-1 rounded text-xs font-bold ${viewport === v ? 'bg-slate-900 text-white' : 'text-slate-600'}">${icon}</button>
                    `).join('')}
                  </div>
                </div>
                <div class="bg-white rounded-xl shadow-lg border border-slate-300 overflow-hidden transition-all" style="width:${frameW};max-width:100%;height:calc(100vh - 255px);min-height:480px">
                  <iframe id="sa-preview-frame" title="Live preview" class="w-full h-full border-0" sandbox="allow-same-origin"></iframe>
                </div>
              </section>
            </div>
          ` : mode === 'basics' ? `
            <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <section class="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                <h3 class="text-sm font-black uppercase text-slate-900">${say('Identité & SEO', 'Identity & SEO')}</h3>
                <label class="block text-xs font-bold text-slate-700">${say('Nom', 'Name')}<input data-sa-field="name" value="${escapeHtml(draft.name)}" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"></label>
                <label class="block text-xs font-bold text-slate-700">${say('Accroche', 'Tagline')}<input data-sa-field="tagline" value="${escapeHtml(draft.tagline)}" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"></label>
                <label class="block text-xs font-bold text-slate-700">${say('Description', 'Description')}<textarea data-sa-field="description" rows="3" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm">${escapeHtml(draft.description)}</textarea></label>
                <label class="block text-xs font-bold text-slate-700">${say('Description SEO', 'SEO description')}<input data-sa-field="seo_description" value="${escapeHtml(draft.seo_description)}" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"></label>
                <div class="pt-2 border-t border-slate-100 space-y-2">
                  <label class="flex items-center justify-between text-xs font-bold"><span>📣 ${say('Bandeau d’annonce', 'Announcement banner')}</span><input type="checkbox" data-sa-bool="announcement_active" ${draft.announcement_active ? 'checked' : ''} class="w-4 h-4 accent-teal-600"></label>
                  <input data-sa-field="announcement_bar" maxlength="180" value="${escapeHtml(draft.announcement_bar)}" placeholder="${say('Ex : -10% ce week-end avec le code WEEK10', 'e.g. 10% off this weekend with code WEEK10')}" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm">
                </div>
              </section>

              <section class="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                <h3 class="text-sm font-black uppercase text-slate-900">${say('Contact, Logo & Bannière', 'Contact, Logo & Banner')}</h3>
                <label class="block text-xs font-bold text-slate-700">${say('Adresse', 'Address')}<input data-sa-field="address" value="${escapeHtml(draft.address)}" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"></label>
                <div class="grid grid-cols-2 gap-2">
                  <label class="block text-xs font-bold text-slate-700">${say('Code postal', 'ZIP')}<input data-sa-field="postal_code" value="${escapeHtml(draft.postal_code)}" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"></label>
                  <label class="block text-xs font-bold text-slate-700">${say('Ville', 'City')}<input data-sa-field="city" value="${escapeHtml(draft.city)}" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"></label>
                </div>
                <div class="grid grid-cols-2 gap-2">
                  <label class="block text-xs font-bold text-slate-700">${say('Téléphone', 'Phone')}<input data-sa-field="phone" value="${escapeHtml(draft.phone)}" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"></label>
                  <label class="block text-xs font-bold text-slate-700">${say('Retrait (min)', 'Pickup (min)')}<input type="number" min="5" max="180" data-sa-field="estimated_pickup_minutes" value="${escapeHtml(draft.estimated_pickup_minutes)}" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"></label>
                </div>
                <label class="flex items-center justify-between rounded-xl bg-slate-50 border border-slate-200 px-3 py-2.5 text-xs font-bold">
                  <span>${say('Accepter les commandes en ligne', 'Accept online orders')}</span>
                  <input type="checkbox" data-sa-bool="accepting_orders" ${draft.accepting_orders ? 'checked' : ''} class="w-4 h-4 accent-teal-600">
                </label>
                <div class="grid grid-cols-2 gap-3 pt-1">
                  <div class="rounded-xl border border-dashed border-slate-300 p-2.5 text-center space-y-1.5">
                    ${draft.logo_url ? `<img src="${escapeHtml(draft.logo_url)}" class="h-12 mx-auto object-contain">` : '<div class="text-xl">🏪</div>'}
                    <div class="flex justify-center gap-1">
                      <label class="px-2.5 py-1 rounded bg-slate-900 text-white text-[11px] font-bold cursor-pointer">${say('Logo', 'Logo')}<input type="file" accept="image/*" data-sa-upload="logo_url" class="hidden"></label>
                      ${draft.logo_url ? `<button type="button" data-sa-clear="logo_url" class="px-2 py-1 rounded bg-red-50 text-red-700 text-[11px] font-bold">✕</button>` : ''}
                    </div>
                  </div>
                  <div class="rounded-xl border border-dashed border-slate-300 p-2.5 text-center space-y-1.5">
                    ${draft.banner_url ? `<img src="${escapeHtml(draft.banner_url)}" class="h-12 w-full object-cover rounded">` : '<div class="text-xl">🖼️</div>'}
                    <div class="flex justify-center gap-1">
                      <label class="px-2.5 py-1 rounded bg-slate-900 text-white text-[11px] font-bold cursor-pointer">${say('Bannière', 'Banner')}<input type="file" accept="image/*" data-sa-upload="banner_url" class="hidden"></label>
                      ${draft.banner_url ? `<button type="button" data-sa-clear="banner_url" class="px-2 py-1 rounded bg-red-50 text-red-700 text-[11px] font-bold">✕</button>` : ''}
                    </div>
                  </div>
                </div>
                <button type="button" id="sa-save-basics-btn" ${saving ? 'disabled' : ''} class="w-full py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-extrabold">${say('💾 Enregistrer les infos', '💾 Save basic info')}</button>
              </section>
            </div>
          ` : mode === 'merch' ? renderLaunchChecklist() + growth.renderMerchandising() : mode === 'ops' ? renderLaunchChecklist() + growth.renderOperations() : mode === 'pages' ? growth.renderPages() : mode === 'domains' ? renderLaunchChecklist() + growth.renderDomains() : mode === 'hours' ? `
            <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <section class="bg-white rounded-2xl border border-slate-200 p-5 space-y-2">
                <h3 class="text-sm font-black uppercase text-slate-900 mb-2">${say('Horaires', 'Opening hours')}</h3>
                ${days.map((d, i) => `<label class="grid grid-cols-3 items-center gap-2 text-xs font-bold text-slate-700"><span>${d}</span><input data-sa-hour="${i}" value="${escapeHtml(draft.opening_hours[i])}" placeholder="11h30–23h00" class="col-span-2 rounded-xl border border-slate-300 px-3 py-1.5 text-sm font-normal"></label>`).join('')}
              </section>
              <section class="bg-white rounded-2xl border border-slate-200 p-5 space-y-2.5">
                <h3 class="text-sm font-black uppercase text-slate-900 mb-2">${say('Réseaux sociaux', 'Social links')}</h3>
                ${[['instagram','Instagram'],['facebook','Facebook'],['tiktok','TikTok'],['whatsapp','WhatsApp'],['google_maps','Google Maps'],['website','Website']].map(([k, l]) => `<label class="block text-xs font-bold text-slate-700">${l}<input data-sa-social="${k}" value="${escapeHtml(draft.social_links[k])}" class="mt-1 w-full rounded-xl border border-slate-300 px-3 py-1.5 text-sm font-normal"></label>`).join('')}
                <button type="button" id="sa-save-hours-btn" ${saving ? 'disabled' : ''} class="w-full mt-2 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-extrabold">${say('💾 Enregistrer', '💾 Save')}</button>
              </section>
            </div>
          ` : `
            <section class="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
              <h3 class="text-sm font-black uppercase text-slate-900">${say('Historique des versions publiées', 'Published version history')}</h3>
              <p class="text-xs text-slate-500">${say('Restaurez une version précédente de votre design en un clic.', 'Rollback to any of your last 5 published designs in one click.')}</p>
              ${history.length ? `<div class="divide-y divide-slate-100">
                ${history.map((snap, idx) => {
                  const preset = THEME_PRESETS.find(p => p.id === Number(snap.website_template_id)) || THEME_PRESETS[0];
                  return `<div class="py-3 flex items-center justify-between gap-3">
                    <div>
                      <div class="text-sm font-extrabold text-slate-900">${escapeHtml(preset.name)} <span class="text-xs font-normal text-slate-500">· ${snap.saved_at ? new Date(snap.saved_at).toLocaleString() : ''}</span></div>
                      <div class="text-xs text-slate-500">${(snap.sections_config || []).length} sections</div>
                    </div>
                    <button type="button" data-sa-revert="${idx}" class="px-3 py-1.5 rounded-xl border border-slate-300 hover:bg-slate-50 text-xs font-bold">${say('Restaurer', 'Restore')}</button>
                  </div>`;
                }).join('')}
              </div>` : `<p class="text-xs text-slate-500">${say('Aucune version archivée pour l’instant.', 'No previous versions saved yet.')}</p>`}
            </section>
          `}
        </div>
      </div>
    `;
  }

  function refreshPreview(container) {
    const iframe = container.querySelector('#sa-preview-frame');
    if (iframe) iframe.srcdoc = buildPreviewHtml();
  }

  async function saveBasics(rerender) {
    if (saving) return;
    if (demo) { statusMsg = { type: 'ok', text: say('Simulé en mode démo.', 'Simulated in demo mode.') }; rerender(); return; }
    saving = true; statusMsg = null; rerender();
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
        announcement_bar: draft.announcement_bar.trim() || null,
        announcement_active: Boolean(draft.announcement_active),
        opening_hours: draft.opening_hours.map(h => h.trim()),
        social_links: Object.fromEntries(Object.entries(draft.social_links).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v)),
      };
      const { data, error } = await supabase.rpc('restaurant_owner_update_site', { p_store_id: store.id, p_updates: payload });
      if (error) throw error;
      Object.assign(store, data || payload);
      onStoreUpdated?.(store);
      statusMsg = { type: 'ok', text: say('Informations enregistrées !', 'Basic info saved!') };
    } catch (e) {
      statusMsg = { type: 'err', text: e?.message || say('Erreur.', 'Save failed.') };
    } finally { saving = false; rerender(); }
  }

  async function saveDesign(publishMode, rerender) {
    if (saving) return;
    if (demo) {
      Object.assign(store, { website_template_id: draft.website_template_id, accent_color: draft.accent_color || null, theme_settings: draft.theme_settings, sections_config: draft.sections_config });
      statusMsg = { type: 'ok', text: say('Design simulé en mode démo.', 'Design updated in demo mode.') };
      rerender(); return;
    }
    saving = true; statusMsg = null; rerender();
    try {
      const payload = {
        website_template_id: Number(draft.website_template_id) || 1,
        accent_color: draft.accent_color || null,
        theme_settings: draft.theme_settings,
        sections_config: draft.sections_config,
      };
      const { data, error } = await supabase.rpc('restaurant_owner_save_design', {
        p_store_id: store.id,
        p_payload: payload,
        p_mode: publishMode,
      });
      if (error) throw error;
      if (data) Object.assign(store, data);
      onStoreUpdated?.(store);
      statusMsg = {
        type: 'ok',
        text: publishMode === 'draft'
          ? say('Brouillon enregistré.', 'Draft saved.')
          : say('Design publié en direct sur votre site !', 'Design published live to your storefront!'),
      };
    } catch (e) {
      statusMsg = { type: 'err', text: e?.message || say('Erreur.', 'Failed.') };
    } finally { saving = false; rerender(); }
  }

  async function revert(index, rerender) {
    if (saving || demo) return;
    saving = true; statusMsg = null; rerender();
    try {
      const { data, error } = await supabase.rpc('restaurant_owner_save_design', {
        p_store_id: store.id,
        p_payload: { index },
        p_mode: 'revert',
      });
      if (error) throw error;
      if (data) { Object.assign(store, data); draft = makeDraft(store); }
      statusMsg = { type: 'ok', text: say('Version restaurée !', 'Version restored!') };
    } catch (e) {
      statusMsg = { type: 'err', text: e?.message || say('Erreur.', 'Failed.') };
    } finally { saving = false; rerender(); }
  }

  function bind(container, rerender) {
    if (mode === 'customizer') {
      refreshPreview(container);
      let draggedId = null;
      container.querySelectorAll('[data-sec-drag]').forEach(el => {
        el.ondragstart = () => { draggedId = el.dataset.secDrag; };
        el.ondragover = e => e.preventDefault();
        el.ondrop = e => {
          e.preventDefault();
          const targetId = el.dataset.secDrag;
          if (!draggedId || draggedId === targetId) return;
          const from = draft.sections_config.findIndex(x => x.id === draggedId);
          const to = draft.sections_config.findIndex(x => x.id === targetId);
          if (from < 0 || to < 0) return;
          const [moved] = draft.sections_config.splice(from, 1);
          draft.sections_config.splice(to, 0, moved);
          draggedId = null; rerender();
        };
      });
    } else if (mode === 'merch') growth.bindMerchandising(container, rerender);
    else if (mode === 'ops') growth.bindOperations(container, rerender);
    else if (mode === 'pages') growth.bindPages(container, rerender);
    else if (mode === 'domains') growth.bindDomains(container, rerender);
    container.querySelectorAll('[data-sa-mode]').forEach(b => b.onclick = () => { mode = b.dataset.saMode; statusMsg = null; rerender(); });
    container.querySelectorAll('[data-sa-itab]').forEach(b => b.onclick = () => { inspectorTab = b.dataset.saItab; rerender(); });
    container.querySelectorAll('[data-sa-vp]').forEach(b => b.onclick = () => { viewport = b.dataset.saVp; rerender(); });
    container.querySelector('#sa-open-marketing')?.addEventListener('click', () => onOpenMarketing?.());
    container.querySelector('#sa-open-pos')?.addEventListener('click', () => onOpenPos?.());
    container.querySelector('#sa-draft-btn')?.addEventListener('click', () => saveDesign('draft', rerender));
    container.querySelector('#sa-publish-btn')?.addEventListener('click', async () => {
      if (mode === 'basics' || mode === 'hours') await saveBasics(rerender);
      else await saveDesign('publish', rerender);
    });
    container.querySelector('#sa-save-basics-btn')?.addEventListener('click', () => saveBasics(rerender));
    container.querySelector('#sa-save-hours-btn')?.addEventListener('click', () => saveBasics(rerender));
    container.querySelectorAll('[data-sa-revert]').forEach(b => b.onclick = () => revert(Number(b.dataset.saRevert), rerender));

    // Presets
    container.querySelectorAll('[data-sa-preset]').forEach(b => {
      b.onclick = () => {
        const preset = THEME_PRESETS.find(p => p.id === Number(b.dataset.saPreset));
        if (!preset) return;
        draft.website_template_id = preset.id;
        draft.accent_color = '';
        draft.theme_settings = { ...draft.theme_settings, accent: preset.accent, paper: preset.paper, surface: preset.surface, ink: preset.ink, font_pair: preset.fontPair, radius: preset.radius, hero_layout: preset.heroLayout };
        rerender();
      };
    });

    // Theme tokens
    container.querySelectorAll('[data-ts-color]').forEach(el => {
      el.oninput = () => {
        const k = el.dataset.tsColor;
        draft.theme_settings[k] = el.value;
        if (k === 'accent') draft.accent_color = el.value;
        el.nextElementSibling && (el.nextElementSibling.textContent = el.value);
        refreshPreview(container);
      };
    });
    container.querySelectorAll('[data-ts-sel]').forEach(el => {
      el.onchange = () => { draft.theme_settings[el.dataset.tsSel] = el.value; rerender(); };
    });
    container.querySelectorAll('[data-ts-range]').forEach(el => {
      el.oninput = () => { draft.theme_settings[el.dataset.tsRange] = Number(el.value); refreshPreview(container); };
    });
    container.querySelectorAll('[data-ts-bool]').forEach(el => {
      el.onchange = () => { draft.theme_settings[el.dataset.tsBool] = el.checked; refreshPreview(container); };
    });

    // Section builder controls
    container.querySelectorAll('[data-sec-expand]').forEach(b => {
      b.onclick = () => { expandedSectionId = expandedSectionId === b.dataset.secExpand ? null : b.dataset.secExpand; rerender(); };
    });
    container.querySelectorAll('[data-sec-toggle]').forEach(b => {
      b.onclick = () => {
        const sec = draft.sections_config.find(s => s.id === b.dataset.secToggle);
        if (sec) sec.enabled = sec.enabled === false;
        rerender();
      };
    });
    container.querySelectorAll('[data-sec-move]').forEach(b => {
      b.onclick = () => {
        const i = draft.sections_config.findIndex(s => s.id === b.dataset.secMove);
        const target = i + Number(b.dataset.dir);
        if (i < 0 || target < 0 || target >= draft.sections_config.length) return;
        const [item] = draft.sections_config.splice(i, 1);
        draft.sections_config.splice(target, 0, item);
        rerender();
      };
    });
    container.querySelectorAll('[data-sec-box]').forEach(box => {
      const sec = draft.sections_config.find(s => s.id === box.dataset.secBox);
      if (!sec) return;
      box.querySelectorAll('[data-sec-field]').forEach(el => {
        const handler = () => { sec[el.dataset.secField] = el.type === 'number' ? Number(el.value) : el.value; refreshPreview(container); };
        el.oninput = handler;
        el.onchange = handler;
      });
      box.querySelectorAll('[data-sec-bool]').forEach(el => {
        el.onchange = () => { sec[el.dataset.secBool] = el.checked; refreshPreview(container); };
      });
      box.querySelectorAll('[data-sec-item]').forEach(el => {
        el.oninput = () => {
          const item = sec.items?.[Number(el.dataset.secItem)];
          if (item) item[el.dataset.key] = el.type === 'number' ? Number(el.value) : el.value;
          refreshPreview(container);
        };
      });
      box.querySelectorAll('[data-sec-del-item]').forEach(btn => {
        btn.onclick = () => { sec.items?.splice(Number(btn.dataset.secDelItem), 1); rerender(); };
      });
      box.querySelectorAll('[data-sec-add-item]').forEach(btn => {
        btn.onclick = () => {
          sec.items = Array.isArray(sec.items) ? sec.items : [];
          sec.items.push(sec.type === 'faq' ? { q: 'Question ?', a: 'Réponse…' } : sec.type === 'testimonials' ? { name: 'Client', rating: 5, text: 'Excellent !' } : { icon: '✨', title: 'Atout', text: 'Détail' });
          rerender();
        };
      });
    });

    // Basics & Hours
    container.querySelectorAll('[data-sa-field]').forEach(el => { el.oninput = () => { draft[el.dataset.saField] = el.type === 'number' ? Number(el.value) : el.value; }; });
    container.querySelectorAll('[data-sa-bool]').forEach(el => { el.onchange = () => { draft[el.dataset.saBool] = el.checked; }; });
    container.querySelectorAll('[data-sa-hour]').forEach(el => { el.oninput = () => { draft.opening_hours[Number(el.dataset.saHour)] = el.value; }; });
    container.querySelectorAll('[data-sa-social]').forEach(el => { el.oninput = () => { draft.social_links[el.dataset.saSocial] = el.value; }; });
    container.querySelectorAll('[data-sa-clear]').forEach(b => { b.onclick = () => { draft[b.dataset.saClear] = ''; rerender(); }; });
    container.querySelectorAll('[data-sa-upload]').forEach(input => {
      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) return;
        const field = input.dataset.saUpload;
        if (demo) { draft[field] = URL.createObjectURL(file); rerender(); return; }
        try {
          saving = true; rerender();
          draft[field] = await uploadImageFile(file, 'branding');
          statusMsg = { type: 'ok', text: say('Image prête — cliquez Enregistrer.', 'Image uploaded — click Save.') };
        } catch (e) { statusMsg = { type: 'err', text: e?.message || 'Upload failed' }; }
        finally { saving = false; rerender(); }
      };
    });
  }

  return {
    renderHtml,
    bind,
    setSection(next) {
      if (['customizer', 'basics', 'hours', 'history'].includes(next)) mode = next;
      else if (next === 'design') { mode = 'customizer'; inspectorTab = 'presets'; }
    },
    syncFromStore() {
      draft = makeDraft(store);
    },
  };
}
