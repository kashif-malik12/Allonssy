// Shopify-style Owner Admin, Live Theme Customizer & Marketing Suite for Professional Websites (pro-*.allonssy.com/admin).
import qrcode from 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/+esm';

export const PRO_DESIGNS = [
  { id: 1, key: 'editorial', name: 'Editorial Classic', fr: 'Serif élégant & papier crème', en: 'Warm classic serif on cream', paper: '#f8f6f0', accent: '#185e53', ink: '#142a2a' },
  { id: 2, key: 'modern', name: 'Modern Slate', fr: 'Minimaliste & contraste net', en: 'Minimalist modern slate', paper: '#f4f6f9', accent: '#1e3a5f', ink: '#0f172a' },
  { id: 3, key: 'botanical', name: 'Botanical Light', fr: 'Doux, épuré & arrondi', en: 'Soft, airy & rounded', paper: '#f4faf7', accent: '#0f766e', ink: '#112c27' },
  { id: 4, key: 'studio', name: 'Bold Studio', fr: 'Sombre & contemporain', en: 'Dark high-contrast studio', paper: '#131518', accent: '#e0a94f', ink: '#f4f4f0' },
  { id: 5, key: 'luxe', name: 'Minimal Luxe', fr: 'Ivoire, espresso & chic', en: 'Luxury ivory & espresso', paper: '#faf8f4', accent: '#3f2e21', ink: '#1a1613' },
  { id: 6, key: 'ocean', name: 'Ocean Fresh', fr: 'Bleu océan lumineux', en: 'Coastal navy & bright sky', paper: '#f4f9fc', accent: '#0369a1', ink: '#0c2334' },
];

const DAYS_FR = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
const DAYS_EN = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function makeQrSvg(url) {
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  return qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
}

export function mountProAdmin({ root, api, slug, en, t, escape }) {
  const urlObj = new URL(location.href);
  const startTab = urlObj.searchParams.get('tab');
  let leads = [];
  let leadsLoaded = false;
  let devis = { client: '', address: '', line: 'Prestation de service', amount: '120', tva: '20', kind: 'DEVIS' };
  let activeTab = startTab === 'marketing' ? 'marketing' : startTab === 'basics' ? 'basics' : 'design';
  let viewport = 'desktop';
  let state = null;
  let draft = null;
  let busy = false;
  let msg = null;
  let utm = { source: 'instagram', campaign: 'launch' };
  let newCamp = { title: '', channel: 'social', message: '' };

  const liveUrl = `https://pro-${slug}.allonssy.com/`;
  const trackedUrl = () => {
    const u = new URL(liveUrl);
    if (utm.source) u.searchParams.set('utm_source', utm.source.trim().toLowerCase());
    if (utm.campaign) u.searchParams.set('utm_campaign', utm.campaign.trim().toLowerCase().replace(/\s+/g, '-'));
    return u.href;
  };

  function makeDraft(data) {
    const c = data.content || {};
    const ts = c.theme_settings && typeof c.theme_settings === 'object' ? c.theme_settings : {};
    const mc = c.marketing_config && typeof c.marketing_config === 'object' ? c.marketing_config : {};
    const rawHours = Array.isArray(c.hours) ? c.hours : [];
    const rawSocial = c.social_links && typeof c.social_links === 'object' ? c.social_links : {};
    return {
      template_id: Number(data.template_id || c.template_id || 1),
      accent_color: c.accent_color || '',
      theme_settings: {
        paper: ts.paper || '',
        radius: ts.radius || 'rounded',
        font_pair: ts.font_pair || 'editorial',
      },
      marketing_config: {
        pixels: { ga4: mc.pixels?.ga4 || '', meta: mc.pixels?.meta || '' },
      },
      tagline: c.tagline || '',
      description: c.description || '',
      seo_description: c.seo_description || '',
      phone: c.phone || '',
      email: c.email || '',
      address: c.address || '',
      zip: c.zip || '',
      city: c.city || '',
      announcement: c.announcement || '',
      announcement_active: Boolean(c.announcement_active),
      hours: Array.from({ length: 7 }, (_, i) => String(rawHours[i] || '')),
      social_links: { instagram: rawSocial.instagram || '', facebook: rawSocial.facebook || '', tiktok: rawSocial.tiktok || '', whatsapp: rawSocial.whatsapp || '', google_maps: rawSocial.google_maps || '', website: rawSocial.website || '' },
      campaigns: Array.isArray(c.campaigns) ? c.campaigns.map(x => ({ ...x })) : [],
    };
  }

  function buildPreviewHtml() {
    const d = PRO_DESIGNS.find(x => x.id === Number(draft.template_id)) || PRO_DESIGNS[0];
    const accent = draft.accent_color || d.accent;
    const paper = draft.theme_settings.paper || d.paper;
    const ink = d.ink;
    const rad = draft.theme_settings.radius === 'sharp' ? '6px' : draft.theme_settings.radius === 'soft' ? '26px' : '14px';
    const font = draft.theme_settings.font_pair === 'modern' ? 'system-ui,sans-serif' : 'Georgia,serif';
    const ann = draft.announcement_active && draft.announcement ? `<div style="background:${escape(accent)};color:#fff;text-align:center;padding:8px;font-size:11px;font-weight:700">${escape(draft.announcement)}</div>` : '';
    return `<!doctype html><html><body style="margin:0;background:${escape(paper)};color:${escape(ink)};font-family:system-ui,sans-serif">
      ${ann}
      <div style="padding:14px 20px;border-bottom:1px solid ${escape(ink)}1f;display:flex;justify-content:space-between;align-items:center">
        <strong>${escape(state.content?.name || slug)}</strong>
        <span style="background:${escape(accent)};color:#fff;padding:6px 12px;border-radius:999px;font-size:11px;font-weight:700">${t('Contacter', 'Contact')}</span>
      </div>
      <div style="padding:36px 24px;max-width:640px">
        <div style="font-size:10px;text-transform:uppercase;letter-spacing:.12em;color:${escape(accent)};font-weight:800">${escape(draft.city || 'Pro')}</div>
        <h1 style="font-family:${font};font-size:34px;line-height:1.05;margin:8px 0 12px">${escape(state.content?.name || slug)}</h1>
        ${draft.tagline ? `<p style="font-weight:700;font-size:15px;margin:0 0 8px">${escape(draft.tagline)}</p>` : ''}
        <p style="font-size:13px;opacity:.8;line-height:1.5;margin:0 0 18px">${escape(draft.description || '')}</p>
        <span style="display:inline-block;background:${escape(accent)};color:#fff;padding:11px 20px;border-radius:${rad};font-size:12px;font-weight:700">${t('Demander un devis', 'Request a quote')}</span>
      </div>
      <div style="padding:0 24px 30px;display:grid;grid-template-columns:repeat(3,1fr);gap:10px">
        ${[1, 2, 3].map(i => `<div style="padding:16px;border-radius:${rad};background:${d.id === 4 ? '#1c1f24' : '#ffffff'};border:1px solid ${escape(ink)}1a"><strong style="font-size:12px">${t('Service', 'Service')} ${i}</strong><div style="height:8px;width:70%;margin-top:8px;border-radius:4px;background:${escape(accent)}33"></div></div>`).join('')}
      </div>
    </body></html>`;
  }

  function renderLogin(errorText = '') {
    root.innerHTML = `<div class="gate">
      <div class="row"><strong>Allonssy · Pro Studio</strong><a href="/" class="lang">${t('Voir le site', 'View site')} ↗</a></div>
      <h1>${t('Espace propriétaire', 'Owner Studio')}</h1>
      <form id="pro-admin-login">
        <label>E-mail Allonssy<input type="email" name="email" required autocomplete="username"></label>
        <label>${t('Mot de passe', 'Password')}<input type="password" name="password" required autocomplete="current-password"></label>
        <button>${t('Connexion', 'Sign in')}</button>
      </form>
      ${errorText ? `<p role="alert">${escape(errorText)}</p>` : ''}
    </div>`;
    root.querySelector('#pro-admin-login').onsubmit = async e => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try {
        const { error } = await api.auth.signInWithPassword({ email: String(fd.get('email')).trim(), password: String(fd.get('password')) });
        if (error) throw error;
        await loadAdmin();
      } catch {
        await api.auth.signOut({ scope: 'local' }).catch(() => {});
        renderLogin(t('Accès refusé.', 'Access denied.'));
      }
    };
  }

  async function loadAdmin() {
    const { data, error } = await api.rpc('professional_owner_site_admin', { p_slug: slug });
    if (error || !data) throw error || new Error('Denied');
    state = data;
    draft = makeDraft(data);
    render();
  }

  async function saveUpdates(updates) {
    if (busy) return;
    busy = true; msg = null; render();
    try {
      const { data, error } = await api.rpc('professional_site_editor', {
        p_profile: state.profile_id,
        p_revision: state.revision,
        p_updates: updates,
      });
      if (error) throw error;
      state.revision = data?.revision ?? state.revision + 1;
      if (data?.template_id) state.template_id = data.template_id;
      msg = { ok: true, text: t('Publié avec succès !', 'Published successfully!') };
    } catch (e) {
      msg = { ok: false, text: e?.message || t('Échec.', 'Failed.') };
    } finally { busy = false; render(); }
  }

  function render() {
    const days = en ? DAYS_EN : DAYS_FR;
    const activeDesign = PRO_DESIGNS.find(d => d.id === Number(draft.template_id)) || PRO_DESIGNS[0];
    const tUrl = trackedUrl();
    let qrSvg = '';
    try { qrSvg = makeQrSvg(tUrl); } catch {}
    document.title = `Studio · ${state.content?.name || slug}`;

    root.innerHTML = `<div class="pa-wrap" style="max-width:1280px">
      <header class="pa-head">
        <div>
          <div class="pa-title-row"><h1>🎨 ${escape(state.content?.name || slug)}</h1><span class="pa-badge ${state.test ? 'test' : 'live'}">${state.test ? t('Test', 'Test') : t('En ligne', 'Live')}</span><span class="pa-badge muted">${escape(activeDesign.name)}</span></div>
          <a href="${escape(liveUrl)}" target="_blank" rel="noopener noreferrer" class="pa-link">${escape(liveUrl)} ↗</a>
        </div>
        <div class="pa-actions">
          <button type="button" id="pa-publish-top" class="pa-btn primary" ${busy ? 'disabled' : ''}>🚀 ${t('Publier', 'Publish')}</button>
          <a href="${escape(liveUrl)}" target="_blank" rel="noopener noreferrer" class="pa-btn ghost">${t('Voir le site ↗', 'Live ↗')}</a>
          <button type="button" id="pa-logout" class="pa-btn ghost">${t('Déconnexion', 'Sign out')}</button>
        </div>
      </header>

      <div class="pa-tabs">
        <button type="button" data-pa-tab="design" class="pa-tab ${activeTab === 'design' ? 'on' : ''}">🎨 Theme Studio</button>
        <button type="button" data-pa-tab="basics" class="pa-tab ${activeTab === 'basics' ? 'on' : ''}">✏️ ${t('Infos & Horaires', 'Info & Hours')}</button>
        <button type="button" data-pa-tab="marketing" class="pa-tab ${activeTab === 'marketing' ? 'on' : ''}">📣 ${t('Marketing, UTM & Pixels', 'Marketing, UTM & Pixels')}</button>
        <button type="button" id="pa-tab-leads" data-pa-tab="leads" class="pa-tab ${activeTab === 'leads' ? 'on' : ''}">📥 ${t('Devis & RDV', 'Leads & Bookings')} ${leads.length ? `(${leads.length})` : ''}</button>
        <button type="button" data-pa-tab="devis" class="pa-tab ${activeTab === 'devis' ? 'on' : ''}">📄 ${t('Générateur Devis/Facture', 'Quote/Invoice PDF')}</button>
      </div>

      ${msg ? `<div class="pa-msg ${msg.ok ? 'ok' : 'err'}" role="status">${escape(msg.text)}</div>` : ''}

      ${activeTab === 'design' ? `
        <div style="display:grid;grid-template-columns:minmax(290px,360px) 1fr;gap:14px;align-items:start">
          <aside class="pa-card" style="margin:0">
            <h3>${t('6 Thèmes', '6 Theme Presets')}</h3>
            <div style="display:grid;gap:8px;margin-bottom:16px">
              ${PRO_DESIGNS.map(d => `<button type="button" data-pa-design="${d.id}" class="pa-design ${Number(draft.template_id) === d.id ? 'sel' : ''}" style="display:flex;align-items:center;gap:10px;padding:9px">
                <span style="width:32px;height:26px;border-radius:6px;background:${d.paper};border:1px solid #0002;display:inline-flex;align-items:center;justify-content:center"><i style="width:14px;height:10px;border-radius:3px;background:${d.accent};display:block"></i></span>
                <span style="font-size:12px"><strong>${escape(d.name)}</strong><br><small style="color:#64748b">${escape(en ? d.en : d.fr)}</small></span>
              </button>`).join('')}
            </div>
            <h3>${t('Style & Couleurs', 'Style & Colors')}</h3>
            <div class="pa-color-row" style="margin-bottom:10px">
              <input type="color" id="pa-accent-picker" value="${escape(draft.accent_color || activeDesign.accent)}">
              <input type="text" id="pa-accent-hex" maxlength="7" value="${escape(draft.accent_color)}" placeholder="${escape(activeDesign.accent)}">
              <button type="button" id="pa-accent-reset" class="pa-btn ghost">Reset</button>
            </div>
            <label>${t('Typographie', 'Typography')}<select id="pa-font"><option value="editorial" ${draft.theme_settings.font_pair === 'editorial' ? 'selected' : ''}>Editorial Serif</option><option value="modern" ${draft.theme_settings.font_pair === 'modern' ? 'selected' : ''}>Modern Sans</option></select></label>
            <label>${t('Arrondis', 'Corner radius')}<select id="pa-radius"><option value="sharp" ${draft.theme_settings.radius === 'sharp' ? 'selected' : ''}>Sharp (6px)</option><option value="rounded" ${draft.theme_settings.radius === 'rounded' ? 'selected' : ''}>Rounded (14px)</option><option value="soft" ${draft.theme_settings.radius === 'soft' ? 'selected' : ''}>Soft (26px)</option></select></label>
            <label>${t('Accroche', 'Hero tagline')}<input data-pa="tagline" value="${escape(draft.tagline)}"></label>
            <label class="pa-check"><input type="checkbox" id="pa-ann-active" ${draft.announcement_active ? 'checked' : ''}> ${t('Bandeau promo', 'Announcement bar')}</label>
            <input id="pa-ann-text" value="${escape(draft.announcement)}" placeholder="${t('Ex : Devis gratuit cette semaine !', 'Free quote this week!')}">
          </aside>

          <section class="pa-card" style="margin:0;background:#e2e8f0">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">
              <strong style="font-size:12px;color:#334155">${t('Aperçu en direct', 'Live Preview')}</strong>
              <div style="display:flex;gap:6px">
                <button type="button" data-pa-vp="desktop" class="pa-btn ${viewport === 'desktop' ? 'primary' : 'ghost'}">💻</button>
                <button type="button" data-pa-vp="mobile" class="pa-btn ${viewport === 'mobile' ? 'primary' : 'ghost'}">📱</button>
              </div>
            </div>
            <div style="margin:0 auto;width:${viewport === 'mobile' ? '375px' : '100%'};max-width:100%;height:540px;background:#fff;border-radius:14px;overflow:hidden;border:1px solid #cbd5e1;box-shadow:0 8px 28px #0002">
              <iframe id="pa-frame" style="width:100%;height:100%;border:0" sandbox="allow-same-origin"></iframe>
            </div>
          </section>
        </div>
      ` : activeTab === 'leads' ? `
        <section class="pa-card">
          <h3>📥 ${t('Boîte de réception Devis & Rendez-vous', 'Quotes & Bookings Inbox')}</h3>
          ${!leads.length ? `<p style="color:#64748b;font-size:13px">${t('Aucune demande pour le moment. Partagez votre lien ', 'No requests yet. Share your link ')}<strong>${escape(slug)}.allonssy.com/#quote</strong>.</p>` : leads.map(l => `
            <div class="pa-camp" style="flex-wrap:wrap">
              <div style="flex:1;min-width:220px">
                <strong>${escape(l.customer_name)} · <span style="text-transform:uppercase;font-size:11px;color:#0f766e">${escape(l.kind)}</span></strong>
                <p>${escape(l.customer_phone || '')} ${escape(l.customer_email || '')} ${l.preferred_slot ? '· 📅 ' + escape(l.preferred_slot) : ''}</p>
                <p>${escape(l.message || '')}</p>
              </div>
              <select data-pa-lead-status="${escape(l.id)}" style="width:auto;padding:6px 10px">
                ${['new','quoted','accepted','closed'].map(st => `<option value="${st}" ${l.status === st ? 'selected' : ''}>${st.toUpperCase()}</option>`).join('')}
              </select>
            </div>`).join('')}
        </section>
      ` : activeTab === 'devis' ? `
        <section class="pa-card" style="max-width:560px">
          <h3>📄 ${t('Générateur rapide Devis / Facture PDF', 'Quick Quote / Invoice PDF')}</h3>
          <label>${t('Document','Type')}<select id="pa-dv-kind"><option value="DEVIS" ${devis.kind==='DEVIS'?'selected':''}>DEVIS</option><option value="FACTURE" ${devis.kind==='FACTURE'?'selected':''}>FACTURE</option></select></label>
          <label>${t('Client','Client')}<input id="pa-dv-client" value="${escape(devis.client)}" placeholder="Mme / M. Dupont"></label>
          <label>${t('Adresse client','Client address')}<input id="pa-dv-addr" value="${escape(devis.address)}"></label>
          <label>${t('Prestation','Service description')}<input id="pa-dv-line" value="${escape(devis.line)}"></label>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
            <label>${t('Montant HT (€)','Net amount (€)')}<input id="pa-dv-amt" type="number" step="0.01" value="${escape(devis.amount)}"></label>
            <label>TVA (%)<select id="pa-dv-tva"><option value="0" ${devis.tva==='0'?'selected':''}>0% (franchise)</option><option value="10" ${devis.tva==='10'?'selected':''}>10%</option><option value="20" ${devis.tva==='20'?'selected':''}>20%</option></select></label>
          </div>
          <button type="button" id="pa-dv-print" class="pa-btn primary" style="margin-top:12px">🖨️ ${t('Imprimer / Enregistrer en PDF','Print / Save as PDF')}</button>
        </section>
      ` : activeTab === 'basics' ? `
        <section class="pa-card">
          <div class="pa-grid">
            <label>${t('Téléphone', 'Phone')}<input data-pa="phone" value="${escape(draft.phone)}"></label>
            <label>E-mail<input data-pa="email" type="email" value="${escape(draft.email)}"></label>
            <label>${t('Adresse', 'Address')}<input data-pa="address" value="${escape(draft.address)}"></label>
            <label>${t('Code postal', 'ZIP')}<input data-pa="zip" value="${escape(draft.zip)}"></label>
            <label>${t('Ville', 'City')}<input data-pa="city" value="${escape(draft.city)}"></label>
            <label>SEO Description<input data-pa="seo_description" value="${escape(draft.seo_description)}"></label>
          </div>
          <label>Description<textarea data-pa="description" rows="4">${escape(draft.description)}</textarea></label>
          <h3>${t('Horaires', 'Hours')}</h3>
          <div class="pa-grid">${days.map((d, i) => `<label>${d}<input data-pa-hour="${i}" value="${escape(draft.hours[i])}"></label>`).join('')}</div>
          <h3>${t('Réseaux', 'Social Links')}</h3>
          <div class="pa-grid">${['instagram','facebook','tiktok','whatsapp','google_maps','website'].map(k => `<label>${k}<input data-pa-social="${k}" value="${escape(draft.social_links[k])}"></label>`).join('')}</div>
        </section>
      ` : `
        <div class="pa-mkt-grid">
          <section class="pa-card">
            <h2>🔗 ${t('Liens UTM & QR Tracké', 'UTM Links & Tracked QR')}</h2>
            <div class="pa-grid">
              <label>Source<select id="pa-utm-src">${['instagram','facebook','tiktok','whatsapp','qr_flyer','email','google'].map(x => `<option value="${x}" ${utm.source === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
              <label>Campaign<input id="pa-utm-camp" value="${escape(utm.campaign)}"></label>
            </div>
            <div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:10px;padding:10px;font-family:monospace;font-size:12px;word-break:break-all;margin-bottom:10px">${escape(tUrl)}</div>
            <div class="pa-actions"><button type="button" id="pa-copy-utm" class="pa-btn primary">Copy Link</button><button type="button" id="pa-print-qr" class="pa-btn ghost">🖨️ Print QR</button></div>
            <div class="pa-qr-poster" style="margin-top:14px">${qrSvg}</div>
          </section>

          <section class="pa-card">
            <h2>📡 Pixels & Analytics</h2>
            <label>GA4 Measurement ID<input id="pa-ga4" value="${escape(draft.marketing_config.pixels.ga4)}" placeholder="G-XXXXXXXXXX"></label>
            <label>Meta Pixel ID<input id="pa-meta" value="${escape(draft.marketing_config.pixels.meta)}" placeholder="123456789012345"></label>
            <button type="button" id="pa-save-px" class="pa-btn primary">${t('Enregistrer les pixels', 'Save pixels')}</button>

            <h3 style="margin-top:24px">🎯 ${t('Campagnes', 'Campaigns')}</h3>
            <input id="pa-camp-title" value="${escape(newCamp.title)}" placeholder="${t('Titre', 'Title')}">
            <textarea id="pa-camp-msg" rows="2" placeholder="Message">${escape(newCamp.message)}</textarea>
            <button type="button" id="pa-add-camp" class="pa-btn primary" style="margin-top:6px">+ ${t('Ajouter', 'Add')}</button>
            <div class="pa-camp-list">${draft.campaigns.map((c, i) => `<div class="pa-camp"><div><strong>${escape(c.title)}</strong><p>${escape(c.message || '')}</p></div><button type="button" data-pa-del-camp="${i}" class="pa-btn ghost">✕</button></div>`).join('')}</div>
          </section>
        </div>
      `}
    </div>`;

    const frame = root.querySelector('#pa-frame');
    if (frame) frame.srcdoc = buildPreviewHtml();
    root.querySelector('#pa-logout').onclick = async () => { await api.auth.signOut({ scope: 'local' }).catch(() => {}); renderLogin(); };
    root.querySelectorAll('[data-pa-tab]').forEach(b => b.onclick = () => { activeTab = b.dataset.paTab; msg = null; render(); });
    root.querySelectorAll('[data-pa-vp]').forEach(b => b.onclick = () => { viewport = b.dataset.paVp; render(); });
    root.querySelectorAll('[data-pa-design]').forEach(b => b.onclick = () => { draft.template_id = Number(b.dataset.paDesign); render(); });
    const picker = root.querySelector('#pa-accent-picker');
    const hex = root.querySelector('#pa-accent-hex');
    if (picker && hex) {
      picker.oninput = () => { draft.accent_color = picker.value; hex.value = picker.value; if (frame) frame.srcdoc = buildPreviewHtml(); };
      hex.oninput = () => { draft.accent_color = hex.value.trim(); if (/^#[0-9a-fA-F]{6}$/.test(draft.accent_color)) { picker.value = draft.accent_color; if (frame) frame.srcdoc = buildPreviewHtml(); } };
    }
    root.querySelector('#pa-accent-reset')?.addEventListener('click', () => { draft.accent_color = ''; render(); });
    root.querySelector('#pa-font')?.addEventListener('change', e => { draft.theme_settings.font_pair = e.target.value; if (frame) frame.srcdoc = buildPreviewHtml(); });
    root.querySelector('#pa-radius')?.addEventListener('change', e => { draft.theme_settings.radius = e.target.value; if (frame) frame.srcdoc = buildPreviewHtml(); });
    root.querySelector('#pa-ann-active')?.addEventListener('change', e => { draft.announcement_active = e.target.checked; if (frame) frame.srcdoc = buildPreviewHtml(); });
    root.querySelector('#pa-ann-text')?.addEventListener('input', e => { draft.announcement = e.target.value; if (frame) frame.srcdoc = buildPreviewHtml(); });
    root.querySelectorAll('[data-pa]').forEach(el => el.oninput = () => { draft[el.dataset.pa] = el.value; if (frame) frame.srcdoc = buildPreviewHtml(); });
    root.querySelectorAll('[data-pa-hour]').forEach(el => el.oninput = () => { draft.hours[Number(el.dataset.paHour)] = el.value; });
    root.querySelectorAll('[data-pa-social]').forEach(el => el.oninput = () => { draft.social_links[el.dataset.paSocial] = el.value; });

    if (activeTab === 'leads' && !leadsLoaded) {
      leadsLoaded = true;
      api.rpc('pro_owner_list_leads', { p_slug: slug }).then(({ data }) => { if (Array.isArray(data)) { leads = data; render(); } }).catch(() => {});
    }
    root.querySelectorAll('[data-pa-lead-status]').forEach(sel => sel.onchange = async () => {
      await api.rpc('pro_owner_update_lead_status', { p_slug: slug, p_lead_id: sel.dataset.paLeadStatus, p_status: sel.value });
      const row = leads.find(x => x.id === sel.dataset.paLeadStatus); if (row) row.status = sel.value;
      msg = { ok: true, text: t('Statut mis à jour.','Status updated.') }; render();
    });
    root.querySelector('#pa-dv-kind')?.addEventListener('change', e => { devis.kind = e.target.value; });
    root.querySelector('#pa-dv-client')?.addEventListener('input', e => { devis.client = e.target.value; });
    root.querySelector('#pa-dv-addr')?.addEventListener('input', e => { devis.address = e.target.value; });
    root.querySelector('#pa-dv-line')?.addEventListener('input', e => { devis.line = e.target.value; });
    root.querySelector('#pa-dv-amt')?.addEventListener('input', e => { devis.amount = e.target.value; });
    root.querySelector('#pa-dv-tva')?.addEventListener('change', e => { devis.tva = e.target.value; });
    root.querySelector('#pa-dv-print')?.addEventListener('click', () => {
      const ht = Math.max(0, Number(devis.amount) || 0);
      const tvaPct = Number(devis.tva) || 0;
      const tvaAmt = ht * (tvaPct / 100);
      const ttc = ht + tvaAmt;
      const w = window.open('', '_blank', 'width=760,height=900'); if (!w) return;
      const ref = `${devis.kind}-${new Date().toISOString().slice(0,10).replace(/-/g,'')}-${Math.floor(Math.random()*900+100)}`;
      w.document.write(`<!doctype html><html><body style="font-family:system-ui;padding:42px;color:#0f172a">
        <div style="display:flex;justify-content:space-between;border-bottom:2px solid #0f172a;padding-bottom:16px">
          <div><h1 style="margin:0">${escape(state.content?.name || slug)}</h1><p style="margin:4px 0;font-size:13px">${escape(draft.address)} ${escape(draft.zip)} ${escape(draft.city)}<br>${escape(draft.phone)} · ${escape(draft.email)}</p></div>
          <div style="text-align:right"><h2 style="margin:0;color:#0f766e">${escape(devis.kind)}</h2><p style="margin:4px 0;font-size:13px">N° ${ref}<br>${new Date().toLocaleDateString('fr-FR')}</p></div>
        </div>
        <div style="margin:26px 0"><strong>Client :</strong> ${escape(devis.client || '—')}<br>${escape(devis.address || '')}</div>
        <table style="width:100%;border-collapse:collapse;font-size:14px">
          <thead><tr style="background:#f1f5f9"><th style="text-align:left;padding:10px;border:1px solid #cbd5e1">Désignation</th><th style="text-align:right;padding:10px;border:1px solid #cbd5e1">Montant HT</th></tr></thead>
          <tbody><tr><td style="padding:12px;border:1px solid #cbd5e1">${escape(devis.line)}</td><td style="padding:12px;border:1px solid #cbd5e1;text-align:right">${ht.toFixed(2)} €</td></tr></tbody>
        </table>
        <div style="margin-top:20px;margin-left:auto;width:260px;font-size:14px">
          <div style="display:flex;justify-content:space-between;padding:4px 0"><span>Total HT :</span><strong>${ht.toFixed(2)} €</strong></div>
          <div style="display:flex;justify-content:space-between;padding:4px 0"><span>TVA (${tvaPct}%) :</span><strong>${tvaAmt.toFixed(2)} €</strong></div>
          <div style="display:flex;justify-content:space-between;padding:8px 0;border-top:2px solid #0f172a;font-size:17px"><span>Total TTC :</span><strong>${ttc.toFixed(2)} €</strong></div>
        </div>
        ${tvaPct===0?'<p style="font-size:11px;color:#475569;margin-top:24px">TVA non applicable, art. 293 B du CGI.</p>':''}
        <script>setTimeout(()=>window.print(),250)</script>
      </body></html>`);
      w.document.close();
    });
    root.querySelector('#pa-publish-top').onclick = () => saveUpdates({
      template_id: Number(draft.template_id) || 1,
      accent_color: draft.accent_color.trim() || null,
      theme_settings: draft.theme_settings,
      marketing_config: draft.marketing_config,
      tagline: draft.tagline.trim(),
      description: draft.description.trim(),
      seo_description: draft.seo_description.trim(),
      phone: draft.phone.trim(),
      email: draft.email.trim(),
      address: draft.address.trim(),
      zip: draft.zip.trim(),
      city: draft.city.trim(),
      announcement: draft.announcement.trim(),
      announcement_active: Boolean(draft.announcement_active),
      hours: draft.hours.map(h => h.trim()),
      social_links: Object.fromEntries(Object.entries(draft.social_links).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v)),
    });
    root.querySelector('#pa-utm-src')?.addEventListener('change', e => { utm.source = e.target.value; render(); });
    root.querySelector('#pa-utm-camp')?.addEventListener('input', e => { utm.campaign = e.target.value; });
    root.querySelector('#pa-copy-utm')?.addEventListener('click', async () => { try { await navigator.clipboard.writeText(trackedUrl()); msg = { ok: true, text: 'Copied!' }; render(); } catch {} });
    root.querySelector('#pa-print-qr')?.addEventListener('click', () => {
      const w = window.open('', '_blank', 'width=600,height=780');
      if (!w) return;
      w.document.write(`<!doctype html><html><body style="font-family:system-ui;display:flex;align-items:center;justify-content:center;min-height:100vh"><div style="border:5px solid #0f172a;border-radius:24px;padding:40px;text-align:center"><h1>${escape(state.content?.name || slug)}</h1>${qrSvg}<p><strong>${escape(tUrl)}</strong></p></div><script>setTimeout(()=>window.print(),250)</script></body></html>`);
      w.document.close();
    });
    root.querySelector('#pa-ga4')?.addEventListener('input', e => { draft.marketing_config.pixels.ga4 = e.target.value; });
    root.querySelector('#pa-meta')?.addEventListener('input', e => { draft.marketing_config.pixels.meta = e.target.value; });
    root.querySelector('#pa-save-px')?.addEventListener('click', () => saveUpdates({ marketing_config: draft.marketing_config }));
    root.querySelector('#pa-camp-title')?.addEventListener('input', e => { newCamp.title = e.target.value; });
    root.querySelector('#pa-camp-msg')?.addEventListener('input', e => { newCamp.message = e.target.value; });
    root.querySelector('#pa-add-camp')?.addEventListener('click', async () => {
      if (!newCamp.title.trim()) return;
      draft.campaigns = [{ title: newCamp.title.trim(), channel: 'social', message: newCamp.message.trim() }, ...draft.campaigns];
      newCamp = { title: '', channel: 'social', message: '' };
      await saveUpdates({ campaigns: draft.campaigns });
    });
    root.querySelectorAll('[data-pa-del-camp]').forEach(b => b.onclick = async () => {
      draft.campaigns = draft.campaigns.filter((_, i) => i !== Number(b.dataset.paDelCamp));
      await saveUpdates({ campaigns: draft.campaigns });
    });
  }

  return loadAdmin().catch(() => renderLogin());
}
