// The gate discloses no store details. Menu and checkout also enforce access in Postgres.
export async function enterPreview(root, client, slug, pos) {
  const {data:state,error}=await client.rpc('restaurant_preview_gate',{p_slug:slug,p_pos:pos});
  if(error) throw error;
  if(client.codePreview && (state==='locked'||(pos&&state==='live'))){client.clearTest();location.reload();return false;}
  if((state==='live'&&!pos)||state==='test')return state;
  const live=state==='live';
  if(!state) return 'missing';
  const en=(localStorage.getItem('preview_locale')||navigator.language).startsWith('en');
  const t=(fr,english)=>en?english:fr;
  document.documentElement.lang=en?'en':'fr';
  document.title=live?t('Caisse · Allonssy','POS · Allonssy'):state==='locked'?t('Test privé · Allonssy','Private test · Allonssy'):t('Accès désactivé','Access disabled');
  const meta=document.createElement('meta');
  meta.name='robots'; meta.content='noindex,nofollow';document.head.appendChild(meta);
  root.innerHTML=`<main class="m-auto w-full max-w-md px-5 py-10">
    <section class="rounded-3xl border border-slate-200 bg-white p-7 shadow-lg">
     <header class="flex items-center justify-between mb-8"><strong class="text-xl text-teal-800">Allonssy</strong><button id="language" class="rounded-full border px-3 py-1 text-sm font-bold">${en?'FR':'EN'}</button></header>
     <div id="panel"></div>
    </section></main>`;
  root.querySelector('#language').onclick=()=>{localStorage.setItem('preview_locale',en?'fr':'en');location.reload();};
  const panel=root.querySelector('#panel');
  if(state==='closed'){
    panel.textContent=pos?t('Caisse désactivée','POS disabled'):t('Site temporairement fermé','Website temporarily closed');
    return false;
  }
  const field='block mt-2 w-full rounded-xl border border-slate-300 p-3 font-normal';
  panel.innerHTML=`<span class="text-xs font-bold uppercase tracking-widest text-teal-700">${pos?t('Caisse','POS'):t('Site du restaurant','Restaurant website')} · ${live?t('RÉEL','LIVE'):'TEST'}</span>
    <h1 class="text-2xl font-bold mt-2">${live?t('Connexion propriétaire','Owner login'):t('Accès au test','Test access')}</h1>
    ${live?'':`<div class="mt-5 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 text-sm font-bold">
      <button id="owner" class="rounded-lg py-3">${t('Propriétaire','Owner login')}</button>
      <button id="code" class="rounded-lg py-3">${t('Code test','Test code')}</button>
    </div>`}
    <form class="mt-5 space-y-4 text-sm font-semibold"></form>`;
  const form=panel.querySelector('form');
  let busy=false;
  return new Promise(resolve=>{
    function draw(useCode){
      if(busy)return;
      if(!live){
        for(const key of ['owner','code']){
          const active=(key==='code')===useCode;
          const tab=panel.querySelector('#'+key);
          tab.setAttribute('aria-pressed',String(active));
          tab.className='rounded-lg py-3 '+(active?'bg-white shadow text-teal-800':'text-slate-500');
        }
      }
      form.innerHTML=`${useCode?`
        <p class="font-normal text-slate-600">${t('Ce code permanent reste valable jusqu’à sa modification sur le serveur.','This permanent code stays valid until changed on the backend.')}</p>
        <label class="block">${t('Code test','Test code')}<input type="password" class="${field}" name="code" autocomplete="off" maxlength="12" minlength="12" required></label>`:`
        <p class="font-normal text-slate-600">${t('Connectez-vous avec votre compte Allonssy.','Sign in with your Allonssy account.')}</p>
        <label class="block">${t('E-mail Allonssy','Allonssy email')}<input class="${field}" type="email" name="email" autocomplete="username" required></label>
        <label class="block">${t('Mot de passe','Password')}<input class="${field}" type="password" name="password" autocomplete="current-password" required></label>`}
        <p role="alert" class="text-red-700"></p>
        <button type="submit" class="w-full bg-teal-800 text-white rounded-xl py-3 font-bold disabled:opacity-50">${live?t('Ouvrir la caisse','Open POS'):t('Ouvrir le test','Open test')}</button>`;
      form.onsubmit=async event=>{
        event.preventDefault();
        if(busy)return;
        const button=form.querySelector('button'),message=form.querySelector('[role=alert]');
        busy=button.disabled=true;message.textContent='';
        let signedIn=false;
        try{
          if(useCode){
            const {data,error}=await client.rpc('restaurant_code_login',{p_slug:slug,p_pos:pos,p_code:form.elements.code.value.trim()});
            if(error||!data)throw Error('Denied');
            sessionStorage.setItem('test-access:'+slug,data);
            location.reload();return;
          }
          const {error}=await client.auth.signInWithPassword({email:form.elements.email.value.trim(),password:form.elements.password.value});
          if(error)throw error;
          signedIn=true;
          const reply=live?await client.rpc('restaurant_live_pos_access',{p_slug:slug}):await client.rpc('restaurant_preview_unlock',{p_slug:slug,p_code:null});
          if(reply.error||reply.data!==true)throw Error('Denied');
          if(live){client.liveOwner=true;resolve('live');}else location.reload();
        }catch{
          if(signedIn)await client.auth.signOut({scope:'local'}).catch(()=>{});
          message.textContent=useCode?t('Code incorrect. Après cinq erreurs, attendez une minute.','Invalid code. After five incorrect attempts, wait one minute.'):t('Vérifiez votre compte propriétaire Allonssy.','Check your Allonssy owner login.');
          busy=button.disabled=false;
        }finally{
          const secret=useCode?form.elements.code:form.elements.password;
          if(secret)secret.value='';
        }
      };
    }
    if(!live){
      panel.querySelector('#owner').onclick=()=>draw(false);
      panel.querySelector('#code').onclick=()=>draw(true);
    }
    draw(false);
  });
}
