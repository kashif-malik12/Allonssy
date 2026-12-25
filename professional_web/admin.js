// Owner Admin, Design Selector & Marketing Portal for Professional Websites (pro-*.allonssy.com/admin).
import qrcode from 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/+esm';

export const PRO_DESIGNS = [
  { id: 1, key: 'editorial', name: 'Editorial Classic', fr: 'Chaleureux et classique · Police serif élégante', en: 'Warm classic · Elegant serif typography', paper: '#f8f6f0', accent: '#185e53', ink: '#142a2a' },
  { id: 2, key: 'modern', name: 'Modern Slate', fr: 'Minimaliste et net · Contraste moderne', en: 'Minimalist & sharp · Modern slate contrast', paper: '#f4f6f9', accent: '#1e3a5f', ink: '#0f172a' },
  { id: 3, key: 'botanical', name: 'Botanical Light', fr: 'Doux et lumineux · Cartes arrondies épurées', en: 'Soft & airy · Rounded cards with calm tone', paper: '#f4faf7', accent: '#0f766e', ink: '#112c27' },
  { id: 4, key: 'studio', name: 'Bold Studio', fr: 'Sombre et contrasté · Style studio contemporain', en: 'Dark high-contrast · Contemporary studio style', paper: '#131518', accent: '#e0a94f', ink: '#f4f4f0' },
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
  let activeTab = startTab === 'marketing' ? 'marketing' : startTab === 'design' ? 'design' : 'basics';
  let state = null; // { profile_id, revision, slug, enabled, test, template_id, content }
  let draft = null;
  let busy = false;
  let msg = null; // { ok: boolean, text: string }
  let copyIdx = 0;
  let newCamp = { title: '', channel: 'social', status: 'active', message: '' };

  const liveUrl = `https://pro-${slug}.allonssy.com/`;

  function makeDraft(data) {
    const c = data.content || {};
    const rawHours = Array.isArray(c.hours) ? c.hours : [];
    const rawSocial = c.social_links && typeof c.social_links === 'object' ? c.social_links : {};
    return {
      template_id: Number(data.template_id || c.template_id || 1),
      accent_color: c.accent_color || '',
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
      social_links: {
        instagram: rawSocial.instagram || '',
        facebook: rawSocial.facebook || '',
        tiktok: rawSocial.tiktok || '',
        whatsapp: rawSocial.whatsapp || '',
        google_maps: rawSocial.google_maps || '',
        website: rawSocial.website || '',
      },
      services: Array.isArray(c.services) ? c.services.map(s => ({ name: s.name || '', text: s.text || '' })) : [],
      campaigns: Array.isArray(c.campaigns) ? c.campaigns.map(x => ({ ...x })) : [],
    };
  }

  function renderLogin(errorText = '') {
    document.title = `Admin · pro-${slug}`;
    root.innerHTML = `<div class="gate">
      <div class="row"><strong>Allonssy · Pro Admin</strong><a href="/" class="lang">${t('Voir le site', 'View site')} ↗</a></div>
      <h1>${t('Espace propriétaire', 'Owner Portal')}</h1>
      <p style="margin-bottom:14px">${t('Connectez-vous pour modifier votre site, changer de design et gérer votre marketing.', 'Sign in to edit your site, switch designs, and run marketing.')}</p>
      <form id="pro-admin-login">
        <label>${t('E-mail Allonssy', 'Allonssy email')}<input type="email" name="email" required autocomplete="username"></label>
        <label>${t('Mot de passe', 'Password')}<input type="password" name="password" required autocomplete="current-password"></label>
        <button>${t('Connexion', 'Sign in')}</button>
      </form>
      ${errorText ? `<p role="alert">${escape(errorText)}</p>` : ''}
    </div>`;
    root.querySelector('#pro-admin-login').onsubmit = async e => {
      e.preventDefault();
      const btn = e.target.querySelector('button');
      btn.disabled = true;
      const fd = new FormData(e.target);
      try {
        const { error } = await api.auth.signInWithPassword({
          email: String(fd.get('email')).trim(),
          password: String(fd.get('password')),
        });
        if (error) throw error;
        await loadAdmin();
      } catch {
        await api.auth.signOut({ scope: 'local' }).catch(() => {});
        renderLogin(t('Accès refusé. Utilisez le compte propriétaire lié à ce site.', 'Access denied. Use the owner account linked to this site.'));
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
    busy = true;
    msg = null;
    render();
    try {
      const { data, error } = await api.rpc('professional_site_editor', {
        p_profile: state.profile_id,
        p_revision: state.revision,
        p_updates: updates,
      });
      if (error) throw error;
      state.revision = data?.revision ?? state.revision + 1;
      if (data?.template_id) state.template_id = data.template_id;
      msg = { ok: true, text: t('Modifications enregistrées et publiées !', 'Changes saved and published!') };
    } catch (e) {
      msg = { ok: false, text: e?.message || t('Échec de l’enregistrement.', 'Could not save changes.') };
    } finally {
      busy = false;
      render();
    }
  }

  function socialCopyList() {
    const name = state?.content?.name || `pro-${slug}`;
    const city = draft.city || state?.content?.city || '';
    const promo = draft.announcement_active && draft.announcement ? `\n✨ ${draft.announcement}` : '';
    return [
      {
        label: t('Présentation', 'Introduction'),
        text: t(
          `👋 Découvrez ${name}${city ? ` à ${city}` : ''} !${promo}\nConsultez nos services et contactez-nous directement : ${liveUrl}`,
          `👋 Discover ${name}${city ? ` in ${city}` : ''}!${promo}\nExplore our services and reach out directly: ${liveUrl}`,
        ),
      },
      {
        label: t('Offre / Annonce', 'Promo / Update'),
        text: t(
          `📣 Nouveauté chez ${name} !${promo}\n📍 ${[draft.address, draft.city].filter(Boolean).join(', ')}\n👉 ${liveUrl}`,
          `📣 Update from ${name}!${promo}\n📍 ${[draft.address, draft.city].filter(Boolean).join(', ')}\n👉 ${liveUrl}`,
        ),
      },
    ];
  }

  function render() {
    const days = en ? DAYS_EN : DAYS_FR;
    const copies = socialCopyList();
    const activeCopy = copies[copyIdx] || copies[0];
    const activeDesign = PRO_DESIGNS.find(d => d.id === Number(draft.template_id)) || PRO_DESIGNS[0];
    let qrSvg = '';
    try { qrSvg = makeQrSvg(liveUrl); } catch { qrSvg = ''; }

    document.title = `Admin · ${state?.content?.name || slug}`;
    root.innerHTML = `<div class="pa-wrap">
      <header class="pa-head">
        <div>
          <div class="pa-title-row">
            <h1>${escape(state.content?.name || slug)}</h1>
            <span class="pa-badge ${state.test ? 'test' : 'live'}">${state.test ? t('Test privé', 'Private test') : t('En ligne', 'Live')}</span>
            <span class="pa-badge muted">🎨 ${escape(activeDesign.name)}</span>
          </div>
          <a href="${escape(liveUrl)}" target="_blank" rel="noopener noreferrer" class="pa-link">${escape(liveUrl)} ↗</a>
        </div>
        <div class="pa-actions">
          <a href="${escape(liveUrl)}" target="_blank" rel="noopener noreferrer" class="pa-btn ghost">${t('Voir le site ↗', 'View site ↗')}</a>
          <button type="button" id="pa-logout" class="pa-btn ghost">${t('Déconnexion', 'Sign out')}</button>
        </div>
      </header>

      <div class="pa-tabs">
        ${[
          ['basics', `✏️ ${t('Infos & Services', 'Info & Services')}`],
          ['design', `🎨 ${t('Design & Thème', 'Design & Theme')}`],
          ['marketing', `📣 ${t('Marketing & QR', 'Marketing & QR')}`],
        ].map(([id, label]) => `<button type="button" data-pa-tab="${id}" class="pa-tab ${activeTab === id ? 'on' : ''}">${label}</button>`).join('')}
      </div>

      ${msg ? `<div class="pa-msg ${msg.ok ? 'ok' : 'err'}" role="status">${escape(msg.text)}</div>` : ''}

      ${activeTab === 'basics' ? `
        <section class="pa-card">
          <h2>${t('Informations principales', 'Basic website info')}</h2>
          <div class="pa-grid">
            <label>${t('Accroche (sous-titre)', 'Hero tagline')}<input data-pa="tagline" maxlength="220" value="${escape(draft.tagline)}"></label>
            <label>${t('Téléphone', 'Phone')}<input data-pa="phone" maxlength="180" value="${escape(draft.phone)}"></label>
            <label>${t('E-mail', 'Email')}<input data-pa="email" type="email" maxlength="180" value="${escape(draft.email)}"></label>
            <label>${t('Adresse', 'Address')}<input data-pa="address" maxlength="180" value="${escape(draft.address)}"></label>
            <label>${t('Code postal', 'Postal code')}<input data-pa="zip" maxlength="180" value="${escape(draft.zip)}"></label>
            <label>${t('Ville', 'City')}<input data-pa="city" maxlength="180" value="${escape(draft.city)}"></label>
          </div>
          <label>${t('Description', 'Description')}<textarea data-pa="description" rows="4" maxlength="1500">${escape(draft.description)}</textarea></label>
          <label>${t('Description SEO (Google)', 'SEO description')}<input data-pa="seo_description" maxlength="220" value="${escape(draft.seo_description)}"></label>

          <h3>${t('Horaires d’ouverture', 'Opening hours')}</h3>
          <div class="pa-grid">
            ${days.map((d, i) => `<label>${d}<input data-pa-hour="${i}" maxlength="60" value="${escape(draft.hours[i])}" placeholder="09:00–18:00"></label>`).join('')}
          </div>

          <h3>${t('Réseaux sociaux', 'Social links')}</h3>
          <div class="pa-grid">
            ${['instagram', 'facebook', 'tiktok', 'whatsapp', 'google_maps', 'website'].map(k => `<label>${k}<input data-pa-social="${k}" maxlength="300" value="${escape(draft.social_links[k])}"></label>`).join('')}
          </div>

          <div class="pa-save-row">
            <button type="button" id="pa-save-basics" class="pa-btn primary" ${busy ? 'disabled' : ''}>${busy ? t('Enregistrement…', 'Saving…') : t('💾 Enregistrer les infos', '💾 Save changes')}</button>
          </div>
        </section>
      ` : activeTab === 'design' ? `
        <section class="pa-card">
          <h2>${t('Choisissez le design de votre site', 'Choose your website design')}</h2>
          <p class="pa-sub">${t('Changez l’apparence en un clic sans perdre votre contenu.', 'Switch your website look in one click without losing any content.')}</p>
          <div class="pa-designs">
            ${PRO_DESIGNS.map(d => {
              const sel = Number(draft.template_id) === d.id;
              return `<button type="button" data-pa-design="${d.id}" class="pa-design ${sel ? 'sel' : ''}">
                <div class="pa-preview" style="background:${d.paper};color:${d.ink}">
                  <div class="pa-pv-top"><strong style="font-size:12px">${escape(state.content?.name || slug)}</strong><span style="background:${sel && draft.accent_color ? draft.accent_color : d.accent};width:12px;height:12px;border-radius:50%;display:inline-block"></span></div>
                  <div class="pa-pv-hero" style="background:${sel && draft.accent_color ? draft.accent_color : d.accent}"></div>
                  <div class="pa-pv-bars"><i></i><i></i><i></i></div>
                </div>
                <div class="pa-design-meta">
                  <strong>${escape(d.name)}</strong>
                  <span>${escape(en ? d.en : d.fr)}</span>
                </div>
              </button>`;
            }).join('')}
          </div>
          <h3>${t('Couleur d’accent personnalisée (optionnel)', 'Custom accent color (optional)')}</h3>
          <div class="pa-color-row">
            <input type="color" id="pa-accent-picker" value="${escape(draft.accent_color || activeDesign.accent)}">
            <input type="text" id="pa-accent-hex" maxlength="7" value="${escape(draft.accent_color)}" placeholder="${escape(activeDesign.accent)}">
            <button type="button" id="pa-accent-reset" class="pa-btn ghost">${t('Défaut du thème', 'Theme default')}</button>
          </div>
          <div class="pa-save-row">
            <button type="button" id="pa-save-design" class="pa-btn primary" ${busy ? 'disabled' : ''}>${busy ? t('Application…', 'Applying…') : t('🎨 Appliquer ce design', '🎨 Apply design')}</button>
          </div>
        </section>
      ` : `
        <div class="pa-mkt-grid">
          <section class="pa-card">
            <h2>📣 ${t('Bandeau d’annonce en haut du site', 'Top announcement banner')}</h2>
            <label class="pa-check"><input type="checkbox" id="pa-ann-active" ${draft.announcement_active ? 'checked' : ''}> ${t('Afficher le bandeau', 'Show banner on website')}</label>
            <input type="text" id="pa-ann-text" maxlength="220" value="${escape(draft.announcement)}" placeholder="${t('Ex : Devis gratuit cette semaine !', 'e.g. Free consultation this week!')}">
            <button type="button" id="pa-save-ann" class="pa-btn primary" ${busy ? 'disabled' : ''}>${t('Enregistrer le bandeau', 'Save banner')}</button>

            <h3 style="margin-top:26px">✍️ ${t('Textes prêts à partager', 'Ready-to-share copy')}</h3>
            <div class="pa-copy-tabs">
              ${copies.map((c, i) => `<button type="button" data-pa-copy="${i}" class="pa-tab ${i === copyIdx ? 'on' : ''}">${escape(c.label)}</button>`).join('')}
            </div>
            <textarea id="pa-copy-box" rows="4">${escape(activeCopy.text)}</textarea>
            <div class="pa-actions" style="margin-top:10px">
              <button type="button" id="pa-copy-btn" class="pa-btn primary">${t('Copier le texte', 'Copy text')}</button>
              <a target="_blank" rel="noopener noreferrer" href="https://wa.me/?text=${encodeURIComponent(activeCopy.text)}" class="pa-btn ghost">WhatsApp ↗</a>
              <a target="_blank" rel="noopener noreferrer" href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(liveUrl)}" class="pa-btn ghost">Facebook ↗</a>
            </div>
          </section>

          <section class="pa-card pa-qr-card">
            <h2>📱 ${t('QR Code imprimable', 'Printable QR Code')}</h2>
            <div class="pa-qr-poster">
              <strong>${escape(state.content?.name || slug)}</strong>
              <p>${t('Scannez pour visiter notre site', 'Scan to visit our website')}</p>
              <div class="pa-qr">${qrSvg}</div>
              <small>${escape(liveUrl)}</small>
            </div>
            <button type="button" id="pa-print-qr" class="pa-btn primary">${t('🖨️ Imprimer', '🖨️ Print flyer')}</button>
          </section>

          <section class="pa-card" style="grid-column:1 / -1">
            <h2>🎯 ${t('Campagnes marketing', 'Marketing campaigns')}</h2>
            <div class="pa-grid">
              <label>${t('Titre', 'Title')}<input id="pa-camp-title" maxlength="120" value="${escape(newCamp.title)}"></label>
              <label>${t('Canal', 'Channel')}<select id="pa-camp-channel"><option value="social">Social</option><option value="promo">Promo</option><option value="banner">${t('Bandeau', 'Banner')}</option><option value="qr">QR Flyer</option></select></label>
            </div>
            <label>${t('Message / Notes', 'Message / Notes')}<textarea id="pa-camp-msg" rows="2" maxlength="600">${escape(newCamp.message)}</textarea></label>
            <button type="button" id="pa-add-camp" class="pa-btn primary" ${busy ? 'disabled' : ''}>+ ${t('Ajouter la campagne', 'Add campaign')}</button>
            <div class="pa-camp-list">
              ${(draft.campaigns || []).length ? draft.campaigns.map((c, idx) => `<div class="pa-camp">
                <div><strong>${escape(c.title)}</strong> <span>(${escape(c.channel || 'social')})</span><p>${escape(c.message || '')}</p></div>
                <button type="button" data-pa-del-camp="${idx}" class="pa-btn ghost">✕</button>
              </div>`).join('') : `<p class="pa-sub">${t('Aucune campagne enregistrée.', 'No campaigns saved yet.')}</p>`}
            </div>
          </section>
        </div>
      `}
    </div>`;

    // Bindings
    root.querySelector('#pa-logout').onclick = async () => {
      await api.auth.signOut({ scope: 'local' }).catch(() => {});
      renderLogin();
    };
    root.querySelectorAll('[data-pa-tab]').forEach(b => b.onclick = () => { activeTab = b.dataset.paTab; msg = null; render(); });
    root.querySelectorAll('[data-pa]').forEach(el => el.oninput = () => { draft[el.dataset.pa] = el.value; });
    root.querySelectorAll('[data-pa-hour]').forEach(el => el.oninput = () => { draft.hours[Number(el.dataset.paHour)] = el.value; });
    root.querySelectorAll('[data-pa-social]').forEach(el => el.oninput = () => { draft.social_links[el.dataset.paSocial] = el.value; });

    root.querySelector('#pa-save-basics')?.addEventListener('click', () => saveUpdates({
      tagline: draft.tagline.trim(),
      description: draft.description.trim(),
      seo_description: draft.seo_description.trim(),
      phone: draft.phone.trim(),
      email: draft.email.trim(),
      address: draft.address.trim(),
      zip: draft.zip.trim(),
      city: draft.city.trim(),
      hours: draft.hours.map(h => h.trim()),
      social_links: Object.fromEntries(Object.entries(draft.social_links).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v)),
    }));

    root.querySelectorAll('[data-pa-design]').forEach(b => b.onclick = () => { draft.template_id = Number(b.dataset.paDesign); msg = null; render(); });
    const picker = root.querySelector('#pa-accent-picker');
    const hex = root.querySelector('#pa-accent-hex');
    if (picker && hex) {
      picker.oninput = () => { draft.accent_color = picker.value; hex.value = picker.value; };
      hex.oninput = () => { draft.accent_color = hex.value.trim(); if (/^#[0-9a-fA-F]{6}$/.test(draft.accent_color)) picker.value = draft.accent_color; };
    }
    root.querySelector('#pa-accent-reset')?.addEventListener('click', () => { draft.accent_color = ''; render(); });
    root.querySelector('#pa-save-design')?.addEventListener('click', () => saveUpdates({
      template_id: Number(draft.template_id) || 1,
      accent_color: draft.accent_color.trim() || null,
    }));

    root.querySelector('#pa-ann-active')?.addEventListener('change', e => { draft.announcement_active = e.target.checked; });
    root.querySelector('#pa-ann-text')?.addEventListener('input', e => { draft.announcement = e.target.value; });
    root.querySelector('#pa-save-ann')?.addEventListener('click', () => saveUpdates({
      announcement: draft.announcement.trim(),
      announcement_active: Boolean(draft.announcement_active),
    }));
    root.querySelectorAll('[data-pa-copy]').forEach(b => b.onclick = () => { copyIdx = Number(b.dataset.paCopy); render(); });
    root.querySelector('#pa-copy-btn')?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(root.querySelector('#pa-copy-box').value);
        msg = { ok: true, text: t('Texte copié !', 'Copied!') };
        render();
      } catch {}
    });
    root.querySelector('#pa-print-qr')?.addEventListener('click', () => {
      const w = window.open('', '_blank', 'width=600,height=780');
      if (!w) return;
      w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escape(slug)} QR</title><style>body{font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0}.poster{border:5px solid #0f172a;border-radius:24px;padding:40px;text-align:center}svg{width:260px;height:260px}</style></head><body><div class="poster"><h1>${escape(state.content?.name || slug)}</h1><p>${escape(t('Scannez pour visiter notre site', 'Scan to visit our website'))}</p>${qrSvg}<p><strong>${escape(liveUrl)}</strong></p></div><script>setTimeout(()=>window.print(),250)</script></body></html>`);
      w.document.close();
    });
    root.querySelector('#pa-camp-title')?.addEventListener('input', e => { newCamp.title = e.target.value; });
    root.querySelector('#pa-camp-channel')?.addEventListener('change', e => { newCamp.channel = e.target.value; });
    root.querySelector('#pa-camp-msg')?.addEventListener('input', e => { newCamp.message = e.target.value; });
    root.querySelector('#pa-add-camp')?.addEventListener('click', async () => {
      const title = newCamp.title.trim();
      if (!title) return;
      const next = [{ title, channel: newCamp.channel, status: 'active', message: newCamp.message.trim() }, ...draft.campaigns];
      draft.campaigns = next;
      newCamp = { title: '', channel: 'social', status: 'active', message: '' };
      await saveUpdates({ campaigns: next });
    });
    root.querySelectorAll('[data-pa-del-camp]').forEach(b => b.onclick = async () => {
      const next = draft.campaigns.filter((_, i) => i !== Number(b.dataset.paDelCamp));
      draft.campaigns = next;
      await saveUpdates({ campaigns: next });
    });
  }

  return loadAdmin().catch(() => renderLogin());
}
