// IDs match restaurant_ops.templates. Both preview and deployed stores use this registry.
const templates = new Map([[1, () => import('./pos_view.js?v=menus14')]]);
export async function renderRegister(root,store,categories,items,client,demo=false) {
  const load=templates.get(store.template_id);
  if(!load)throw new Error('Unsupported POS template');
  const {renderPosView}=await load();
  return renderPosView(root,store,categories,items,client,demo);
}

// Website layouts are independent of POS layouts. Only the current tenant supplies content.
const websites=new Map([[1,{
  css:new URL('./storefront.css?v=20261209-categories',import.meta.url),
  load:()=>import('./menu_view.js?v=guest10')
}]]);
export function hasLayout(web,id){return (web?websites:templates).has(id);}
export async function renderWebsite(root,store,categories,items,client){
  const layout=websites.get(store.website_template_id);
  if(!layout)throw new Error('Unsupported website template');
  const sheet=document.createElement('link');
  sheet.rel='stylesheet';
  sheet.href=layout.css;
  document.head.appendChild(sheet);
  const {renderMenuView}=await layout.load();
  return renderMenuView(root,store,categories,items,client);
}
