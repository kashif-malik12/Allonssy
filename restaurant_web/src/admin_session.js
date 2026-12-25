// The original Flutter tab owns refresh and sign-out. Read its current session
// only on the app origin. No credentials in links or on restaurant subdomains.
export function adminClient(createClient, endpoint, anonKey) {
  if (location.origin !== 'https://app.allonssy.com' || !location.pathname.startsWith('/restaurant_web/')) return null;
  const query = new URLSearchParams(location.search);
  if (query.get('admin') !== '1') return null;
  const slug = query.get('store');
  if (!/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/.test(slug || '')) throw new Error('Invalid restaurant');
  const channel = /\/(pos|admin)\/?$/.test(location.pathname) ? 'pos' : 'web';
  const key = 'flutter.sb-' + new URL(endpoint).hostname.split('.')[0] + '-auth-token';
  function currentToken() {
    try {
      const raw = JSON.parse(localStorage.getItem(key));
      const session = typeof raw === 'string' ? JSON.parse(raw) : raw;
      return session?.access_token || null;
    } catch {return null;}
  }
  const client = createClient(endpoint,anonKey,{
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,storageKey:'restaurant-admin-preview'},
    global:{fetch:async (input,params={})=>{
      const url = new URL(typeof input==='string'?input:input.url||input);
      if (url.origin !== new URL(endpoint).origin || !url.pathname.startsWith('/rest/v1/')) throw new Error('Test access only');
      const headers = new Headers(params.headers);
      const token = currentToken();
      if(token) headers.set('Authorization','Bearer '+token);
      headers.set('X-Client-Info','allonssy-test/'+slug+'/'+channel);
      return fetch(input,{...params,headers,redirect:'error'});
    }}
  });
  client.adminPreview = true;
  client.exitPreview = ()=>location.replace('https://app.allonssy.com/adminlive');
  window.addEventListener('storage',e=>{if((e.key===key||e.key===null)&&!currentToken())client.exitPreview();});
  return client;
}
