// The sample POS and paired website share only their own short-lived menu.
const list=v=>Array.isArray(v)?v:[];
const text=v=>typeof v==='string'?v:'';
const price=v=>Number.isFinite(v)&&v>=0?v:0;
const options=values=>list(values).map(o=>({
 name:text(o?.name),price:price(o?.price),include_free:o?.include_free!==false
}));
function cleanMenu(menu) {
 function row(r){
   if(!/^[a-zA-Z0-9_-]{1,64}$/.test(text(r.id))||!text(r.name).trim())throw Error('Invalid menu row');
   return {id:r.id,name:r.name,sort_order:price(r.sort_order),store_id:'sample-preview'};
 }
 const categories=menu.categories.map(c=>({...row(c),is_active:c.is_active!==false}));
 const items=menu.items.map(i=>({
   ...row(i),category_id:text(i.category_id),price:price(i.price),description:text(i.description),
   is_available:i.is_available!==false,sizes:options(i.sizes),
   base_sauces:list(i.base_sauces).map(text),extras:options(i.extras),
   secondary_variation:i.secondary_variation?{
     title:text(i.secondary_variation.title),options:options(i.secondary_variation.options)
   }:null,
   option_groups:list(i.option_groups).map((g,k)=>({
     id:'step_'+k,title:text(g?.title),type:g?.type==='multiple'?'multiple':'single',
     required:!!g?.required,free_count:price(g?.free_count),options:options(g?.options)
   }))
 }));
 return {categories,items};
}

export function demoCatalog(pair,tables){
 const starter=cleanMenu({categories:tables.restaurant_categories,items:tables.restaurant_items});
 let revision=null, queue=Promise.resolve();
 function install(data){
   tables.restaurant_categories=data.categories;
   tables.restaurant_items=data.items;
 }
 install(structuredClone(starter));
 function snapshot(web=false){
   const categories=tables.restaurant_categories.filter(c=>c.is_active);
   const items=tables.restaurant_items.filter(i=>(!web||i.is_available)&&categories.some(c=>c.id===i.category_id));
   return structuredClone({categories,items});
 }
 async function refresh(){
   const reply=await pair.menu('read',{revision});
   if(reply.revision===revision)return false;
   install(reply.catalog?cleanMenu(reply.catalog):structuredClone(starter));
   revision=reply.revision;
   return true;
 }
 async function save(name,mode,tests,value,one){
   const category=name==='restaurant_categories';
   const draft=structuredClone({categories:tables.restaurant_categories,items:tables.restaurant_items});
   const rows=category?draft.categories:draft.items;
   const matches=r=>tests.every(check=>check(r));
   let changed=rows.filter(matches);
   if(mode==='insert'){
     changed=[value].flat().map(x=>({...x,id:crypto.randomUUID(),sort_order:x.sort_order??rows.length}));
     rows.push(...changed);
   }else if(mode==='update'){
     changed.forEach(r=>Object.assign(r,value));
   }else if(mode==='delete'){
     if(category){
       draft.categories=rows.filter(r=>!matches(r));
       draft.items=draft.items.filter(i=>!changed.some(c=>c.id===i.category_id));
     }else draft.items=rows.filter(r=>!matches(r));
   }
   const clean=cleanMenu(draft);
   const reply=await pair.menu('save',{revision,...clean});
   install(clean);
   revision=reply.revision;
   pair.notice('Menu synchronisé','Menu synced');
   return {data:structuredClone(one?changed[0]:changed),error:null};
 }
 return {
   snapshot,refresh,get revision(){return revision;},
   write(...args){
     queue=queue.then(()=>save(...args)).catch(error=>({data:null,error}));
     return queue;
   },
   watch(listener){
     let busy=false;
     const check=async()=>{
       if(busy||document.hidden)return;
       busy=true;
       try{if(await refresh())listener(snapshot(true));}
       catch{pair.notice('Nouvelle tentative…','Retrying menu sync…');}
       finally{busy=false;}
     };
     window.addEventListener('focus',check);
     document.addEventListener('visibilitychange',check);
     setInterval(check,2000);
   }
 };
}

export function updateCart(cart,prior,next){
 return cart.flatMap(line=>{
   const before=prior.find(i=>i.id===line.item_id),after=next.find(i=>i.id===line.item_id);
   if(!before||!after)return [];
   const size=item=>line.selected_size?item.sizes.find(s=>s.name===line.selected_size)?.price:item.sizes.length?NaN:item.price;
   const secondary=item=>line.selected_secondary?item.secondary_variation?.options.find(o=>o.name===line.selected_secondary)?.price:0;
   const oldPrice=size(before)+secondary(before),newPrice=size(after)+secondary(after);
   if(!Number.isFinite(oldPrice+newPrice))return [];
   const choices=item=>JSON.stringify([item.base_sauces,item.extras,item.option_groups]);
   if(choices(before)!==choices(after)&&(line.selected_options?.length||after.option_groups.some(g=>g.required)))return [];
   return [{...line,name:after.name,unit_price:Math.round((line.unit_price-oldPrice+newPrice)*100)/100}];
 });
}
