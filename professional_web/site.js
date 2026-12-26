import {themes,specialties} from './themes.js?v=1';
const root=document.querySelector('#root'),url=new URL(location.href);
const slug=location.hostname.split('.')[0].slice(4),demo=slug==='preview';
const customerDemo=demo&&url.searchParams.has('demo');
const incoming=new URLSearchParams(location.hash.slice(1)).get('pass');
if(location.hash)history.replaceState(null,'',url.pathname+url.search);
const en=(url.searchParams.get('lang')||localStorage.getItem('pro-lang')||navigator.language).startsWith('en');
const t=(fr,english)=>en?english:fr;
document.documentElement.lang=t('fr','en');
const escape=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const lang='<button class="lang" id="lang">'+t('EN','FR')+'</button>';
function navigate(key,value){
 url.hash='';url.searchParams.set(key,value);
 if(key==='lang')localStorage.setItem('pro-lang',value);
 location.assign(url.href);
}
let api;
root.onclick=async event=>{
 if(event.target.id==='lang')navigate('lang',t('en','fr'));
 if(event.target.id==='exit'){
   sessionStorage.removeItem('pro-pass');
   await api.auth.signOut({scope:'local'}).catch(()=>{});
   location.reload();
 }
};
function picture(encoded,alt,cls){
 const type=encoded.startsWith('iVBOR')?'png':'jpeg';
 return '<img class="'+cls+'" alt="'+escape(alt)+'" src="data:image/'+type+';base64,'+escape(encoded)+'">';
}
function opening(hours=[]){
 const names=t(['Lundi','Mardi','Mercredi','Jeudi','Vendredi','Samedi','Dimanche'],['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday']);
 const rows=hours.map((value,i)=>value?'<div><dt>'+names[i]+'</dt><dd>'+escape(value)+'</dd></div>':'').join('');
 return rows?'<div class="hours"><h3>'+t('Horaires','Opening hours')+'</h3><dl>'+rows+'</dl></div>':'';
}
function portfolio(photos=[],name){
 if(!photos.length)return '';
 return '<section><h2>'+t('Nos réalisations','Our work')+'</h2><div class="portfolio">'+photos.map((src,i)=>
   '<button type="button" data-photo="'+i+'">'+picture(src,name+' · '+t('Réalisation','Work')+' '+(i+1),'work')+'</button>').join('')+
   '</div><dialog id="viewer"><form method="dialog"><button autofocus>'+t('Fermer','Close')+' ×</button></form><img alt=""></dialog></section>';
}
function show(data){
 const a=Object.hasOwn(themes,data.category)?themes[data.category]:['Professionnel','Professional','#185e53','#dcece3','','Appeler','Call',themes.b2b_industry[7]];
 const designMap={1:'editorial',2:'modern',3:'botanical',4:'studio',5:'luxe',6:'ocean'};
 document.documentElement.dataset.design=designMap[Number(data.template_id)]||'editorial';
 const customAccent=/^#[0-9a-fA-F]{6}$/.test(String(data.accent_color||'').trim())?String(data.accent_color).trim():'';
 document.documentElement.style.setProperty('--accent',customAccent||a[2]);
 document.documentElement.style.setProperty('--tint',a[3]);
 const label=specialties[data.specialty]?.split?.('|')[+en]||a[+en];
 const name=data.name||label;
 const address=[data.address,data.zip,data.city].filter(Boolean).join(' ');
 const phone=(data.phone||'').replace(/[^+0-9]/g,'');
 const services=(data.services||[]).filter(s=>s.name||s.text);
 document.title=name+' · '+label;
 const choices=customerDemo?'':Object.entries(themes).map(([k,v])=>'<option value="'+k+'" '+(data.category===k?'selected':'')+'>'+escape(v[+en])+'</option>').join('');
 const bar=customerDemo?'':demo?'<div class="bar"><strong>'+t('Démo · Modèle','Demo · Standard')+' #1</strong><select id="theme" aria-label="'+t('Métier','Profession')+'">'+choices+'</select></div>':data.state==='test'?'<div class="bar">'+t('Test privé','Private test')+'<button id="exit">'+t('Quitter','Sign out')+'</button></div>':'';
 const directions=address?'<a target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(address)+'">'+t('Itinéraire','Directions')+' ↗</a>':'';
 const cta=phone?(demo?'<button class="cta" id="example">'+a[en?6:5]+' ↗</button>':'<a class="cta" href="tel:'+phone+'">'+a[en?6:5]+' ↗</a>'):'';
 const ann=data.announcement_active&&String(data.announcement||'').trim()?'<div class="announce" role="status">'+escape(data.announcement)+'</div>':'';
 const soc=data.social_links&&typeof data.social_links==='object'?data.social_links:{};
 const socLinks=[['Instagram',soc.instagram],['Facebook',soc.facebook],['TikTok',soc.tiktok],['WhatsApp',soc.whatsapp?(String(soc.whatsapp).startsWith('http')?soc.whatsapp:'https://wa.me/'+String(soc.whatsapp).replace(/[^\d]/g,'')):''],['Google Maps',soc.google_maps],['Web',soc.website]].filter(([,u])=>u&&/^https?:\/\//.test(u));
 const socHtml=socLinks.length?'<div class="socials">'+socLinks.map(([l,u])=>'<a target="_blank" rel="noopener noreferrer" href="'+escape(u)+'">'+l+' ↗</a>').join('')+'</div>':'';
 const tagline=String(data.tagline||'').trim();
 root.innerHTML=ann+bar+`<nav><div class="brand">${data.logo?picture(data.logo,name,'logo'):'<b>'+escape(name.charAt(0))+'</b>'}<p>${escape(name)}</p></div>${lang}</nav>
 <div class="hero"><div>
 <div class="eyebrow">${escape([label,data.city].filter(Boolean).join(' · '))}</div>
 <h1>${escape(name)}</h1>
 ${tagline?`<p class="lead" style="font-weight:700;margin-bottom:10px">${escape(tagline)}</p>`:''}<p class="lead">${escape(data.description)}</p>
 <div class="actions">${cta}${services.length?'<a href="#services">'+t('Nos services','Our services')+' ↓</a>':directions}</div></div>
 <aside><svg viewBox="0 0 120 120" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="${a[7]}"/></svg>
 <h3>${escape(label)}</h3><p>${escape(address)}</p>
 ${phone?(demo?'<p>'+escape(data.phone)+'</p>':'<a href="tel:'+phone+'">'+escape(data.phone)+'</a>'):''}
 ${data.email?'<a class="mail" href="mailto:'+encodeURIComponent(data.email).replace('%40','@')+'">'+escape(data.email)+'</a>':''}
 ${directions}${opening(data.hours)}</aside></div>
 ${services.length?`<section id="services"><h2>${t('Nos services','Our services')}</h2><div class="grid">${services.map((s,i)=>`<article><div class="eyebrow">${String(i+1).padStart(2,'0')}</div><h3>${escape(s.name)}</h3><p>${escape(s.text)}</p></article>`).join('')}</div></section>`:''}
 ${portfolio(data.photos,name)}
 ${!demo ? `<section id="quote" style="margin-top:34px;background:#fff;border:1px solid #0f172a18;border-radius:18px;padding:24px;box-shadow:0 12px 30px #0f172a0a">
   <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px">
     <span style="background:#dcfce7;color:#166534;font-size:11px;font-weight:800;padding:4px 10px;border-radius:999px">⚡ ${t('Réponse moyenne < 2h','Avg. reply < 2h')}</span>
     ${data.siret ? `<span style="background:#e0f2fe;color:#075985;font-size:11px;font-weight:800;padding:4px 10px;border-radius:999px">✓ SIRET ${escape(data.siret)}</span>` : ''}
     ${data.has_decennale ? `<span style="background:#fef3c7;color:#92400e;font-size:11px;font-weight:800;padding:4px 10px;border-radius:999px">🛡️ ${t('Garantie décennale','Decennial insured')}</span>` : ''}
   </div>
   <h2 style="margin:0 0 6px">${t('Demander un devis ou un rendez-vous','Request a quote or booking')}</h2>
   <p style="margin:0 0 14px;color:#475569;font-size:14px">${t('Décrivez votre besoin ou choisissez un créneau — réponse directe sans commission.','Describe your request or pick a preferred slot — direct reply with zero commission.')}</p>
   <form id="pro-lead-form" style="display:grid;gap:10px;max-width:640px">
     <div style="display:flex;gap:8px;flex-wrap:wrap">
       <label style="flex:1;min-width:140px;font-size:12px;font-weight:700">${t('Type','Request type')}<select name="kind" style="width:100%;margin-top:4px;padding:10px;border:1px solid #cbd5e1;border-radius:10px;font-size:14px"><option value="quote">${t('Demande de devis','Quote request')}</option><option value="booking">${t('Rendez-vous','Appointment booking')}</option></select></label>
       <label style="flex:1;min-width:140px;font-size:12px;font-weight:700">${t('Créneau souhaité','Preferred slot')}<input name="slot" placeholder="${t('Ex: Mardi matin / 14h','e.g. Tue morning / 2pm')}" style="width:100%;margin-top:4px;padding:10px;border:1px solid #cbd5e1;border-radius:10px;font-size:14px"></label>
     </div>
     <div style="display:flex;gap:8px;flex-wrap:wrap">
       <label style="flex:1;min-width:180px;font-size:12px;font-weight:700">${t('Votre nom *','Your name *')}<input name="name" required minlength="2" style="width:100%;margin-top:4px;padding:10px;border:1px solid #cbd5e1;border-radius:10px;font-size:14px"></label>
       <label style="flex:1;min-width:180px;font-size:12px;font-weight:700">${t('Téléphone','Phone')}<input name="phone" type="tel" style="width:100%;margin-top:4px;padding:10px;border:1px solid #cbd5e1;border-radius:10px;font-size:14px"></label>
       <label style="flex:1;min-width:180px;font-size:12px;font-weight:700">${t('E-mail','Email')}<input name="email" type="email" style="width:100%;margin-top:4px;padding:10px;border:1px solid #cbd5e1;border-radius:10px;font-size:14px"></label>
     </div>
     <label style="font-size:12px;font-weight:700">${t('Détails de votre demande','Request details')}<textarea name="message" rows="3" maxlength="2000" style="width:100%;margin-top:4px;padding:10px;border:1px solid #cbd5e1;border-radius:10px;font-size:14px"></textarea></label>
     <button type="submit" class="cta" style="width:fit-content;border:0;cursor:pointer">${t('Envoyer ma demande','Send request')} ↗</button>
     <div id="pro-lead-status" role="status" style="font-size:13px;font-weight:700"></div>
   </form>
 </section>` : ''}
 <footer><p>© ${escape(name)}</p>${socHtml}<span>${demo?'Allonssy':'<a href="/admin" style="color:inherit;text-decoration:none;opacity:.6">Admin</a> · Allonssy'}</span></footer>`;
 if(data.photos?.length){
   const viewer=document.querySelector('#viewer');
   root.querySelectorAll('[data-photo]').forEach(button=>button.onclick=()=>{
     const image=button.querySelector('img'),full=viewer.querySelector('img');
     full.src=image.src;full.alt=image.alt;viewer.showModal();
   });
   viewer.onclick=e=>{if(e.target===viewer)viewer.close();};
 }
 const leadForm=root.querySelector('#pro-lead-form');
 if(leadForm){
   leadForm.onsubmit=async e=>{
     e.preventDefault();
     const fd=new FormData(leadForm);
     const st=root.querySelector('#pro-lead-status');
     st.textContent=t('Envoi…','Sending…');
     const {error}=await api.rpc('pro_submit_lead',{
       p_slug:slug,p_kind:String(fd.get('kind')||'quote'),p_name:String(fd.get('name')||''),
       p_phone:String(fd.get('phone')||''),p_email:String(fd.get('email')||''),
       p_slot:String(fd.get('slot')||''),p_message:String(fd.get('message')||''),p_photo_url:null
     });
     if(error){st.style.color='#b91c1c';st.textContent=error.message;}
     else{st.style.color='#166534';st.textContent=t('✓ Demande envoyée ! Le professionnel vous répondra rapidement.','✓ Request sent! The provider will reply shortly.');leadForm.reset();}
   };
 }
 if(demo){
   if(!customerDemo)document.querySelector('#theme').onchange=e=>navigate('category',e.target.value);
   if(phone)document.querySelector('#example').onclick=e=>e.target.textContent=t('Démo · Appel simulé','Demo · Simulated call');
 }
}
function gate(message='',locked=false){
 root.innerHTML=`<div class="gate"><div class="row"><strong>Allonssy · Pro</strong>${lang}</div>
 <h1>${locked?t('Test privé','Private test'):t('Site indisponible','Website unavailable')}</h1>
 ${locked?`<form id="code"><label>${t('Code test','Test code')}<input type="password" name="pin" maxlength="12" minlength="12" required autocomplete="off"></label>
 <button>${t('Ouvrir le site','Open website')}</button></form>
 <details><summary>${t('Ou connexion propriétaire','Or sign in as owner')}</summary>
 <form id="owner"><label>E-mail Allonssy<input type="email" name="email" required autocomplete="username"></label>
 <label>${t('Mot de passe','Password')}<input type="password" name="password" required autocomplete="current-password"></label>
 <button>${t('Connexion','Sign in')}</button></form></details>`:''}
 <p role="alert">${escape(message)}</p></div>`;
 if(locked)root.querySelectorAll('form').forEach(form=>form.onsubmit=async e=>{
   e.preventDefault();
   const button=form.querySelector('button');button.disabled=true;
   const values=new FormData(form),owner=form.id==='owner';
   try{
     if(owner){
       const {error}=await api.auth.signInWithPassword({email:values.get('email').trim(),password:values.get('password')});
       if(error)throw error;
     }
     await load(values.get('pin'),null,true);
   }catch{gate(t('Accès refusé. Réessayez.','Access denied. Try again.'),true);}
   finally{button.disabled=false;}
 });
}
async function load(code,pass,attempt=false){
 const {data,error}=await api.rpc('professional_website',{p_slug:slug,p_code:code,p_pass:pass});
 if(error)throw error;
 if(data.pass)sessionStorage.setItem('pro-pass',data.pass);else sessionStorage.removeItem('pro-pass');
 if(data.state==='live'||data.state==='test')return show(data);
 if(data.state==='closed')return gate();
 if(attempt&&!code)await api.auth.signOut({scope:'local'});
 gate(data.state==='wait'?t('Réessayez dans une minute.','Try again in one minute.'):attempt?t('Accès refusé.','Access denied.'):'',true);
}
async function startDemo(){
 const key=url.searchParams.get(customerDemo?'demo':'category');
 if(customerDemo&&!Object.hasOwn(themes,key))return gate(t('Lien de démo invalide.','Invalid demo link.'));
 const category=Object.hasOwn(themes,key)?key:'home_trades';
 let revision=null,busy=false;
 async function refresh(){
  if(busy||document.hidden||document.querySelector('dialog[open]'))return;
  busy=true;
  try{
   const {data,error}=await api.rpc('professional_demo_read',{p_category:category,p_lang:t('fr','en'),p_revision:revision});
   if(error||!data)throw error;
   if(data.content){
    if(data.content.category!==category)throw Error('Incorrect demo');
    show(data.content);
    revision=data.revision;
   }
  }catch{
   if(revision===null)gate(t('Nouvelle tentative…','Retrying…'));
  }finally{busy=false;}
 }
 await refresh();
 setInterval(refresh,3000);
 window.addEventListener('focus',refresh);
 document.addEventListener('visibilitychange',refresh);
}
try{
 const {client}=await import('./client.js?v=1');api=client;
 window.addEventListener('error',e=>{try{api.rpc('report_client_error',{p_source:'professional_web',p_message:String(e.message||'Error').slice(0,500),p_page_url:location.href.slice(0,500),p_store_slug:slug||null,p_severity:'error'}).catch(()=>{});}catch{}});
 const isAdmin=/\/admin\/?$/.test(url.pathname);
 if(isAdmin&&!demo){const {mountProAdmin}=await import('./admin.js?v=nonfood1');await mountProAdmin({root,api,slug,en,t,escape});}
 else if(demo)await startDemo();
 else await load(null,incoming||sessionStorage.getItem('pro-pass'));
}catch{gate(t('Actualisez la page.','Refresh to try again.'));}

