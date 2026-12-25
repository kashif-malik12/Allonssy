// Shared Shopify-style theme presets, typography pairings, and section schemas.
// Used identically by the Theme Customizer (site_admin.js) and the live storefront (storefront.js).

export const THEME_PRESETS = [
  { id: 1, key: 'classic', name: 'Standard #1', fr: 'Éditorial chaleureux · Serif & crème', en: 'Warm editorial · Serif on cream', accent: '#993721', paper: '#f9f5eb', surface: '#fffdf6', ink: '#25241c', fontPair: 'editorial', radius: 'sharp', heroLayout: 'split' },
  { id: 2, key: 'noir', name: 'Noir & Or', fr: 'Moderne sombre · Charbon & doré', en: 'Modern dark · Charcoal & warm gold', accent: '#d4a24c', paper: '#121210', surface: '#1b1a16', ink: '#f6f2e8', fontPair: 'editorial', radius: 'rounded', heroLayout: 'full' },
  { id: 3, key: 'fresh', name: 'Fresh Market', fr: 'Frais & lumineux · Émeraude épuré', en: 'Crisp & bright · Botanical emerald', accent: '#0f766e', paper: '#f5fbf9', surface: '#ffffff', ink: '#102926', fontPair: 'modern', radius: 'soft', heroLayout: 'split' },
  { id: 4, key: 'terracotta', name: 'Street Flame', fr: 'Street-food audacieux · Orange & safran', en: 'Bold street food · Saffron & orange', accent: '#ea580c', paper: '#fffaf3', surface: '#ffffff', ink: '#1c1410', fontPair: 'modern', radius: 'rounded', heroLayout: 'full' },
  { id: 5, key: 'luxe', name: 'Minimal Luxe', fr: 'Haut de gamme · Ivoire & espresso', en: 'Minimal luxury · Ivory & espresso', accent: '#3f2e21', paper: '#faf8f4', surface: '#ffffff', ink: '#1a1613', fontPair: 'classic', radius: 'sharp', heroLayout: 'centered' },
  { id: 6, key: 'ocean', name: 'Ocean Fresh', fr: 'Moderne café · Bleu océan & blanc', en: 'Modern café · Coastal navy & sky', accent: '#0369a1', paper: '#f4f9fc', surface: '#ffffff', ink: '#0c2334', fontPair: 'display', radius: 'rounded', heroLayout: 'split' },
];

export const FONT_PAIRS = [
  { id: 'editorial', label: 'Editorial Serif', display: '"DM Serif Display", Georgia, serif', body: '"DM Sans", system-ui, sans-serif' },
  { id: 'modern', label: 'Modern Sans', display: '"Plus Jakarta Sans", system-ui, sans-serif', body: '"Plus Jakarta Sans", system-ui, sans-serif' },
  { id: 'display', label: 'Bold Display', display: '"Fraunces", Georgia, serif', body: '"Inter", system-ui, sans-serif' },
  { id: 'classic', label: 'Classic Luxe', display: '"Playfair Display", Georgia, serif', body: '"Lato", system-ui, sans-serif' },
];

export const RADIUS_MAP = { sharp: '6px', rounded: '14px', soft: '24px' };

export function defaultSectionsConfig() {
  return [
    { id: 'hero', type: 'hero', enabled: true, title: '', subtitle: '', cta_label: '', badge: '' },
    {
      id: 'trust_bar',
      type: 'trust_bar',
      enabled: false,
      items: [
        { icon: '🔥', title: 'Fait maison', text: 'Préparé à la commande' },
        { icon: '⏱️', title: 'Retrait rapide', text: 'Prêt en ~20 min' },
        { icon: '💳', title: '0% commission', text: 'Paiement direct au comptoir' },
      ],
    },
    { id: 'featured', type: 'featured', enabled: false, title: 'Nos best-sellers', subtitle: 'Les favoris de nos clients', limit: 4 },
    { id: 'menu', type: 'menu', enabled: true, layout: 'grid', show_images: true, show_descriptions: true },
    { id: 'promo_banner', type: 'promo_banner', enabled: false, badge: 'Offre limitée', title: '-10% sur votre prochaine commande', subtitle: 'Commandez directement en ligne et profitez de nos meilleurs tarifs.', cta_label: 'Commander maintenant', cta_url: '#menu', promo_code: '' },
    { id: 'about', type: 'about', enabled: false, title: 'Notre histoire', text: 'Des ingrédients frais sélectionnés chaque matin pour vous offrir une cuisine authentique et généreuse.' },
    {
      id: 'testimonials',
      type: 'testimonials',
      enabled: false,
      title: 'Avis de nos clients',
      items: [
        { name: 'Sophie M.', rating: 5, text: 'Toujours frais, rapide et délicieux. Mon adresse préférée du quartier !' },
        { name: 'Karim B.', rating: 5, text: 'Super pratique de commander en ligne et de récupérer sans attente.' },
        { name: 'Julien R.', rating: 5, text: 'Accueil chaleureux et portions généreuses. Je recommande à 100%.' },
      ],
    },
    {
      id: 'faq',
      type: 'faq',
      enabled: false,
      title: 'Questions fréquentes',
      items: [
        { q: 'Comment fonctionne le retrait sur place ?', a: 'Commandez en ligne, choisissez votre horaire et réglez directement au comptoir.' },
        { q: 'Proposez-vous des options végétariennes ?', a: 'Oui, plusieurs plats et salades sont disponibles dans notre carte.' },
      ],
    },
    { id: 'newsletter', type: 'newsletter', enabled: false, title: 'Rejoignez le Club VIP', subtitle: 'Recevez nos offres exclusives, nouveaux plats et codes promo en avant-première.', cta_label: 'S’inscrire', placeholder: 'votre@email.com' },
    { id: 'contact', type: 'contact', enabled: true },
  ];
}

export function resolveThemeSettings(store) {
  const preset = THEME_PRESETS.find(p => p.id === Number(store.website_template_id)) || THEME_PRESETS[0];
  const raw = store.theme_settings && typeof store.theme_settings === 'object' ? store.theme_settings : {};
  const hexOk = v => /^#[0-9a-fA-F]{6}$/.test(String(v || '').trim());
  return {
    preset,
    accent: hexOk(store.accent_color) ? store.accent_color.trim() : (hexOk(raw.accent) ? raw.accent.trim() : preset.accent),
    paper: hexOk(raw.paper) ? raw.paper.trim() : preset.paper,
    surface: hexOk(raw.surface) ? raw.surface.trim() : preset.surface,
    ink: hexOk(raw.ink) ? raw.ink.trim() : preset.ink,
    fontPair: FONT_PAIRS.some(f => f.id === raw.font_pair) ? raw.font_pair : preset.fontPair,
    radius: RADIUS_MAP[raw.radius] ? raw.radius : preset.radius,
    buttonStyle: ['solid', 'pill', 'outline'].includes(raw.button_style) ? raw.button_style : 'solid',
    headerStyle: ['sticky', 'glass', 'centered'].includes(raw.header_style) ? raw.header_style : 'sticky',
    heroLayout: ['split', 'full', 'centered'].includes(raw.hero_layout) ? raw.hero_layout : preset.heroLayout,
    heroOverlay: Number.isFinite(Number(raw.hero_overlay)) ? Math.max(0, Math.min(85, Number(raw.hero_overlay))) : 55,
    announcementTicker: Boolean(raw.announcement_ticker),
    customAccent: hexOk(store.accent_color) ? store.accent_color.trim() : '',
    rawCustomPaper: hexOk(raw.paper) ? raw.paper.trim() : '',
    rawCustomSurface: hexOk(raw.surface) ? raw.surface.trim() : '',
    rawCustomInk: hexOk(raw.ink) ? raw.ink.trim() : '',
  };
}

export function resolveSections(store) {
  const defaults = defaultSectionsConfig();
  const saved = Array.isArray(store.sections_config) && store.sections_config.length > 0
    ? store.sections_config
    : null;
  if (!saved) return defaults;
  const byId = new Map(defaults.map(d => [d.id, d]));
  const merged = saved
    .filter(s => s && typeof s === 'object' && s.id)
    .map(s => ({ ...(byId.get(s.id) || {}), ...s }));
  for (const def of defaults) {
    if (!merged.some(s => s.id === def.id)) merged.push(def);
  }
  return merged;
}
