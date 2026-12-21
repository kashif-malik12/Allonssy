export function testClient(createClient,url,key){
  const host=location.hostname.split('.')[0];
  const slug=host==='app'?(new URLSearchParams(location.search).get('store')||'royalfood'):host;
  const slot='test-access:'+slug;
  const token=sessionStorage.getItem(slot);
  if(!token||!/^[a-f0-9]{64}$/.test(token))return null;
  const client=createClient(url,key,{
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,storageKey:'private-code-test'},
    global:{headers:{'x-restaurant-preview':token}}
  });
  client.codePreview=true;
  client.clearTest=()=>sessionStorage.removeItem(slot);
  client.endTest=async()=>{
    client.clearTest();
    try {await client.rpc('restaurant_code_logout');} finally {location.reload();}
  };
  return client;
}
