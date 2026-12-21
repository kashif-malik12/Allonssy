import {demoCatalog,updateCart} from './demo_catalog.js?v=menus8';
export function preview(id=1,pair) {
  const store = { id:'sample-preview', name:'Bistro Sol', slug:'sample-preview', currency:'EUR',
    description:'Burgers • Pizzas • Desserts', estimated_pickup_minutes:15,
    demo:true, accepting_orders:true, is_test_mode:true, template_id:id, website_template_id:id };
  const categories=['Burgers','Pizzas','Boissons','Desserts'].map((name,i)=>({
    id:'category-'+i,name,store_id:store.id,sort_order:i,is_active:true
  }));
  const items=[
    [0,'Classic cheddar',8.5,'Bœuf grillé, cheddar, cornichons et sauce maison'],
    [0,'Poulet croustillant',9,'Poulet pané, salade, tomate et mayonnaise citronnée'],
    [0,'Veggie grill',8,'Galette de pois chiches, poivrons et feta'],
    [0,'Double smash',11.5,'Double steak, oignons caramélisés et cheddar'],
    [1,'Margherita',9,'Tomate, mozzarella et basilic frais'],
    [1,'Quatre fromages',11,'Mozzarella, chèvre, gorgonzola et parmesan'],
    [1,'Regina',10.5,'Tomate, jambon, champignons et mozzarella'],
    [1,'Primavera',10,'Courgette, aubergine et tomates cerises'],
    [2,'Citronnade maison',3.5,'Citron frais et menthe · 33 cl'],
    [2,'Thé glacé pêche',3,'Thé noir et pêche · 33 cl'],
    [2,'Eau pétillante',2.5,'50 cl'],
    [2,'Espresso',2,'Arabica · 6 cl'],
    [3,'Brownie chocolat',4,'Chocolat noir et noix de pécan'],
    [3,'Tiramisu',4.5,'Mascarpone, café et cacao'],
    [3,'Panna cotta',4,'Vanille et coulis de framboise'],
    [3,'Cookie noisette',3,'Chocolat au lait et noisettes']
  ].map(([group,name,price,description],i)=>({
    id:'item-'+i,name,price,description,store_id:store.id,category_id:categories[group].id,
    is_available:true,sort_order:i,option_groups:[],
    sizes:group===1?[{name:'26 cm',price},{name:'33 cm',price:price+3}]:[],
    base_sauces:group===0?['Ketchup','Barbecue','Mayonnaise']:[],
    extras:group===0?[{name:'Cheddar',price:1},{name:'Frites',price:2.5}]:
      group===1?[{name:'Mozzarella',price:1.5},{name:'Olives',price:1}]:[]
  }));
  const tables = {
    restaurant_categories:categories,restaurant_items:items,restaurant_staff:[],
    restaurant_orders:[],restaurant_order_items:[],restaurant_discounts:[],restaurant_variant_groups:[]
  };
  const blocked=()=>({error:{message:'Démo locale · This feature requires a configured restaurant.'}});
  const catalog=demoCatalog(pair,tables);
  const client={catalog,updateCart,
    pair,
    from(name) {
      let mode='read',value,sort,limit=500,one=false;
      const tests=[];
      return {
        select(){return this;},
        eq(key,x){tests.push(r=>r[key]===x);return this;},
        order(key,opts){sort=[key,opts?.ascending!==false?1:-1];return this;},
        limit(n){limit=n;return this;},
        single(){one=true;return this;},
        insert(v){mode='insert';value=v;return this;},
        update(v){mode='update';value=v;return this;},
        delete(){mode='delete';return this;},
        then(resolve,reject){
          try{
            if(mode!=='read'&&(name==='restaurant_categories'||name==='restaurant_items')){
              return catalog.write(name,mode,tests,value,one).then(resolve,reject);
            }
            const table=tables[name];
            if(!Array.isArray(table))return resolve(blocked());
            let rows=table.filter(r=>tests.every(test=>test(r)));
            if(mode==='insert'){
              rows=[value].flat().map(x=>{
                const r={id:crypto.randomUUID(),created_at:new Date().toISOString(),is_active:true,is_available:true,...x};
                if(name==='restaurant_orders')Object.assign(r,{daily_number:table.length+101,order_number:table.length+1,is_test:true});
                table.push(r);return r;
              });
            }
            if(mode==='update')rows.forEach(r=>Object.assign(r,value));
            if(mode==='delete')tables[name]=table.filter(r=>!rows.includes(r));
            if(sort)rows.sort((a,b)=>a[sort[0]]===b[sort[0]]?0:(a[sort[0]]<b[sort[0]]?-1:1)*sort[1]);
            if(name==='restaurant_orders')rows=rows.map(r=>({...r,restaurant_order_items:tables.restaurant_order_items.filter(i=>i.order_id===r.id)}));
            resolve({data:structuredClone(one?rows[0]:rows.slice(0,limit)),error:null});
          } catch(e){reject(e);}
        }
      };
    },
    async rpc(name,args={}){
      if(name==='restaurant_pickup_submit'){
        if(args.p_store_id!==store.id||!args.p_lines?.length)return blocked();
        const lines=args.p_lines.map(line=>{
          const product=tables.restaurant_items.find(item=>item.id===line.item_id);
          if(!product)throw Error('Unknown product');
          const options=(line.selected_options||[]).flatMap(g=>g.choices.map(c=>c.name));
          return {item_name:product.name,unit_price:line.unit_price,quantity:line.quantity,selected_size:line.selected_size,
            notes:[...options,line.notes].filter(Boolean).join(' · ')};
        });
        return {data:await pair.send('submit',{lines,pickup:args.p_pickup,menu_revision:catalog.revision}),error:null};
      }
      if(name==='restaurant_pickup_status'){
        try{return {data:(await pair.send('status',{id:args.p_order_id})).status,error:null};}
        catch(error){return {error};}
      }
      if(name==='reset_test_mode_orders'){
        await pair.send('reset');
        tables.restaurant_orders=[];tables.restaurant_order_items=[];return {data:{},error:null};
      }
      return blocked();
    },
    storage:{from(){return {async upload(){return blocked();}};}}
  };
  return {store,categories,items,client};
}
