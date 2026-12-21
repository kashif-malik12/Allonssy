import assert from 'node:assert/strict';
globalThis.location={hostname:'pro-preview.allonssy.com',href:'https://pro-preview.allonssy.com/?lang=en',hash:''};
globalThis.localStorage=globalThis.sessionStorage={getItem(){},setItem(){},removeItem(){}};
const root={querySelectorAll(){return []}};
globalThis.document={documentElement:{style:{setProperty(){}}},addEventListener(){},querySelector:k=>k==="dialog[open]"?null:root};
const {themes}=await import('../professional_web/themes.js');
import fs from 'node:fs';
const source=fs.readFileSync(new URL('../professional_web/site.js',import.meta.url),'utf8').replace("await import('./client.js?v=1')","{client:globalThis.mock}").replace("from './themes.js?v=1'","from '"+new URL('../professional_web/themes.js',import.meta.url)+"'");
globalThis.window={addEventListener(){}};
let tick;globalThis.setInterval=fn=>{tick=fn};
for(const mode of ['demo','category'])for(const category of Object.keys(themes))for(const lang of ['fr','en']){
 location.href='https://pro-preview.allonssy.com/?lang='+lang+'&'+mode+'='+category;
 let revision=0;
 globalThis.mock={rpc:async(method,p)=>{
 assert.equal(method,'professional_demo_read');assert.equal(p.p_category,category);assert.equal(p.p_lang,lang);
 return {data:{revision,content:p.p_revision===revision?null:{category,name:revision===1?'Edited demo':themes[category][4],services:[{name:'Repair'}]}}}
 }};
 await import('data:text/javascript;charset=utf-8,'+encodeURIComponent(source)+'#'+mode+category+lang);
 assert.equal(root.innerHTML.includes('id="theme"'),mode==='category');
 assert.ok(root.innerHTML.includes(themes[category][4]));
 revision++;await tick();assert.ok(root.innerHTML.includes('Edited demo'));
 assert.equal(root.innerHTML.includes('<select'),mode==='category');
 let next;
 location.assign=href=>{next=new URL(href)};
 root.onclick({target:{id:'lang'}});
 assert.equal(next.searchParams.get(mode),category);
 assert.equal(next.searchParams.get('lang'),lang==='fr'?'en':'fr');
 await tick();assert.ok(root.innerHTML.includes('Edited demo'));
 revision++;await tick();assert.ok(root.innerHTML.includes(themes[category][4]));
}
location.href='https://pro-preview.allonssy.com/?lang=en&demo=invalid';
await import('data:text/javascript;charset=utf-8,'+encodeURIComponent(source)+'#invalid');
assert.ok(root.innerHTML.includes('Invalid demo link.'));
console.log('PASS 28 customer and general previews, language changes, live updates, invalid link and reset');
location.hostname='pro-example.allonssy.com';
for(const state of ['locked','closed','test','live']){
 globalThis.mock={rpc:async()=>({data:{state,name:'<b>Private example</b>',category:'auto_mobility',phone:'123456789',services:[{name:'Repair & fix',text:'Special care'}],logo:'iVBORabcdef',photos:['/9j/123'],hours:['09:00 – 17:00','','','','','','Closed'],email:'office@example.org'}})};
 await import('data:text/javascript;charset=utf-8,'+encodeURIComponent(source)+'#'+state);
 assert.equal(root.innerHTML.includes('Private example'),['test','live'].includes(state));
 assert.equal(root.innerHTML.includes('<b>Private example'),false);
 for(const content of ['data:image/png;base64,','data:image/jpeg;base64,','Closed','09:00 – 17:00','Repair &amp; fix','mailto:office@example.org','data-photo="0"']){
  assert.equal(root.innerHTML.includes(content),['test','live'].includes(state),state+' '+content);
 }
 assert.equal(root.innerHTML.includes('name="pin"'),state==='locked');
 assert.equal(root.innerHTML.includes('id="owner"'),state==='locked');
 assert.equal(root.innerHTML.includes('id="exit"'),state==='test');
}
console.log('PASS access screens, private and public template, escaping')
