// The link fragment pairs two independent demo clients. Menu edits and tickets stay in this presentation.
export async function demoPair(root, web, template, api, guest=false) {
  const params=new URLSearchParams(location.hash.slice(1));
  const slot=(guest?'bistro-customer-':'bistro-demo-')+template;
  const valid=value=>/^[0-9a-f]{32}$/.test(value||'');
  let room=params.get('demo');
  if(guest){
    room=params.get('guest')??sessionStorage.getItem(slot);
    if(!web||!/^[a-f0-9]{64}$/.test(room||'')){
      root.textContent='Lien client invalide · Invalid customer link';
      return null;
    }
    sessionStorage.setItem(slot,room);
    if(params.has('guest'))history.replaceState(null,'',location.pathname+'?template='+template+'&customer=1');
  } else if (valid(room)) {
    sessionStorage.setItem(slot,room);
    history.replaceState(null,'',location.pathname+location.search);
  } else {
    room=sessionStorage.getItem(slot)||localStorage.getItem(slot);
    if(!valid(room)) {
      room=crypto.randomUUID().replaceAll('-','');
      localStorage.setItem(slot,room);
    }
    sessionStorage.setItem(slot,room);
  }
  const link=website=>'https://'+(website?'web-preview.allonssy.com/':'pos-preview.allonssy.com/pos')+'?template='+template+'#demo='+room;
  const en=localStorage.getItem('allonssy_lang')==='en'||(!localStorage.getItem('allonssy_lang')&&navigator.language.startsWith('en'));
  const t=(fr,english)=>en?english:fr;
  const indicator=document.createElement('span');
  indicator.setAttribute('role','status');
  if(guest){
    indicator.className='fixed bottom-4 left-1/2 -translate-x-1/2 z-50 rounded-xl bg-teal-900 text-white text-sm empty:hidden';
    root.before(indicator);
  }else{
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(room));
  const token=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
  const customerLink='https://web-preview.allonssy.com/?template='+template+'&customer=1#guest='+token;
  const bar=document.createElement('div');
  bar.className='flex flex-wrap shrink-0 items-center justify-center gap-x-4 gap-y-1 px-3 py-2 text-xs bg-teal-900 text-white font-semibold';
  bar.innerHTML=`<span>Demo · ${room.slice(0,6).toUpperCase()}</span>
    <a class="underline" href="${link(!web)}" target="_blank" rel="noopener noreferrer">${web?t('Ouvrir la caisse ↗','Open POS ↗'):t('Ouvrir le site ↗','Open website ↗')}</a>
    <button class="underline" data-copy>${t('Copier le lien client','Copy customer link')}</button>
    ${web?'':'<button class="underline" data-reset>'+t('Réinitialiser','Reset demo')+'</button>'}
    `;
  root.before(bar);
  bar.appendChild(indicator);
  bar.querySelector('[data-copy]').onclick=async e=>{
    const button=e.currentTarget;
    try{
      await navigator.clipboard.writeText(customerLink);
      const text=button.textContent;
      button.textContent=t('Copié','Copied');
      setTimeout(()=>button.textContent=text,1800);
    }catch{window.prompt(t('Lien client','Customer link'),customerLink);}
  };
  if(!web)bar.querySelector('[data-reset]').onclick=async()=>{
    if(!confirm(t('Rétablir la carte initiale et effacer les commandes de cette démo ?','Restore the sample menu and clear this demo’s orders?')))return;
    await menu('reset');location.reload();
  };
  }
  async function send(action,payload={}){
    try{
      const {data,error}=await api.rpc('restaurant_demo_orders',{p_room:room,p_action:action,p_payload:payload});
      if(error)throw error;
      if(!timer)indicator.textContent='';
      return data;
    }catch(e){
      indicator.textContent=e?.message==='Reset demo orders'?t('Démo pleine · Réinitialisez la caisse','Demo full · Reset on POS'):t('Connexion interrompue','Connection interrupted');
      throw e;
    }
  }
  let timer;
  function notice(fr,en){
    clearTimeout(timer);
    indicator.textContent=t(fr,en);
    timer=setTimeout(()=>{timer=null;indicator.textContent='';},3500);
  }
  async function menu(action,payload={}){
    const {data,error}=await api.rpc('restaurant_demo_menu',{p_room:room,p_action:action,p_payload:payload});
    if(error){
      notice('Échec de synchronisation · Actualisez','Sync failed · Refresh');
      if(error.message==='Demo menu changed')throw Error(t('Carte modifiée · Actualisez','Menu changed · Refresh and retry'));
      throw error;
    }
    return data;
  }
  return guest?{guest,send,menu,notice}:{guest,send,link,menu,notice};
}
