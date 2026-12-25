// IDs match restaurant_ops.templates. Both preview and deployed stores use this registry.
const templates = new Map([[1, () => import('./pos_view.js?v=admin1')]]);
export async function renderRegister(root, store, categories, items, client, demo = false, options = {}) {
  const load = templates.get(store.template_id);
  if (!load) throw new Error('Unsupported POS template');
  const { renderPosView } = await load();
  return renderPosView(root, store, categories, items, client, demo, options);
}

// Website layouts are independent of POS layouts. Only the current tenant supplies content.
const DESIGN_KEYS = { 1: 'classic', 2: 'noir', 3: 'fresh', 4: 'terracotta' };
const storefrontEntry = {
  css: new URL('./storefront.css?v=designs1', import.meta.url),
  load: () => import('./menu_view.js?v=designs1'),
};
const websites = new Map([
  [1, storefrontEntry],
  [2, storefrontEntry],
  [3, storefrontEntry],
  [4, storefrontEntry],
]);
export function hasLayout(web, id) { return (web ? websites : templates).has(id); }
export async function renderWebsite(root, store, categories, items, client) {
  const tplId = Number(store.website_template_id) || 1;
  const layout = websites.get(tplId) || websites.get(1);
  if (!layout) throw new Error('Unsupported website template');
  store._designKey = DESIGN_KEYS[tplId] || 'classic';
  const sheet = document.createElement('link');
  sheet.rel = 'stylesheet';
  sheet.href = layout.css;
  document.head.appendChild(sheet);
  const { renderMenuView } = await layout.load();
  return renderMenuView(root, store, categories, items, client);
}
