import { renderRegister,renderWebsite,hasLayout } from './templates.js?v=market2';
import { initErrorMonitoring } from './consent_and_errors.js?v=market2';


async function initApp() {
  const appContainer = document.getElementById('app');

  const { pathname, search, hash, hostname } = window.location;
  const isAdminPortal = /\/admin\/?$/.test(pathname);
  const requestedTab = new URLSearchParams(search).get('tab');
  const isPos = /\/pos\/?$/.test(pathname) || isAdminPortal;
  const guest=hostname==='web-preview.allonssy.com'&&(new URLSearchParams(search).has('customer')||hash.startsWith('#guest='));
  if(guest&&isPos){appContainer.textContent='Lien invalide · Invalid link';return;}
  if (!guest && hash === '#pos' && !isPos) {
    window.location.replace(new URL('./pos' + search, window.location.href));
    return;
  }
  window.addEventListener('hashchange', () => {
    if (!guest && !isPos && window.location.hash === '#pos') {
      window.location.replace(new URL('./pos' + search, window.location.href));
    }
  });

  const tenantHost = hostname.match(/^([a-z0-9-]+)\.allonssy\.com$/i)?.[1];
  const slug = tenantHost && !['www', 'app', 'supabase'].includes(tenantHost)
    ? tenantHost.toLowerCase()
    : new URLSearchParams(search).get('store') || 'royalfood';

  try {
    // Bare demo links share browser storage. Paired links also work on different devices.
    if(hostname==='pos-preview.allonssy.com'&&!/^#demo=[0-9a-f]{32}$/.test(hash)&&!sessionStorage.getItem('bistro-demo-'+(new URLSearchParams(search).get('template')||'1'))){
      location.replace('https://web-preview.allonssy.com/pos'+search);return;
    }
    const webDemo=hostname==='web-preview.allonssy.com'&&!isPos;
    if (hostname==='web-preview.allonssy.com'||hostname==='pos-preview.allonssy.com') {
      const id=Number(new URLSearchParams(search).get('template')||'1');
      if (!hasLayout(webDemo,id)) {
        appContainer.textContent = 'Modèle indisponible · Template unavailable';
        return;
      }
      document.title='Allonssy · '+(webDemo?'Website':'POS')+' · Standard #'+id+' · Demo';
      const robots=document.createElement('meta');
      robots.name='robots'; robots.content='noindex,nofollow';document.head.appendChild(robots);
      const {preview}=await import('./preview.js?v=menus8');
      const {demoPair}=await import('./demo_pair.js?v=guest9');
      const {supabase:api}=await import('./supabase.js?v=channels4');
      import('./consent_and_errors.js?v=market2').then(m => m.initErrorMonitoring({ source: isPos ? 'pos_demo' : 'storefront_demo', storeSlug: slug, supabase: api })).catch(() => {});
      const pair=await demoPair(appContainer,webDemo,id,api,guest);
      if(!pair)return;
      const sample=preview(id,pair);
      await sample.client.catalog.refresh();
      Object.assign(sample,sample.client.catalog.snapshot(webDemo));
      if(webDemo){
        await renderWebsite(appContainer,sample.store,sample.categories,sample.items,sample.client);
        return;
      }
      await renderRegister(appContainer,sample.store,sample.categories,sample.items,sample.client,true);
      return;
    }
    const {supabase}=await import('./supabase.js?v=channels4');
    const {enterPreview}=await import('./private_test.js?v=channels4');
    let gate;
    if(supabase.adminPreview){
      const {data,error}=await supabase.rpc('restaurant_preview_gate',{p_slug:slug,p_pos:isPos});
      if(error||data!=='test'){
        appContainer.innerHTML='<section class="m-auto p-8 text-center"><h2 class="font-bold text-xl">Test indisponible · Test unavailable</h2><p class="my-4">Vérifiez votre connexion administrateur et le mode test.<br>Check your admin sign-in and the restaurant’s test settings.</p><a class="text-teal-700 underline" href="/adminlive">Administration</a></section>';
        return;
      }
      gate=data;
    }else gate=await enterPreview(appContainer,supabase,slug,isPos);
    if(!gate)return;
    // 2. Fetch Store Details
    const { data: store, error: storeError } = await supabase
      .from('restaurant_stores')
      .select('id,slug,name,description,address,city,postal_code,phone,banner_url,logo_url,currency,is_active,accepting_orders,estimated_pickup_minutes,is_test_mode,website_test_mode,pos_enabled,website_enabled,template_id,website_template_id')
      .eq('slug', slug)
      .eq('is_active', true)
      .single();

    if (storeError || !store) {
      appContainer.innerHTML = `
        <div class="flex-1 flex flex-col items-center justify-center p-6 text-center">
          <div class="w-16 h-16 bg-red-100 text-red-600 rounded-full flex items-center justify-center mb-4 text-2xl font-bold">!</div>
          <h2 class="text-xl font-bold text-slate-800">Restaurant Introuvable</h2>
          <p class="text-sm text-slate-500 max-w-sm mt-1">Le restaurant associé à l'adresse <strong>"${String(slug).replace(/[^a-zA-Z0-9_-]/g, "")}"</strong> n'existe pas ou n'est pas encore activé.</p>
          <a href="https://allonssy.com" class="mt-4 inline-block text-xs font-bold text-orange-600 hover:underline">← Découvrir Allonssy</a>
        </div>
      `;
      return;
    }

    const posTest=store.is_test_mode;
    const webTest=store.website_test_mode;
    if(!isPos){
      store.is_test_mode=webTest;
      if(webTest!==posTest||!store.pos_enabled)store.accepting_orders=false;
    }
    if(store.is_test_mode !== (gate==='test')){location.reload();return;}
    if(supabase.adminPreview){
      const {data:allowed,error}=await supabase.rpc('restaurant_admin_test',{p_store:store.id,p_pos:isPos});
      if(error||allowed!==true){appContainer.textContent='Accès refusé · Access denied';return;}
    }
    const enabled = value => isPos ? value.pos_enabled : value.website_enabled;
    if (!enabled(store)) {
      document.title = store.name;
      appContainer.innerHTML = '<section class="m-auto p-8 text-center"><h2 class="text-xl font-bold"></h2><p></p></section>';
      appContainer.querySelector('h2').textContent = store.name;
      appContainer.querySelector('p').textContent = isPos ? 'Caisse désactivée · POS disabled' : 'Site temporairement fermé · Website temporarily closed';
      return;
    }
    // A changed channel or order mode requires a fresh session. Never silently switch a test checkout to live.
    let checking = false;
    async function checkChannel() {
      if (checking || document.hidden) return;
      checking = true;
      try {
        const {data: current, error} = await supabase.from('restaurant_stores')
          .select('website_enabled,pos_enabled,is_test_mode,website_test_mode,accepting_orders').eq('id',store.id).maybeSingle();
        if(store.is_test_mode){
          const {data:state,error:denied}=await supabase.rpc('restaurant_preview_gate',{p_slug:slug,p_pos:isPos});
          if(denied||state!=='test'){location.reload();return;}
        }
        if(store.is_test_mode && (error || !current || !enabled(current))){
          location.reload();return;
        }
        if (!error && (!current || !enabled(current) || current.is_test_mode !== posTest || current.website_test_mode !== webTest || (!isPos && current.pos_enabled!==store.pos_enabled))) {
          clearInterval(channelTimer);
          document.removeEventListener('visibilitychange',checkChannel);
          const dialog = document.createElement('dialog');
          dialog.className = 'm-auto p-8 rounded-xl text-center';
          dialog.innerHTML = '<p>Accès ou mode modifié. Rechargez la page pour continuer.<br>Access or mode changed. Reload to continue.</p><button class="mt-4 p-3 font-bold">Recharger · Reload</button>';
          dialog.addEventListener('cancel',e=>e.preventDefault());
          dialog.querySelector('button').onclick=()=>location.reload();
          document.body.appendChild(dialog);
          dialog.showModal();
        }
      } finally { checking = false; }
    }
    const channelTimer=setInterval(checkChannel,30000);
    document.addEventListener('visibilitychange',checkChannel);
    window.addEventListener('pageshow',checkChannel);
    if(store.is_test_mode){
      supabase.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT')location.reload();});
      if(!isPos){
        const banner=document.createElement('div');
        banner.className='bg-teal-900 text-white text-center text-sm px-3 py-2';
        banner.innerHTML='<strong>Test privé · Private test</strong> &nbsp; <button class="underline">Verrouiller · Lock</button>';
        banner.querySelector('button').onclick=async()=>{if(supabase.codePreview)return supabase.endTest();if(supabase.adminPreview)return supabase.exitPreview();await supabase.auth.signOut({scope:'local'});location.reload();};
        if(supabase.adminPreview){
          banner.querySelector('strong').textContent='Admin · Test';
          banner.querySelector('button').textContent='Retour · Back';
        }
        appContainer.before(banner);
      }
    }

    // Set page title & favicon
    document.title = isPos ? `${store.name} | Espace restaurant` : `${store.name} | Menu & commande en ligne`;
    if (isPos || store.is_test_mode) {
      const robots = document.createElement('meta');
      robots.name = 'robots';
      robots.content = 'noindex, nofollow';
      document.head.appendChild(robots);
    }
    if (isPos) {
      const manifest = document.createElement('link');
      manifest.rel = 'manifest';
      manifest.href = store.slug==='royalfood' ? './manifest.json' : './pos-manifest.json';
      document.head.appendChild(manifest);
    } else {

      if (store.seo_description || store.description) document.querySelector('meta[name="description"]').content = store.seo_description || store.description;
    }

    // 3. Router (Menu vs POS)
    async function loadCatalog(includeUnavailable = false) {
      let itemQuery = supabase
        .from('restaurant_items')
        .select('*')
        .eq('store_id', store.id)
        .order('sort_order', { ascending: true });
      if (!includeUnavailable) {
        itemQuery = itemQuery.eq('is_available', true);
      }

      const [{ data: freshCats, error: freshCatErr }, { data: freshItems, error: freshItemErr }] = await Promise.all([
        supabase
          .from('restaurant_categories')
          .select('*')
          .eq('store_id', store.id)
          .eq('is_active', true)
          .order('sort_order', { ascending: true }),
        itemQuery
      ]);
      if (freshCatErr) throw freshCatErr;
      if (freshItemErr) throw freshItemErr;
      return { cats: freshCats || [], items: freshItems || [] };
    }

    const { cats, items } = await loadCatalog(isPos);
    if (isPos) {
      const initialTab = isAdminPortal
        ? (requestedTab === 'marketing' ? 'marketing' : requestedTab === 'pos' ? 'counter_pos' : 'website_admin')
        : (requestedTab === 'marketing' ? 'marketing' : requestedTab === 'website' || requestedTab === 'design' ? 'website_admin' : null);
      const initialSection = requestedTab === 'design' ? 'design' : 'basics';
      await renderRegister(appContainer, store, cats, items, supabase, false, { initialTab, initialSection });
    } else {
      await renderWebsite(appContainer,store,cats,items,supabase);
      if(webTest!==posTest||!store.pos_enabled){
        const note=document.createElement('div');
        note.className='bg-amber-100 text-amber-950 text-center px-3 py-2 text-sm';
        note.textContent='Menu uniquement · Commandes en ligne suspendues / Menu only · Online orders paused';
        appContainer.before(note);
      }
      if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
    }

  } catch (err) {
    console.error('App init failed:', err);
    appContainer.innerHTML = `
      <div class="flex-1 flex flex-col items-center justify-center p-6 text-center">
        <h2 class="text-lg font-bold text-slate-800">Erreur de connexion</h2>
        <p class="text-xs text-slate-500 mt-1">Impossible de charger le menu. Veuillez vérifier votre connexion.</p>
        <button onclick="location.reload()" class="mt-4 px-4 py-2 bg-orange-600 text-white rounded-xl text-xs font-bold shadow">Réessayer</button>
      </div>
    `;
  }
}

initApp();
