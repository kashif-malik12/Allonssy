import { tileState, mountTiles, variantTile } from './variant_tiles.js';
import { byCatalogName, catalogEntriesByName } from './catalog_sort.js';

import { playOrderAlert, playSuccessChime } from './sound.js';
import { t, getLang, setLang, renderLangSwitch } from './i18n.js';
import { createSiteAdmin } from './site_admin.js?v=market3';
import { createMarketingPortal } from './marketing_portal.js?v=market3';

export function renderPosView(container, store, categories, items, supabase, demo=false, options={}) {
  let currentLang = getLang();
  if (demo) container.addEventListener('click', event => {

    if (event.target.closest('#tax-cert-btn,#tech-dossier-btn,#manual-sync-btn')) {
      event.preventDefault(); event.stopImmediatePropagation();
      alert('Démo locale · This feature requires a configured restaurant.');
    }
  },true);
  const storefrontUrl = new URL('./', window.location.href);
  storefrontUrl.search = window.location.search;
  let isUnlocked = false;
  sessionStorage.removeItem(`allonssy_pos_auth_${store.id}`);
  let activeTab = options?.initialTab || (demo ? 'live_orders' : 'counter_pos'); // 'counter_pos', 'live_orders', 'menu_manager', 'analytics', 'variants', 'website_admin', 'marketing'
  let siteAdmin = null;
  let marketingPortal = null;
  function getSiteAdmin() {
    if (!siteAdmin) {
      siteAdmin = createSiteAdmin({
        store,
        items,
        supabase,
        getLang: () => currentLang,
        escapeHtml,
        uploadImageFile,
        demo,
        initialSection: options?.initialSection || 'basics',
        onStoreUpdated: () => {
          marketingPortal?.syncFromStore();
          document.title = `${store.name} | Espace restaurant`;
        },
        onOpenMarketing: () => { activeTab = 'marketing'; renderPosScreen(); },
        onOpenPos: () => { activeTab = 'counter_pos'; renderPosScreen(); },
      });
    }
    return siteAdmin;
  }
  function getMarketingPortal() {
    if (!marketingPortal) {
      marketingPortal = createMarketingPortal({
        store,
        items,
        supabase,
        getLang: () => currentLang,
        escapeHtml,
        demo,
        onDiscountsChanged: () => fetchDiscounts(),
        onStoreUpdated: () => { siteAdmin?.syncFromStore(); },
        onOpenSiteAdmin: (sec) => {
          getSiteAdmin().setSection(sec || 'design');
          activeTab = 'website_admin';
          renderPosScreen();
        },
      });
    }
    return marketingPortal;
  }
  let orders = [];
  let staffList = [];
  let currentStaff = demo ? null : JSON.parse(sessionStorage.getItem(`allonssy_current_staff_${store.id}`) || 'null');
  let realtimeChannel = null;

  // Counter POS state
  let counterTicket = [];
  const royalFood = store.slug === 'royalfood';
  let rollWidth = localStorage.getItem('rf_receipt_mm') === '58' ? 58 : 80;
  let counterSelectedMethod = null;
  let isCatSliderOpen = false;
  let counterCustomerName = '';
  let counterGridCols = 5;
  const COUNTER_GRID_COLS_CLASS = {
    2: 'grid-cols-2',
    3: 'grid-cols-3',
    4: 'grid-cols-4',
    5: 'grid-cols-5',
    6: 'grid-cols-6',
  };
  const getCounterGridCols = () => (COUNTER_GRID_COLS_CLASS[counterGridCols] ? counterGridCols : 5);
  let askCustomerName = localStorage.getItem('rf_ask_customer_name') !== 'false';
  let counterSelectedCat = categories[0]?.id || null;
  let discountsList = [];
  let activeTicketDiscount = null; // { id?, name, discount_type: 'percentage' | 'fixed', value: number }

  // Floating Calculator state
  const calcState = { open: false, display: '0', prev: null, op: null, resetNext: false, expr: '', pos: null };

  // Menu Manager state
  let managerSelectedCat = 'all';

  // Analytics filter state: 'today', 'week', 'month', 'all'
  let analyticsPeriod = 'today';
  let isSubmittingSale = false;
  const isTestMode = !!store.is_test_mode;
  const offlineQueueKey = `allonssy_pos_offline_queue_${store.id}`;
  let isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  function readOfflineQueue() {
    try {
      const parsed = JSON.parse(localStorage.getItem(offlineQueueKey) || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  function writeOfflineQueue(queue) {
    try {
      localStorage.setItem(offlineQueueKey, JSON.stringify(Array.isArray(queue) ? queue : []));
    } catch {}
  }
  let offlinePendingCount = demo ? 0 : readOfflineQueue().length;
  let isSyncingOffline = false;
  async function syncOfflineQueue() {
    if (demo || isSyncingOffline || !isOnline) return;
    const queue = readOfflineQueue();
    if (!queue.length) {
      offlinePendingCount = 0;
      return;
    }
    isSyncingOffline = true;
    const remaining = [...queue];
    let syncedAny = false;
    try {
      while (remaining.length > 0 && navigator.onLine !== false) {
        const entry = remaining[0];
        let orderId = entry.order_id || null;
        if (!orderId) {
          const { data: orderData, error: orderError } = await supabase
            .from('restaurant_orders')
            .insert(entry.order)
            .select('id')
            .single();
          if (orderError) {
            if (/fetch|network|timeout/i.test(String(orderError.message || ''))) break;
            throw orderError;
          }
          orderId = orderData.id;
          entry.order_id = orderId;
          writeOfflineQueue(remaining);
        }
        const rows = (entry.items || []).map(it => ({ ...it, order_id: orderId }));
        if (rows.length) {
          const { error: itemsError } = await supabase.from('restaurant_order_items').insert(rows);
          if (itemsError) {
            if (/fetch|network|timeout/i.test(String(itemsError.message || ''))) break;
            throw itemsError;
          }
        }
        remaining.shift();
        syncedAny = true;
      }
    } catch (err) {
      console.error('Offline queue sync error:', err);
    } finally {
      writeOfflineQueue(remaining);
      offlinePendingCount = remaining.length;
      isSyncingOffline = false;
      if (syncedAny) fetchOrders();
      else renderPosScreen();
    }
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // Upload an image file (mini image) to Supabase Storage 'pos-images' bucket
  async function uploadImageFile(file, folder = 'items') {
    if (!file) return null;
    const ext = file.name.split('.').pop() || 'jpg';
    const cleanExt = ext.toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
    const filePath = `${store.id}/${folder}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${cleanExt}`;

    const { error: uploadError } = await supabase.storage
      .from('pos-images')
      .upload(filePath, file, { cacheControl: '3600', upsert: true });

    if (uploadError) {
      console.error('Storage upload error:', uploadError);
      throw uploadError;
    }

    const { data: { publicUrl } } = supabase.storage
      .from('pos-images')
      .getPublicUrl(filePath);

    return publicUrl;
  }

  function cleanUpgradesList(list) {
    if (!Array.isArray(list)) return [];
    return list
      .map(u => ({ name: String(u?.name || '').trim(), price: Number(u?.price ?? 0) }))
      .filter(u => u.name.length > 0 && Number.isFinite(u.price) && u.price >= 0);
  }

  function itemHasUpgrades(item) {
    return Array.isArray(item?.sizes) && item.sizes.some(s => cleanUpgradesList(s?.upgrades).length > 0);
  }

  function formatPickLabel(pick) {
    const base = String(pick?.name || '').trim();
    const up = String(pick?.upgrade?.name || '').trim();
    return up ? `${base} · ${up}` : base;
  }

  function formatSelectedSizeLabel(size, sizeUpgrade, singleSizeItem = false) {
    const base = String(size?.name || '').trim();
    const isPlaceholder = !base || ['standard', 'unique', 'format 1'].includes(base.toLowerCase());
    const up = String(sizeUpgrade?.name || '').trim();
    if (up) return isPlaceholder ? up : `${base} · ${up}`;
    if (singleSizeItem || isPlaceholder) return isPlaceholder ? null : (singleSizeItem ? null : base);
    return base || null;
  }

  function calculateStepCost(step, picks) {
    if (!picks || picks.length === 0) return 0;
    const freeCount = Math.max(0, Number(step.free_count || 0));
    let freeUsed = 0;
    let total = 0;
    for (const opt of picks) {
      const optPrice = Math.max(0, Number(opt.price || 0));
      if (opt.include_free !== false && freeUsed < freeCount) {
        freeUsed++;
      } else {
        const fallback = (opt.include_free !== false && optPrice === 0) ? Math.max(0, Number(step.extra_price || 0)) : 0;
        total += (optPrice > 0 ? optPrice : fallback);
      }
      if (opt.upgrade) {
        total += Math.max(0, Number(opt.upgrade.price || 0));
      }
    }
    return total;
  }

  function calculateDiscountAmount(subtotal, discount) {
    if (!discount || subtotal <= 0) return 0;
    const val = Math.max(0, Number(discount.value || 0));
    let amount = 0;
    if (discount.discount_type === 'percentage') {
      amount = subtotal * (Math.min(100, val) / 100);
    } else {
      amount = val;
    }
    return Math.min(subtotal, Math.round(amount * 100) / 100);
  }

  function formatDiscountLabel(discount) {
    if (!discount) return '';
    const val = Number(discount.value || 0);
    const suffix = discount.discount_type === 'percentage' ? `-${val}%` : `-${val.toFixed(2)}€`;
    return `${discount.name || t('discount_apply', currentLang)} (${suffix})`;
  }

  function getItemSteps(item) {
    if (Array.isArray(item.option_groups) && item.option_groups.length > 0) {
      return item.option_groups;
    }
    const steps = [];
    if (Array.isArray(item.base_sauces) && item.base_sauces.length > 0) {
      steps.push({
        id: 'legacy_sauce',
        title: currentLang === 'en' ? 'Base sauce' : 'Sauce de base',
        type: 'single',
        required: false,
        options: item.base_sauces.map(s => ({ name: s, price: 0 }))
      });
    }
    if (Array.isArray(item.extras) && item.extras.length > 0) {
      steps.push({
        id: 'legacy_extras',
        title: currentLang === 'en' ? 'Supplements' : 'Suppléments',
        type: 'multiple',
        required: false,
        options: item.extras.map(ex => ({ name: ex.name, price: Number(ex.price || 0) }))
      });
    }
    return steps;
  }

  function getPrintableSize(line) {
    const raw = String(line?.selected_size || '').trim();
    if (!raw) return '';
    if (['standard', 'unique', 'format 1'].includes(raw.toLowerCase())) return '';
    const lineName = line.name || line.item_name;
    const matches = items.filter(item => line.item_id ? item.id === line.item_id : item.name === lineName);
    const match = matches.find(item => item.sizes?.some(size => size.name === raw))
      || (matches.length === 1 ? matches[0] : null);
    if (match && (!Array.isArray(match.sizes) || match.sizes.length <= 1)) return '';
    return raw;
  }

  function formatLineOptionsHtml(line) {
    const parts = [];
    const printableSize = getPrintableSize(line);
    if (printableSize) {
      parts.push(`<div class="rf-size-opt">+ <strong class="text-slate-700">${escapeHtml(printableSize)}</strong></div>`);
    }
    if (line.selected_secondary) {
      parts.push(`<div>${escapeHtml(line.selected_secondary_title || (currentLang === 'en' ? 'Formula' : 'Formule'))}: <strong class="text-slate-700">${escapeHtml(line.selected_secondary)}</strong></div>`);
    }
    if (Array.isArray(line.selected_options) && line.selected_options.length > 0) {
      line.selected_options.forEach(g => {
        const names = (g.choices || []).map(c => escapeHtml(c.name)).join(', ');
        const surchargeStr = Number(g.extra_surcharge) > 0 ? ` (+${Number(g.extra_surcharge).toFixed(2)}€)` : '';
        if (names) {
          parts.push(`<div>${escapeHtml(g.step)}: <strong class="text-slate-700">${names}${surchargeStr}</strong></div>`);
        }
      });
    } else {
      if (line.selected_sauce) {
        parts.push(`<div>${t('sauce', currentLang)} <strong class="text-slate-700">${escapeHtml(line.selected_sauce)}</strong></div>`);
      }
      if (Array.isArray(line.selected_extras) && line.selected_extras.length > 0) {
        parts.push(`<div>${t('extras', currentLang)} ${line.selected_extras.map(e => escapeHtml(e.name)).join(', ')}</div>`);
      }
    }
    if (line.notes) {
      parts.push(`<div class="text-orange-600 font-semibold italic">"${escapeHtml(line.notes)}"</div>`);
    }
    return parts.join('');
  }

  async function fetchStaff() {
    if(supabase.codePreview){currentStaff=null;return;}
    const { data, error } = await supabase
      .from('restaurant_staff')
      .select('*')
      .eq('store_id', store.id)
      .eq('is_active', true)
      .order('created_at', { ascending: true });

    if (!error && data) {
      staffList = data;
      const stillValid = currentStaff && staffList.some(s => s.id === currentStaff.id);
      if (!stillValid) {
        currentStaff = staffList[0] || null;
        if (currentStaff) {
          sessionStorage.setItem(`allonssy_current_staff_${store.id}`, JSON.stringify(currentStaff));
        } else {
          sessionStorage.removeItem(`allonssy_current_staff_${store.id}`);
        }
      }
    }
  }

  async function restoreOwnerSession() {
    if(supabase.codePreview){
      const {data,error}=await supabase.rpc('restaurant_code_access',{p_store:store.id,p_pos:true});
      return !error && data===true;
    }
    if(supabase.adminPreview){
      const {data,error}=await supabase.rpc('restaurant_admin_test',{p_store:store.id,p_pos:true});
      return !error && data===true;
    }
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return false;
    const { data, error } = await supabase.rpc('restaurant_store_owner', { store_uuid: store.id });
    return !error && data === true;
  }

  async function lockPos() {
    closeCalculator();
    if(supabase.codePreview)return supabase.endTest();
    if(supabase.adminPreview)return supabase.exitPreview();
    if (demo) { location.reload(); return; }
    await supabase.auth.signOut({ scope: 'local' });
    if(store.is_test_mode||supabase.liveOwner){location.reload();return;}
    isUnlocked = false;
    sessionStorage.removeItem(`allonssy_pos_auth_${store.id}`);
    if (realtimeChannel) {
      supabase.removeChannel(realtimeChannel);
      realtimeChannel = null;
    }
    renderPinLock();
  }


  function bindLangSwitchEvents() {
    container.querySelectorAll('.lang-switch-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const newLang = btn.getAttribute('data-set-lang');
        if (newLang && newLang !== currentLang) {
          currentLang = newLang;
          setLang(newLang);
          if (isUnlocked) {
            renderPosScreen();
          } else {
            renderPinLock();
          }
        }
      });
    });
  }

  function renderPinLock() {
    container.innerHTML = `
      <div class="flex-1 flex flex-col items-center justify-center p-4 bg-slate-900 animate-fade-in relative min-h-screen">
        <!-- Language Switcher Top Right -->
        <div class="absolute top-4 right-4 z-20">
          ${renderLangSwitch(currentLang)}
        </div>

        <div class="bg-white w-full max-w-sm rounded-3xl p-8 shadow-2xl text-center space-y-6">
          <div class="w-16 h-16 bg-orange-100 text-orange-600 rounded-2xl flex items-center justify-center mx-auto shadow-inner">
            <svg class="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"/></svg>
          </div>

          <div>
            <h2 class="text-xl font-black text-slate-900">${store.name}</h2>
            <p class="text-xs font-semibold text-slate-500 mt-1">${t('pin_lock_subtitle', currentLang)}</p>
            ${isTestMode ? `
              <div class="mt-2 inline-block bg-amber-100 text-amber-900 border border-amber-300 text-[11px] font-extrabold px-2.5 py-1 rounded-full">
                🧪 ${supabase.adminPreview?'ADMIN · ':''}${currentLang === 'en' ? 'TEST MODE (Non-Fiscal)' : 'MODE TEST (Non fiscal)'}
              </div>
            ` : ''}
          </div>

          <form id="owner-login" class="space-y-3 text-left">
            <label class="block text-sm">E-mail
              <input name="email" type="email" autocomplete="username" required class="block w-full border rounded-xl p-2">
            </label>
            <label class="block text-sm">${currentLang === 'en' ? 'Password' : 'Mot de passe'}
              <input name="password" type="password" autocomplete="current-password" required class="block w-full border rounded-xl p-2">
            </label>
            <button class="w-full bg-orange-600 text-white rounded-xl p-3 font-bold">${currentLang === 'en' ? 'Sign in as store owner' : 'Connexion gérant'}</button>
            <p id="owner-login-status" role="status" class="text-sm text-red-700"></p>
          </form>

          <div class="pt-2">
            <a href="${escapeHtml(storefrontUrl.href)}" class="text-xs text-slate-500 hover:text-slate-800 font-medium">${t('pin_back_to_menu', currentLang)}</a>
          </div>
        </div>
      </div>
    `;

    const form = container.querySelector('#owner-login');
    const status = container.querySelector('#owner-login-status');
    const button = form.querySelector('button');
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      button.disabled = true;
      status.textContent = '';
      try {
        const { error } = await supabase.auth.signInWithPassword({
          email: form.elements.email.value.trim(), password: form.elements.password.value
        });
        form.elements.password.value = '';
        if (error || !(await restoreOwnerSession())) {
          if (!error) await supabase.auth.signOut({ scope: 'local' });
          status.textContent = currentLang === 'en' ? 'Use the Allonssy account linked to this store.' : 'Utilisez le compte Allonssy associé à ce commerce.';
          return;
        }
        isUnlocked = true;
        await initPos();
      } catch {
        status.textContent = currentLang === 'en' ? 'Unable to connect. Please try again.' : 'Connexion impossible. Réessayez.';
      } finally {
        button.disabled = false;
      }
    });
    bindLangSwitchEvents();
  }

  let shared=[], signature='', inFlight=false, changing=false, generation=0;
  async function syncDemo(){
    if(inFlight||changing||document.hidden)return;
    const seq=generation;
    inFlight=true;
    try{
      const rows=await supabase.pair.send('list');
      if(seq!==generation)return;
      const next=JSON.stringify(rows);
      if(next===signature)return;
      const incoming=rows.some(r=>r.status==='received'&&!shared.some(o=>o.id===r.id));
      signature=next;
      shared=rows.map(r=>({...r,websiteDemo:true,order_type:'takeaway',is_test:true,customer_name:'Alex Demo · Web',store_id:store.id}));
      orders=[...shared,...orders.filter(o=>!o.websiteDemo)];
      if(incoming)playOrderAlert();
      if(activeTab==='live_orders'||activeTab==='analytics')renderPosScreen();
      else for(const id of ['tab-live-orders','mobile-tab-live-orders']){
        const button=container.querySelector('#'+id);
        if(button){
          button.querySelectorAll('span').forEach(el=>{if(/^\d+$/.test(el.textContent.trim()))el.remove();});
          const open=orders.filter(o=>!['completed','cancelled'].includes(o.status)).length;
          if(open)button.insertAdjacentHTML('beforeend','<span class="rounded-full bg-red-600 px-2 text-white">'+open+'</span>');
        }
      }
    }catch{/* demoPair shows connection state and the next poll retries */}
    finally{inFlight=false;}
  }

  async function fetchOrders() {
    const { data, error } = await supabase
      .from('restaurant_orders')
      .select('*, restaurant_order_items(*)')
      .eq('store_id', store.id)
      .eq('is_test', isTestMode)
      .order('created_at', { ascending: false })
      .limit(200);

    if (error) {
      console.error('Failed to fetch orders:', error);
      return;
    }

    orders = demo?[...shared,...(data||[])]:data||[];
    renderPosScreen();
  }

  async function refreshMenuItems() {
    const { data: catData } = await supabase
      .from('restaurant_categories')
      .select('*')
      .eq('store_id', store.id)
      .order('sort_order', { ascending: true });

    if (catData) categories = catData.filter(c => c.is_active !== false);

    const { data: itemData } = await supabase
      .from('restaurant_items')
      .select('*')
      .eq('store_id', store.id)
      .order('sort_order', { ascending: true });

    if (itemData) items = itemData;
    filterHiddenGroups();

    renderPosScreen();
  }

  function subscribeToOrders() {
    if (realtimeChannel) return;

    realtimeChannel = supabase
      .channel(`pos_orders_${store.id}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'restaurant_orders',
        filter: `store_id=eq.${store.id}`
      }, async (payload) => {
        const { data: fullOrder } = await supabase
          .from('restaurant_orders')
          .select('*, restaurant_order_items(*)')
          .eq('id', payload.new.id)
          .single();

        if (fullOrder && fullOrder.is_test === isTestMode) {
          orders.unshift(fullOrder);
          playOrderAlert();
          renderPosScreen();
        }
      })
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'restaurant_orders',
        filter: `store_id=eq.${store.id}`
      }, (payload) => {
        const idx = orders.findIndex(o => o.id === payload.new.id);
        if (idx !== -1) {
          orders[idx] = { ...orders[idx], ...payload.new };
          renderPosScreen();
        }
      })
      .subscribe();
  }

  async function fetchDiscounts() {
    const { data, error } = await supabase
      .from('restaurant_discounts')
      .select('*')
      .eq('store_id', store.id)
      .eq('is_active', true)
      .order('created_at', { ascending: true });

    if (!error && data) {
      discountsList = data;
    }
  }

  async function updateOrderStatus(orderId, newStatus, paymentStatus = null, paymentMethod = null, extraFields = {}) {
    if(demo&&shared.some(o=>o.id===orderId)){
      if(changing)return;
      changing=true;generation++;
      try{
        await supabase.pair.send('advance',{id:orderId,status:newStatus,method:paymentMethod});
        playSuccessChime();
      }catch{alert(currentLang==='en'?'Could not update this demo order.':'Mise à jour impossible.');}
      finally{changing=false;signature='';await syncDemo();}
      return;
    }
    const updateData = { status: newStatus, ...extraFields };
    if (paymentStatus) updateData.payment_status = paymentStatus;
    if (paymentMethod) updateData.payment_method = paymentMethod;

    // Stamp current cashier on completion if counter/pickup
    if (currentStaff) {
      updateData.staff_id = currentStaff.id;
      updateData.staff_name = currentStaff.name;
    }

    const { error } = await supabase
      .from('restaurant_orders')
      .update(updateData)
      .eq('is_test',isTestMode).eq('id', orderId).select('id').single();

    if (error) {
      alert(`Erreur lors de la mise à jour de l'état de la commande : ${error.message}`);
      console.error(error);
    } else {
      const idx = orders.findIndex(o => o.id === orderId);
      if (idx !== -1) {
        orders[idx] = { ...orders[idx], ...updateData };
        playSuccessChime();
        renderPosScreen();
      }
    }
  }

  let variants = [];
  let variantError = '';
  const say = (fr, en) => currentLang === 'en' ? en : fr;
  async function loadVariants() {
    const { data, error } = await supabase.from('restaurant_variant_groups').select('*').eq('store_id', store.id).order('title');
    variantError = error?.message || '';
    if (data) variants = data;
  }

  const variantImage = (url, size = 40) => url
    ? `<img alt="" src="${escapeHtml(url)}" style="width:${size}px;height:${size}px;object-fit:cover;border-radius:10px;flex-shrink:0">` : '';
  const expandedGroups = new Set();
  const isPublished = v => !!v?.category_id && v.hidden_items == null;
  function variantWorkspace() {
    return `<section class="bg-white rounded-2xl flex flex-col min-h-0 flex-1 p-4 sm:p-6">
      <div class="flex items-center justify-between gap-3 border-b pb-4">
        <h2 class="text-xl font-black text-slate-900">${say('Variantes','Variants')} <span class="text-sm text-slate-500">${variants.length}</span></h2>
        <button id="new-group" class="bg-orange-600 hover:bg-orange-700 text-white font-bold rounded-xl px-4 py-3 text-sm">+ ${say('Nouveau groupe','New group')}</button>
      </div>
      <div class="overflow-y-auto py-4">
        ${variantError ? escapeHtml(variantError) : ''}
        ${!variants.length ? say('Ajoutez votre premier groupe.','Add your first group.') : ''}
        <div class="grid md:grid-cols-2 2xl:grid-cols-3 gap-4 items-start">
          ${variants.map(v => {
            const options = v.template.options;
            const published = isPublished(v);
            const cover = v.image_url || options.find(o=>o.image_url)?.image_url;
            const count = items.filter(i=>i.option_groups?.some(g=>g.id===v.id)).length;
            return `<article class="rounded-2xl overflow-hidden border border-slate-200 shadow-sm">
              <details data-variant-group="${v.id}" class="group" ${expandedGroups.has(v.id)?'open':''}>
                <summary class="list-none cursor-pointer hover:bg-orange-50 flex items-center gap-3 p-4">
                  ${variantImage(cover,56) || `<span class="w-14 h-14 shrink-0 rounded-xl bg-orange-100 text-orange-800 flex items-center justify-center font-black text-xl">${escapeHtml(v.title.charAt(0))}</span>`}
                  <div class="flex-1 min-w-0">
                    <div class="text-lg font-black text-slate-900 break-words">${escapeHtml(v.title)}</div>
                    <div class="mt-1 text-xs text-slate-600">${options.length} ${say('choix','choices')} · ${v.template.free_count} ${say('inclus','included')} · ${count} ${say('produits','products')}</div>
                  </div>
                  <svg class="w-5 h-5 shrink-0 text-slate-500 group-open:rotate-180 transition-transform" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 7.5 10 12.5 15 7.5"/></svg>
                </summary>
                <div class="mx-4 divide-y border-t border-slate-100">
                  ${options.map(o=>{
                    const ups = cleanUpgradesList(o.upgrades);
                    return `<div class="py-2">
                    <div class="flex gap-2 items-center text-xs">
                      ${variantImage(o.image_url,34)}
                      <b class="flex-1 min-w-0 break-words text-slate-800">${escapeHtml(o.name)}</b>
                      <span class="text-slate-500">${o.include_free ? 'Normal' : 'Premium'}</span>
                      <span class="font-bold tabular-nums text-right">${Number(o.price)>0 ? '+'+Number(o.price).toFixed(2)+' €' : say('Gratuit','Free')}</span>
                    </div>
                    ${ups.length ? `<div class="mt-1 flex flex-wrap gap-1 ${o.image_url ? 'pl-10' : ''}">${ups.map(u=>`<span class="inline-flex items-center gap-1 text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200 px-1.5 py-0.5 rounded-md">↳ ${escapeHtml(u.name)} +${u.price.toFixed(2)} €</span>`).join('')}</div>` : ''}
                  </div>`;
                  }).join('')}
                </div>
              </details>
              <div class="flex items-center justify-between gap-2 bg-slate-50 border-t border-slate-100 px-4 py-2">
                <span class="text-xs font-semibold flex items-center gap-2 ${published?'text-emerald-800':'text-slate-600'}">
                  <span class="w-2 h-2 rounded-full ${published?'bg-emerald-500':'bg-slate-400'}"></span>
                  ${published ? say('Catégorie publiée','Listed category') : say('Variantes seules','Variants only')}
                </span>
                <button data-edit-group="${v.id}" class="rounded-lg border border-slate-200 bg-white hover:border-orange-400 text-orange-700 text-xs font-bold px-3 py-2">${say('Modifier','Edit')}</button>
              </div>
            </article>`;
          }).join('')}
        </div>
      </div>
    </section>`;
  }


  function editGroup(existing, onSaved) {
    const blank = () => ({id:crypto.randomUUID(), name:'', price:0, include_free:true, image_url:null, standalone_price:null, upgrades:[]});
    const group = existing ? {...structuredClone(existing.template), image_url:existing.image_url, updated_at:existing.updated_at}
      : {id:crypto.randomUUID(),title:'',image_url:null,free_count:1,options:[blank()]};
    group.options.forEach(o => { o.upgrades = cleanUpgradesList(o.upgrades); });
    let publish = isPublished(existing);
    const overlay = document.createElement('div');
    overlay.className = 'fixed inset-0 flex items-center justify-center bg-black/60 p-2 sm:p-5';
    overlay.style.zIndex = '90';
    document.body.append(overlay);
    const field = 'rounded-lg border border-slate-300 p-2 w-full min-w-0 bg-white text-sm';
    const photo = (o,i) => `<label class="shrink-0 cursor-pointer bg-slate-100 rounded-xl flex items-center justify-center text-xs font-bold" style="width:54px;height:54px" title="Photo">
      ${variantImage(o.image_url,54) || '+ Photo'}<input type="file" accept="image/*" class="hidden" data-photo="${i}"></label>`;
    function draw() {
      const top = overlay.querySelector('section')?.scrollTop || 0;
      overlay.innerHTML = `<form class="bg-white rounded-2xl w-full max-w-2xl flex flex-col text-slate-900 text-xs font-semibold" style="max-height:93dvh">
        <header class="p-4 flex justify-between items-center border-b"><h2 class="text-lg font-black">${say('Groupe de variantes','Variant group')}</h2>
        <button type="button" class="p-2" data-close>✕</button></header>
        <section class="p-4 overflow-y-auto space-y-4">
          <div class="flex gap-3 items-end">${photo(group,-1)}
          <label class="flex-1">${say('Groupe','Group')}<input class="${field}" required name="title" placeholder="Sauces" value="${escapeHtml(group.title)}"></label>
          <label class="w-24">${say('Nb. gratuits','Free picks')}<input class="${field}" required type="number" min="0" step="1" name="free_count" value="${group.free_count}"></label></div>
          <label class="flex gap-3 items-center p-3 cursor-pointer rounded-xl border border-orange-200 bg-orange-50"><input class="w-5 h-5 shrink-0 accent-orange-600" type="checkbox" name="publish" ${publish?'checked':''}>
          ${say('Publier aussi comme catégorie et vendre chaque choix séparément','Publish as a category and sell each choice separately')}</label>
          <p class="text-slate-600 font-normal">${say('Normal : gratuit dans la limite indiquée, puis au prix extra. Premium : toujours payant.','Normal choices use the free allowance, then the extra price. Premium choices are always paid.')}</p>
          ${group.options.map((o,i)=>`<div class="p-3 bg-slate-50 border rounded-xl space-y-2" data-choice="${i}">
            <div class="flex items-center gap-2">${photo(o,i)}
              <input required class="${field}" data-key="name" placeholder="${say('Nom de la variante','Variant name')}" value="${escapeHtml(o.name)}">
              <button type="button" data-remove="${i}" class="text-red-600 p-2" ${group.options.length===1?'disabled':''}>✕</button></div>
            <div class="grid grid-cols-${publish?3:2} gap-2" style="grid-template-columns:repeat(${publish?3:2},minmax(0,1fr))">
              <label>Type<select class="${field}" data-key="include_free"><option value="yes">Normal</option><option value="no" ${!o.include_free?'selected':''}>Premium</option></select></label>
              <label>${o.include_free ? 'Extra €' : 'Premium €'}<input type="number" step="0.01" min="${o.include_free?0:0.01}" required class="${field}" data-key="price" value="${o.price}"></label>
              ${publish ? `<label>${say('À la carte €','Standalone €')}<input type="number" step="0.01" min="0" class="${field}" data-key="standalone_price" placeholder="${o.price}" value="${o.standalone_price??''}"></label>` : ''}
            </div>
            <div class="pt-1.5 border-t border-slate-200/80 space-y-1.5">
              ${(o.upgrades || []).map((u,ui)=>`<div class="flex items-center gap-1.5 pl-2" data-upgrade="${i}:${ui}">
                <span class="text-amber-600 font-bold text-xs shrink-0">↳</span>
                <input required class="${field} !py-1.5 !text-xs" data-up-key="name" placeholder="${say('Ex: XL, Grand, Double...','Ex: XL, Large, Double...')}" value="${escapeHtml(u.name)}">
                <div class="relative w-24 shrink-0">
                  <input required type="number" step="0.01" min="0" class="${field} !py-1.5 !pr-7 !text-xs text-right font-bold" data-up-key="price" placeholder="1.00" value="${escapeHtml(u.price)}">
                  <span class="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-bold text-slate-400">+€</span>
                </div>
                <button type="button" data-remove-upgrade="${i}:${ui}" class="text-red-500 hover:bg-red-50 rounded-lg px-2 py-1 text-xs font-bold">✕</button>
              </div>`).join('')}
              <button type="button" data-add-upgrade="${i}" class="text-[11px] font-bold text-amber-700 hover:text-amber-800 bg-amber-50 hover:bg-amber-100 border border-dashed border-amber-300 rounded-lg px-2.5 py-1 transition-colors">
                + ${say('Upgrade (ex: XL +1€)', 'Upgrade (e.g. XL +1€)')}
              </button>
            </div></div>`).join('')}
          <button type="button" data-add class="text-orange-700 p-3 border border-dashed rounded-lg w-full">+ ${say('Ajouter une variante','Add variant')}</button>
        </section>
        <footer class="border-t p-4 flex gap-2 items-center"><p class="flex-1 text-slate-500 font-normal">${say('Les produits personnalisés gardent leurs propres réglages.','Customised products keep their own settings.')}</p>
        <button type="submit" class="bg-orange-600 rounded-xl px-4 py-3 text-white font-bold">${say('Enregistrer','Save')}</button></footer>
      </form>`;
      const form = overlay.querySelector('form');
      const area = form.querySelector('section');
      area.scrollTop = top;
      form.querySelector('[data-close]').onclick=()=>overlay.remove();
      form.elements.title.oninput=e=>group.title=e.target.value;
      form.elements.free_count.oninput=e=>group.free_count=Number(e.target.value);
      form.elements.publish.onchange=e=>{publish=e.target.checked;draw();};
      form.querySelector('[data-add]').onclick=()=>{
        group.options.push(blank()); draw();
        overlay.querySelector('[data-choice]:last-of-type input[data-key=name]')?.focus();
      };
      form.querySelectorAll('[data-remove]').forEach(b=>b.onclick=()=>{
        group.options.splice(Number(b.dataset.remove),1);draw();
      });
      form.querySelectorAll('[data-key]').forEach(el=>el.oninput=()=>{
        const o=group.options[el.closest('[data-choice]').dataset.choice];
        const key=el.dataset.key;
        if(key==='include_free'){o.include_free=el.value==='yes';draw();}
        else o[key]=el.value;
      });
      form.querySelectorAll('[data-add-upgrade]').forEach(b=>b.onclick=()=>{
        const o=group.options[Number(b.dataset.addUpgrade)];
        if(!Array.isArray(o.upgrades))o.upgrades=[];
        o.upgrades.push({name:'',price:1});
        draw();
        overlay.querySelector(`[data-upgrade="${b.dataset.addUpgrade}:${o.upgrades.length-1}"] input[data-up-key="name"]`)?.focus();
      });
      form.querySelectorAll('[data-remove-upgrade]').forEach(b=>b.onclick=()=>{
        const [ci,ui]=b.dataset.removeUpgrade.split(':').map(Number);
        group.options[ci]?.upgrades?.splice(ui,1);
        draw();
      });
      form.querySelectorAll('[data-up-key]').forEach(el=>el.oninput=()=>{
        const [ci,ui]=el.closest('[data-upgrade]').dataset.upgrade.split(':').map(Number);
        const up=group.options[ci]?.upgrades?.[ui];
        if(up)up[el.dataset.upKey]=el.value;
      });
      form.querySelectorAll('[data-photo]').forEach(el=>el.onchange=async()=>{
        if(!el.files[0])return;
        form.inert=true;
        try {
          const obj=el.dataset.photo==='-1'?group:group.options[el.dataset.photo];
          obj.image_url=await uploadImageFile(el.files[0],'variants');
          draw();
        } catch(e){alert(e.message);} finally {form.inert=false;}
      });
      form.onsubmit=async e=>{
        e.preventDefault();
        const options=group.options.map(o=>{
          const cleanedUps = cleanUpgradesList(o.upgrades);
          const next = {...o,name:o.name.trim(),price:Number(o.price),
            standalone_price:Number(o.standalone_price==null || o.standalone_price==='' ? o.price : o.standalone_price)};
          if (cleanedUps.length) next.upgrades = cleanedUps;
          else delete next.upgrades;
          return next;
        });
        if(!group.title.trim() || options.some(o=>!o.name) || new Set(options.map(o=>o.name.toLowerCase())).size!==options.length)
          return alert(say('Vérifiez les noms vides ou en double.','Check for blank or duplicate names.'));
        if(options.some(o=>o.upgrades && new Set(o.upgrades.map(u=>u.name.toLowerCase())).size!==o.upgrades.length))
          return alert(say('Nom d’upgrade en double dans une même variante.','Duplicate upgrade name in the same option.'));
        form.inert=true;
        try {
          const {error}=await supabase.rpc('save_restaurant_variant',{p_store:store.id,p_group:{...group,title:group.title.trim(),options},p_publish:publish});
          if(error)throw error;
          await loadVariants();
          await refreshMenuItems();
          overlay.remove();
          onSaved?.(variants.find(v=>v.id===group.id));
        } catch(e){alert(e.message);} finally {form.inert=false;}
      };
    }
    draw();
  }


  function filterHiddenGroups() {
    const hidden = new Set(variants.filter(v=>v.category_id && !isPublished(v)).map(v=>v.category_id));
    categories = categories.filter(c=>!hidden.has(c.id));
    items = items.filter(i=>!hidden.has(i.category_id));
    if (hidden.has(counterSelectedCat)) counterSelectedCat = null;
    if (hidden.has(managerSelectedCat)) managerSelectedCat = 'all';
  }

  async function initPos() {
    await Promise.all([fetchStaff(), fetchDiscounts(), loadVariants()]);
    filterHiddenGroups();
    fetchOrders();
    if(demo){
      syncDemo();
      setInterval(syncDemo,2000);
      document.addEventListener('visibilitychange',syncDemo);
      window.addEventListener('focus',syncDemo);
    }else if(supabase.adminPreview||supabase.codePreview){
      window.addEventListener('focus',()=>{if(activeTab==='live_orders')fetchOrders();});
      setInterval(()=>{if(!document.hidden && activeTab==='live_orders'&&!document.querySelector('dialog[open]'))fetchOrders();},15000);
    }else if (!demo) subscribeToOrders();
    if (!demo) {
      window.addEventListener('online', () => { isOnline = true; renderPosScreen(); syncOfflineQueue(); });
      window.addEventListener('offline', () => { isOnline = false; renderPosScreen(); });
      if (isOnline && offlinePendingCount > 0) syncOfflineQueue();
    }
  }

  function renderPosScreen({ revealLatest = false } = {}) {
    const previousTop = container.querySelector('#counter-lines')?.scrollTop;
    const uncompletedCount = orders.filter(o => o.status !== 'completed' && o.status !== 'cancelled').length;

    container.innerHTML = `
      <div class="flex-1 flex flex-col bg-slate-100 min-h-screen lg:h-full lg:overflow-hidden">
        ${isTestMode ? `
          <div class="bg-amber-400 text-slate-950 px-3 py-1.5 text-[11px] sm:text-xs font-black text-center flex items-center justify-center gap-2 shrink-0 border-b border-amber-500">
            <span>🧪 ${currentLang === 'en' ? 'TEST MODE ACTIVE — Not live. Fiscal chain & Z-reports are protected (test orders only).' : 'MODE TEST ACTIF — Ventes simulées. Données fiscales réelles protégées (commandes de test uniquement).'}</span>
          </div>
        ` : ''}
        ${(!isOnline || offlinePendingCount > 0) ? `
          <div class="bg-rose-600 text-white px-3 py-1.5 text-[11px] font-black text-center flex items-center justify-center gap-2 shrink-0">
            <span>${!isOnline ? (currentLang === 'en' ? '⚠ OFFLINE — Tickets are safely queued locally and will auto-sync when reconnected.' : '⚠ HORS LIGNE — Les tickets sont sauvegardés localement et seront synchronisés au retour réseau.') : (currentLang === 'en' ? `↻ Syncing ${offlinePendingCount} queued offline ticket(s)...` : `↻ Synchronisation de ${offlinePendingCount} ticket(s) hors ligne...`)}</span>
          </div>
        ` : ''}

        <!-- Top Cashier Bar -->
        <header class="bg-slate-900 text-white px-3.5 sm:px-5 py-2.5 sm:py-3 shadow-md shrink-0">
          <div class="flex items-center justify-between gap-2">
            <!-- Left: Store title & status -->
            <div class="flex items-center space-x-2.5 sm:space-x-3 min-w-0">
              <span class="w-2.5 h-2.5 rounded-full ${isTestMode ? 'bg-amber-400' : 'bg-emerald-400'} animate-pulse shrink-0"></span>
              <div class="leading-tight truncate">
                <h1 class="text-sm sm:text-base font-black tracking-tight truncate">${store.name} ${isTestMode ? '<span class="text-[10px] bg-amber-400 text-slate-950 px-1.5 py-0.5 rounded font-black ml-1">TEST</span>' : ''}</h1>
                <p class="text-[10px] sm:text-[11px] text-slate-400 hidden sm:block">${t('app_subtitle', currentLang)}</p>
              </div>
            </div>

            <!-- Center (Desktop/Tablet): Tab Switches -->
            <div class="hidden lg:flex items-center bg-slate-800 p-1 rounded-xl space-x-1">
              <button id="tab-counter-pos" class="px-2 xl:px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center space-x-1.5 ${activeTab === 'counter_pos' ? 'bg-orange-600 text-white shadow' : 'text-slate-300 hover:text-white'}">
                <span>${t('tab_counter', currentLang)}</span>
              </button>
              <button id="tab-live-orders" class="px-2 xl:px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center space-x-1.5 ${activeTab === 'live_orders' ? 'bg-orange-600 text-white shadow' : 'text-slate-300 hover:text-white'}">
                <span>${t('tab_orders', currentLang)}</span>
                ${uncompletedCount > 0 ? `
                  <span class="bg-white text-orange-600 text-[10px] font-black px-1.5 py-0.2 rounded-full">
                    ${uncompletedCount}
                  </span>
                ` : ''}
              </button>
              <button id="tab-analytics" class="px-2 xl:px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center space-x-1.5 ${activeTab === 'analytics' ? 'bg-orange-600 text-white shadow' : 'text-slate-300 hover:text-white'}">
                <span>${t('tab_analytics', currentLang)}</span>
              </button>
              <button id="tab-menu-manager" class="px-2 xl:px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center space-x-1.5 ${activeTab === 'menu_manager' ? 'bg-orange-600 text-white shadow' : 'text-slate-300 hover:text-white'}">
                <span>${t('tab_menu', currentLang)}</span>
              </button>
            <button id="tab-variants" class="px-2 xl:px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center space-x-1.5 ${activeTab === 'variants' ? 'bg-orange-600 text-white shadow' : 'text-slate-300 hover:text-white'}">
                <span>${say('Variantes','Variants')}</span>
              </button>
            <button id="tab-website-admin" class="px-2 xl:px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center space-x-1.5 ${activeTab === 'website_admin' ? 'bg-teal-600 text-white shadow' : 'text-slate-300 hover:text-white'}">
                <span>${say('Site Web','Website')}</span>
              </button>
            <button id="tab-marketing" class="px-2 xl:px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center space-x-1.5 ${activeTab === 'marketing' ? 'bg-teal-600 text-white shadow' : 'text-slate-300 hover:text-white'}">
                <span>${say('Marketing','Marketing')}</span>
              </button>
            </div>

            <!-- Right: Staff Profile, Language & Actions -->
            <div class="flex items-center space-x-1.5 sm:space-x-2 shrink-0">
              <!-- Calculator Toggle -->
              <button id="toggle-calculator-btn" type="button" title="${say('Calculatrice', 'Calculator')}" aria-label="${say('Calculatrice', 'Calculator')}" aria-pressed="${calcState.open}" class="px-2.5 sm:px-3 py-2 rounded-xl border text-xs font-extrabold flex items-center gap-1.5 transition-all active:scale-95 ${calcState.open ? 'bg-orange-600 text-white border-orange-500 shadow-md shadow-orange-600/30' : 'bg-slate-800 hover:bg-slate-700 text-white border-slate-600'}">
                <svg class="w-5 h-5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><rect x="4" y="2" width="16" height="20" rx="2" stroke-width="2"/><rect x="8" y="6" width="8" height="3" rx="0.5" stroke-width="1.8"/><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2" d="M8 13h.01M12 13h.01M16 13h.01M8 17h.01M12 17h.01M16 17h.01"/></svg>
                <span class="hidden sm:inline xl:hidden">Calc</span>
                <span class="hidden xl:inline">${say('Calculatrice', 'Calculator')}</span>
              </button>

              <!-- Language Switcher -->
              ${renderLangSwitch(currentLang)}

              <!-- Active Cashier Pill -->
              <button id="switch-staff-btn" class="text-xs bg-slate-800 hover:bg-slate-700 text-orange-400 px-2.5 sm:px-3 py-1.5 rounded-xl font-bold flex items-center space-x-1 transition-colors border border-slate-700">
                <span class="w-2 h-2 rounded-full bg-orange-500 shrink-0"></span>
                <span class="truncate max-w-[85px] sm:max-w-none">${currentStaff ? currentStaff.name : 'Caissier'}</span>
                <span class="text-[10px] text-slate-400 font-normal hidden sm:inline">(${currentStaff?.role === 'owner' ? 'Patron' : 'Caissier'})</span>
              </button>

              <button id="test-sound-btn" title="${t('sound_test_title', currentLang)}" class="p-2 text-slate-400 hover:text-white bg-slate-800 rounded-xl transition-colors">
                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15.536 8.464a5 5 0 010 7.072m2.828-9.9a9 9 0 010 12.728M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z"/></svg>
              </button>
              <button id="lock-pos-btn" title="${t('lock_title', currentLang)}" class="p-2 text-slate-400 hover:text-white bg-slate-800 rounded-xl transition-colors">
                <svg class="w-4 h-4 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"/></svg>
              </button>
            </div>
          </div>

          <!-- Mobile Tab Bar (Visible on mobile screens) -->
          <div class="grid grid-cols-7 gap-1 mt-2 pt-2 border-t border-slate-800/80 lg:hidden">
            <button id="mobile-tab-counter-pos" class="py-1.5 px-1 rounded-xl text-center font-bold text-[11px] flex flex-col items-center justify-center transition-all ${activeTab === 'counter_pos' ? 'bg-orange-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'}">
              <span class="text-sm">🧾</span>
              <span class="mt-0.5 leading-none">${t('tab_counter_short', currentLang)}</span>
            </button>
            <button id="mobile-tab-live-orders" class="py-1.5 px-1 rounded-xl text-center font-bold text-[11px] flex flex-col items-center justify-center transition-all ${activeTab === 'live_orders' ? 'bg-orange-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'}">
              <span class="relative text-sm">
                🔔
                ${uncompletedCount > 0 ? `
                  <span class="absolute -top-1.5 -right-2.5 bg-red-500 text-white text-[9px] font-black w-4 h-4 rounded-full flex items-center justify-center">
                    ${uncompletedCount}
                  </span>
                ` : ''}
              </span>
              <span class="mt-0.5 leading-none">${t('tab_orders_short', currentLang)}</span>
            </button>
            <button id="mobile-tab-analytics" class="py-1.5 px-1 rounded-xl text-center font-bold text-[11px] flex flex-col items-center justify-center transition-all ${activeTab === 'analytics' ? 'bg-orange-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'}">
              <span class="text-sm">📊</span>
              <span class="mt-0.5 leading-none">${t('tab_analytics_short', currentLang)}</span>
            </button>
            <button id="mobile-tab-menu-manager" class="py-1.5 px-1 rounded-xl text-center font-bold text-[11px] flex flex-col items-center justify-center transition-all ${activeTab === 'menu_manager' ? 'bg-orange-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'}">
              <span class="text-sm">🍽️</span>
              <span class="mt-0.5 leading-none">${t('tab_menu_short', currentLang)}</span>
            </button>
            <button id="mobile-tab-variants" class="py-1.5 px-1 rounded-xl text-center font-bold text-[10px] flex flex-col items-center justify-center transition-all ${activeTab === 'variants' ? 'bg-orange-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'}">
              <span class="text-sm">◈</span>
              <span class="mt-0.5 leading-none truncate max-w-full">${say('Variantes','Variants')}</span>
            </button>
            <button id="mobile-tab-website-admin" class="py-1.5 px-1 rounded-xl text-center font-bold text-[10px] flex flex-col items-center justify-center transition-all ${activeTab === 'website_admin' ? 'bg-teal-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'}">
              <span class="text-sm">🌐</span>
              <span class="mt-0.5 leading-none truncate max-w-full">${say('Site','Site')}</span>
            </button>
            <button id="mobile-tab-marketing" class="py-1.5 px-1 rounded-xl text-center font-bold text-[10px] flex flex-col items-center justify-center transition-all ${activeTab === 'marketing' ? 'bg-teal-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'}">
              <span class="text-sm">📣</span>
              <span class="mt-0.5 leading-none truncate max-w-full">${say('Mktg','Mktg')}</span>
            </button>
          </div>
        </header>

        <!-- Main Workspace -->
        <div class="flex-1 overflow-y-auto lg:overflow-hidden flex flex-col p-2.5 sm:p-4 pb-24 lg:pb-4">
          ${activeTab === 'live_orders' 
            ? renderLiveOrdersWorkspace() 
            : activeTab === 'counter_pos' 
            ? renderCounterPosWorkspace() 
            : activeTab === 'analytics'
            ? renderAnalyticsWorkspace()
            : activeTab === 'variants'
            ? variantWorkspace()
            : activeTab === 'website_admin'
            ? getSiteAdmin().renderHtml()
            : activeTab === 'marketing'
            ? getMarketingPortal().renderHtml()
            : renderMenuManagerWorkspace()}
        </div>
      </div>
    `;

    if(supabase.codePreview){
      container.querySelectorAll('#switch-staff-btn,[id$="tab-menu-manager"],[id$="tab-variants"],[id$="tab-analytics"],[id$="tab-website-admin"],[id$="tab-marketing"]').forEach(el=>el.remove());
    }
    // Bind Desktop & Mobile Tabs
    const switchTab = (tab) => {
      activeTab = tab;
      renderPosScreen();
    };

    container.querySelector('#tab-live-orders')?.addEventListener('click', () => switchTab('live_orders'));
    container.querySelector('#mobile-tab-live-orders')?.addEventListener('click', () => switchTab('live_orders'));

    container.querySelector('#tab-counter-pos')?.addEventListener('click', () => switchTab('counter_pos'));
    container.querySelector('#mobile-tab-counter-pos')?.addEventListener('click', () => switchTab('counter_pos'));

    container.querySelector('#tab-analytics')?.addEventListener('click', () => switchTab('analytics'));
    container.querySelector('#mobile-tab-analytics')?.addEventListener('click', () => switchTab('analytics'));

    container.querySelector('#tab-menu-manager')?.addEventListener('click', () => switchTab('menu_manager'));
    container.querySelector('#mobile-tab-menu-manager')?.addEventListener('click', () => switchTab('menu_manager'));

    container.querySelectorAll('#tab-variants,#mobile-tab-variants').forEach(b=>b.onclick=()=>switchTab('variants'));
    container.querySelectorAll('#tab-website-admin,#mobile-tab-website-admin').forEach(b=>b.onclick=()=>switchTab('website_admin'));
    container.querySelectorAll('#tab-marketing,#mobile-tab-marketing').forEach(b=>b.onclick=()=>switchTab('marketing'));
    if(activeTab==='variants'){
      container.querySelectorAll('[data-variant-group]').forEach(tile => {
        tile.ontoggle = () => {
          if (tile.open) expandedGroups.add(tile.dataset.variantGroup);
          else expandedGroups.delete(tile.dataset.variantGroup);
        };
      });
      container.querySelector('#new-group').onclick=()=>editGroup(null);
      container.querySelectorAll('[data-edit-group]').forEach(b=>b.onclick=()=>editGroup(variants.find(v=>v.id===b.dataset.editGroup)));
    }
    bindLangSwitchEvents();
    container.querySelector('#switch-staff-btn')?.addEventListener('click', openStaffSwitchModal);
    container.querySelector('#lock-pos-btn')?.addEventListener('click', lockPos);
    container.querySelector('#toggle-calculator-btn')?.addEventListener('click', toggleCalculator);
    container.querySelector('#test-sound-btn')?.addEventListener('click', () => playOrderAlert());
    syncCalculatorHeaderLabel();

    if (activeTab === 'live_orders') {
      bindLiveOrdersEvents();
    } else if (activeTab === 'counter_pos') {
      bindCounterPosEvents();
      const list = container.querySelector('#counter-lines');
      if (list) list.scrollTop = revealLatest || previousTop == null ? list.scrollHeight : previousTop;
    } else if (activeTab === 'analytics') {
      bindAnalyticsEvents();
    } else if (activeTab === 'menu_manager') {
      if(demo){
        const manual=container.querySelector('#manual-sync-btn');
        if(manual){
          manual.removeAttribute('id');
          manual.disabled=true;
          manual.className='bg-teal-100 text-teal-900 px-3 py-2 rounded-xl text-xs font-bold';
          manual.textContent=currentLang==='en'?'Website · Auto-sync':'Site · Synchro automatique';
        }
      }
      bindMenuManagerEvents();
    } else if (activeTab === 'website_admin') {
      getSiteAdmin().bind(container, () => renderPosScreen());
    } else if (activeTab === 'marketing') {
      getMarketingPortal().bind(container, () => renderPosScreen());
    }
  }

  // TAB 1: Live Orders Queue
  function displayOrderNumber(order) {
    return order.daily_number == null
      ? String(order.order_number ?? order.id)
      : String(order.daily_number).padStart(3, '0');
  }

  function renderLiveOrdersWorkspace() {
    const activeOrders = orders.filter(o => o.status !== 'completed' && o.status !== 'cancelled');
    const completedOrders = orders.filter(o => o.status === 'completed');

    return `
      <div class="flex-1 flex flex-col min-h-0 space-y-3 sm:space-y-4">
        <!-- Live Stats summary -->
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 sm:gap-3 shrink-0">
          <div class="bg-white rounded-2xl p-2.5 sm:p-3 border border-slate-200 shadow-sm flex items-center justify-between">
            <div>
              <div class="text-[10px] sm:text-[11px] font-bold text-slate-400 uppercase tracking-tight">${t('stat_received', currentLang)}</div>
              <div class="text-xl sm:text-2xl font-black text-amber-600">${orders.filter(o => o.status === 'received').length}</div>
            </div>
            <span class="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center font-black text-xs sm:text-sm">1</span>
          </div>

          <div class="bg-white rounded-2xl p-2.5 sm:p-3 border border-slate-200 shadow-sm flex items-center justify-between">
            <div>
              <div class="text-[10px] sm:text-[11px] font-bold text-slate-400 uppercase tracking-tight">${t('stat_preparing', currentLang)}</div>
              <div class="text-xl sm:text-2xl font-black text-blue-600">${orders.filter(o => o.status === 'preparing').length}</div>
            </div>
            <span class="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center font-black text-xs sm:text-sm">2</span>
          </div>

          <div class="bg-white rounded-2xl p-2.5 sm:p-3 border border-slate-200 shadow-sm flex items-center justify-between">
            <div>
              <div class="text-[10px] sm:text-[11px] font-bold text-slate-400 uppercase tracking-tight">${t('stat_ready', currentLang)}</div>
              <div class="text-xl sm:text-2xl font-black text-green-600">${orders.filter(o => o.status === 'ready').length}</div>
            </div>
            <span class="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-green-50 text-green-600 flex items-center justify-center font-black text-xs sm:text-sm">3</span>
          </div>

          <div class="bg-white rounded-2xl p-2.5 sm:p-3 border border-slate-200 shadow-sm flex items-center justify-between">
            <div>
              <div class="text-[10px] sm:text-[11px] font-bold text-slate-400 uppercase tracking-tight">${t('stat_total_today', currentLang)}</div>
              <div class="text-xl sm:text-2xl font-black text-slate-800">${orders.length}</div>
            </div>
            <span class="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center font-black text-xs sm:text-sm">✓</span>
          </div>
        </div>

        <!-- Orders Queue Grid -->
        <div class="flex-1 overflow-y-auto">
          ${activeOrders.length === 0 ? `
            <div class="h-full min-h-[220px] flex flex-col items-center justify-center text-center p-6 sm:p-8 bg-white rounded-3xl border border-slate-200 shadow-sm">
              <div class="w-14 h-14 sm:w-16 sm:h-16 bg-slate-100 text-slate-400 rounded-full flex items-center justify-center mb-3">
                <svg class="w-7 h-7 sm:w-8 sm:h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
              </div>
              <h3 class="font-bold text-slate-800 text-base sm:text-lg">${t('no_orders_title', currentLang)}</h3>
              <p class="text-xs text-slate-400 max-w-sm mt-1">${t('no_orders_desc', currentLang)}</p>
            </div>
          ` : `
            <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
              ${activeOrders.map(order => renderOrderCard(order)).join('')}
            </div>
          `}

          <!-- Completed Orders Section -->
          ${completedOrders.length > 0 ? `
            <div class="mt-6 sm:mt-8 pt-4">
              <h3 class="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3">${t('last_completed_orders', currentLang)}</h3>
              <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
                ${completedOrders.map(order => `
                  <div class="bg-white/80 rounded-2xl p-3 border border-slate-200 text-xs opacity-90 flex flex-col gap-2">
                    <div class="min-w-0">
                      <div class="font-bold text-slate-800 truncate">#${displayOrderNumber(order)} • ${escapeHtml(order.customer_name) || t('counter_customer', currentLang)}</div>
                      <div class="text-[11px] text-slate-500 mt-0.5 truncate">
                        ${order.created_at ? new Date(order.created_at).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' }) + ' • ' : ''}
                        ${order.staff_name ? `<span class="font-semibold text-orange-600">${order.staff_name}</span> • ` : ''}
                        ${Number(order.total_price).toFixed(2)} €
                      </div>
                    </div>
                    <div class="flex flex-wrap items-center gap-1">
                      <button type="button" data-duplicate-id="${order.id}" class="bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold rounded-lg px-2 py-2">
                        🖨 ${currentLang === 'en' ? 'Print copy' : 'Duplicata'}
                      </button>
                      <button data-receipt-id="${order.id}" class="text-[10px] font-bold text-orange-600 hover:text-orange-700 bg-orange-50 hover:bg-orange-100 px-2 py-1 rounded-lg border border-orange-200 shadow-sm transition-colors">
                        🧾 Note
                      </button>
                      <span class="bg-green-100 text-green-800 text-[10px] font-extrabold px-1.5 py-0.5 rounded-full">${t('status_paid', currentLang)}</span>
                    </div>
                  </div>
                `).join('')}
              </div>
            </div>
          ` : ''}
        </div>
      </div>
    `;
  }

  function renderOrderCard(order) {
    const isNew = order.status === 'received';
    const isPreparing = order.status === 'preparing';

    return `
      <div class="bg-white rounded-3xl border ${isNew ? 'border-amber-400 ring-2 ring-amber-400/20' : isPreparing ? 'border-blue-400' : 'border-green-400'} p-5 shadow-sm flex flex-col justify-between space-y-4">
        <div>
          <div class="flex justify-between items-start">
            <div class="flex items-center space-x-2">
              <span class="text-2xl font-black text-slate-900">#${displayOrderNumber(order)}</span>
              <span class="text-xs font-bold px-2.5 py-0.5 rounded-full ${isNew ? 'bg-amber-100 text-amber-900' : isPreparing ? 'bg-blue-100 text-blue-900' : 'bg-green-100 text-green-900'}">
                ${isNew ? t('status_received', currentLang) : isPreparing ? t('status_preparing', currentLang) : t('status_ready', currentLang)}
              </span>
            </div>
            <div class="text-right">
              <span class="text-sm font-extrabold text-slate-900 block">${Number(order.total_price).toFixed(2)} €</span>
              ${Number(order.discount_amount) > 0 ? `<span class="text-[10px] font-bold text-emerald-600">🏷️ -${Number(order.discount_amount).toFixed(2)} €</span>` : ''}
            </div>
          </div>

          <div class="text-xs text-slate-500 mt-1 flex items-center justify-between">
            <span class="font-bold text-slate-800">${escapeHtml(order.customer_name) || t('client_default', currentLang)}</span>
            ${order.customer_phone ? `<a href="tel:${escapeHtml(order.customer_phone)}" class="text-orange-600 font-semibold hover:underline">${escapeHtml(order.customer_phone)}</a>` : ''}
          </div>
          <div class="text-[11px] text-orange-600 font-semibold mt-0.5">
            ${t('desired_time', currentLang)} ${escapeHtml(order.pickup_time) || t('asap', currentLang)}
          </div>
        </div>

        <div class="bg-slate-50 rounded-2xl p-3 text-xs divide-y divide-slate-300 border border-slate-100 max-h-48 overflow-y-auto">
          ${(order.restaurant_order_items || []).map(it => `
            <div class="flex justify-between items-start py-2 first:pt-0 last:pb-0">
              <div>
                <span class="font-bold text-slate-900">${it.quantity}x ${escapeHtml(it.item_name)}</span>
                <div class="text-[11px] text-slate-500 space-y-0.5 mt-0.5">
                  ${formatLineOptionsHtml(it)}
                </div>
              </div>
              <span class="font-semibold text-slate-700">${Number(it.total_price).toFixed(2)} €</span>
            </div>
          `).join('')}
        </div>

        <div class="pt-2 border-t border-slate-100 flex items-center gap-2">
          ${isNew ? `
            <button data-order-id="${order.id}" data-action="prepare" class="order-action-btn flex-1 bg-blue-600 hover:bg-blue-700 text-white font-bold py-2.5 px-3 rounded-xl text-xs transition-colors shadow">
              ${t('btn_prepare', currentLang)}
            </button>
          ` : isPreparing ? `
            <button data-order-id="${order.id}" data-action="ready" class="order-action-btn flex-1 bg-green-600 hover:bg-green-700 text-white font-bold py-2.5 px-3 rounded-xl text-xs transition-colors shadow">
              ${t('btn_mark_ready', currentLang)}
            </button>
          ` : `
            <button data-order-id="${order.id}" data-action="complete" class="order-action-btn flex-1 bg-slate-900 hover:bg-black text-white font-bold py-2.5 px-3 rounded-xl text-xs transition-colors shadow">
              ${t('btn_pay_complete', currentLang)}
            </button>
          `}
        </div>
      </div>
    `;
  }

  function bindLiveOrdersEvents() {
    container.querySelectorAll('.order-action-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const orderId = btn.getAttribute('data-order-id');
        const action = btn.getAttribute('data-action');

        if (action === 'prepare') {
          updateOrderStatus(orderId, 'preparing');
        } else if (action === 'ready') {
          updateOrderStatus(orderId, 'ready');
        } else if (action === 'complete') {
          openPaymentValidationModal(orderId);
        }
      });
    });

    container.querySelectorAll('[data-duplicate-id]').forEach(btn => {
      btn.addEventListener('click', () => {
        const order = orders.find(o => String(o.id) === btn.dataset.duplicateId && o.status === 'completed');
        if (!order?.restaurant_order_items?.length) {
          alert(currentLang === 'en' ? 'Order details unavailable. Refresh and retry.' : 'Détails indisponibles. Actualisez et réessayez.');
          return;
        }
        const label = currentLang === 'en' ? 'DUPLICATE' : 'DUPLICATA';
        printHtmlContent(`<div class="center bold">${label}</div>${buildThermalReceiptHtml(order)}`, label);
      });
    });

    container.querySelectorAll('[data-receipt-id]').forEach(btn => {
      btn.addEventListener('click', () => {
        const orderId = btn.getAttribute('data-receipt-id');
        const ord = orders.find(o => String(o.id) === orderId);
        if (ord) openReceiptModal(ord, ord.restaurant_order_items);
      });
    });
  }

  function openPaymentValidationModal(orderId) {
    const order = orders.find(o => o.id === orderId);
    if (!order) return;

    const baseTotal = Number(order.subtotal_price > 0 ? order.subtotal_price : order.total_price);
    let modalDiscount = order.discount_amount > 0 ? {
      name: order.discount_name || t('discount_apply', currentLang),
      discount_type: order.discount_type || 'fixed',
      value: Number(order.discount_value || order.discount_amount)
    } : null;
    let selectedMethod = null;

    const modal = document.createElement('div');
    modal.className = 'fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4 animate-fade-in';

    function drawPayModal() {
      const discAmount = calculateDiscountAmount(baseTotal, modalDiscount);
      const finalTotal = Math.max(0, baseTotal - discAmount);

      modal.innerHTML = `
        <div class="bg-white w-full max-w-sm rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl text-center space-y-4 safe-bottom">
          <div class="w-10 h-1 bg-slate-300 rounded-full mx-auto mb-2 sm:hidden shrink-0"></div>
          <h3 class="text-lg font-black text-slate-900">${t('pay_modal_title', currentLang, displayOrderNumber(order))}</h3>

          <div>
            ${discAmount > 0 ? `
              <div class="text-xs text-slate-400 line-through">${baseTotal.toFixed(2)} €</div>
              <div class="text-3xl font-black text-orange-600">${finalTotal.toFixed(2)} €</div>
              <div class="text-xs font-bold text-emerald-600 mt-0.5">${escapeHtml(formatDiscountLabel(modalDiscount))}: -${discAmount.toFixed(2)} €</div>
            ` : `
              <div class="text-3xl font-black text-orange-600">${finalTotal.toFixed(2)} €</div>
            `}
          </div>

          <!-- Optional Discount Selector -->
          <div class="bg-slate-50 border border-slate-200 rounded-2xl p-3 text-left space-y-2">
            <div class="flex items-center justify-between">
              <span class="text-[11px] font-bold text-slate-600">🏷️ ${t('discount_apply', currentLang)}</span>
              ${modalDiscount ? `<button type="button" id="pay-clear-disc" class="text-[11px] font-bold text-red-500 hover:underline">${t('delete', currentLang)}</button>` : ''}
            </div>
            ${discountsList.length > 0 ? `
              <div class="flex flex-wrap gap-1.5">
                ${discountsList.map(d => {
                  const isActive = modalDiscount && modalDiscount.name === d.name && modalDiscount.discount_type === d.discount_type && Number(modalDiscount.value) === Number(d.value);
                  return `
                    <button type="button" data-pay-disc-id="${d.id}" class="px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all ${isActive ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white text-slate-700 border-slate-200 hover:border-orange-300'}">
                      ${escapeHtml(formatDiscountLabel(d))}
                    </button>
                  `;
                }).join('')}
              </div>
            ` : ''}
            <div class="flex items-center gap-1.5 pt-1">
              <input type="number" step="0.5" min="0" id="pay-custom-disc-val" placeholder="${currentLang === 'en' ? 'Custom' : 'Libre'}" class="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-bold bg-white">
              <select id="pay-custom-disc-type" class="px-2 py-1.5 rounded-lg border border-slate-200 text-xs font-bold bg-white">
                <option value="percentage">%</option>
                <option value="fixed">€</option>
              </select>
              <button type="button" id="pay-apply-custom-disc" class="px-3 py-1.5 bg-slate-900 text-white rounded-lg text-xs font-bold">OK</button>
            </div>
          </div>

          <p class="text-xs text-slate-500">
            ${t('cashed_by', currentLang)} <strong>${currentStaff?.name || t('role_cashier', currentLang)}</strong>
          </p>

          <div class="grid grid-cols-2 gap-3 pt-1">
            <button id="pay-cash-btn" class="p-4 rounded-2xl border-2 ${selectedMethod === 'cash' ? 'border-orange-500 bg-orange-50 ring-2 ring-orange-500/30' : 'border-slate-200 hover:border-orange-500 hover:bg-orange-50/50'} text-slate-800 font-bold text-sm flex flex-col items-center space-y-1 transition-all active:scale-95">
              <span class="text-2xl">💵</span>
              <span>${t('pay_cash', currentLang)}</span>
            </button>
            <button id="pay-card-btn" class="p-4 rounded-2xl border-2 ${selectedMethod === 'card' ? 'border-orange-500 bg-orange-50 ring-2 ring-orange-500/30' : 'border-slate-200 hover:border-orange-500 hover:bg-orange-50/50'} text-slate-800 font-bold text-sm flex flex-col items-center space-y-1 transition-all active:scale-95">
              <span class="text-2xl">💳</span>
              <span>${t('pay_card', currentLang)}</span>
            </button>
          </div>

          ${selectedMethod ? `
            <div class="grid grid-cols-1 gap-2 pt-2">
              <button id="pay-complete-btn" class="w-full py-3 rounded-xl bg-slate-900 hover:bg-black text-white font-bold text-sm transition-all active:scale-95 shadow">
                ${currentLang === 'en' ? 'Complete' : 'Terminer'}
              </button>
              <button id="pay-complete-print-btn" class="w-full py-3 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-sm transition-all active:scale-95 shadow-md shadow-orange-600/25">
                🖨️ ${currentLang === 'en' ? 'Complete & Print' : 'Terminer & Imprimer'}
              </button>
            </div>
          ` : ''}

          <button id="cancel-pay-btn" class="text-xs text-slate-400 hover:text-slate-600 font-semibold pt-2">${t('cancel', currentLang)}</button>
        </div>
      `;

      modal.querySelector('#pay-clear-disc')?.addEventListener('click', () => {
        modalDiscount = null;
        drawPayModal();
      });

      modal.querySelectorAll('[data-pay-disc-id]').forEach(b => {
        b.addEventListener('click', () => {
          const d = discountsList.find(x => x.id === b.getAttribute('data-pay-disc-id'));
          if (d) {
            modalDiscount = { name: d.name, discount_type: d.discount_type, value: Number(d.value) };
            drawPayModal();
          }
        });
      });

      modal.querySelector('#pay-apply-custom-disc')?.addEventListener('click', () => {
        const val = parseFloat(modal.querySelector('#pay-custom-disc-val').value);
        const dtype = modal.querySelector('#pay-custom-disc-type').value;
        if (!isNaN(val) && val > 0) {
          modalDiscount = { name: t('discount_apply', currentLang), discount_type: dtype, value: val };
          drawPayModal();
        }
      });

      const buildExtra = () => {
        const discAmount = calculateDiscountAmount(baseTotal, modalDiscount);
        const finalTotal = Math.max(0, baseTotal - discAmount);
        return {
          subtotal_price: baseTotal,
          discount_name: modalDiscount && discAmount > 0 ? modalDiscount.name : null,
          discount_type: modalDiscount && discAmount > 0 ? modalDiscount.discount_type : null,
          discount_value: modalDiscount && discAmount > 0 ? Number(modalDiscount.value) : 0,
          discount_amount: discAmount,
          total_price: finalTotal
        };
      };

      modal.querySelector('#pay-cash-btn').addEventListener('click', () => {
        selectedMethod = 'cash';
        drawPayModal();
      });

      modal.querySelector('#pay-card-btn').addEventListener('click', () => {
        selectedMethod = 'card';
        drawPayModal();
      });

      modal.querySelector('#pay-complete-btn')?.addEventListener('click', () => {
        const extra = buildExtra();
        modal.remove();
        updateOrderStatus(orderId, 'completed', 'paid', selectedMethod, extra);
      });

      modal.querySelector('#pay-complete-print-btn')?.addEventListener('click', () => {
        const extra = buildExtra();
        const orderToPrint = { ...order, ...extra, payment_method: selectedMethod, payment_status: 'paid' };
        modal.remove();
        printThermalReceiptDirect(orderToPrint, order.restaurant_order_items);
        updateOrderStatus(orderId, 'completed', 'paid', selectedMethod, extra);
      });

      modal.querySelector('#cancel-pay-btn').addEventListener('click', () => {
        modal.remove();
      });
    }

    document.body.appendChild(modal);
    drawPayModal();
  }

  // Render a single counter product tile with compact thumbnail and clean padding
  function renderCounterProductTile(item) {
    const hasSizes = item.sizes && item.sizes.length > 0;
    const hasUps = itemHasUpgrades(item);
    const hasSec = item.secondary_variation && Array.isArray(item.secondary_variation.options) && item.secondary_variation.options.length > 0;
    const minPrice = hasSizes ? Math.min(...item.sizes.map(s => Number(s.price))) : Number(item.price);
    const stepsCount = getItemSteps(item).length;

    return `
      <button data-counter-item-id="${item.id}" class="counter-product-card bg-slate-50 hover:bg-orange-50/70 hover:border-orange-400 border border-slate-200 rounded-xl p-2 text-center transition-all flex flex-col items-center justify-between active:scale-95 shadow-xs group overflow-hidden">
        <div class="w-full space-y-1 min-w-0 flex flex-col items-center">
          <div class="w-20 h-20 sm:w-24 sm:h-24 mx-auto rounded-xl overflow-hidden bg-slate-200/60 mb-1 border border-slate-100 flex items-center justify-center shrink-0 shadow-inner">
            ${item.image_url ? `
              <img src="${escapeHtml(item.image_url)}" alt="${escapeHtml(item.name)}" class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200">
            ` : `
              <span class="text-2xl sm:text-3xl text-slate-400">🍽️</span>
            `}
          </div>
          <span class="font-bold text-slate-900 text-xs sm:text-sm line-clamp-2 leading-tight block text-center w-full group-hover:text-orange-700">${escapeHtml(item.name)}</span>
          ${(hasSizes && item.sizes.length > 1) || hasUps || hasSec || stepsCount > 0 ? `
            <span class="inline-block text-[9px] sm:text-[10px] font-semibold text-slate-500 bg-white border border-slate-200 px-1.5 py-0.5 rounded-md truncate max-w-full">
              ${[hasSizes && item.sizes.length > 1 ? `${item.sizes.length} formats` : '', hasUps ? 'Upgrade' : '', hasSec ? (item.secondary_variation.title || 'Formule') : '', stepsCount > 0 ? `${stepsCount} étape${stepsCount > 1 ? 's' : ''}` : ''].filter(Boolean).join(' • ')}
            </span>
          ` : ''}
        </div>
        <div class="flex justify-center items-center pt-1 border-t border-slate-200/60 w-full mt-auto shrink-0">
          <span class="font-black text-orange-600 text-xs sm:text-sm text-center">${(hasSizes && item.sizes.length > 1) || hasUps || hasSec ? 'Dès ' : ''}${minPrice.toFixed(2)} €</span>
        </div>
      </button>
    `;
  }

  // TAB 2: Counter POS (Walk-in quick ordering)
  function renderCounterPosWorkspace() {
    const sortedCategories = byCatalogName(categories);
    const sortedItems = byCatalogName(items.filter(i=>i.is_available!==false || !variants.some(v=>v.category_id===i.category_id)));
    const isHome = !counterSelectedCat;
    const currentCat = categories.find(c => c.id === counterSelectedCat);
    const catItems = isHome ? sortedItems : sortedItems.filter(i => i.category_id === counterSelectedCat);
    const subtotal = counterTicket.reduce((sum, line) => sum + (line.unit_price * line.quantity), 0);
    const discountAmount = calculateDiscountAmount(subtotal, activeTicketDiscount);
    const total = Math.max(0, subtotal - discountAmount);
    const totalItemsCount = counterTicket.reduce((sum, line) => sum + line.quantity, 0);

    return `
      <div class="flex flex-col lg:flex-row gap-3 sm:gap-4 h-[calc(100dvh-7.5rem)] max-h-[calc(100dvh-7.5rem)] sm:h-[calc(100dvh-7rem)] sm:max-h-[calc(100dvh-7rem)] min-h-0 overflow-hidden relative">
        ${!isHome ? `
          <!-- Collapsible Left Category Slider (shown when a category is selected) -->
          <div class="hidden sm:flex flex-col ${isCatSliderOpen ? 'flex-1' : 'w-20 xl:w-24'} bg-white rounded-2xl sm:rounded-3xl p-2 border border-slate-200 shadow-sm shrink-0 min-h-0 h-full relative transition-all duration-200">
            <button id="toggle-cat-slider-btn" title="${isCatSliderOpen ? (currentLang === 'en' ? 'Slide Back' : 'Réduire') : (currentLang === 'en' ? 'Menu' : 'Menu')}" class="absolute -right-3.5 top-1/2 -translate-y-1/2 z-20 bg-white hover:bg-orange-50 text-slate-700 border border-slate-300 shadow-md rounded-full px-1.5 py-3 text-[10px] font-black flex flex-col items-center gap-0.5 cursor-pointer">
              <span>${isCatSliderOpen ? '◀' : '▶'}</span>
              <span class="[writing-mode:vertical-rl] rotate-180 tracking-wider uppercase">${currentLang === 'en' ? 'Menu' : 'Menu'}</span>
            </button>
            ${isCatSliderOpen ? `
              <div class="flex items-center justify-end gap-1 px-2 pb-1.5 border-b border-slate-100 shrink-0">
                ${[2, 3, 4, 5, 6].map(n => `
                  <button data-grid-cols="${n}" class="grid-cols-btn w-6 h-6 rounded-md text-[10px] font-black transition-all ${counterGridCols === n ? 'bg-orange-600 text-white shadow' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}">${n}</button>
                `).join('')}
              </div>
            ` : ''}
            <div class="flex-1 min-h-0 overflow-y-auto ${isCatSliderOpen ? `grid ${COUNTER_GRID_COLS_CLASS[getCounterGridCols()]} gap-3 content-start p-3` : 'space-y-1.5'} py-2 hide-scrollbar"${isCatSliderOpen ? ` style="grid-template-columns:repeat(${getCounterGridCols()},minmax(0,1fr))"` : ''}>
              <!-- Home / All Categories mini-tile -->
              <button data-counter-cat="" class="counter-cat-btn w-full ${isCatSliderOpen ? 'p-4 rounded-2xl' : 'p-1.5 rounded-xl'} text-center transition-all flex flex-col items-center justify-center gap-2 group ${isHome ? 'bg-orange-600 text-white shadow-md shadow-orange-600/25 ring-2 ring-orange-500' : 'bg-slate-50 text-slate-700 hover:bg-slate-100 border border-slate-100'}">
                <div class="${isCatSliderOpen ? 'w-24 h-24 sm:w-28 sm:h-28 text-4xl rounded-2xl' : 'w-8 h-8 text-sm rounded-lg'} ${isHome ? 'bg-orange-500 text-white' : 'bg-white text-orange-600'} flex items-center justify-center font-bold shadow-xs">
                  🏠
                </div>
                <span class="${isCatSliderOpen ? 'text-sm font-black' : 'text-[10px] font-bold'} leading-tight line-clamp-1 block w-full text-center">${currentLang === 'en' ? 'Home' : 'Accueil'}</span>
              </button>

              ${sortedCategories.map(c => {
                const isSel = c.id === counterSelectedCat;
                return `
                  <button data-counter-cat="${c.id}" title="${escapeHtml(c.name)}" class="counter-cat-btn w-full ${isCatSliderOpen ? 'p-4 rounded-2xl' : 'p-1.5 rounded-xl'} text-center transition-all flex flex-col items-center justify-center gap-2 group ${isSel ? 'bg-orange-600 text-white shadow-md shadow-orange-600/25 ring-2 ring-orange-500' : 'bg-slate-50 text-slate-700 hover:bg-slate-100 border border-slate-100'}">
                    ${c.image_url ? `
                      <img src="${escapeHtml(c.image_url)}" alt="${escapeHtml(c.name)}" class="${isCatSliderOpen ? 'w-24 h-24 sm:w-28 sm:h-28 rounded-2xl' : 'w-8 h-8 rounded-lg'} object-cover border ${isSel ? 'border-orange-400' : 'border-slate-200'} shadow-xs">
                    ` : `
                      <div class="${isCatSliderOpen ? 'w-24 h-24 sm:w-28 sm:h-28 text-3xl rounded-2xl' : 'w-8 h-8 text-xs rounded-lg'} ${isSel ? 'bg-orange-500 text-white' : 'bg-white text-slate-500'} flex items-center justify-center font-black shadow-xs">
                        🏷️
                      </div>
                    `}
                    <span class="${isCatSliderOpen ? 'text-sm font-black' : 'text-[10px] font-bold'} leading-tight line-clamp-1 block w-full text-center">${escapeHtml(c.name)}</span>
                  </button>
                `;
              }).join('')}
            </div>
          </div>
        ` : ''}

        <!-- Center: Categories / Items Grid -->
        <div class="${!isHome && isCatSliderOpen ? 'hidden' : 'flex-1 flex flex-col'} bg-white rounded-2xl sm:rounded-3xl p-3 sm:p-4 border border-slate-200 shadow-sm min-h-0 overflow-hidden">
          <div class="flex items-center justify-between pb-2.5 border-b border-slate-100 shrink-0 gap-2">
            <div>
              ${!isHome && currentCat ? `
                <div class="flex items-center gap-2 px-2.5 py-1 rounded-lg bg-orange-50 border border-orange-200 text-orange-800 text-xs font-black">
                  <span>${escapeHtml(currentCat.name)}</span>
                  <span class="text-[10px] text-orange-600 font-semibold">(${catItems.length})</span>
                </div>
              ` : ''}
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <button id="toggle-ask-name-btn" class="px-2 py-1 rounded-md text-[10px] font-black transition-all border ${askCustomerName ? 'bg-orange-50 text-orange-700 border-orange-300' : 'bg-slate-100 text-slate-500 border-slate-200'}">
                👤 ${currentLang === 'en' ? 'Ask Name' : 'Nom'}: ${askCustomerName ? 'ON' : 'OFF'}
              </button>
              ${[2, 3, 4, 5, 6].map(n => `
                <button data-grid-cols="${n}" class="grid-cols-btn w-6 h-6 rounded-md text-[10px] font-black transition-all ${counterGridCols === n ? 'bg-orange-600 text-white shadow' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}">${n}</button>
              `).join('')}
            </div>
          </div>

          <!-- Main Content Area: Category Tiles Grid (on Home) OR Product Tiles Grid -->
          <div class="flex-1 min-h-0 overflow-y-auto pt-3 pb-8 sm:pb-12">
            ${isHome ? `
              <!-- Category Big Tiles (Home View) -->
              <div class="space-y-4">
                <div class="flex items-center justify-between">
                  <h3 class="text-xs font-extrabold uppercase tracking-wider text-slate-500">${currentLang === 'en' ? 'Categories' : 'Catégories'} (${categories.length})</h3>
                  <span class="text-xs text-slate-400 font-semibold">${items.length} ${currentLang === 'en' ? 'products' : 'produits'}</span>
                </div>
                <div class="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-5 xl:grid-cols-6 gap-2">
                  ${sortedCategories.map(c => {
                    const cCount = items.filter(i => i.category_id === c.id).length;
                    return `
                      <button data-counter-cat="${c.id}" class="counter-cat-btn group bg-slate-50 hover:bg-orange-50/60 border border-slate-200 hover:border-orange-400 rounded-xl p-2 text-center transition-all active:scale-95 shadow-xs flex flex-col items-center justify-between">
                        <div class="w-14 h-14 sm:w-16 sm:h-16 mx-auto rounded-lg overflow-hidden bg-white border border-slate-200/80 mb-1.5 flex items-center justify-center shrink-0 shadow-inner">
                          ${c.image_url ? `
                            <img src="${escapeHtml(c.image_url)}" alt="${escapeHtml(c.name)}" class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200">
                          ` : `
                            <span class="text-2xl sm:text-3xl text-orange-500">🍽️</span>
                          `}
                        </div>
                        <div class="min-w-0 w-full text-center">
                          <span class="font-black text-slate-900 text-xs sm:text-sm line-clamp-2 leading-tight block text-center group-hover:text-orange-700">${escapeHtml(c.name)}</span>
                          <span class="text-[10px] text-slate-500 font-semibold block text-center">${cCount} ${currentLang === 'en' ? 'items' : 'articles'}</span>
                        </div>
                      </button>
                    `;
                  }).join('')}
                </div>

                <!-- Also show All Products below categories -->
                <div class="pt-4 border-t border-slate-100 space-y-3">
                  <div class="flex items-center justify-between">
                    <h3 class="text-xs font-extrabold uppercase tracking-wider text-slate-500">${currentLang === 'en' ? 'All Products' : 'Tous les produits'} (${items.length})</h3>
                  </div>
                  <div class="grid ${COUNTER_GRID_COLS_CLASS[getCounterGridCols()]} gap-2.5" style="grid-template-columns:repeat(${getCounterGridCols()},minmax(0,1fr))">
                    ${sortedItems.map(item => renderCounterProductTile(item)).join('')}
                  </div>
                </div>
              </div>
            ` : `
              <!-- Filtered Category Products Grid -->
              <div class="grid ${COUNTER_GRID_COLS_CLASS[getCounterGridCols()]} gap-2.5" style="grid-template-columns:repeat(${getCounterGridCols()},minmax(0,1fr))">
                ${catItems.length === 0 ? `
                  <div class="col-span-full py-12 text-center text-slate-400">
                    <span class="text-3xl block mb-2">🍽️</span>
                    <p class="text-xs font-bold">${t('no_items_category', currentLang)}</p>
                  </div>
                ` : catItems.map(item => renderCounterProductTile(item)).join('')}
              </div>
            `}
          </div>
        </div>

        <!-- Right (Desktop): Active Ticket Sidebar -->
        <div class="hidden lg:flex flex-col w-80 xl:w-96 bg-white rounded-3xl p-5 border border-slate-200 shadow-sm min-h-0 max-h-[calc(100vh-6.5rem)] overflow-hidden shrink-0">
          <div class="flex justify-between items-center pb-3 border-b border-slate-100 shrink-0">
            <div>
              <h3 class="font-black text-slate-900 text-base">${t('counter_ticket_title', currentLang)}</h3>
              <p class="text-[11px] text-slate-400">${t('taken_by', currentLang)} <strong class="text-orange-600">${currentStaff ? currentStaff.name : t('role_cashier', currentLang)}</strong></p>
              ${counterCustomerName ? `<p class="text-[11px] font-bold text-slate-700 mt-0.5">👤 ${escapeHtml(counterCustomerName)}</p>` : ''}
            </div>
            <div class="flex flex-col items-end gap-1">
              ${store.template_id === 1 ? `
                <label class="flex items-center gap-1 text-xs font-bold text-slate-700">
                  <span aria-hidden="true">🖨</span>
                  <select id="receipt-width" aria-label="${currentLang === 'en' ? 'Receipt width' : 'Largeur du ticket'}" class="rounded-md border border-slate-300 bg-white p-1">
                    <option value="80" ${rollWidth === 80 ? 'selected' : ''}>80 mm</option>
                    <option value="58" ${rollWidth === 58 ? 'selected' : ''}>58 mm</option>
                  </select>
                </label>` : ''}
              <div class="flex items-center gap-2">
              <button id="start-order-btn" class="px-2.5 py-1 rounded-lg bg-orange-50 hover:bg-orange-100 text-orange-700 text-[11px] font-bold border border-orange-200">
                ${counterCustomerName ? (currentLang === 'en' ? 'Change Name' : 'Client') : (currentLang === 'en' ? 'Start Order' : 'Commencer')}
              </button>
              ${counterTicket.length > 0 ? `
                <button id="clear-ticket-btn" class="text-xs text-red-500 hover:text-red-700 font-bold">${t('clear_ticket', currentLang)}</button>
              ` : ''}
              </div>
            </div>
          </div>

          <div id="counter-lines" class="flex-1 min-h-0 overflow-y-auto py-3 space-y-2">
            ${counterTicket.length === 0 ? `
              <div class="h-full flex flex-col items-center justify-center text-center text-slate-400 p-4">
                <span class="text-3xl mb-2">🛒</span>
                <p class="text-xs font-semibold">${t('empty_ticket_hint', currentLang)}</p>
              </div>
            ` : counterTicket.map((line, idx) => `
              <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between text-xs">
                <div class="flex-1 pr-2">
                  <div class="font-bold text-slate-900">${line.quantity}x ${escapeHtml(line.name)}</div>
                  <div class="text-[10px] text-slate-500 space-y-0.5 mt-0.5">
                    ${formatLineOptionsHtml(line)}
                  </div>
                </div>
                <div class="flex items-center space-x-2">
                  <span class="font-bold text-slate-900">${(line.unit_price * line.quantity).toFixed(2)} €</span>
                  <button data-ticket-remove="${idx}" class="text-red-500 font-bold px-1 hover:text-red-700">✕</button>
                </div>
              </div>
            `).join('')}
          </div>

          <div class="pt-3 border-t border-slate-100 space-y-2.5">
            <!-- Discount Bar -->
            <div class="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2">
              <button type="button" id="counter-discount-btn" ${counterTicket.length === 0 ? 'disabled' : ''} class="text-xs font-bold text-slate-700 hover:text-orange-600 disabled:opacity-40 flex items-center gap-1.5 min-w-0 truncate">
                <span>🏷️</span>
                <span class="truncate">${activeTicketDiscount ? escapeHtml(formatDiscountLabel(activeTicketDiscount)) : (currentLang === 'en' ? 'Add discount' : 'Ajouter remise')}</span>
              </button>
              ${activeTicketDiscount ? `
                <button type="button" id="clear-ticket-discount-btn" class="text-[11px] font-bold text-red-500 hover:text-red-700 px-1 shrink-0">✕</button>
              ` : `
                <button type="button" id="manage-discounts-inline-btn" class="text-[10px] font-bold text-orange-600 hover:underline shrink-0">${currentLang === 'en' ? 'Manage' : 'Gérer'}</button>
              `}
            </div>

            ${discountAmount > 0 ? `
              <div class="space-y-1 text-xs">
                <div class="flex justify-between text-slate-500">
                  <span>${t('subtotal_label', currentLang)}</span>
                  <span class="font-semibold">${subtotal.toFixed(2)} €</span>
                </div>
                <div class="flex justify-between text-emerald-600 font-bold">
                  <span>${escapeHtml(formatDiscountLabel(activeTicketDiscount))}</span>
                  <span>-${discountAmount.toFixed(2)} €</span>
                </div>
              </div>
            ` : ''}

            <div class="flex justify-between items-center">
              <span class="font-bold text-slate-600 text-sm">${t('total_to_pay', currentLang)}</span>
              <span class="text-2xl font-black text-slate-900">${total.toFixed(2)} €</span>
            </div>

            <div class="grid grid-cols-2 gap-2">
              <button id="quick-pay-cash" ${counterTicket.length === 0 ? 'disabled' : ''} class="${counterSelectedMethod === 'cash' ? 'bg-orange-50 text-orange-700 border-2 border-orange-500 ring-2 ring-orange-500/30' : 'bg-slate-900 hover:bg-black text-white'} disabled:opacity-40 font-bold py-3 rounded-xl text-xs flex items-center justify-center space-x-1.5 transition-transform active:scale-95">
                <span>💵 ${t('pay_cash', currentLang)}</span>
              </button>
              <button id="quick-pay-card" ${counterTicket.length === 0 ? 'disabled' : ''} class="${counterSelectedMethod === 'card' ? 'bg-orange-50 text-orange-700 border-2 border-orange-500 ring-2 ring-orange-500/30' : 'bg-slate-900 hover:bg-black text-white'} disabled:opacity-40 font-bold py-3 rounded-xl text-xs flex items-center justify-center space-x-1.5 transition-transform active:scale-95">
                <span>💳 ${t('pay_card', currentLang)}</span>
              </button>
            </div>

            ${counterSelectedMethod && counterTicket.length > 0 ? `
              <div class="grid grid-cols-1 gap-2 pt-1">
                <button id="quick-pay-complete" class="w-full bg-slate-900 hover:bg-black text-white font-bold py-3 rounded-xl text-xs transition-transform active:scale-95 shadow">
                  ${currentLang === 'en' ? 'Complete' : 'Terminer'}
                </button>
                <button id="quick-pay-complete-print" class="w-full bg-orange-600 hover:bg-orange-700 text-white font-bold py-3 rounded-xl text-xs transition-transform active:scale-95 shadow-lg shadow-orange-600/20">
                  🖨️ ${currentLang === 'en' ? 'Complete & Print' : 'Terminer & Imprimer'}
                </button>
              </div>
            ` : ''}
          </div>
        </div>

        <!-- Floating Bottom Bar (Mobile only) -->
        <div class="lg:hidden fixed bottom-3 left-3 right-3 z-30 bg-slate-900 text-white rounded-2xl p-3 shadow-2xl border border-slate-800 flex items-center justify-between gap-2 safe-bottom">
          <button id="mobile-open-ticket-btn" class="flex items-center space-x-2 text-left min-w-0 flex-1">
            <span class="w-7 h-7 rounded-full bg-orange-600 font-black text-xs flex items-center justify-center shrink-0">
              ${totalItemsCount}
            </span>
            <div class="truncate">
              <div class="text-[10px] text-slate-400 font-bold uppercase tracking-wider">${t('active_ticket', currentLang)}</div>
              <div class="text-base font-black text-orange-400 leading-tight">${total.toFixed(2)} €</div>
            </div>
          </button>

          <div class="flex items-center space-x-1.5 shrink-0">
            <button id="mobile-open-ticket-btn-2" class="bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold px-2.5 py-2 rounded-xl transition-colors">
              Détails
            </button>
            <button id="mobile-quick-pay-cash" ${counterTicket.length === 0 ? 'disabled' : ''} title="Paiement ${t('cash', currentLang)}" class="bg-slate-800 hover:bg-slate-700 disabled:opacity-30 text-white text-xs font-bold px-2.5 py-2 rounded-xl">
              💵
            </button>
            <button id="mobile-quick-pay-card" ${counterTicket.length === 0 ? 'disabled' : ''} class="bg-orange-600 hover:bg-orange-700 disabled:opacity-30 text-white text-xs font-bold px-3 py-2 rounded-xl shadow">
              💳 ${t('pay', currentLang)}
            </button>
          </div>
        </div>
      </div>
    `;
  }

  function openMobileTicketDrawer() {
    let modal = document.getElementById('mobile-ticket-drawer');
    if (modal) modal.remove();

    const subtotal = counterTicket.reduce((sum, line) => sum + (line.unit_price * line.quantity), 0);
    const discountAmount = calculateDiscountAmount(subtotal, activeTicketDiscount);
    const total = Math.max(0, subtotal - discountAmount);

    modal = document.createElement('div');
    modal.id = 'mobile-ticket-drawer';
    modal.className = 'fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm p-0 animate-fade-in lg:hidden';
    modal.innerHTML = `
      <div class="bg-white w-full rounded-t-3xl p-5 shadow-2xl max-h-[85vh] flex flex-col safe-bottom">
        <div class="w-10 h-1 bg-slate-300 rounded-full mx-auto mb-3 shrink-0"></div>
        <div class="flex justify-between items-center pb-3 border-b border-slate-100 shrink-0">
          <div>
            <h3 class="font-black text-slate-900 text-base">${t('counter_ticket_title', currentLang)}</h3>
            <p class="text-[11px] text-slate-400">${t('taken_by', currentLang)} <strong class="text-orange-600">${currentStaff ? currentStaff.name : t('role_cashier', currentLang)}</strong></p>
          </div>
          <div class="flex items-center space-x-2">
            ${counterTicket.length > 0 ? `
              <button id="drawer-clear-ticket-btn" class="text-xs text-red-500 hover:text-red-700 font-bold px-2 py-1">${t('clear_ticket', currentLang)}</button>
            ` : ''}
            <button id="drawer-close-ticket-btn" class="p-1.5 text-slate-400 hover:text-slate-700 bg-slate-100 rounded-full">✕</button>
          </div>
        </div>

        <div id="drawer-lines" class="flex-1 min-h-0 overflow-y-auto py-3 space-y-2">
          ${counterTicket.length === 0 ? `
            <div class="h-40 flex flex-col items-center justify-center text-center text-slate-400 p-4">
              <span class="text-3xl mb-2">🛒</span>
              <p class="text-xs font-semibold">Le ticket est vide</p>
            </div>
          ` : counterTicket.map((line, idx) => `
            <div class="p-2.5 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between text-xs">
              <div class="flex-1 pr-2">
                <div class="font-bold text-slate-900">${line.quantity}x ${escapeHtml(line.name)}</div>
                <div class="text-[10px] text-slate-500 space-y-0.5 mt-0.5">
                  ${formatLineOptionsHtml(line)}
                </div>
              </div>
              <div class="flex items-center space-x-2">
                <span class="font-bold text-slate-900">${(line.unit_price * line.quantity).toFixed(2)} €</span>
                <button data-drawer-remove="${idx}" class="text-red-500 font-bold px-2 py-1 bg-red-50 hover:bg-red-100 rounded-lg">✕</button>
              </div>
            </div>
          `).join('')}
        </div>

        <div class="pt-3 border-t border-slate-100 space-y-2.5 shrink-0">
          <div class="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
            <button type="button" id="drawer-discount-btn" ${counterTicket.length === 0 ? 'disabled' : ''} class="text-xs font-bold text-slate-700 hover:text-orange-600 disabled:opacity-40 flex items-center gap-1.5 min-w-0 truncate">
              <span>🏷️</span>
              <span class="truncate">${activeTicketDiscount ? escapeHtml(formatDiscountLabel(activeTicketDiscount)) : (currentLang === 'en' ? 'Add discount' : 'Ajouter remise')}</span>
            </button>
            ${activeTicketDiscount ? `<button type="button" id="drawer-clear-disc-btn" class="text-xs font-bold text-red-500">✕</button>` : ''}
          </div>
          ${discountAmount > 0 ? `
            <div class="flex justify-between text-xs text-emerald-600 font-bold">
              <span>${escapeHtml(formatDiscountLabel(activeTicketDiscount))}</span>
              <span>-${discountAmount.toFixed(2)} €</span>
            </div>
          ` : ''}
          <div class="flex justify-between items-center">
            <span class="font-bold text-slate-600 text-sm">${t('total_to_pay', currentLang)}</span>
            <span class="text-2xl font-black text-slate-900">${total.toFixed(2)} €</span>
          </div>

          <div class="grid grid-cols-2 gap-2">
            <button id="drawer-pay-cash" ${counterTicket.length === 0 ? 'disabled' : ''} class="${counterSelectedMethod === 'cash' ? 'bg-orange-50 text-orange-700 border-2 border-orange-500 ring-2 ring-orange-500/30' : 'bg-slate-900 hover:bg-black text-white'} disabled:opacity-40 font-bold py-3.5 rounded-xl text-xs flex items-center justify-center space-x-1.5 transition-transform active:scale-95">
              <span>💵 ${t('pay_cash', currentLang)}</span>
            </button>
            <button id="drawer-pay-card" ${counterTicket.length === 0 ? 'disabled' : ''} class="${counterSelectedMethod === 'card' ? 'bg-orange-50 text-orange-700 border-2 border-orange-500 ring-2 ring-orange-500/30' : 'bg-slate-900 hover:bg-black text-white'} disabled:opacity-40 font-bold py-3.5 rounded-xl text-xs flex items-center justify-center space-x-1.5 transition-transform active:scale-95">
              <span>💳 ${t('pay_card', currentLang)}</span>
            </button>
          </div>

          ${counterSelectedMethod && counterTicket.length > 0 ? `
            <div class="grid grid-cols-1 gap-2 pt-1">
              <button id="drawer-pay-complete" class="w-full bg-slate-900 hover:bg-black text-white font-bold py-3.5 rounded-xl text-xs transition-transform active:scale-95 shadow">
                ${currentLang === 'en' ? 'Complete' : 'Terminer'}
              </button>
              <button id="drawer-pay-complete-print" class="w-full bg-orange-600 hover:bg-orange-700 text-white font-bold py-3.5 rounded-xl text-xs transition-transform active:scale-95 shadow-lg shadow-orange-600/20">
                🖨️ ${currentLang === 'en' ? 'Complete & Print' : 'Terminer & Imprimer'}
              </button>
            </div>
          ` : ''}
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    const drawerLines = modal.querySelector('#drawer-lines');
    drawerLines.scrollTop = drawerLines.scrollHeight;
    modal.querySelector('#drawer-close-ticket-btn')?.addEventListener('click', () => modal.remove());
    modal.querySelector('#drawer-clear-ticket-btn')?.addEventListener('click', () => {
      counterTicket = [];
      activeTicketDiscount = null;
      modal.remove();
      renderPosScreen();
    });

    modal.querySelector('#drawer-discount-btn')?.addEventListener('click', () => {
      modal.remove();
      openTicketDiscountPickerModal();
    });

    modal.querySelector('#drawer-clear-disc-btn')?.addEventListener('click', () => {
      activeTicketDiscount = null;
      modal.remove();
      openMobileTicketDrawer();
      renderPosScreen();
    });

    modal.querySelectorAll('[data-drawer-remove]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-drawer-remove'));
        counterTicket.splice(idx, 1);
        modal.remove();
        openMobileTicketDrawer();
        renderPosScreen();
      });
    });

    modal.querySelector('#drawer-pay-cash')?.addEventListener('click', () => {
      counterSelectedMethod = 'cash';
      modal.remove();
      openMobileTicketDrawer();
      renderPosScreen();
    });

    modal.querySelector('#drawer-pay-card')?.addEventListener('click', () => {
      counterSelectedMethod = 'card';
      modal.remove();
      openMobileTicketDrawer();
      renderPosScreen();
    });

    modal.querySelector('#drawer-pay-complete')?.addEventListener('click', () => {
      modal.remove();
      completeCounterSale(counterSelectedMethod, false);
    });

    modal.querySelector('#drawer-pay-complete-print')?.addEventListener('click', () => {
      modal.remove();
      completeCounterSale(counterSelectedMethod, true);
    });
  }

  function bindCounterPosEvents() {
    container.querySelector('#receipt-width')?.addEventListener('change', event => {
      rollWidth = event.target.value === '58' ? 58 : 80;
      localStorage.setItem('rf_receipt_mm', String(rollWidth));
    });
    container.querySelector('#toggle-cat-slider-btn')?.addEventListener('click', () => {
      isCatSliderOpen = !isCatSliderOpen;
      renderPosScreen();
    });

    container.querySelector('#toggle-ask-name-btn')?.addEventListener('click', () => {
      askCustomerName = !askCustomerName;
      localStorage.setItem('rf_ask_customer_name', String(askCustomerName));
      renderPosScreen();
    });

    container.querySelectorAll('.grid-cols-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const nextCols = Number(btn.getAttribute('data-grid-cols'));
        counterGridCols = COUNTER_GRID_COLS_CLASS[nextCols] ? nextCols : 5;
        renderPosScreen();
      });
    });

    container.querySelector('#start-order-btn')?.addEventListener('click', () => {
      const name = prompt(currentLang === 'en' ? 'Enter customer name:' : 'Nom du client :', counterCustomerName || '');
      if (name !== null) {
        counterCustomerName = name.trim();
        renderPosScreen();
      }
    });

    container.querySelectorAll('.counter-cat-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const catVal = btn.getAttribute('data-counter-cat');
        counterSelectedCat = catVal || null;
        isCatSliderOpen = false;
        renderPosScreen();
      });
    });

    container.querySelectorAll('.counter-product-card').forEach(btn => {
      btn.addEventListener('click', () => {
        const itemId = btn.getAttribute('data-counter-item-id');
        const item = items.find(i => i.id === itemId);
        if (!item) return;

        if (askCustomerName && counterTicket.length === 0 && !counterCustomerName) {
          const name = prompt(currentLang === 'en' ? 'Customer name or reference:' : 'Nom du client ou référence :', '');
          if (name === null) return;
          counterCustomerName = name.trim() || 'Comptoir';
        }

        const itemSteps = getItemSteps(item);
        const hasMultipleSizes = item.sizes && item.sizes.length > 1;
        const hasUpgrades = itemHasUpgrades(item);
        const hasSecondary = item.secondary_variation && Array.isArray(item.secondary_variation.options) && item.secondary_variation.options.length > 0;
        if (hasMultipleSizes || hasUpgrades || hasSecondary || itemSteps.length > 0) {
          openCounterItemCustomizer(item);
          return;
        }

        const singleSize = item.sizes && item.sizes.length === 1 ? item.sizes[0] : null;
        const line = {
          item_id: item.id,
          name: item.name,
          selected_size: null,
          selected_secondary: null,
          selected_secondary_title: null,
          selected_sauce: null,
          selected_extras: [],
          selected_options: [],
          quantity: 1,
          unit_price: singleSize ? Number(singleSize.price) : Number(item.price),
          notes: null
        };

        counterTicket.push(line);
        renderPosScreen({ revealLatest: true });
      });
    });

    container.querySelectorAll('[data-ticket-remove]').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-ticket-remove'));
        counterTicket.splice(idx, 1);
        renderPosScreen();
      });
    });

    container.querySelector('#clear-ticket-btn')?.addEventListener('click', () => {
      counterTicket = [];
      activeTicketDiscount = null;
      renderPosScreen();
    });

    container.querySelector('#counter-discount-btn')?.addEventListener('click', openTicketDiscountPickerModal);
    container.querySelector('#clear-ticket-discount-btn')?.addEventListener('click', () => {
      activeTicketDiscount = null;
      renderPosScreen();
    });
    container.querySelector('#manage-discounts-inline-btn')?.addEventListener('click', openDiscountsModal);

    container.querySelector('#quick-pay-cash')?.addEventListener('click', () => {
      counterSelectedMethod = 'cash';
      renderPosScreen();
    });

    container.querySelector('#quick-pay-card')?.addEventListener('click', () => {
      counterSelectedMethod = 'card';
      renderPosScreen();
    });

    container.querySelector('#quick-pay-complete')?.addEventListener('click', () => {
      completeCounterSale(counterSelectedMethod, false);
    });

    container.querySelector('#quick-pay-complete-print')?.addEventListener('click', () => {
      completeCounterSale(counterSelectedMethod, true);
    });

    // Mobile Ticket Triggers
    container.querySelector('#mobile-open-ticket-btn')?.addEventListener('click', openMobileTicketDrawer);
    container.querySelector('#mobile-open-ticket-btn-2')?.addEventListener('click', openMobileTicketDrawer);
    container.querySelector('#mobile-quick-pay-cash')?.addEventListener('click', () => completeCounterSale('cash'));
    container.querySelector('#mobile-quick-pay-card')?.addEventListener('click', () => completeCounterSale('card'));
  }

  function openTicketDiscountPickerModal() {
    const subtotal = counterTicket.reduce((sum, line) => sum + (line.unit_price * line.quantity), 0);
    const modal = document.createElement('div');
    modal.className = 'fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4 animate-fade-in';
    modal.innerHTML = `
      <div class="bg-white w-full max-w-sm rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 shadow-2xl space-y-4 safe-bottom">
        <div class="w-10 h-1 bg-slate-300 rounded-full mx-auto mb-1 sm:hidden shrink-0"></div>
        <div class="flex justify-between items-center pb-2 border-b border-slate-100">
          <h3 class="text-base font-black text-slate-900">🏷️ ${t('discount_apply', currentLang)}</h3>
          <button type="button" id="close-pick-disc" class="p-1 text-slate-400 hover:text-slate-600">✕</button>
        </div>

        ${discountsList.length > 0 ? `
          <div class="space-y-2 max-h-56 overflow-y-auto">
            ${discountsList.map(d => {
              const previewAmt = calculateDiscountAmount(subtotal, d);
              const isSelected = activeTicketDiscount && activeTicketDiscount.id === d.id;
              return `
                <button type="button" data-pick-disc="${d.id}" class="w-full p-3 rounded-2xl border text-left flex items-center justify-between transition-all ${isSelected ? 'border-emerald-500 bg-emerald-50 ring-2 ring-emerald-500/20' : 'border-slate-200 hover:border-orange-300'}">
                  <div>
                    <div class="font-bold text-slate-900 text-xs sm:text-sm">${escapeHtml(d.name)}</div>
                    <div class="text-[11px] text-slate-500">${d.discount_type === 'percentage' ? `${Number(d.value)}%` : `${Number(d.value).toFixed(2)} €`}</div>
                  </div>
                  <span class="font-extrabold text-emerald-600 text-xs">-${previewAmt.toFixed(2)} €</span>
                </button>
              `;
            }).join('')}
          </div>
        ` : `
          <p class="text-xs text-slate-400 text-center py-2">${t('discount_empty', currentLang)}</p>
        `}

        <!-- Custom on-the-fly discount -->
        <div class="pt-3 border-t border-slate-100 space-y-2">
          <label class="block text-xs font-bold text-slate-700">${t('discount_custom', currentLang)}</label>
          <div class="flex gap-2">
            <input type="text" id="pick-custom-name" placeholder="${currentLang === 'en' ? 'Label (optional)' : 'Libellé (optionnel)'}" class="flex-1 min-w-0 px-2.5 py-2 rounded-xl border border-slate-200 text-xs">
            <input type="number" step="0.5" min="0" id="pick-custom-val" placeholder="10" class="w-20 px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-bold text-right">
            <select id="pick-custom-type" class="px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-white">
              <option value="percentage">%</option>
              <option value="fixed">€</option>
            </select>
          </div>
          <button type="button" id="apply-pick-custom" class="w-full py-2.5 bg-slate-900 hover:bg-black text-white text-xs font-bold rounded-xl">
            ${currentLang === 'en' ? 'Apply custom discount' : 'Appliquer la remise'}
          </button>
        </div>

        <div class="flex items-center justify-between pt-2 border-t border-slate-100">
          <button type="button" id="open-mgr-disc-from-pick" class="text-xs font-bold text-orange-600 hover:underline">
            ⚙️ ${currentLang === 'en' ? 'Manage discount types' : 'Gérer les remises'}
          </button>
          ${activeTicketDiscount ? `
            <button type="button" id="remove-pick-disc" class="text-xs font-bold text-red-500 hover:underline">${t('discount_none', currentLang)}</button>
          ` : ''}
        </div>
      </div>
    `;

    modal.addEventListener('click', (e) => { if (e.target === modal) modal.remove(); });
    document.body.appendChild(modal);

    modal.querySelector('#close-pick-disc')?.addEventListener('click', () => modal.remove());
    modal.querySelectorAll('[data-pick-disc]').forEach(btn => {
      btn.addEventListener('click', () => {
        const d = discountsList.find(x => x.id === btn.getAttribute('data-pick-disc'));
        if (d) {
          activeTicketDiscount = { id: d.id, name: d.name, discount_type: d.discount_type, value: Number(d.value) };
          modal.remove();
          renderPosScreen();
        }
      });
    });

    modal.querySelector('#apply-pick-custom')?.addEventListener('click', () => {
      const val = parseFloat(modal.querySelector('#pick-custom-val').value);
      const dtype = modal.querySelector('#pick-custom-type').value;
      const customName = modal.querySelector('#pick-custom-name').value.trim();
      if (isNaN(val) || val <= 0) return alert(currentLang === 'en' ? 'Please enter a valid discount value.' : 'Veuillez entrer une valeur de remise valide.');
      activeTicketDiscount = {
        name: customName || t('discount_apply', currentLang),
        discount_type: dtype,
        value: val
      };
      modal.remove();
      renderPosScreen();
    });

    modal.querySelector('#remove-pick-disc')?.addEventListener('click', () => {
      activeTicketDiscount = null;
      modal.remove();
      renderPosScreen();
    });

    modal.querySelector('#open-mgr-disc-from-pick')?.addEventListener('click', () => {
      modal.remove();
      openDiscountsModal();
    });
  }

  function openCounterItemCustomizer(item) {
    const steps = getItemSteps(item);
    let selectedSize = item.sizes && item.sizes.length > 0 ? item.sizes[0] : null;
    let selectedSizeUpgrade = null;
    const secVar = item.secondary_variation;
    const hasSecondary = secVar && Array.isArray(secVar.options) && secVar.options.length > 0;
    let selectedSecondary = hasSecondary ? secVar.options[0] : null;
    const selectedStepChoices = {};
    steps.forEach((step, idx) => {
      if ((step.required || step.id === 'legacy_sauce') && step.type === 'single' && step.options && step.options.length > 0) {
        const firstOpt = step.options[0];
        selectedStepChoices[idx] = [{ name: firstOpt.name, price: Number(firstOpt.price || 0), include_free: firstOpt.include_free !== false, upgrade: null }];
      } else {
        selectedStepChoices[idx] = [];
      }
    });
    let qty = 1;
    let note = '';

    const modal = document.createElement('div');
    modal.className = 'fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4 animate-fade-in';

    function calcUnit() {
      const base = (selectedSize ? Number(selectedSize.price) : Number(item.price))
        + (selectedSizeUpgrade ? Math.max(0, Number(selectedSizeUpgrade.price || 0)) : 0);
      const sec = selectedSecondary ? Number(selectedSecondary.price || 0) : 0;
      let extras = 0;
      steps.forEach((step, idx) => {
        extras += calculateStepCost(step, selectedStepChoices[idx] || []);
      });
      return base + sec + extras;
    }

    function draw() {
      const previousTiles = tileState(modal);
      const unit = calcUnit();
      const hasSizes = item.sizes && item.sizes.length > 0;
      const showSizeGrid = hasSizes && item.sizes.length > 1;
      const activeSizeUpgrades = cleanUpgradesList(selectedSize?.upgrades);
      const sizeCols = hasSizes ? (item.sizes.length === 1 ? 'grid-cols-1' : item.sizes.length === 2 ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3') : 'grid-cols-1';
      const secCols = hasSecondary ? (secVar.options.length === 1 ? 'grid-cols-1' : secVar.options.length === 2 ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3') : 'grid-cols-1';
      const sizeSummaryLabel = formatSelectedSizeLabel(selectedSize, selectedSizeUpgrade, item.sizes?.length === 1);
      const sizeSummaryPicks = sizeSummaryLabel ? [{ name: sizeSummaryLabel }] : [];

      modal.innerHTML = `
        <div class="bg-white w-full max-w-lg rounded-t-3xl sm:rounded-3xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl safe-bottom">
          <div class="w-10 h-1 bg-slate-300 rounded-full mx-auto mt-2.5 mb-1 sm:hidden shrink-0"></div>
          <div class="p-4 border-b border-slate-100 flex items-center justify-between bg-slate-50">
            <div class="flex items-center gap-3 min-w-0">
              ${item.image_url ? `
                <img src="${escapeHtml(item.image_url)}" alt="${escapeHtml(item.name)}" class="w-12 h-12 rounded-xl object-cover shrink-0 border border-slate-200 shadow-sm">
              ` : ''}
              <div class="min-w-0">
                <h3 class="text-base sm:text-lg font-black text-slate-900 truncate">${escapeHtml(item.name)}</h3>
                <p class="text-xs text-slate-500">${currentLang === 'en' ? 'Customize item for counter ticket' : 'Personnaliser pour le ticket comptoir'}</p>
              </div>
            </div>
            <button type="button" id="pos-cust-close" class="p-2 text-slate-400 hover:text-slate-700 bg-white rounded-full border border-slate-200 shrink-0">✕</button>
          </div>

          <div data-options-body class="p-4 sm:p-5 overflow-y-auto space-y-3 flex-1 text-sm">
            ${showSizeGrid || activeSizeUpgrades.length > 0 ? `
              ${variantTile('size', showSizeGrid ? (currentLang==='en'?'Size':'Format') : (currentLang==='en'?'Upgrade':'Upgrade'), sizeSummaryPicks, currentLang==='en'?'Standard':'Standard', Number(selectedSizeUpgrade?.price || 0), null, escapeHtml)}
                ${showSizeGrid ? `
                  <div class="grid ${sizeCols} gap-2">
                    ${catalogEntriesByName(item.sizes).map(([idx, s]) => {
                      const sUps = cleanUpgradesList(s.upgrades);
                      return `
                      <button type="button" data-pos-size="${idx}" class="p-2.5 rounded-xl border text-left transition-all ${selectedSize?.name === s.name ? 'border-orange-500 bg-orange-50 ring-2 ring-orange-500/20' : 'border-slate-200 hover:border-slate-300'}">
                        <div class="font-bold text-slate-900 text-xs sm:text-sm">${escapeHtml(s.name)}</div>
                        <div class="flex items-center justify-between gap-1 mt-0.5">
                          <span class="text-xs font-extrabold text-orange-600">${Number(s.price).toFixed(2)} €</span>
                          ${sUps.length ? `<span class="text-[9px] font-bold bg-amber-100 text-amber-800 px-1.5 py-0.5 rounded">${sUps.length} upgrade${sUps.length>1?'s':''}</span>` : ''}
                        </div>
                      </button>
                    `;
                    }).join('')}
                  </div>
                ` : ''}
                ${activeSizeUpgrades.length > 0 ? `
                  <div class="${showSizeGrid ? 'mt-2.5 pt-2.5 border-t border-slate-100' : ''} flex flex-wrap items-center gap-1.5">
                    <span class="text-[11px] font-extrabold text-amber-800 mr-1">↳ Upgrade :</span>
                    <button type="button" data-pos-size-up="" class="px-2.5 py-1.5 rounded-lg border text-xs font-bold transition-all ${!selectedSizeUpgrade ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'}">
                      ${currentLang === 'en' ? 'Base (incl.)' : 'Normal (incl.)'}
                    </button>
                    ${activeSizeUpgrades.map((u, uIdx) => {
                      const active = selectedSizeUpgrade?.name === u.name;
                      return `<button type="button" data-pos-size-up="${uIdx}" class="px-2.5 py-1.5 rounded-lg border text-xs font-bold transition-all ${active ? 'bg-amber-500 text-white border-amber-500 shadow-sm' : 'bg-amber-50 text-amber-900 border-amber-200 hover:border-amber-400'}">
                        ${escapeHtml(u.name)} <span class="${active ? 'text-amber-100' : 'text-amber-700'}">+${u.price.toFixed(2)} €</span>
                      </button>`;
                    }).join('')}
                  </div>
                ` : ''}
              </div></details>
            ` : ''}

            ${hasSecondary ? `
              ${variantTile('secondary',secVar.title || 'Options',selectedSecondary?[selectedSecondary]:[], '',Number(selectedSecondary?.price||0),null,escapeHtml)}
                <div class="grid ${secCols} gap-2">
                  ${catalogEntriesByName(secVar.options).map(([idx, opt]) => {
                    const p = Number(opt.price || 0);
                    return `
                      <button type="button" data-pos-sec="${idx}" class="p-2.5 rounded-xl border text-left transition-all ${selectedSecondary?.name === opt.name ? 'border-orange-500 bg-orange-50 ring-2 ring-orange-500/20' : 'border-slate-200 hover:border-slate-300'}">
                        <div class="font-bold text-slate-900 text-xs sm:text-sm">${escapeHtml(opt.name)}</div>
                        <div class="text-xs font-extrabold mt-0.5 ${p > 0 ? 'text-orange-600' : 'text-emerald-600'}">${p > 0 ? `+${p.toFixed(2)} €` : (currentLang === 'en' ? 'Included' : 'Inclus')}</div>
                      </button>
                    `;
                  }).join('')}
                </div>
              </div></details>
            ` : ''}

            ${steps.map((step,sIdx) => {
              const picks = selectedStepChoices[sIdx] || [];
              const displayPicks = picks.map(p => ({ ...p, name: formatPickLabel(p) }));
              const isSingle = step.type === 'single';
              const freeCount = Math.max(0, Number(step.free_count || 0));
              const freePicksCount = picks.filter(p => p.include_free !== false).length;
              const freeRemaining = Math.max(0, freeCount - freePicksCount);
              const stepCost = calculateStepCost(step, picks);
              const freePicks = picks.filter(pick => pick.include_free !== false).slice(0, freeCount);
              const selectedWithUpgrades = picks
                .map(p => {
                  const oIdx = (step.options || []).findIndex(o => o.name === p.name);
                  const ups = cleanUpgradesList(step.options?.[oIdx]?.upgrades);
                  return ups.length ? { pick: p, oIdx, ups } : null;
                })
                .filter(Boolean);
              return `
                ${variantTile(sIdx, step.title, displayPicks,
                    [step.required ? (currentLang==='en'?'Required':'Obligatoire') : (currentLang==='en'?'Optional':'Facultatif'),
                     freeCount ? freeCount + (currentLang==='en'?' free':' inclus') : step.options.length + (currentLang==='en'?' choices':' choix')].join(' · '),
                    stepCost,step.image_url || step.options.find(o=>o.image_url)?.image_url,escapeHtml)}
                  ${freeCount > 0 ? `
                    <div class="mb-2 text-[11px] font-semibold flex items-center justify-between px-2.5 py-1 rounded-lg ${stepCost > 0 ? 'bg-orange-50 text-orange-800 border border-orange-200' : 'bg-emerald-50 text-emerald-800 border border-emerald-200'}">
                      <span>
                        ${currentLang === 'en' ? `${freeCount} free included (extra priced per item)` : `${freeCount} gratuit${freeCount > 1 ? 's' : ''} inclus (suppl. au tarif de l'option)`}
                      </span>
                      ${picks.length > 0 ? `<span>${stepCost > 0 ? `+${stepCost.toFixed(2)} €` : `${Math.min(freePicksCount, freeCount)}/${freeCount} gratuit`}</span>` : ''}
                    </div>
                  ` : ''}
                  <div class="grid grid-cols-2 gap-2">
                    ${catalogEntriesByName(step.options || []).map(([oIdx, opt]) => {
                      const active = picks.some(p => p.name === opt.name);
                      const optUps = cleanUpgradesList(opt.upgrades);
                      const pPrice = Number(opt.price || 0);
                      const isFreeEligible = opt.include_free !== false && freeCount > 0;
                      const coveredByFree = freePicks.some(pick => pick.name === opt.name);
                      const showAsFree = isFreeEligible && (isSingle || coveredByFree || (!active && freeRemaining > 0));
                      const badgeText = showAsFree
                        ? (currentLang === 'en' ? 'Free' : 'Gratuit')
                        : (pPrice > 0 ? `+${pPrice.toFixed(2)}€` : (currentLang === 'en' ? 'Incl.' : 'Inclus'));
                      return `
                        <button type="button" data-pos-step="${sIdx}" data-pos-opt="${oIdx}" class="p-2.5 rounded-xl border text-left transition-all flex items-center justify-between gap-1.5 ${active ? 'border-orange-500 bg-orange-50 text-orange-950 ring-2 ring-orange-500/20' : 'border-slate-200 text-slate-700 hover:border-slate-300'}">
                          ${variantImage(opt.image_url,32)}<span class="flex-1 min-w-0">
                            <span class="font-semibold text-xs block break-words">${escapeHtml(opt.name)}</span>
                            ${optUps.length ? `<span class="text-[9px] font-bold text-amber-700 block">↳ +${escapeHtml(optUps.map(u=>u.name).join('/'))}</span>` : ''}
                          </span>
                          <span class="text-[11px] font-bold shrink-0 ${showAsFree ? 'text-emerald-600' : pPrice > 0 ? 'text-orange-600' : 'text-slate-400'}">${badgeText}</span>
                        </button>
                      `;
                    }).join('')}
                  </div>
                  ${selectedWithUpgrades.map(({ pick, oIdx, ups }) => `
                    <div class="mt-2 pt-2 border-t border-amber-200/70 flex flex-wrap items-center gap-1.5 bg-amber-50/50 rounded-xl p-2">
                      <span class="text-[11px] font-extrabold text-amber-900 mr-1">↳ ${escapeHtml(pick.name)} :</span>
                      <button type="button" data-pos-opt-up="${sIdx}:${oIdx}:" class="px-2 py-1 rounded-lg border text-[11px] font-bold transition-all ${!pick.upgrade ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'}">
                        ${currentLang === 'en' ? 'Normal' : 'Normal'}
                      </button>
                      ${ups.map((u, uIdx) => {
                        const active = pick.upgrade?.name === u.name;
                        return `<button type="button" data-pos-opt-up="${sIdx}:${oIdx}:${uIdx}" class="px-2 py-1 rounded-lg border text-[11px] font-bold transition-all ${active ? 'bg-amber-500 text-white border-amber-500 shadow-sm' : 'bg-white text-amber-900 border-amber-200 hover:border-amber-400'}">
                          ${escapeHtml(u.name)} <span class="${active ? 'text-amber-100' : 'text-amber-700'}">+${u.price.toFixed(2)} €</span>
                        </button>`;
                      }).join('')}
                    </div>
                  `).join('')}
              </div></details>
              `;
            }).join('')}

            <div>
              <input type="text" id="pos-cust-note" value="${escapeHtml(note)}" placeholder="${t('kitchen_note', currentLang)}" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:ring-2 focus:ring-orange-500">
            </div>
          </div>

          <div class="p-4 border-t border-slate-100 bg-slate-50 flex items-center gap-3">
            <div class="flex items-center border border-slate-200 rounded-xl bg-white overflow-hidden">
              <button type="button" id="pos-cust-minus" class="px-3 py-2 font-bold text-slate-600 hover:bg-slate-100">-</button>
              <span class="px-3 font-bold text-slate-900 text-sm">${qty}</span>
              <button type="button" id="pos-cust-plus" class="px-3 py-2 font-bold text-slate-600 hover:bg-slate-100">+</button>
            </div>
            <button type="button" id="pos-cust-add" class="flex-1 bg-orange-600 hover:bg-orange-700 text-white font-bold py-3 px-4 rounded-xl shadow-lg flex items-center justify-between text-xs sm:text-sm">
              <span>${t('add_to_ticket', currentLang)}</span>
              <span>${(unit * qty).toFixed(2)} €</span>
            </button>
          </div>
        </div>
      `;

      mountTiles(modal, previousTiles);
      modal.querySelector('#pos-cust-close').addEventListener('click', () => modal.remove());
      modal.querySelectorAll('[data-pos-size]').forEach(b => {
        b.addEventListener('click', () => {
          selectedSize = item.sizes[Number(b.getAttribute('data-pos-size'))];
          selectedSizeUpgrade = null;
          draw();
        });
      });
      modal.querySelectorAll('[data-pos-size-up]').forEach(b => {
        b.addEventListener('click', () => {
          const val = b.getAttribute('data-pos-size-up');
          const ups = cleanUpgradesList(selectedSize?.upgrades);
          selectedSizeUpgrade = val === '' ? null : (ups[Number(val)] || null);
          draw();
        });
      });
      modal.querySelectorAll('[data-pos-sec]').forEach(b => {
        b.addEventListener('click', () => {
          selectedSecondary = secVar.options[Number(b.getAttribute('data-pos-sec'))];
          draw();
        });
      });
      modal.querySelectorAll('[data-pos-step]').forEach(b => {
        b.addEventListener('click', () => {
          const sIdx = Number(b.getAttribute('data-pos-step'));
          const oIdx = Number(b.getAttribute('data-pos-opt'));
          const step = steps[sIdx];
          const opt = step?.options?.[oIdx];
          if (!opt) return;
          const current = selectedStepChoices[sIdx] || [];
          const exists = current.some(p => p.name === opt.name);
          const pickObj = { name: opt.name, price: Number(opt.price || 0), include_free: opt.include_free !== false, upgrade: null };
          if (step.type === 'single') {
            selectedStepChoices[sIdx] = (exists && !step.required) ? [] : [pickObj];
          } else {
            selectedStepChoices[sIdx] = exists
              ? current.filter(p => p.name !== opt.name)
              : [...current, pickObj];
          }
          draw();
        });
      });
      modal.querySelectorAll('[data-pos-opt-up]').forEach(b => {
        b.addEventListener('click', () => {
          const [sIdx, oIdx, uRaw] = b.getAttribute('data-pos-opt-up').split(':');
          const step = steps[Number(sIdx)];
          const opt = step?.options?.[Number(oIdx)];
          const pick = (selectedStepChoices[Number(sIdx)] || []).find(p => p.name === opt?.name);
          if (!pick) return;
          const ups = cleanUpgradesList(opt?.upgrades);
          pick.upgrade = uRaw === '' ? null : (ups[Number(uRaw)] || null);
          draw();
        });
      });
      modal.querySelector('#pos-cust-note').addEventListener('input', (e) => { note = e.target.value; });
      modal.querySelector('#pos-cust-minus').addEventListener('click', () => { if (qty > 1) { qty--; draw(); } });
      modal.querySelector('#pos-cust-plus').addEventListener('click', () => { qty++; draw(); });
      modal.querySelector('#pos-cust-add').addEventListener('click', () => {
        for (let i = 0; i < steps.length; i++) {
          if (steps[i].required && (!selectedStepChoices[i] || selectedStepChoices[i].length === 0)) {
            const missing = modal.querySelector('[data-tile="'+i+'"]');
            if (missing) missing.open = true;
            alert(currentLang === 'en' ? `Please select "${steps[i].title}".` : `Veuillez choisir "${steps[i].title}".`);
            return;
          }
        }
        const selectedOptions = [];
        let legacySauce = null;
        const legacyExtras = [];
        steps.forEach((step, idx) => {
          const picks = selectedStepChoices[idx] || [];
          if (picks.length > 0) {
            const stepCost = calculateStepCost(step, picks);
            const formattedPicks = picks.map(p => ({
              name: formatPickLabel(p),
              base_name: p.name,
              price: Number(p.price || 0),
              include_free: p.include_free !== false,
              ...(p.upgrade ? { upgrade: { name: p.upgrade.name, price: Number(p.upgrade.price || 0) } } : {})
            }));
            selectedOptions.push({ step: step.title, choices: formattedPicks, extra_surcharge: stepCost });
            if (step.id === 'legacy_sauce') legacySauce = formattedPicks[0].name;
            if (step.id === 'legacy_extras') formattedPicks.forEach(p => legacyExtras.push(p));
          }
        });
        counterTicket.push({
          item_id: item.id,
          name: item.name,
          selected_size: formatSelectedSizeLabel(selectedSize, selectedSizeUpgrade, item.sizes?.length === 1),
          selected_secondary: selectedSecondary ? selectedSecondary.name : null,
          selected_secondary_title: hasSecondary ? (secVar.title || 'Formule') : null,
          selected_sauce: legacySauce,
          selected_extras: legacyExtras,
          selected_options: selectedOptions,
          quantity: qty,
          unit_price: calcUnit(),
          notes: note.trim() || null
        });
        modal.remove();
        renderPosScreen({ revealLatest: true });
      });
    }

    modal.addEventListener('click', (e) => { if (e.target === modal) modal.remove(); });
    document.body.appendChild(modal);
    draw();
  }

  async function completeCounterSale(paymentMethod, shouldPrint = false) {
    if (counterTicket.length === 0 || isSubmittingSale) return;
    isSubmittingSale = true;

    const subtotal = counterTicket.reduce((sum, line) => sum + (line.unit_price * line.quantity), 0);
    const discountAmount = calculateDiscountAmount(subtotal, activeTicketDiscount);
    const total = Math.max(0, subtotal - discountAmount);

    try {
      const { data: orderData, error: orderError } = await supabase
        .from('restaurant_orders')
        .insert({
          store_id: store.id,
          customer_name: counterCustomerName || 'Comptoir',
          customer_phone: null,
          order_type: 'counter',
          pickup_time: 'Immédiat',
          status: 'completed',
          payment_method: paymentMethod,
          payment_status: 'paid',
          subtotal_price: subtotal,
          discount_name: activeTicketDiscount && discountAmount > 0 ? activeTicketDiscount.name : null,
          discount_type: activeTicketDiscount && discountAmount > 0 ? activeTicketDiscount.discount_type : null,
          discount_value: activeTicketDiscount && discountAmount > 0 ? Number(activeTicketDiscount.value) : 0,
          discount_amount: discountAmount,
          total_price: total,
          is_test: isTestMode,
          ...(supabase.codePreview?{}:{staff_id:currentStaff?currentStaff.id:null}),
          staff_name: currentStaff ? currentStaff.name : 'Caissier'
        })
        .select()
        .single();

      if (orderError) throw orderError;

      const itemsToInsert = counterTicket.map(line => ({
        order_id: orderData.id,
        item_name: line.name,
        selected_size: line.selected_size,
        selected_secondary: line.selected_secondary || null,
        selected_sauce: line.selected_sauce,
        selected_extras: line.selected_extras || [],
        selected_options: line.selected_options || [],
        quantity: line.quantity,
        unit_price: line.unit_price,
        total_price: line.unit_price * line.quantity,
        notes: line.notes || null
      }));

      const { error: itemsError } = await supabase
        .from('restaurant_order_items')
        .insert(itemsToInsert);

      if (itemsError) throw itemsError;

      playSuccessChime();
      const savedLines = [...counterTicket];
      counterTicket = [];
      counterSelectedMethod = null;
      counterCustomerName = '';
      activeTicketDiscount = null;
      fetchOrders();
      if (shouldPrint) {
        printThermalReceiptDirect(orderData, savedLines);
      }

    } catch (err) {
      const isNetErr = !navigator.onLine || /fetch|network|timeout/i.test(String(err?.message || ''));
      if (isNetErr && !demo) {
        const queuedOrder = {
          store_id: store.id, customer_name: counterCustomerName || 'Comptoir', customer_phone: null,
          order_type: 'counter', pickup_time: 'Immédiat', status: 'completed', payment_method: paymentMethod,
          payment_status: 'paid', subtotal_price: subtotal,
          discount_name: activeTicketDiscount && discountAmount > 0 ? activeTicketDiscount.name : null,
          discount_type: activeTicketDiscount && discountAmount > 0 ? activeTicketDiscount.discount_type : null,
          discount_value: activeTicketDiscount && discountAmount > 0 ? Number(activeTicketDiscount.value) : 0,
          discount_amount: discountAmount, total_price: total, is_test: isTestMode,
          ...(supabase.codePreview ? {} : { staff_id: currentStaff ? currentStaff.id : null }),
          staff_name: currentStaff ? currentStaff.name : 'Caissier'
        };
        const queuedItems = counterTicket.map(line => ({
          item_name: line.name, selected_size: line.selected_size, selected_secondary: line.selected_secondary || null,
          selected_sauce: line.selected_sauce, selected_extras: line.selected_extras || [],
          selected_options: line.selected_options || [], quantity: line.quantity,
          unit_price: line.unit_price, total_price: line.unit_price * line.quantity, notes: line.notes || null
        }));
        const q = readOfflineQueue(); q.push({ order: queuedOrder, items: queuedItems, saved_at: new Date().toISOString() });
        writeOfflineQueue(q); offlinePendingCount = q.length;
        counterTicket = []; counterSelectedMethod = null; counterCustomerName = ''; activeTicketDiscount = null;
        renderPosScreen();
        alert(currentLang === 'en' ? 'Connection lost — ticket saved offline and will sync automatically when back online.' : 'Connexion perdue — ticket sauvegardé hors ligne et synchronisé automatiquement dès le retour réseau.');
        return;
      }
      console.error('Counter checkout error:', err);
      alert(`Erreur lors de la validation du ticket : ${err?.message || 'Erreur inconnue'}`);
    } finally {
      isSubmittingSale = false;
    }
  }

  // TAB 3: Sales Summary & Analytics (Daily, Weekly, Monthly, By Person)
  function renderAnalyticsWorkspace() {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const weekStart = now.getTime() - (7 * 24 * 60 * 60 * 1000);
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();

    // Filter paid orders based on selected period
    const paidOrders = orders.filter(o => o.payment_status === 'paid' || o.status === 'completed');
    
    let filteredOrders = paidOrders;
    if (analyticsPeriod === 'today') {
      filteredOrders = paidOrders.filter(o => new Date(o.created_at).getTime() >= todayStart);
    } else if (analyticsPeriod === 'week') {
      filteredOrders = paidOrders.filter(o => new Date(o.created_at).getTime() >= weekStart);
    } else if (analyticsPeriod === 'month') {
      filteredOrders = paidOrders.filter(o => new Date(o.created_at).getTime() >= monthStart);
    }

    const totalSales = filteredOrders.reduce((sum, o) => sum + Number(o.total_price), 0);
    const orderCount = filteredOrders.length;
    const avgBasket = orderCount > 0 ? (totalSales / orderCount) : 0;

    const cashSales = filteredOrders.filter(o => o.payment_method === 'cash').reduce((sum, o) => sum + Number(o.total_price), 0);
    const cardSales = filteredOrders.filter(o => o.payment_method === 'card').reduce((sum, o) => sum + Number(o.total_price), 0);

    // Sales by Staff Breakdown
    const staffSalesMap = {};
    filteredOrders.forEach(o => {
      const sName = o.staff_name || 'Non assigné';
      if (!staffSalesMap[sName]) {
        staffSalesMap[sName] = { name: sName, total: 0, count: 0 };
      }
      staffSalesMap[sName].total += Number(o.total_price);
      staffSalesMap[sName].count += 1;
    });

    const staffSalesList = Object.values(staffSalesMap).sort((a, b) => b.total - a.total);

    // Daily breakdown for the last 7 days (trend bar)
    const dailyTrend = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getTime() - (i * 24 * 60 * 60 * 1000));
      const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
      const dayEnd = dayStart + (24 * 60 * 60 * 1000);
      const dayLabel = d.toLocaleDateString(currentLang === 'en' ? 'en-GB' : 'fr-FR', { weekday: 'short', day: 'numeric' });

      const dayOrders = paidOrders.filter(o => {
        const t = new Date(o.created_at).getTime();
        return t >= dayStart && t < dayEnd;
      });
      const dayTotal = dayOrders.reduce((sum, o) => sum + Number(o.total_price), 0);
      dailyTrend.push({ label: dayLabel, total: dayTotal, count: dayOrders.length });
    }

    const maxDayTotal = Math.max(...dailyTrend.map(d => d.total), 50);

    return `
      <div class="flex-1 flex flex-col bg-white rounded-2xl sm:rounded-3xl p-3.5 sm:p-5 border border-slate-200 shadow-sm min-h-0 space-y-4 sm:space-y-5 overflow-y-auto">
        <!-- Top Filter Controls -->
        <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-3 border-b border-slate-100 shrink-0">
          <div>
            <h2 class="text-lg sm:text-xl font-black text-slate-900 tracking-tight">${t('analytics_title', currentLang)}</h2>
            <p class="text-xs text-slate-500">${t('analytics_subtitle', currentLang)}</p>
          </div>

          <!-- Time Period Pills -->
          <div class="flex items-center bg-slate-100 p-1 rounded-xl space-x-1 overflow-x-auto hide-scrollbar w-full sm:w-auto shrink-0">
            <button data-period="today" class="period-btn whitespace-nowrap px-3 sm:px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${analyticsPeriod === 'today' ? 'bg-orange-600 text-white shadow' : 'text-slate-600 hover:text-slate-900'}">
              Aujourd'hui
            </button>
            <button data-period="week" class="period-btn whitespace-nowrap px-3 sm:px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${analyticsPeriod === 'week' ? 'bg-orange-600 text-white shadow' : 'text-slate-600 hover:text-slate-900'}">
              7 Derniers Jours
            </button>
            <button data-period="month" class="period-btn whitespace-nowrap px-3 sm:px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${analyticsPeriod === 'month' ? 'bg-orange-600 text-white shadow' : 'text-slate-600 hover:text-slate-900'}">
              Ce Mois
            </button>
            <button data-period="all" class="period-btn whitespace-nowrap px-3 sm:px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${analyticsPeriod === 'all' ? 'bg-orange-600 text-white shadow' : 'text-slate-600 hover:text-slate-900'}">
              Historique Global
            </button>
          </div>
        </div>

        <!-- 4 Big Metric Cards -->
        <div class="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
          <div class="p-3 sm:p-4 rounded-2xl bg-orange-50/70 border border-orange-100 flex flex-col justify-between">
            <span class="text-[10px] sm:text-xs font-bold text-orange-900 uppercase tracking-wider">${t('total_revenue', currentLang)}</span>
            <div class="text-xl sm:text-3xl font-black text-orange-600 mt-1 sm:mt-2">${totalSales.toFixed(2)} €</div>
            <span class="text-[10px] sm:text-[11px] text-orange-700/80 mt-1">${t('orders_count', currentLang, orderCount)}</span>
          </div>

          <div class="p-3 sm:p-4 rounded-2xl bg-blue-50/70 border border-blue-100 flex flex-col justify-between">
            <span class="text-[10px] sm:text-xs font-bold text-blue-900 uppercase tracking-wider">${t('avg_basket', currentLang)}</span>
            <div class="text-xl sm:text-3xl font-black text-blue-600 mt-1 sm:mt-2">${avgBasket.toFixed(2)} €</div>
            <span class="text-[10px] sm:text-[11px] text-blue-700/80 mt-1">${t('per_ticket', currentLang)}</span>
          </div>

          <div class="p-3 sm:p-4 rounded-2xl bg-emerald-50/70 border border-emerald-100 flex flex-col justify-between">
            <span class="text-[10px] sm:text-xs font-bold text-emerald-900 uppercase tracking-wider">${t('card_tpe', currentLang)}</span>
            <div class="text-xl sm:text-3xl font-black text-emerald-600 mt-1 sm:mt-2">${cardSales.toFixed(2)} €</div>
            <span class="text-[10px] sm:text-[11px] text-emerald-700/80 mt-1">${totalSales > 0 ? ((cardSales / totalSales) * 100).toFixed(0) : 0}% ${currentLang === 'en' ? 'of sales' : 'du chiffre'}</span>
          </div>

          <div class="p-3 sm:p-4 rounded-2xl bg-amber-50/70 border border-amber-100 flex flex-col justify-between">
            <span class="text-[10px] sm:text-xs font-bold text-amber-900 uppercase tracking-wider">${t('cash', currentLang)}</span>
            <div class="text-xl sm:text-3xl font-black text-amber-600 mt-1 sm:mt-2">${cashSales.toFixed(2)} €</div>
            <span class="text-[10px] sm:text-[11px] text-amber-700/80 mt-1">${totalSales > 0 ? ((cashSales / totalSales) * 100).toFixed(0) : 0}% ${currentLang === 'en' ? 'of sales' : 'du chiffre'}</span>
          </div>
        </div>

        <!-- 2 Column Section: Staff Performance vs Weekly Evolution -->
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5">
          <!-- Left: Sales by Person / Staff -->
          <div class="p-4 sm:p-5 rounded-2xl border border-slate-200 bg-slate-50/50 flex flex-col space-y-3 sm:space-y-4">
            <div class="flex justify-between items-center">
              <h3 class="font-extrabold text-slate-900 text-sm flex items-center space-x-1.5">
                <span>👤</span>
                <span>${t('sales_by_person', currentLang)}</span>
              </h3>
              <span class="text-xs font-bold text-slate-400">${t('cashiers_count', currentLang, staffSalesList.length)}</span>
            </div>

            <div class="space-y-2.5 sm:space-y-3">
              ${staffSalesList.length === 0 ? `
                <p class="text-xs text-slate-400 py-4 text-center">${t('no_sales_period', currentLang)}</p>
              ` : staffSalesList.map(st => {
                const pct = totalSales > 0 ? ((st.total / totalSales) * 100).toFixed(0) : 0;
                return `
                  <div class="bg-white p-3 rounded-xl border border-slate-200 shadow-sm flex flex-col space-y-2">
                    <div class="flex justify-between items-center">
                      <div class="flex items-center space-x-2">
                        <span class="w-6 h-6 sm:w-7 sm:h-7 rounded-full bg-slate-900 text-white font-extrabold text-[11px] sm:text-xs flex items-center justify-center">
                          ${st.name.charAt(0)}
                        </span>
                        <div>
                          <span class="font-bold text-slate-900 text-xs">${st.name}</span>
                          <span class="text-[10px] text-slate-400 ml-1">(${st.count} v.)</span>
                        </div>
                      </div>
                      <div class="text-right">
                        <span class="font-extrabold text-slate-900 text-xs sm:text-sm">${st.total.toFixed(2)} €</span>
                        <span class="text-[10px] text-orange-600 font-bold block">${pct}%</span>
                      </div>
                    </div>
                    <!-- Progress bar -->
                    <div class="w-full bg-slate-100 h-1.5 sm:h-2 rounded-full overflow-hidden">
                      <div class="bg-orange-500 h-full rounded-full transition-all duration-500" style="width: ${pct}%"></div>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>

          <!-- Right: Weekly Trend Chart (Visual Bars) -->
          <div class="p-4 sm:p-5 rounded-2xl border border-slate-200 bg-slate-50/50 flex flex-col justify-between space-y-3 sm:space-y-4">
            <div class="flex justify-between items-center">
              <h3 class="font-extrabold text-slate-900 text-sm flex items-center space-x-1.5">
                <span>📈</span>
                <span>${t('weekly_evolution', currentLang)}</span>
              </h3>
              <span class="text-xs font-bold text-slate-500">Total : ${dailyTrend.reduce((s, d) => s + d.total, 0).toFixed(2)} €</span>
            </div>

            <!-- Visual Bar Chart -->
            <div class="grid grid-cols-7 gap-1.5 sm:gap-2 items-end h-40 sm:h-44 pt-5 pb-2 px-1">
              ${dailyTrend.map(d => {
                const barHeight = Math.max(12, Math.round((d.total / maxDayTotal) * 100));
                return `
                  <div class="flex flex-col items-center h-full justify-end group">
                    <span class="text-[9px] sm:text-[10px] font-bold text-slate-700 mb-1 whitespace-nowrap block">
                      ${d.total.toFixed(0)}€
                    </span>
                    <div class="w-full bg-orange-100 hover:bg-orange-500 rounded-t-lg transition-colors cursor-pointer relative" style="height: ${barHeight}%;">
                      <div class="bg-orange-500 h-full rounded-t-lg opacity-85 group-hover:opacity-100"></div>
                    </div>
                    <span class="text-[9px] sm:text-[10px] font-semibold text-slate-500 mt-1.5 capitalize truncate max-w-full">${d.label}</span>
                  </div>
                `;
              }).join('')}
            </div>

            <p class="text-[10px] sm:text-[11px] text-slate-400 text-center">${t('daily_sales_legend', currentLang)}</p>
          </div>
        </div>

        <!-- Section: Clôture Z & Audit Légal (Art. 286 I-3° bis CGI) -->
        <div class="p-4 sm:p-5 rounded-2xl border-2 ${isTestMode ? 'border-amber-300 bg-amber-50/70' : 'border-orange-200 bg-gradient-to-br from-orange-50/70 to-amber-50/40'} flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 shadow-sm">
          <div class="space-y-1">
            <div class="flex items-center space-x-2">
              <span class="w-2.5 h-2.5 rounded-full ${isTestMode ? 'bg-amber-500' : 'bg-emerald-500'} animate-pulse"></span>
              <h3 class="font-black text-slate-900 text-sm tracking-wide uppercase">${t('z_closing_section_title', currentLang)}</h3>
              <span class="text-[10px] ${isTestMode ? 'bg-amber-400 text-slate-950 font-black' : 'bg-slate-900 text-white font-mono'} px-2 py-0.5 rounded-full">${isTestMode ? 'MODE TEST (PROTÉGÉ)' : 'Art. 286 CGI'}</span>
            </div>
            <p class="text-xs text-slate-600">
              ${isTestMode
                ? (currentLang === 'en' ? 'Test Mode is active: Z-Report runs as a simulation only without altering real fiscal records or the Perpetual Grand Total.' : 'Mode Test actif : la clôture Z s\'exécute en simulation uniquement, sans toucher aux écritures fiscales réelles ni au Grand Total Perpétuel.')
                : t('z_closing_section_desc', currentLang)}
            </p>
          </div>

          <div class="flex flex-wrap items-center gap-2 w-full sm:w-auto shrink-0">
            ${isTestMode ? `
              <button id="reset-test-orders-btn" class="bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-xs font-bold px-3 py-2.5 rounded-xl transition-all shadow-sm active:scale-95">
                🗑️ ${currentLang === 'en' ? 'Clear Test Orders' : 'Effacer commandes test'}
              </button>
            ` : ''}
            <button id="close-z-btn" class="flex-1 sm:flex-initial bg-slate-900 hover:bg-black text-white text-xs font-bold px-4 py-2.5 rounded-xl transition-all shadow flex items-center justify-center space-x-1.5 active:scale-95">
              <span>${isTestMode ? (currentLang === 'en' ? '🧪 Preview Test Z-Report' : '🧪 Simuler Rapport Z (Test)') : t('btn_close_z', currentLang)}</span>
            </button>
            <button id="export-fiscal-btn" title="Télécharger l'Archive Fiscale pour audit DGFiP" class="bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 text-xs font-bold px-3 py-2.5 rounded-xl transition-all flex items-center justify-center space-x-1 shadow-sm active:scale-95">
              <span>${t('btn_fiscal_archive', currentLang)}</span>
            </button>
          </div>
        </div>
      </div>
    `;
  }

  function bindAnalyticsEvents() {
    container.querySelectorAll('.period-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        analyticsPeriod = btn.getAttribute('data-period');
        renderPosScreen();
      });
    });

    container.querySelector('#reset-test-orders-btn')?.addEventListener('click', async () => {
      if (!isTestMode) return;
      if (!confirm(currentLang === 'en' ? 'Delete all test orders for this store? (Real fiscal data is untouched)' : 'Supprimer toutes les commandes de test ? (Aucune donnée fiscale réelle ne sera touchée)')) return;
      const { data, error } = await supabase.rpc('reset_test_mode_orders', { p_store_id: store.id });
      if (error) {
        alert(`Erreur : ${error.message}`);
      } else {
        alert(`✅ ${data || 0} commande(s) de test supprimée(s).`);
        fetchOrders();
      }
    });

    container.querySelector('#close-z-btn')?.addEventListener('click', async () => {
      const confirmMsg = isTestMode
        ? (currentLang === 'en' ? 'Run a simulated Test Z-Report preview? No real fiscal data will be modified.' : 'Lancer une simulation du Rapport Z de test ? Aucune donnée fiscale réelle ne sera modifiée.')
        : "Voulez-vous clôturer la caisse pour aujourd'hui et émettre le Rapport Z officiel ? Les ventes actuelles seront scellées.";
      if (!confirm(confirmMsg)) return;
      
      try {
        const { data, error } = await supabase.rpc('close_daily_z_report', {
          p_store_id: store.id,
          p_staff_id: currentStaff?.id || null,
          p_staff_name: currentStaff?.name || 'Gérant'
        });

        if (error) {
          alert('Erreur lors de la clôture Z : ' + error.message);
        } else {
          openZReportModal(data);
          fetchOrders();
        }
      } catch (err) {
        alert('Erreur : ' + err.message);
      }
    });

    container.querySelector('#export-fiscal-btn')?.addEventListener('click', async () => {
      try {
        const { data, error } = await supabase.rpc('get_fiscal_audit_data', {
          p_store_id: store.id
        });

        if (error) {
          alert("Erreur lors de l'export fiscal : " + error.message);
        } else {
          const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `archive_fiscale_${store.slug}_${new Date().toISOString().split('T')[0]}.json`;
          document.body.appendChild(a);
          a.click();
          a.remove();
          URL.revokeObjectURL(url);
        }
      } catch (err) {
        alert('Erreur : ' + err.message);
      }
    });
  }

  // TAB 4: Menu & Team / Sub-Accounts Manager
  function renderMenuManagerWorkspace() {
    const displayedItems = managerSelectedCat === 'all' 
      ? items 
      : items.filter(i => i.category_id === managerSelectedCat);

    return `
      <div class="flex-1 flex flex-col bg-white rounded-2xl sm:rounded-3xl p-3.5 sm:p-5 border border-slate-200 shadow-sm min-h-0 space-y-3.5 sm:space-y-4">
        <!-- Header Controls -->
        <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2.5 sm:gap-3 pb-3 border-b border-slate-100 shrink-0">
          <div>
            <h2 class="text-base sm:text-lg font-black text-slate-900">${t('menu_mgmt_title', currentLang)}</h2>
            <p class="text-xs text-slate-500">${t('menu_mgmt_desc', currentLang)}</p>
          </div>

          <div class="grid grid-cols-2 sm:flex items-center gap-1.5 sm:space-x-2 w-full sm:w-auto">
            <button id="manage-team-btn" class="text-[11px] sm:text-xs bg-slate-900 hover:bg-black text-white px-2 sm:px-3.5 py-2 sm:py-2.5 rounded-xl font-bold transition-colors flex items-center justify-center space-x-1 shadow">
              <span>${t('btn_team', currentLang, staffList.length)}</span>
            </button>
            <button id="manage-discounts-btn" class="text-[11px] sm:text-xs bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 px-2 sm:px-3.5 py-2 sm:py-2.5 rounded-xl font-bold transition-colors text-center">
              <span>${t('btn_discounts', currentLang, discountsList.length)}</span>
            </button>
            <button id="add-category-btn" class="text-[11px] sm:text-xs bg-slate-100 hover:bg-slate-200 text-slate-700 px-2 sm:px-3.5 py-2 sm:py-2.5 rounded-xl font-bold transition-colors text-center">
              📂 Catégories (${categories.length})
            </button>
            <button id="add-item-btn" class="text-[11px] sm:text-xs bg-orange-600 hover:bg-orange-700 text-white px-2.5 sm:px-4 py-2 sm:py-2.5 rounded-xl font-bold shadow-md shadow-orange-600/25 transition-transform active:scale-95 flex items-center justify-center space-x-1">
              <span>${t('btn_add_item', currentLang)}</span>
            </button>
          </div>
        </div>

        <!-- Admin & Auto-sync Control Card -->
        <div class="bg-gradient-to-r from-slate-900 to-slate-800 rounded-2xl p-3.5 sm:p-4 text-white flex flex-col md:flex-row items-start md:items-center justify-between gap-3 shadow">
          <div class="space-y-1">
            <div class="flex items-center space-x-2">
              <span class="w-2.5 h-2.5 rounded-full ${isTestMode ? 'bg-amber-400' : 'bg-emerald-400'} animate-pulse"></span>
              <span class="text-xs font-black tracking-wider uppercase ${isTestMode ? 'text-amber-400' : 'text-emerald-400'}">${t('admin_control_title', currentLang)}</span>
              <span class="text-[10px] bg-slate-700 text-slate-300 px-2 py-0.5 rounded-full font-mono">${store.slug}.allonssy.com</span>
            </div>
            <p class="text-xs text-slate-300">
              <strong class="text-white">${isTestMode ? '🧪 MODE TEST ACTIF : Publication sur Allonssy désactivée & données fiscales réelles protégées.' : t('admin_control_desc', currentLang)}</strong>
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto">
            <button id="tax-cert-btn" class="bg-slate-700 hover:bg-slate-600 text-white text-xs font-bold px-3 py-2 rounded-xl transition-all shadow flex items-center justify-center space-x-1.5 border border-slate-600 active:scale-95">
              <span>${t('btn_tax_cert', currentLang)}</span>
            </button>
            <button id="tech-dossier-btn" class="bg-slate-700 hover:bg-slate-600 text-white text-xs font-bold px-3 py-2 rounded-xl transition-all shadow flex items-center justify-center space-x-1.5 border border-slate-600 active:scale-95">
              <span>${t('btn_tech_dossier', currentLang)}</span>
            </button>
            <button id="manual-sync-btn" class="bg-orange-600 hover:bg-orange-500 text-white text-xs font-bold px-3.5 py-2 rounded-xl transition-all shadow flex items-center justify-center space-x-1.5 active:scale-95">
              <span>${t('btn_force_sync', currentLang)}</span>
            </button>
          </div>
        </div>

        <!-- Categories Management Bar (Add / Filter / Delete) -->
        <div class="bg-slate-50 border border-slate-200 rounded-2xl p-2.5 sm:p-3 space-y-2 shrink-0">
          <div class="flex items-center justify-between gap-2">
            <span class="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">${t('categories_list_label', currentLang)} (${categories.length})</span>
            <button id="inline-manage-cat-btn" class="text-[11px] font-bold text-orange-600 hover:text-orange-700 bg-orange-50 hover:bg-orange-100 px-2.5 py-1 rounded-lg border border-orange-200 transition-colors">
              + ${currentLang === 'en' ? 'Add / Manage' : 'Ajouter / Gérer'}
            </button>
          </div>
          <div class="flex flex-wrap gap-1.5">
            <button data-mgr-cat="all" class="mgr-cat-btn px-3 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${managerSelectedCat === 'all' ? 'bg-slate-900 text-white shadow-sm' : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'}">
              ${t('all_items', currentLang, items.length)}
            </button>
            ${byCatalogName(categories).map(c => {
              const count = items.filter(i => i.category_id === c.id).length;
              const isSel = managerSelectedCat === c.id;
              return `
                <div class="inline-flex items-center rounded-xl overflow-hidden border ${isSel ? 'bg-slate-900 text-white border-slate-900 shadow-sm' : 'bg-white text-slate-700 border-slate-200'}">
                  <button data-mgr-cat="${c.id}" class="mgr-cat-btn flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold transition-all whitespace-nowrap ${isSel ? 'text-white' : 'hover:bg-slate-50'}">
                    ${c.image_url ? `<img src="${escapeHtml(c.image_url)}" alt="${escapeHtml(c.name)}" class="w-4 h-4 rounded-md object-cover border border-black/10">` : ''}
                    <span>${escapeHtml(c.name)} (${count})</span>
                  </button>
                  <button data-edit-cat="${c.id}" title="${t('edit', currentLang)}" class="px-2 py-1.5 text-[11px] font-bold transition-colors ${isSel ? 'text-slate-300 hover:text-orange-300 hover:bg-slate-800 border-l border-slate-700' : 'text-slate-400 hover:text-orange-600 hover:bg-orange-50 border-l border-slate-200'}">
                    ✏️
                  </button>
                  <button data-delete-cat="${c.id}" title="${t('delete', currentLang)}" class="px-2 py-1.5 text-[11px] font-bold transition-colors ${isSel ? 'text-slate-300 hover:text-red-300 hover:bg-slate-800 border-l border-slate-700' : 'text-slate-400 hover:text-red-600 hover:bg-red-50 border-l border-slate-200'}">
                    ✕
                  </button>
                </div>
              `;
            }).join('')}
          </div>
        </div>

        <!-- Items Table / Grid -->
        <div class="flex-1 overflow-y-auto">
          ${displayedItems.length === 0 ? `
            <div class="h-64 flex flex-col items-center justify-center text-center p-8 bg-slate-50 rounded-2xl border border-slate-100">
              <span class="text-3xl mb-2">🍽️</span>
              <h4 class="font-bold text-slate-700">${t('no_items_category', currentLang)}</h4>
              <p class="text-xs text-slate-400 mt-1">${t('no_items_category_hint', currentLang)}</p>
            </div>
          ` : `
            <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              ${byCatalogName(displayedItems).map(item => {
                const cat = categories.find(c => c.id === item.category_id);
                const hasSizes = item.sizes && item.sizes.length > 0;
                const secOpts = item.secondary_variation?.options || [];
                const itemSteps = getItemSteps(item);
                const minPrice = hasSizes ? Math.min(...item.sizes.map(s => Number(s.price))) : Number(item.price);
                return `
                  <div class="p-4 rounded-2xl border border-slate-200 bg-slate-50/50 hover:bg-white hover:border-slate-300 transition-all flex flex-col justify-between space-y-3">
                    <div>
                      <div class="flex justify-between items-start gap-2.5">
                        <div class="flex items-start gap-2.5 min-w-0">
                          ${item.image_url ? `
                            <img src="${escapeHtml(item.image_url)}" alt="${escapeHtml(item.name)}" class="w-12 h-12 rounded-xl object-cover shrink-0 border border-slate-200 shadow-sm mt-0.5">
                          ` : ''}
                          <div class="min-w-0">
                            <h4 class="font-bold text-slate-900 text-sm truncate">${escapeHtml(item.name)}</h4>
                            <span class="text-[10px] bg-slate-200/80 text-slate-700 font-semibold px-2 py-0.5 rounded-md mt-1 inline-block">
                              ${escapeHtml(cat?.name || 'Catégorie')}
                            </span>
                          </div>
                        </div>
                        <span class="font-black text-sm text-slate-900 bg-white px-2.5 py-1 rounded-lg border border-slate-200 shadow-sm shrink-0">
                          ${(hasSizes && item.sizes.length > 1) || secOpts.length > 0 ? `Dès ${minPrice.toFixed(2)} €` : `${minPrice.toFixed(2)} €`}
                        </span>
                      </div>
                      ${item.description ? `<p class="text-xs text-slate-500 mt-1.5 line-clamp-2">${escapeHtml(item.description)}</p>` : ''}
                      ${hasSizes ? `
                        <div class="flex flex-wrap gap-1 mt-2">
                          ${byCatalogName(item.sizes).map(s => {
                            const ups = cleanUpgradesList(s.upgrades);
                            return `
                            <span class="text-[10px] bg-orange-50 text-orange-800 font-medium px-1.5 py-0.5 rounded border border-orange-100">
                              ${escapeHtml(s.name)}: ${Number(s.price).toFixed(2)}€${ups.length ? ` <span class="text-amber-700 font-bold">(↳ ${escapeHtml(ups.map(u=>`${u.name} +${u.price.toFixed(2)}€`).join(', '))})</span>` : ''}
                            </span>
                          `;
                          }).join('')}
                        </div>
                      ` : ''}
                      ${secOpts.length > 0 ? `
                        <div class="flex flex-wrap gap-1 mt-1.5">
                          ${byCatalogName(secOpts).map(s => `
                            <span class="text-[10px] bg-purple-50 text-purple-800 font-medium px-1.5 py-0.5 rounded border border-purple-100">
                              ${escapeHtml(s.name)}${Number(s.price) > 0 ? ` (+${Number(s.price).toFixed(2)}€)` : ''}
                            </span>
                          `).join('')}
                        </div>
                      ` : ''}
                      ${itemSteps.length > 0 ? `
                        <div class="flex flex-wrap gap-1 mt-1.5">
                          ${byCatalogName(itemSteps, step => step.title).map(st => `
                            <span class="text-[10px] bg-blue-50 text-blue-800 font-medium px-1.5 py-0.5 rounded border border-blue-100">
                              ${escapeHtml(st.title)} (${(st.options || []).length})
                            </span>
                          `).join('')}
                        </div>
                      ` : ''}
                    </div>

                    <div class="pt-3 border-t border-slate-200/70 flex items-center justify-between gap-2">
                      <button data-toggle-stock="${item.id}" class="text-[11px] font-bold px-2.5 py-1 rounded-lg transition-colors ${item.is_available ? 'bg-green-100 text-green-800 hover:bg-green-200' : 'bg-red-100 text-red-800 hover:bg-red-200'}">
                        ${item.is_available ? t('in_stock', currentLang) : t('out_of_stock', currentLang)}
                      </button>

                      <div class="flex items-center space-x-1">
                        <button data-edit-item="${item.id}" class="text-xs font-bold text-slate-700 hover:text-orange-600 px-2 py-1 hover:bg-slate-100 rounded-lg transition-colors">
                          Modifier
                        </button>
                        <button data-delete-item="${item.id}" class="text-xs font-bold text-red-500 hover:text-red-700 px-2 py-1 hover:bg-red-50 rounded-lg transition-colors">
                          Supprimer
                        </button>
                      </div>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          `}
        </div>
      </div>
    `;
  }

  function bindMenuManagerEvents() {
    container.querySelectorAll('.mgr-cat-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        managerSelectedCat = btn.getAttribute('data-mgr-cat');
        renderPosScreen();
      });
    });

    container.querySelector('#add-item-btn')?.addEventListener('click', () => {
      if (categories.length === 0) {
        alert(currentLang === 'en' ? 'Please create at least one category first.' : 'Veuillez créer au moins une catégorie avant d\'ajouter un article.');
        openCategoryModal();
        return;
      }
      openItemModal();
    });
    container.querySelector('#add-category-btn')?.addEventListener('click', () => openCategoryModal());
    container.querySelector('#inline-manage-cat-btn')?.addEventListener('click', () => openCategoryModal());
    container.querySelector('#manage-discounts-btn')?.addEventListener('click', openDiscountsModal);

    container.querySelectorAll('[data-edit-cat]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const catId = btn.getAttribute('data-edit-cat');
        openCategoryModal(catId);
      });
    });

    container.querySelectorAll('[data-delete-cat]').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const catId = btn.getAttribute('data-delete-cat');
        await deleteCategoryById(catId);
      });
    });
    container.querySelector('#manage-team-btn')?.addEventListener('click', openTeamModal);
    container.querySelector('#tax-cert-btn')?.addEventListener('click', openTaxCertificateModal);
    container.querySelector('#tech-dossier-btn')?.addEventListener('click', openTechDossierModal);

    container.querySelector('#manual-sync-btn')?.addEventListener('click', async () => {
      if (isTestMode) {
        alert(currentLang === 'en' ? 'Test Mode is active: live sync to Allonssy is disabled so test items are not published.' : 'Mode Test actif : la synchronisation en direct vers Allonssy est désactivée pour ne pas publier le menu de test.');
        return;
      }
      const btn = container.querySelector('#manual-sync-btn');
      const originalText = btn.innerHTML;
      btn.innerHTML = '<span>⏳ Synchronisation...</span>';
      btn.disabled = true;

      try {
        const { data, error } = await supabase.rpc('sync_all_restaurant_items_to_posts', {
          p_store_id: store.id
        });

        if (error) {
          alert('Erreur lors de la synchronisation : ' + error.message);
        } else {
          alert(`✅ Synchronisation réussie ! ${data} plats sont synchronisés en direct avec l\\'application Allonssy.`);
        }
      } catch (err) {
        alert('Erreur : ' + err.message);
      } finally {
        btn.innerHTML = originalText;
        btn.disabled = false;
      }
    });

    container.querySelectorAll('[data-toggle-stock]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const itemId = btn.getAttribute('data-toggle-stock');
        const it = items.find(i => i.id === itemId);
        if (!it) return;

        const newStatus = !it.is_available;
        const { error } = await supabase
          .from('restaurant_items')
          .update({ is_available: newStatus })
          .eq('id', itemId);

        if (!error) {
          it.is_available = newStatus;
          renderPosScreen();
        } else {
          alert('Erreur lors de la mise à jour du stock.');
        }
      });
    });

    container.querySelectorAll('[data-edit-item]').forEach(btn => {
      btn.addEventListener('click', () => {
        const itemId = btn.getAttribute('data-edit-item');
        const it = items.find(i => i.id === itemId);
        if (it) openItemModal(it);
      });
    });

    container.querySelectorAll('[data-delete-item]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const itemId = btn.getAttribute('data-delete-item');
        const it = items.find(i => i.id === itemId);
        if (!it) return;

        if (confirm(`Voulez-vous vraiment supprimer "${it.name}" du menu ?`)) {
          const { error } = await supabase
            .from('restaurant_items')
            .delete()
            .eq('id', itemId);

          if (!error) {
            items = items.filter(i => i.id !== itemId);
            renderPosScreen();
          } else {
            alert("Erreur lors de la suppression de l'article.");
          }
        }
      });
    });
  }

  // Staff Switch Modal
  function openStaffSwitchModal() {
    const modal = document.createElement('div');
    modal.className = 'fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4 animate-fade-in';
    modal.innerHTML = `
      <div class="bg-white w-full max-w-sm rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 shadow-2xl space-y-4 safe-bottom">
        <div class="w-10 h-1 bg-slate-300 rounded-full mx-auto mb-1 sm:hidden shrink-0"></div>
        <div class="flex justify-between items-center pb-2 border-b border-slate-100">
          <h3 class="text-base font-black text-slate-900">Changer de Caissier</h3>
          <button id="close-staff-modal" class="p-1 text-slate-400 hover:text-slate-600">✕</button>
        </div>

        <p class="text-xs text-slate-500">Sélectionnez la personne qui prend les commandes à la caisse :</p>

        <div class="space-y-2">
          ${staffList.map(st => `
            <button data-switch-staff-id="${st.id}" class="w-full p-3 rounded-2xl border text-left flex items-center justify-between transition-all ${currentStaff?.id === st.id ? 'border-orange-500 bg-orange-50/70 ring-2 ring-orange-500/20' : 'border-slate-200 hover:border-slate-300'}">
              <div class="flex items-center space-x-2.5">
                <span class="w-8 h-8 rounded-full bg-slate-900 text-white font-bold text-xs flex items-center justify-center">
                  ${st.name.charAt(0)}
                </span>
                <div>
                  <div class="font-bold text-slate-900 text-xs">${st.name}</div>
                  <div class="text-[10px] text-slate-500">${st.role === 'owner' ? 'Patron / Gérant' : 'Caissier'}</div>
                </div>
              </div>
              ${currentStaff?.id === st.id ? `<span class="text-orange-600 font-bold text-xs">Actif</span>` : ''}
            </button>
          `).join('')}
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    modal.querySelector('#close-staff-modal').addEventListener('click', () => modal.remove());
    modal.querySelectorAll('[data-switch-staff-id]').forEach(btn => {
      btn.addEventListener('click', () => {
        const staffId = btn.getAttribute('data-switch-staff-id');
        const st = staffList.find(s => s.id === staffId);
        if (st) {
          const pin = prompt(`Entrez le code PIN pour ${st.name} :`);
          if (pin === st.pin) {
            currentStaff = st;
            sessionStorage.setItem(`allonssy_current_staff_${store.id}`, JSON.stringify(currentStaff));
            modal.remove();
            renderPosScreen();
          } else if (pin !== null) {
            alert('Code PIN incorrect.');
          }
        }
      });
    });
  }

  // Manage Team Modal
  function openTeamModal() {
    const modal = document.createElement('div');
    modal.className = 'fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4 animate-fade-in';
    modal.innerHTML = `
      <div class="bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 shadow-2xl space-y-4 max-h-[88vh] overflow-y-auto safe-bottom">
        <div class="w-10 h-1 bg-slate-300 rounded-full mx-auto mb-1 sm:hidden shrink-0"></div>
        <div class="flex justify-between items-center pb-2 border-b border-slate-100">
          <h3 class="text-base font-black text-slate-900">Équipe & Sous-Comptes Caissiers</h3>
          <button id="close-team-modal" class="p-1 text-slate-400 hover:text-slate-600">✕</button>
        </div>

        <div class="space-y-2">
          ${staffList.map(st => `
            <div class="p-3 rounded-2xl border border-slate-200 bg-slate-50/50 flex items-center justify-between text-xs">
              <div>
                <div class="font-bold text-slate-900">${st.name}</div>
                <div class="text-[10px] text-slate-500">Rôle: ${st.role === 'owner' ? 'Patron / Administrateur' : 'Caissier'} • PIN: ****</div>
              </div>
              ${st.role !== 'owner' ? `
                <button data-remove-staff="${st.id}" class="text-red-500 font-bold hover:underline text-[11px]">${t('delete', currentLang)}</button>
              ` : `<span class="text-slate-400 font-medium text-[10px]">Compte Principal</span>`}
            </div>
          `).join('')}
        </div>

        <!-- Add Staff Form -->
        <div class="pt-4 border-t border-slate-100 space-y-3">
          <h4 class="font-bold text-slate-900 text-xs">+ Ajouter un nouveau caissier</h4>
          <div class="grid grid-cols-2 gap-2">
            <div>
              <label class="block text-[10px] font-bold text-slate-600 mb-0.5">Prénom / Nom *</label>
              <input type="text" id="new-staff-name" placeholder="Ex: Mohamed" class="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold">
            </div>
            <div>
              <label class="block text-[10px] font-bold text-slate-600 mb-0.5">Code PIN (4 chiffres) *</label>
              <input type="password" maxlength="4" id="new-staff-pin" placeholder="3333" class="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-bold text-center tracking-wider">
            </div>
          </div>

          <button id="add-staff-btn" class="w-full py-2.5 bg-slate-900 hover:bg-black text-white text-xs font-bold rounded-xl shadow transition-transform active:scale-95">
            Créer l'accès Caissier
          </button>
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    modal.querySelector('#close-team-modal').addEventListener('click', () => modal.remove());

    modal.querySelectorAll('[data-remove-staff]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const staffId = btn.getAttribute('data-remove-staff');
        if (confirm('Voulez-vous vraiment retirer ce compte caissier ?')) {
          await supabase.from('restaurant_staff').delete().eq('id', staffId);
          await fetchStaff();
          modal.remove();
          renderPosScreen();
        }
      });
    });

    modal.querySelector('#add-staff-btn').addEventListener('click', async () => {
      const name = modal.querySelector('#new-staff-name').value.trim();
      const pin = modal.querySelector('#new-staff-pin').value.trim();

      if (!name || name.length < 2) return alert('Veuillez entrer un prénom valide.');
      if (!pin || pin.length < 4) return alert('Le code PIN doit comporter 4 chiffres.');

      const { data, error } = await supabase
        .from('restaurant_staff')
        .insert({
          store_id: store.id,
          name: name,
          role: 'cashier',
          pin: pin
        })
        .select()
        .single();

      if (!error && data) {
        await fetchStaff();
        modal.remove();
        alert(`Caissier "${name}" ajouté avec succès !`);
        renderPosScreen();
      } else {
        alert("Erreur lors de la création de l'accès caissier.");
      }
    });
  }

  async function deleteCategoryById(catId) {
    const cat = categories.find(c => c.id === catId);
    if (!cat) return false;

    const catItemCount = items.filter(i => i.category_id === catId).length;
    const msg = catItemCount > 0
      ? t('delete_cat_with_items_confirm', currentLang, cat.name, catItemCount)
      : `${t('delete_cat_confirm', currentLang)} ("${cat.name}")`;

    if (!confirm(msg)) return false;

    const { error } = await supabase
      .from('restaurant_categories')
      .delete()
      .eq('id', catId);

    if (error) {
      alert(`Erreur lors de la suppression : ${error.message}`);
      return false;
    }

    categories = categories.filter(c => c.id !== catId);
    items = items.filter(i => i.category_id !== catId);
    if (managerSelectedCat === catId) managerSelectedCat = 'all';
    if (counterSelectedCat === catId) counterSelectedCat = categories[0]?.id || null;
    renderPosScreen();
    return true;
  }

  async function updateCategoryById(catId, newName, newImageUrl) {
    const trimmed = (newName || '').trim();
    if (!trimmed) return false;
    const payload = { name: trimmed };
    if (newImageUrl !== undefined) {
      payload.image_url = newImageUrl;
    }
    const { error } = await supabase
      .from('restaurant_categories')
      .update(payload)
      .eq('id', catId);

    if (error) {
      alert(`Erreur lors de la modification : ${error.message}`);
      return false;
    }

    const cat = categories.find(c => c.id === catId);
    if (cat) {
      cat.name = trimmed;
      if (newImageUrl !== undefined) cat.image_url = newImageUrl;
    }
    renderPosScreen();
    return true;
  }

  async function renameCategoryById(catId, newName) {
    return updateCategoryById(catId, newName, undefined);
  }

  function openCategoryModal(initialEditCatId = null) {
    let editingCatId = initialEditCatId;
    let newCatImageUrl = null;
    let editCatImageUrl = null;

    if (editingCatId) {
      const initCat = categories.find(c => c.id === editingCatId);
      if (initCat) editCatImageUrl = initCat.image_url || null;
    }

    const modal = document.createElement('div');
    modal.className = 'fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4 animate-fade-in';

    function drawCatModal() {
      const activeEditCat = editingCatId ? categories.find(c => c.id === editingCatId) : null;
      if (activeEditCat && editCatImageUrl === null && activeEditCat.image_url) {
        editCatImageUrl = activeEditCat.image_url;
      }

      modal.innerHTML = `
        <div class="bg-white w-full max-w-lg rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 shadow-2xl space-y-4 max-h-[90vh] flex flex-col safe-bottom">
          <div class="w-10 h-1 bg-slate-300 rounded-full mx-auto mb-1 sm:hidden shrink-0"></div>
          <div class="flex justify-between items-center pb-2 border-b border-slate-100 shrink-0">
            <h3 class="text-lg font-black text-slate-900">${t('categories_manage_title', currentLang)}</h3>
            <button type="button" id="close-cat-modal" class="p-1 text-slate-400 hover:text-slate-600">✕</button>
          </div>

          <!-- Add new category -->
          <div class="space-y-2 shrink-0 bg-slate-50 p-3 rounded-2xl border border-slate-200">
            <label class="block text-xs font-bold text-slate-700">${t('categories_add_label', currentLang)}</label>
            <div class="flex flex-col sm:flex-row gap-2">
              <input type="text" id="new-cat-name" placeholder="Ex: Tacos, Pizzas, Burgers, Boissons..." class="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-200 focus:ring-2 focus:ring-orange-500 text-sm bg-white">
              
              <!-- Mini image picker for new category -->
              <div class="flex items-center gap-2 shrink-0">
                <input type="file" id="new-cat-img-file" accept="image/*" class="hidden">
                ${newCatImageUrl ? `
                  <div class="relative group shrink-0">
                    <img src="${escapeHtml(newCatImageUrl)}" class="w-10 h-10 rounded-xl object-cover border border-slate-200 shadow-sm">
                    <button type="button" id="remove-new-cat-img" class="absolute -top-1 -right-1 bg-red-600 text-white rounded-full w-4 h-4 flex items-center justify-center text-[10px] font-bold shadow">✕</button>
                  </div>
                ` : `
                  <button type="button" id="pick-new-cat-img-btn" class="px-3 py-2 text-xs font-bold bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl flex items-center gap-1.5 transition-colors shadow-sm">
                    <span>📷</span>
                    <span>Image</span>
                  </button>
                `}
                <button type="button" id="save-cat-btn" class="px-4 py-2.5 text-xs font-bold bg-orange-600 hover:bg-orange-700 text-white rounded-xl shadow shrink-0">
                  + ${currentLang === 'en' ? 'Add' : 'Ajouter'}
                </button>
              </div>
            </div>
            <div id="new-cat-upload-status" class="text-[11px] text-orange-600 font-semibold hidden"></div>
          </div>

          <!-- Existing Categories List -->
          <div class="flex-1 overflow-y-auto space-y-2 pt-2 border-t border-slate-100">
            <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400">${t('categories_list_label', currentLang)} (${categories.length})</div>
            ${categories.length === 0 ? `
              <p class="text-xs text-slate-400 py-6 text-center">${t('categories_empty', currentLang)}</p>
            ` : byCatalogName(categories).map(cat => {
              const count = items.filter(i => i.category_id === cat.id).length;
              const isEditing = editingCatId === cat.id;
              const curImg = isEditing ? editCatImageUrl : cat.image_url;
              return `
                <div class="p-3 rounded-2xl border ${isEditing ? 'border-orange-400 bg-orange-50/40' : 'border-slate-200 bg-slate-50/70'} flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
                  ${isEditing ? `
                    <div class="flex-1 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 min-w-0">
                      <input type="text" id="edit-cat-input" value="${escapeHtml(cat.name)}" class="flex-1 min-w-0 px-3 py-1.5 rounded-xl border border-orange-300 bg-white text-sm font-bold focus:ring-2 focus:ring-orange-500">
                      <div class="flex items-center gap-2 shrink-0">
                        <input type="file" id="edit-cat-img-file" accept="image/*" class="hidden">
                        ${curImg ? `
                          <div class="relative group shrink-0">
                            <img src="${escapeHtml(curImg)}" class="w-9 h-9 rounded-xl object-cover border border-slate-200 shadow-sm">
                            <button type="button" id="remove-edit-cat-img" class="absolute -top-1 -right-1 bg-red-600 text-white rounded-full w-4 h-4 flex items-center justify-center text-[10px] font-bold shadow">✕</button>
                          </div>
                        ` : `
                          <button type="button" id="pick-edit-cat-img-btn" class="px-2.5 py-1.5 text-xs font-bold bg-white text-slate-700 border border-slate-200 rounded-xl hover:bg-slate-100 flex items-center gap-1 shadow-sm">
                            <span>📷</span>
                            <span>Image</span>
                          </button>
                        `}
                      </div>
                    </div>
                    <div class="flex items-center justify-end gap-1 shrink-0 pt-1 sm:pt-0">
                      <button type="button" data-save-edit-cat="${cat.id}" class="text-xs font-bold bg-orange-600 text-white px-3 py-1.5 rounded-xl shadow-sm">${t('save', currentLang)}</button>
                      <button type="button" id="cancel-edit-cat" class="text-xs font-bold text-slate-500 px-2 py-1.5">✕</button>
                    </div>
                  ` : `
                    <div class="flex items-center gap-2.5 min-w-0">
                      ${cat.image_url ? `
                        <img src="${escapeHtml(cat.image_url)}" alt="${escapeHtml(cat.name)}" class="w-10 h-10 rounded-xl object-cover border border-slate-200 shadow-sm shrink-0">
                      ` : `
                        <div class="w-10 h-10 rounded-xl bg-slate-200/70 border border-slate-200 flex items-center justify-center text-slate-400 text-sm font-bold shrink-0">🏷️</div>
                      `}
                      <div class="min-w-0">
                        <div class="font-bold text-slate-900 text-sm truncate">${escapeHtml(cat.name)}</div>
                        <div class="text-[11px] text-slate-500">${count} ${currentLang === 'en' ? 'item(s)' : 'article(s)'}</div>
                      </div>
                    </div>
                    <div class="flex items-center justify-end gap-1.5 shrink-0">
                      <button type="button" data-modal-edit-cat="${cat.id}" class="text-xs font-bold text-slate-700 hover:text-orange-600 bg-white hover:bg-orange-50 px-2.5 py-1.5 rounded-xl border border-slate-200 transition-colors">
                        ${t('edit', currentLang)}
                      </button>
                      <button type="button" data-modal-del-cat="${cat.id}" class="text-xs font-bold text-red-600 hover:text-red-700 bg-red-50 hover:bg-red-100 px-2.5 py-1.5 rounded-xl border border-red-100 transition-colors">
                        ${t('delete', currentLang)}
                      </button>
                    </div>
                  `}
                </div>
              `;
            }).join('')}
          </div>

          <div class="flex justify-end pt-2 border-t border-slate-100 shrink-0">
            <button type="button" id="done-cat-btn" class="px-5 py-2 text-xs font-bold bg-slate-900 text-white rounded-xl">${t('close', currentLang)}</button>
          </div>
        </div>
      `;

      modal.querySelector('#close-cat-modal')?.addEventListener('click', () => modal.remove());
      modal.querySelector('#done-cat-btn')?.addEventListener('click', () => modal.remove());

      // Add category image picker
      const newImgInput = modal.querySelector('#new-cat-img-file');
      modal.querySelector('#pick-new-cat-img-btn')?.addEventListener('click', () => newImgInput?.click());
      newImgInput?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const statusEl = modal.querySelector('#new-cat-upload-status');
        if (statusEl) {
          statusEl.textContent = t('uploading_image', currentLang) || 'Envoi en cours...';
          statusEl.classList.remove('hidden');
        }
        try {
          newCatImageUrl = await uploadImageFile(file, 'categories');
          drawCatModal();
        } catch (err) {
          alert(`Erreur d'envoi image : ${err.message || err}`);
          if (statusEl) statusEl.classList.add('hidden');
        }
      });
      modal.querySelector('#remove-new-cat-img')?.addEventListener('click', () => {
        newCatImageUrl = null;
        drawCatModal();
      });

      // Edit category image picker
      const editImgInput = modal.querySelector('#edit-cat-img-file');
      modal.querySelector('#pick-edit-cat-img-btn')?.addEventListener('click', () => editImgInput?.click());
      editImgInput?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          editCatImageUrl = await uploadImageFile(file, 'categories');
          drawCatModal();
        } catch (err) {
          alert(`Erreur d'envoi image : ${err.message || err}`);
        }
      });
      modal.querySelector('#remove-edit-cat-img')?.addEventListener('click', () => {
        editCatImageUrl = null;
        drawCatModal();
      });

      const input = modal.querySelector('#new-cat-name');
      const handleCreate = async () => {
        const name = input.value.trim();
        if (!name) return alert('Veuillez entrer un nom de catégorie.');

        const { data, error } = await supabase
          .from('restaurant_categories')
          .insert({
            store_id: store.id,
            name: name,
            image_url: newCatImageUrl || null,
            sort_order: categories.length + 1
          })
          .select()
          .single();

        if (!error && data) {
          categories.push(data);
          newCatImageUrl = null;
          if (!counterSelectedCat) counterSelectedCat = data.id;
          drawCatModal();
          renderPosScreen();
        } else {
          alert(`Erreur lors de la création de la catégorie : ${error?.message || ''}`);
        }
      };

      modal.querySelector('#save-cat-btn')?.addEventListener('click', handleCreate);
      input?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') handleCreate();
      });

      modal.querySelectorAll('[data-modal-edit-cat]').forEach(btn => {
        btn.addEventListener('click', () => {
          editingCatId = btn.getAttribute('data-modal-edit-cat');
          const target = categories.find(c => c.id === editingCatId);
          editCatImageUrl = target?.image_url || null;
          drawCatModal();
        });
      });

      modal.querySelector('#cancel-edit-cat')?.addEventListener('click', () => {
        editingCatId = null;
        editCatImageUrl = null;
        drawCatModal();
      });

      const editInput = modal.querySelector('#edit-cat-input');
      if (editInput) {
        editInput.focus();
        editInput.select();
        editInput.addEventListener('keydown', async (e) => {
          if (e.key === 'Enter') {
            const ok = await updateCategoryById(editingCatId, editInput.value, editCatImageUrl);
            if (ok) {
              editingCatId = null;
              editCatImageUrl = null;
              drawCatModal();
            }
          }
        });
      }

      modal.querySelector('[data-save-edit-cat]')?.addEventListener('click', async () => {
        const catId = modal.querySelector('[data-save-edit-cat]')?.getAttribute('data-save-edit-cat');
        const val = modal.querySelector('#edit-cat-input')?.value;
        const ok = await updateCategoryById(catId, val, editCatImageUrl);
        if (ok) {
          editingCatId = null;
          editCatImageUrl = null;
          drawCatModal();
        }
      });

      modal.querySelectorAll('[data-modal-del-cat]').forEach(btn => {
        btn.addEventListener('click', async () => {
          const catId = btn.getAttribute('data-modal-del-cat');
          const deleted = await deleteCategoryById(catId);
          if (deleted) {
            if (editingCatId === catId) {
              editingCatId = null;
              editCatImageUrl = null;
            }
            drawCatModal();
          }
        });
      });
    }

    modal.addEventListener('click', (e) => { if (e.target === modal) modal.remove(); });
    document.body.appendChild(modal);
    drawCatModal();
  }

  function openDiscountsModal() {
    let editingDiscId = null;
    const modal = document.createElement('div');
    modal.className = 'fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4 animate-fade-in';

    function drawDiscModal() {
      const editingDisc = editingDiscId ? discountsList.find(d => d.id === editingDiscId) : null;

      modal.innerHTML = `
        <div class="bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 shadow-2xl space-y-4 max-h-[88vh] flex flex-col safe-bottom">
          <div class="w-10 h-1 bg-slate-300 rounded-full mx-auto mb-1 sm:hidden shrink-0"></div>
          <div class="flex justify-between items-center pb-2 border-b border-slate-100 shrink-0">
            <h3 class="text-base sm:text-lg font-black text-slate-900">🏷️ ${t('discounts_modal_title', currentLang)}</h3>
            <button type="button" id="close-disc-modal" class="p-1 text-slate-400 hover:text-slate-600">✕</button>
          </div>

          <!-- Add / Edit Discount Form -->
          <div class="p-3.5 bg-slate-50 border border-slate-200 rounded-2xl space-y-2.5 shrink-0">
            <div class="flex items-center justify-between">
              <span class="text-xs font-bold text-slate-700">${editingDisc ? (currentLang === 'en' ? 'Edit discount' : 'Modifier la remise') : t('discount_add_label', currentLang)}</span>
              ${editingDisc ? `<button type="button" id="cancel-edit-disc" class="text-[11px] font-bold text-slate-500 hover:text-slate-700">${t('cancel', currentLang)}</button>` : ''}
            </div>
            <input type="text" id="disc-name-input" value="${escapeHtml(editingDisc?.name || '')}" placeholder="${t('discount_name_label', currentLang)}" class="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold">
            <div class="grid grid-cols-2 gap-2">
              <select id="disc-type-select" class="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold">
                <option value="percentage" ${(!editingDisc || editingDisc.discount_type === 'percentage') ? 'selected' : ''}>${t('discount_type_percentage', currentLang)}</option>
                <option value="fixed" ${editingDisc?.discount_type === 'fixed' ? 'selected' : ''}>${t('discount_type_fixed', currentLang)}</option>
              </select>
              <input type="number" step="0.5" min="0" id="disc-val-input" value="${editingDisc ? Number(editingDisc.value) : ''}" placeholder="${t('discount_value_label', currentLang)}" class="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-right">
            </div>
            <button type="button" id="save-disc-btn" class="w-full py-2.5 bg-orange-600 hover:bg-orange-700 text-white text-xs font-bold rounded-xl shadow">
              ${editingDisc ? t('save', currentLang) : `+ ${currentLang === 'en' ? 'Add discount type' : 'Créer la remise'}`}
            </button>
          </div>

          <!-- Existing Discounts List -->
          <div class="flex-1 overflow-y-auto space-y-2 pt-1">
            <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400">${t('discount_list_label', currentLang)} (${discountsList.length})</div>
            ${discountsList.length === 0 ? `
              <p class="text-xs text-slate-400 py-6 text-center">${t('discount_empty', currentLang)}</p>
            ` : discountsList.map(d => `
              <div class="p-3 rounded-2xl border border-slate-200 bg-white flex items-center justify-between gap-2">
                <div class="min-w-0">
                  <div class="font-bold text-slate-900 text-sm truncate">${escapeHtml(d.name)}</div>
                  <span class="inline-block text-[11px] font-extrabold px-2 py-0.5 rounded-full mt-0.5 ${d.discount_type === 'percentage' ? 'bg-blue-50 text-blue-700' : 'bg-emerald-50 text-emerald-700'}">
                    ${d.discount_type === 'percentage' ? `-${Number(d.value)}%` : `-${Number(d.value).toFixed(2)} €`}
                  </span>
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                  <button type="button" data-edit-disc="${d.id}" class="text-xs font-bold text-slate-700 hover:text-orange-600 bg-slate-50 px-2.5 py-1.5 rounded-xl border border-slate-200">${t('edit', currentLang)}</button>
                  <button type="button" data-del-disc="${d.id}" class="text-xs font-bold text-red-600 hover:text-red-700 bg-red-50 px-2.5 py-1.5 rounded-xl border border-red-100">${t('delete', currentLang)}</button>
                </div>
              </div>
            `).join('')}
          </div>

          <div class="flex justify-end pt-2 border-t border-slate-100 shrink-0">
            <button type="button" id="done-disc-btn" class="px-5 py-2 text-xs font-bold bg-slate-900 text-white rounded-xl">${t('close', currentLang)}</button>
          </div>
        </div>
      `;

      modal.querySelector('#close-disc-modal')?.addEventListener('click', () => modal.remove());
      modal.querySelector('#done-disc-btn')?.addEventListener('click', () => modal.remove());
      modal.querySelector('#cancel-edit-disc')?.addEventListener('click', () => {
        editingDiscId = null;
        drawDiscModal();
      });

      modal.querySelector('#save-disc-btn')?.addEventListener('click', async () => {
        const name = modal.querySelector('#disc-name-input').value.trim();
        const discountType = modal.querySelector('#disc-type-select').value;
        const value = parseFloat(modal.querySelector('#disc-val-input').value);

        if (!name) return alert(currentLang === 'en' ? 'Please enter a discount name.' : 'Veuillez entrer un nom de remise.');
        if (isNaN(value) || value <= 0) return alert(currentLang === 'en' ? 'Please enter a valid positive value.' : 'Veuillez entrer une valeur valide.');
        if (discountType === 'percentage' && value > 100) return alert(currentLang === 'en' ? 'Percentage cannot exceed 100%.' : 'Le pourcentage ne peut pas dépasser 100%.');

        if (editingDiscId) {
          const { error } = await supabase
            .from('restaurant_discounts')
            .update({ name, discount_type: discountType, value })
            .eq('id', editingDiscId);

          if (!error) {
            editingDiscId = null;
            await fetchDiscounts();
            drawDiscModal();
            renderPosScreen();
          } else {
            alert(`Erreur : ${error.message}`);
          }
        } else {
          const { error } = await supabase
            .from('restaurant_discounts')
            .insert({ store_id: store.id, name, discount_type: discountType, value });

          if (!error) {
            await fetchDiscounts();
            drawDiscModal();
            renderPosScreen();
          } else {
            alert(`Erreur : ${error.message}`);
          }
        }
      });

      modal.querySelectorAll('[data-edit-disc]').forEach(b => {
        b.addEventListener('click', () => {
          editingDiscId = b.getAttribute('data-edit-disc');
          drawDiscModal();
        });
      });

      modal.querySelectorAll('[data-del-disc]').forEach(b => {
        b.addEventListener('click', async () => {
          const id = b.getAttribute('data-del-disc');
          if (!confirm(currentLang === 'en' ? 'Delete this discount?' : 'Supprimer cette remise ?')) return;
          const { error } = await supabase.from('restaurant_discounts').delete().eq('id', id);
          if (!error) {
            if (activeTicketDiscount?.id === id) activeTicketDiscount = null;
            if (editingDiscId === id) editingDiscId = null;
            await fetchDiscounts();
            drawDiscModal();
            renderPosScreen();
          } else {
            alert(`Erreur : ${error.message}`);
          }
        });
      });
    }

    modal.addEventListener('click', (e) => { if (e.target === modal) modal.remove(); });
    document.body.appendChild(modal);
    drawDiscModal();
  }

  function openItemModal(itemToEdit = null) {
    const isEdit = !!itemToEdit;
    const modal = document.createElement('div');
    modal.className = 'fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4 animate-fade-in';

    // Form state kept across re-renders of dynamic lists
    let draftName = itemToEdit?.name || '';
    let draftCatId = itemToEdit?.category_id || (managerSelectedCat !== 'all' ? managerSelectedCat : categories[0]?.id) || '';
    let draftDesc = itemToEdit?.description || '';
    let draftImageUrl = itemToEdit?.image_url || null;

    // Price state: single price by default; variant/size rows opened on demand or when item has 2+ sizes
    const existingSizes = Array.isArray(itemToEdit?.sizes) ? itemToEdit.sizes : [];
    let useVariantPrices = existingSizes.length > 1;
    let draftSinglePrice = itemToEdit
      ? String(existingSizes.length === 1 ? (existingSizes[0].price ?? itemToEdit.price ?? '') : (itemToEdit.price ?? ''))
      : '';
    let draftSingleUpgrades = existingSizes.length === 1
      ? cleanUpgradesList(existingSizes[0].upgrades).map(u => ({ name: u.name, price: String(u.price) }))
      : [];
    let draftVariations = existingSizes.length > 1
      ? existingSizes.map(s => ({
          name: s.name || '',
          price: String(s.price ?? ''),
          upgrades: cleanUpgradesList(s.upgrades).map(u => ({ name: u.name, price: String(u.price) }))
        }))
      : [];

    // Secondary variation state (optional 2nd variation after the 1st, e.g. Seul / Avec boisson / Avec frites+boisson)
    let draftSecondaryVariation = (itemToEdit?.secondary_variation && Array.isArray(itemToEdit.secondary_variation.options) && itemToEdit.secondary_variation.options.length > 0)
      ? {
          title: itemToEdit.secondary_variation.title || (currentLang === 'en' ? 'Formula' : 'Formule'),
          options: itemToEdit.secondary_variation.options.map(o => ({ name: o.name || '', price: String(o.price ?? '0') }))
        }
      : null;

    // Customization Steps state (option_groups)
    let draftSteps = [];
    if (Array.isArray(itemToEdit?.option_groups) && itemToEdit.option_groups.length > 0) {
      draftSteps = itemToEdit.option_groups.map(g => ({
        id: g.id || `step_${Math.random().toString(36).slice(2, 8)}`,
        title: g.title || '',
        type: g.type === 'multiple' ? 'multiple' : 'single',
        required: !!g.required,
        free_count: String(g.free_count ?? 0),
        options: (g.options || []).map(o => ({
          ...o,
          name: o.name || '',
          price: String(o.price ?? (g.extra_price ? g.extra_price : '0')),
          include_free: o.include_free !== undefined ? !!o.include_free : (Number(g.free_count || 0) > 0 && Number(o.price || 0) === 0),
          upgrades: cleanUpgradesList(o.upgrades).map(u => ({ name: u.name, price: String(u.price) }))
        }))
      }));
    } else if (itemToEdit) {
      if (Array.isArray(itemToEdit.base_sauces) && itemToEdit.base_sauces.length > 0) {
        draftSteps.push({
          id: `step_${Math.random().toString(36).slice(2, 8)}`,
          title: 'Sauce de base',
          type: 'single',
          required: false,
          free_count: '1',
          options: itemToEdit.base_sauces.map(s => ({ name: s, price: '0.50', include_free: true }))
        });
      }
      if (Array.isArray(itemToEdit.extras) && itemToEdit.extras.length > 0) {
        draftSteps.push({
          id: `step_${Math.random().toString(36).slice(2, 8)}`,
          title: 'Suppléments',
          type: 'multiple',
          required: false,
          free_count: '0',
          options: itemToEdit.extras.map(ex => ({ name: ex.name || '', price: String(ex.price ?? '0'), include_free: false }))
        });
      }
    }

    function syncTopFieldsFromDom() {
      const nameEl = modal.querySelector('#item-name');
      const catEl = modal.querySelector('#item-cat');
      const descEl = modal.querySelector('#item-desc');
      if (nameEl) draftName = nameEl.value;
      if (catEl) draftCatId = catEl.value;
      if (descEl) draftDesc = descEl.value;
      const singlePriceEl = modal.querySelector('#item-price');
      if (singlePriceEl) draftSinglePrice = singlePriceEl.value;

      if (useVariantPrices) {
        modal.querySelectorAll('[data-var-row]').forEach(row => {
          const idx = Number(row.getAttribute('data-var-row'));
          if (draftVariations[idx]) {
            draftVariations[idx].name = row.querySelector('.var-name-input')?.value ?? draftVariations[idx].name;
            draftVariations[idx].price = row.querySelector('.var-price-input')?.value ?? draftVariations[idx].price;
            row.querySelectorAll('[data-var-up-row]').forEach(uRow => {
              const uIdx = Number(uRow.getAttribute('data-var-up-row'));
              if (draftVariations[idx].upgrades?.[uIdx]) {
                draftVariations[idx].upgrades[uIdx].name = uRow.querySelector('.var-up-name')?.value ?? draftVariations[idx].upgrades[uIdx].name;
                draftVariations[idx].upgrades[uIdx].price = uRow.querySelector('.var-up-price')?.value ?? draftVariations[idx].upgrades[uIdx].price;
              }
            });
          }
        });
      } else {
        modal.querySelectorAll('[data-single-up-row]').forEach(uRow => {
          const uIdx = Number(uRow.getAttribute('data-single-up-row'));
          if (draftSingleUpgrades[uIdx]) {
            draftSingleUpgrades[uIdx].name = uRow.querySelector('.single-up-name')?.value ?? draftSingleUpgrades[uIdx].name;
            draftSingleUpgrades[uIdx].price = uRow.querySelector('.single-up-price')?.value ?? draftSingleUpgrades[uIdx].price;
          }
        });
      }

      if (draftSecondaryVariation) {
        const secTitleEl = modal.querySelector('#sec-var-title');
        if (secTitleEl) draftSecondaryVariation.title = secTitleEl.value;
        modal.querySelectorAll('[data-sec-var-row]').forEach(row => {
          const idx = Number(row.getAttribute('data-sec-var-row'));
          if (draftSecondaryVariation.options[idx]) {
            draftSecondaryVariation.options[idx].name = row.querySelector('.sec-var-name-input')?.value ?? draftSecondaryVariation.options[idx].name;
            draftSecondaryVariation.options[idx].price = row.querySelector('.sec-var-price-input')?.value ?? draftSecondaryVariation.options[idx].price;
          }
        });
      }

      modal.querySelectorAll('[data-step-card]').forEach(card => {
        const sIdx = Number(card.getAttribute('data-step-card'));
        const step = draftSteps[sIdx];
        if (!step) return;
        step.title = card.querySelector('.step-title-input')?.value ?? step.title;
        step.type = card.querySelector('.step-type-select')?.value === 'multiple' ? 'multiple' : 'single';
        step.required = !!card.querySelector('.step-req-cb')?.checked;
        step.free_count = card.querySelector('.step-free-input')?.value ?? step.free_count;
        if (parseInt(step.free_count, 10) > 1 && step.type === 'single') {
          step.type = 'multiple';
        }
        card.querySelectorAll('[data-opt-row]').forEach(optRow => {
          const oIdx = Number(optRow.getAttribute('data-opt-row'));
          if (step.options[oIdx]) {
            step.options[oIdx].name = optRow.querySelector('.opt-name-input')?.value ?? step.options[oIdx].name;
            step.options[oIdx].price = optRow.querySelector('.opt-price-input')?.value ?? step.options[oIdx].price;
            step.options[oIdx].include_free = !!optRow.querySelector('.opt-free-cb')?.checked;
            optRow.querySelectorAll('[data-opt-up-row]').forEach(uRow => {
              const uIdx = Number(uRow.getAttribute('data-opt-up-row'));
              if (step.options[oIdx].upgrades?.[uIdx]) {
                step.options[oIdx].upgrades[uIdx].name = uRow.querySelector('.opt-up-name')?.value ?? step.options[oIdx].upgrades[uIdx].name;
                step.options[oIdx].upgrades[uIdx].price = uRow.querySelector('.opt-up-price')?.value ?? step.options[oIdx].upgrades[uIdx].price;
              }
            });
          }
        });
      });
    }

    const openStepDetails = new Set();

    function renderModalBody() {
      modal.querySelectorAll('[data-step-card] details[open]').forEach(d => {
        openStepDetails.add(Number(d.closest('[data-step-card]').getAttribute('data-step-card')));
      });
      modal.querySelectorAll('[data-step-card] details:not([open])').forEach(d => {
        openStepDetails.delete(Number(d.closest('[data-step-card]').getAttribute('data-step-card')));
      });
      modal.innerHTML = `
        <div class="bg-white w-full max-w-xl rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 shadow-2xl space-y-4 max-h-[92vh] overflow-y-auto safe-bottom">
          <div class="w-10 h-1 bg-slate-300 rounded-full mx-auto mb-1 sm:hidden shrink-0"></div>
          <div class="flex justify-between items-center pb-2 border-b border-slate-100">
            <h3 class="text-base sm:text-lg font-black text-slate-900">${isEdit ? t('edit_item_title', currentLang) : t('new_item_title', currentLang)}</h3>
            <button type="button" id="close-modal-x" class="p-1 text-slate-400 hover:text-slate-600">✕</button>
          </div>

          <div class="space-y-4 text-sm">
            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1">${t('field_item_cat', currentLang)} *</label>
              <select id="item-cat" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:ring-2 focus:ring-orange-500 text-sm bg-white">
                ${byCatalogName(categories).map(c => `
                  <option value="${c.id}" ${draftCatId === c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>
                `).join('')}
              </select>
            </div>

            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1">${t('field_item_name', currentLang)} *</label>
              <input type="text" id="item-name" value="${escapeHtml(draftName)}" placeholder="Ex: Tacos 2 Viandes, Pizza Reine..." class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:ring-2 focus:ring-orange-500 text-sm">
            </div>

            <div>
              <label class="block text-xs font-bold text-slate-700 mb-1">${t('field_item_desc', currentLang)}</label>
              <textarea id="item-desc" rows="2" placeholder="Ex: Sauce tomate, mozzarella, viande kebab..." class="w-full px-3.5 py-2 rounded-xl border border-slate-200 focus:ring-2 focus:ring-orange-500 text-sm">${escapeHtml(draftDesc)}</textarea>
            </div>

            <!-- Mini Image Upload for Product -->
            <div class="p-3 bg-slate-50 rounded-2xl border border-slate-200 flex items-center justify-between gap-3">
              <div class="flex items-center gap-3 min-w-0">
                <input type="file" id="item-img-file" accept="image/*" class="hidden">
                ${draftImageUrl ? `
                  <div class="relative group shrink-0">
                    <img src="${escapeHtml(draftImageUrl)}" alt="Preview" class="w-14 h-14 rounded-xl object-cover border border-slate-200 shadow-sm">
                    <button type="button" id="remove-item-img-btn" class="absolute -top-1 -right-1 bg-red-600 text-white rounded-full w-5 h-5 flex items-center justify-center text-xs font-bold shadow hover:bg-red-700">✕</button>
                  </div>
                ` : `
                  <div class="w-14 h-14 rounded-xl bg-slate-200/80 border border-dashed border-slate-300 flex items-center justify-center text-slate-400 text-xl font-bold shrink-0">
                    📷
                  </div>
                `}
                <div class="min-w-0">
                  <label class="block text-xs font-bold text-slate-800">${t('field_item_image', currentLang) || 'Mini image du produit :'}</label>
                  <p class="text-[11px] text-slate-500 truncate">${draftImageUrl ? (currentLang === 'en' ? 'Image uploaded' : 'Image ajoutée') : (currentLang === 'en' ? 'Miniature displayed on POS' : 'Miniature affichée sur la caisse')}</p>
                  <div id="item-img-upload-status" class="text-[11px] text-orange-600 font-semibold hidden mt-0.5"></div>
                </div>
              </div>
              <button type="button" id="pick-item-img-btn" class="px-3 py-2 text-xs font-bold bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-xl transition-colors shadow-sm shrink-0">
                ${draftImageUrl ? (currentLang === 'en' ? 'Change' : 'Changer') : (t('upload_image_btn', currentLang) || 'Choisir image')}
              </button>
            </div>

            <!-- Price Section: single price by default, expandable to variant/size prices and upgrades -->
            <div class="p-3.5 bg-slate-50 rounded-2xl border border-slate-200 space-y-3">
              ${!useVariantPrices ? `
                <div class="flex items-center justify-between gap-2">
                  <label for="item-price" class="block text-xs font-extrabold text-slate-800">${say('Prix', 'Price')} *</label>
                </div>
                <div class="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <div class="relative flex-1">
                    <input type="number" step="0.10" min="0" id="item-price" value="${escapeHtml(draftSinglePrice)}" placeholder="0.00" class="w-full pl-3.5 pr-8 py-2.5 rounded-xl border border-slate-200 bg-white text-sm font-bold text-right focus:ring-2 focus:ring-orange-500">
                    <span class="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">€</span>
                  </div>
                  <button type="button" id="open-size-variants-btn" class="px-3.5 py-2.5 border border-dashed border-orange-400 hover:border-orange-500 bg-orange-50 hover:bg-orange-100 text-orange-700 rounded-xl text-xs font-bold transition-colors whitespace-nowrap">
                    + ${say('Ajouter un prix variante', 'Add variant price')}
                  </button>
                </div>
                <div class="pt-1.5 border-t border-slate-200/80 space-y-1.5">
                  ${draftSingleUpgrades.map((u, uIdx) => `
                    <div data-single-up-row="${uIdx}" class="flex items-center gap-1.5 pl-1">
                      <span class="text-amber-600 font-bold text-xs shrink-0">↳</span>
                      <input type="text" value="${escapeHtml(u.name)}" placeholder="${say('Ex: Big, XL, Double...', 'Ex: Big, XL, Double...')}" class="single-up-name flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold focus:ring-2 focus:ring-amber-500">
                      <div class="relative w-24 shrink-0">
                        <input type="number" step="0.10" min="0" value="${escapeHtml(u.price)}" placeholder="1.00" class="single-up-price w-full pl-2 pr-7 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold text-right focus:ring-2 focus:ring-amber-500">
                        <span class="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-bold text-slate-400">+€</span>
                      </div>
                      <button type="button" data-remove-single-up="${uIdx}" class="px-2 py-1 text-red-500 hover:bg-red-50 rounded-lg text-xs font-bold shrink-0">✕</button>
                    </div>
                  `).join('')}
                  <button type="button" id="add-single-up-btn" class="text-[11px] font-bold text-amber-700 hover:text-amber-800 bg-amber-50 hover:bg-amber-100 border border-dashed border-amber-300 rounded-lg px-2.5 py-1 transition-colors">
                    + ${say('Upgrade (ex: Big +2€, XL +3€)', 'Upgrade (e.g. Big +2€, XL +3€)')}
                  </button>
                </div>
              ` : `
                <div class="flex items-center justify-between gap-2">
                  <label class="block text-xs font-extrabold text-slate-800">${say('Prix et formats', 'Price and sizes')} *</label>
                  <button type="button" id="use-single-price-btn" class="text-[11px] font-bold text-slate-500 hover:text-slate-800 underline">
                    ${say('Prix unique', 'Single price')}
                  </button>
                </div>

                <div class="space-y-2">
                  ${draftVariations.map((v, idx) => `
                    <div data-var-row="${idx}" class="bg-white p-2 rounded-xl border border-slate-200 space-y-1.5">
                      <div class="flex items-center gap-2">
                        <input type="text" value="${escapeHtml(v.name)}" placeholder="${idx === 0 ? say('Ex: Small, Seul, Senior...', 'Ex: Small, Solo, Senior...') : say('Ex: Menu, Large, Mega...', 'Ex: Meal, Large, Mega...')}" class="var-name-input flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold focus:ring-2 focus:ring-orange-500">
                        <div class="relative w-24 shrink-0">
                          <input type="number" step="0.10" min="0" value="${escapeHtml(v.price)}" placeholder="0.00" class="var-price-input w-full pl-2.5 pr-6 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-right focus:ring-2 focus:ring-orange-500">
                          <span class="absolute right-2 top-1/2 -translate-y-1/2 text-[11px] font-bold text-slate-400">€</span>
                        </div>
                        <button type="button" data-remove-var="${idx}" class="p-1.5 text-red-500 hover:bg-red-50 rounded-lg text-xs font-bold shrink-0" title="${t('delete', currentLang)}">✕</button>
                      </div>
                      <div class="pl-2 space-y-1">
                        ${(v.upgrades || []).map((u, uIdx) => `
                          <div data-var-up-row="${uIdx}" class="flex items-center gap-1.5">
                            <span class="text-amber-600 font-bold text-xs shrink-0">↳</span>
                            <input type="text" value="${escapeHtml(u.name)}" placeholder="${say('Ex: Big, XL...', 'Ex: Big, XL...')}" class="var-up-name flex-1 min-w-0 px-2 py-1 rounded-lg border border-amber-200 bg-amber-50/30 text-xs font-semibold">
                            <div class="relative w-20 shrink-0">
                              <input type="number" step="0.10" min="0" value="${escapeHtml(u.price)}" placeholder="1.00" class="var-up-price w-full pl-1.5 pr-6 py-1 rounded-lg border border-amber-200 bg-amber-50/30 text-xs font-bold text-right">
                              <span class="absolute right-1.5 top-1/2 -translate-y-1/2 text-[10px] font-bold text-slate-400">+€</span>
                            </div>
                            <button type="button" data-remove-var-up="${idx}:${uIdx}" class="px-1.5 py-0.5 text-red-500 hover:bg-red-50 rounded text-xs font-bold shrink-0">✕</button>
                          </div>
                        `).join('')}
                        <button type="button" data-add-var-up="${idx}" class="text-[10px] font-bold text-amber-700 hover:text-amber-800 bg-amber-50 hover:bg-amber-100 border border-dashed border-amber-300 rounded-md px-2 py-0.5 transition-colors">
                          + ${say('Upgrade', 'Upgrade')}
                        </button>
                      </div>
                    </div>
                  `).join('')}
                </div>

                <button type="button" id="add-variation-btn" class="w-full py-2 border border-dashed border-orange-300 hover:border-orange-500 bg-orange-50/50 hover:bg-orange-50 text-orange-700 rounded-xl text-xs font-bold transition-colors">
                  ${say('+ Ajouter un format', '+ Add size')}
                </button>
              `}
            </div>

            ${draftSecondaryVariation ? `<div class="p-3 border rounded-xl space-y-3">
                <div class="flex items-start justify-between gap-2">
                  <div>
                    <label class="block text-xs font-extrabold text-slate-800">${t('secondary_variation_title', currentLang)}</label>
                    <p class="text-[11px] text-slate-500">${t('secondary_variation_hint', currentLang)}</p>
                  </div>
                  <button type="button" id="remove-sec-var-btn" class="text-[11px] font-bold text-red-500 hover:text-red-700 shrink-0">✕ ${t('delete', currentLang)}</button>
                </div>

                <input type="text" id="sec-var-title" value="${escapeHtml(draftSecondaryVariation.title)}" placeholder="Ex: Formule, Menu, Pain..." class="w-full px-3 py-2 rounded-xl border border-purple-200 bg-white text-xs font-bold">

                <div class="space-y-2">
                  ${catalogEntriesByName(draftSecondaryVariation.options).map(([idx, v]) => `
                    <div data-sec-var-row="${idx}" class="flex items-center gap-2 bg-white p-2 rounded-xl border border-purple-100">
                      <input type="text" value="${escapeHtml(v.name)}" placeholder="Ex: Sandwich seul, Avec boisson..." class="sec-var-name-input flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold focus:ring-2 focus:ring-purple-500">
                      <div class="relative w-24 shrink-0">
                        <input type="number" step="0.10" min="0" value="${escapeHtml(v.price)}" placeholder="0.00" class="sec-var-price-input w-full pl-2 pr-7 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-right focus:ring-2 focus:ring-purple-500">
                        <span class="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-bold text-slate-400">+€</span>
                      </div>
                      ${draftSecondaryVariation.options.length > 1 ? `
                        <button type="button" data-remove-sec-var="${idx}" class="p-1.5 text-red-500 hover:bg-red-50 rounded-lg text-xs font-bold shrink-0">✕</button>
                      ` : ''}
                    </div>
                  `).join('')}
                </div>

                <button type="button" id="add-sec-var-opt-btn" class="w-full py-2 border border-dashed border-purple-300 hover:border-purple-500 bg-white hover:bg-purple-50 text-purple-700 rounded-xl text-xs font-bold transition-colors">
                  ${t('add_variation', currentLang)}
                </button>
              </div>` : ''}
            <div class="space-y-2">
              ${draftSteps.map((step,sIdx) => `
                <div data-step-card="${sIdx}" class="bg-white border rounded-xl p-3">
                  <div class="flex items-center gap-2">
                    ${variantImage(variants.find(g=>g.id===step.id)?.image_url,36)}
                    <div class="flex-1 min-w-0"><b class="text-sm break-words">${escapeHtml(step.title)}</b>
                    <p class="text-xs text-slate-500">${step.options.length} ${say('choix','choices')} · ${step.free_count} ${say('inclus','included')}</p></div>
                    <button type="button" class="text-red-600 px-2 py-1 text-xs" data-remove-step="${sIdx}">${say('Retirer','Remove')}</button>
                  </div>
                  <details class="mt-1 text-xs" ${openStepDetails.has(sIdx) ? 'open' : ''}><summary class="text-orange-700 cursor-pointer font-bold py-1">${say('Personnaliser pour ce produit','Customize for this product')}</summary>
                    <div class="space-y-2 pt-2">
                      <div class="flex items-center gap-2">
                        <span class="w-5 h-5 rounded-full bg-orange-100 text-orange-700 text-[10px] font-black flex items-center justify-center shrink-0">${sIdx + 1}</span>
                        <input type="text" value="${escapeHtml(step.title)}" placeholder="Ex: Sauce, Frites, Suppléments, Boisson..." class="step-title-input flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-bold focus:ring-2 focus:ring-orange-500">
                      </div>

                      <div class="flex flex-wrap items-center justify-between gap-2 text-[11px] bg-slate-50 px-2.5 py-1.5 rounded-lg border border-slate-100">
                        <select class="step-type-select bg-white border border-slate-200 rounded-lg px-2 py-1 text-[11px] font-semibold text-slate-700">
                          <option value="single" ${step.type === 'single' ? 'selected' : ''}>${t('step_single', currentLang)}</option>
                          <option value="multiple" ${step.type === 'multiple' ? 'selected' : ''}>${t('step_multiple', currentLang)}</option>
                        </select>
                        <label class="flex items-center space-x-1.5 font-semibold text-slate-700 cursor-pointer">
                          <input type="checkbox" class="step-req-cb rounded text-orange-600 focus:ring-orange-500" ${step.required ? 'checked' : ''}>
                          <span>${t('step_required', currentLang)}</span>
                        </label>
                      </div>

                      <!-- How many free included (no separate extra price input: uses each option's own price) -->
                      <div class="flex items-center justify-between gap-3 bg-emerald-50/60 px-2.5 py-2 rounded-lg border border-emerald-200 text-[11px]">
                        <label class="font-bold text-emerald-900">${t('step_free_count', currentLang)}</label>
                        <input type="number" min="0" step="1" value="${escapeHtml(step.free_count ?? '0')}" class="step-free-input w-20 px-2 py-1 rounded-lg border border-emerald-200 bg-white text-xs font-black text-center">
                      </div>

                      <!-- Step Options -->
                      <div class="space-y-1.5">
                        ${catalogEntriesByName(step.options).map(([oIdx, opt]) => `
                          <div data-opt-row="${oIdx}" class="space-y-1">
                            <div class="flex items-center gap-1.5">
                              ${variantImage(opt.image_url,26)}
                              <input type="text" value="${escapeHtml(opt.name)}" placeholder="Ex: Algérienne, Grande frites..." class="opt-name-input flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs">
                              <label class="flex items-center gap-1 px-2 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-[10px] font-bold text-slate-700 cursor-pointer shrink-0" title="${currentLang === 'en' ? 'Include in free allowance' : 'Peut être inclus gratuitement'}">
                                <input type="checkbox" class="opt-free-cb rounded text-emerald-600 focus:ring-emerald-500" ${opt.include_free !== false ? 'checked' : ''}>
                                <span>${t('opt_include_free', currentLang)}</span>
                              </label>
                              <div class="relative w-20 shrink-0">
                                <input type="number" step="0.10" min="0" value="${escapeHtml(opt.price)}" placeholder="0.00" class="opt-price-input w-full pl-1.5 pr-6 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-right">
                                <span class="absolute right-1.5 top-1/2 -translate-y-1/2 text-[10px] text-slate-400">€</span>
                              </div>
                              ${step.options.length > 1 ? `
                                <button type="button" data-remove-opt="${sIdx}:${oIdx}" class="px-1.5 py-1 text-slate-400 hover:text-red-500 text-xs font-bold">✕</button>
                              ` : ''}
                            </div>
                            <div class="pl-4 space-y-1">
                              ${(opt.upgrades || []).map((u, uIdx) => `
                                <div data-opt-up-row="${uIdx}" class="flex items-center gap-1.5">
                                  <span class="text-amber-600 font-bold text-[10px] shrink-0">↳</span>
                                  <input type="text" value="${escapeHtml(u.name)}" placeholder="${say('Ex: XL...', 'Ex: XL...')}" class="opt-up-name flex-1 min-w-0 px-2 py-1 rounded-lg border border-amber-200 bg-amber-50/30 text-[11px] font-semibold">
                                  <div class="relative w-20 shrink-0">
                                    <input type="number" step="0.10" min="0" value="${escapeHtml(u.price)}" placeholder="1.00" class="opt-up-price w-full pl-1.5 pr-6 py-1 rounded-lg border border-amber-200 bg-amber-50/30 text-[11px] font-bold text-right">
                                    <span class="absolute right-1.5 top-1/2 -translate-y-1/2 text-[10px] text-slate-400">+€</span>
                                  </div>
                                  <button type="button" data-remove-opt-up="${sIdx}:${oIdx}:${uIdx}" class="px-1 text-red-500 hover:bg-red-50 rounded text-[11px] font-bold">✕</button>
                                </div>
                              `).join('')}
                              <button type="button" data-add-opt-up="${sIdx}:${oIdx}" class="text-[10px] font-bold text-amber-700 hover:underline">
                                + ${say('Upgrade', 'Upgrade')}
                              </button>
                            </div>
                          </div>
                        `).join('')}
                      </div>

                      <button type="button" data-add-opt="${sIdx}" class="text-[11px] font-bold text-orange-600 hover:text-orange-700 hover:underline">
                        ${t('add_option', currentLang)}
                      </button>
                    </div>
                  </details>
                </div>
              `).join('')}
              <button type="button" id="pick-variant" aria-expanded="false" class="w-full rounded-xl border border-dashed border-orange-400 bg-orange-50 text-orange-800 py-3 font-bold text-sm">
                + ${draftSteps.length ? say('Ajouter une autre variante','Add another variant') : say('Ajouter une variante','Add variant')}
              </button>
              <div id="variant-picker" hidden class="rounded-xl border bg-white p-3 space-y-2">
                <strong class="text-sm">${say('Sélectionner une variante','Select a variant')}</strong>
                ${variantError ? escapeHtml(variantError) : !variants.length ? say('Créez un groupe dans l’onglet Variantes.','Create a group in the Variants tab.') : ''}
                ${variants.map(v=>{
                  const used=draftSteps.some(g=>g.id===v.id);
                  return `<button type="button" data-use-group="${v.id}" ${used?'disabled':''} class="flex items-center w-full text-left gap-2 p-2 rounded-lg bg-slate-50 hover:bg-orange-50 disabled:opacity-50">
                    ${variantImage(v.image_url,36)}<b class="flex-1 text-sm">${escapeHtml(v.title)}</b>
                    <span class="text-xs">${v.template.options.length} ${say('choix','choices')}</span>
                    <span class="font-bold text-orange-700">${used?'✓':'+'}</span></button>`;
                }).join('')}
              </div>
            </div>
          </div>

          <div class="flex justify-end space-x-2 pt-3 border-t border-slate-100">
            <button type="button" id="cancel-item-btn" class="px-4 py-2 text-xs font-bold text-slate-500 hover:text-slate-700">${t('cancel', currentLang)}</button>
            <button type="button" id="save-item-btn" class="px-5 py-2.5 text-xs font-bold bg-orange-600 hover:bg-orange-700 text-white rounded-xl shadow-md shadow-orange-600/25">${t('save', currentLang)}</button>
          </div>
        </div>
      `;

      modal.querySelector('#close-modal-x')?.addEventListener('click', () => modal.remove());
      modal.querySelector('#cancel-item-btn')?.addEventListener('click', () => modal.remove());

      // Mini image upload event listeners
      const imgInput = modal.querySelector('#item-img-file');
      modal.querySelector('#pick-item-img-btn')?.addEventListener('click', () => imgInput?.click());
      imgInput?.addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        syncTopFieldsFromDom();
        const statusEl = modal.querySelector('#item-img-upload-status');
        if (statusEl) {
          statusEl.textContent = t('uploading_image', currentLang) || 'Envoi en cours...';
          statusEl.classList.remove('hidden');
        }
        try {
          draftImageUrl = await uploadImageFile(file, 'items');
          renderModalBody();
        } catch (err) {
          alert(`Erreur d'envoi image : ${err.message || err}`);
          if (statusEl) statusEl.classList.add('hidden');
        }
      });
      modal.querySelector('#remove-item-img-btn')?.addEventListener('click', () => {
        syncTopFieldsFromDom();
        draftImageUrl = null;
        renderModalBody();
      });

      modal.querySelector('#open-size-variants-btn')?.addEventListener('click', () => {
        syncTopFieldsFromDom();
        useVariantPrices = true;
        draftVariations = [
          { name: '', price: draftSinglePrice || '', upgrades: [...draftSingleUpgrades] },
          { name: '', price: '', upgrades: [] }
        ];
        draftSingleUpgrades = [];
        renderModalBody();
        modal.querySelector('[data-var-row="0"] .var-name-input')?.focus();
      });

      modal.querySelector('#add-single-up-btn')?.addEventListener('click', () => {
        syncTopFieldsFromDom();
        draftSingleUpgrades.push({ name: '', price: '1.00' });
        renderModalBody();
        modal.querySelector(`[data-single-up-row="${draftSingleUpgrades.length - 1}"] .single-up-name`)?.focus();
      });

      modal.querySelectorAll('[data-remove-single-up]').forEach(btn => {
        btn.addEventListener('click', () => {
          syncTopFieldsFromDom();
          draftSingleUpgrades.splice(Number(btn.getAttribute('data-remove-single-up')), 1);
          renderModalBody();
        });
      });

      modal.querySelector('#use-single-price-btn')?.addEventListener('click', () => {
        syncTopFieldsFromDom();
        const firstRow = draftVariations.find(v => String(v.price).trim() !== '') || draftVariations[0];
        draftSinglePrice = String(firstRow?.price ?? draftSinglePrice ?? '');
        draftSingleUpgrades = [...(firstRow?.upgrades || [])];
        draftVariations = [];
        useVariantPrices = false;
        renderModalBody();
        modal.querySelector('#item-price')?.focus();
      });

      modal.querySelector('#add-variation-btn')?.addEventListener('click', () => {
        syncTopFieldsFromDom();
        draftVariations.push({ name: '', price: '', upgrades: [] });
        renderModalBody();
        const rows = modal.querySelectorAll('[data-var-row]');
        rows[rows.length - 1]?.querySelector('.var-name-input')?.focus();
      });

      modal.querySelectorAll('[data-add-var-up]').forEach(btn => {
        btn.addEventListener('click', () => {
          syncTopFieldsFromDom();
          const idx = Number(btn.getAttribute('data-add-var-up'));
          if (!Array.isArray(draftVariations[idx].upgrades)) draftVariations[idx].upgrades = [];
          draftVariations[idx].upgrades.push({ name: '', price: '1.00' });
          renderModalBody();
          modal.querySelector(`[data-var-row="${idx}"] [data-var-up-row="${draftVariations[idx].upgrades.length - 1}"] .var-up-name`)?.focus();
        });
      });

      modal.querySelectorAll('[data-remove-var-up]').forEach(btn => {
        btn.addEventListener('click', () => {
          syncTopFieldsFromDom();
          const [idx, uIdx] = btn.getAttribute('data-remove-var-up').split(':').map(Number);
          draftVariations[idx]?.upgrades?.splice(uIdx, 1);
          renderModalBody();
        });
      });

      modal.querySelectorAll('[data-remove-var]').forEach(btn => {
        btn.addEventListener('click', () => {
          syncTopFieldsFromDom();
          const idx = Number(btn.getAttribute('data-remove-var'));
          draftVariations.splice(idx, 1);
          if (draftVariations.length <= 1) {
            draftSinglePrice = String(draftVariations[0]?.price ?? draftSinglePrice ?? '');
            draftSingleUpgrades = [...(draftVariations[0]?.upgrades || [])];
            draftVariations = [];
            useVariantPrices = false;
          }
          renderModalBody();
        });
      });

      modal.querySelector('#remove-sec-var-btn')?.addEventListener('click', () => {
        syncTopFieldsFromDom();
        draftSecondaryVariation = null;
        renderModalBody();
      });

      modal.querySelector('#add-sec-var-opt-btn')?.addEventListener('click', () => {
        syncTopFieldsFromDom();
        draftSecondaryVariation?.options.push({ name: '', price: '0' });
        renderModalBody();
      });

      modal.querySelectorAll('[data-remove-sec-var]').forEach(btn => {
        btn.addEventListener('click', () => {
          syncTopFieldsFromDom();
          const idx = Number(btn.getAttribute('data-remove-sec-var'));
          if (draftSecondaryVariation && draftSecondaryVariation.options.length > 1) {
            draftSecondaryVariation.options.splice(idx, 1);
            renderModalBody();
          }
        });
      });

      const pick = modal.querySelector('#pick-variant');
      const picker = modal.querySelector('#variant-picker');
      pick.onclick = () => {
        picker.hidden = !picker.hidden;
        pick.setAttribute('aria-expanded', String(!picker.hidden));
        if (!picker.hidden) picker.scrollIntoView({block:'nearest'});
      };
      picker.querySelectorAll('[data-use-group]').forEach(button => {
        button.onclick = () => {
          const group = variants.find(v => v.id === button.dataset.useGroup);
          if (!group || draftSteps.some(s => s.id === group.id)) return;
          syncTopFieldsFromDom();
          draftSteps.push(structuredClone(group.template));
          renderModalBody();
          modal.querySelector('#pick-variant').scrollIntoView({block:'center'});
        };
      });
      modal.querySelectorAll('[data-remove-step]').forEach(btn => {
        btn.addEventListener('click', () => {
          syncTopFieldsFromDom();
          const sIdx = Number(btn.getAttribute('data-remove-step'));
          draftSteps.splice(sIdx, 1);
          renderModalBody();
        });
      });

      modal.querySelectorAll('[data-add-opt]').forEach(btn => {
        btn.addEventListener('click', () => {
          syncTopFieldsFromDom();
          const sIdx = Number(btn.getAttribute('data-add-opt'));
          draftSteps[sIdx]?.options.push({ name: '', price: '0.50', include_free: true, upgrades: [] });
          renderModalBody();
        });
      });

      modal.querySelectorAll('[data-add-opt-up]').forEach(btn => {
        btn.addEventListener('click', () => {
          syncTopFieldsFromDom();
          const [sIdx, oIdx] = btn.getAttribute('data-add-opt-up').split(':').map(Number);
          const opt = draftSteps[sIdx]?.options?.[oIdx];
          if (!opt) return;
          if (!Array.isArray(opt.upgrades)) opt.upgrades = [];
          opt.upgrades.push({ name: '', price: '1.00' });
          renderModalBody();
        });
      });

      modal.querySelectorAll('[data-remove-opt-up]').forEach(btn => {
        btn.addEventListener('click', () => {
          syncTopFieldsFromDom();
          const [sIdx, oIdx, uIdx] = btn.getAttribute('data-remove-opt-up').split(':').map(Number);
          draftSteps[sIdx]?.options?.[oIdx]?.upgrades?.splice(uIdx, 1);
          renderModalBody();
        });
      });

      modal.querySelectorAll('[data-remove-opt]').forEach(btn => {
        btn.addEventListener('click', () => {
          syncTopFieldsFromDom();
          const [sIdx, oIdx] = btn.getAttribute('data-remove-opt').split(':').map(Number);
          if (draftSteps[sIdx]?.options.length > 1) {
            draftSteps[sIdx].options.splice(oIdx, 1);
            renderModalBody();
          }
        });
      });

      modal.querySelector('#save-item-btn')?.addEventListener('click', async () => {
        syncTopFieldsFromDom();
        const name = draftName.trim();
        const catId = draftCatId;
        const desc = draftDesc.trim();

        if (!name) return alert('Veuillez renseigner un nom pour cet article.');
        if (!catId) return alert('Veuillez sélectionner une catégorie.');

        let sizes = [];
        let basePrice = 0;

        if (!useVariantPrices) {
          const singlePrice = parseFloat(draftSinglePrice);
          if (isNaN(singlePrice) || singlePrice < 0) {
            return alert(say('Veuillez renseigner un prix valide.', 'Please enter a valid price.'));
          }
          basePrice = singlePrice;
          const cleanSingleUps = cleanUpgradesList(draftSingleUpgrades);
          if (cleanSingleUps.length > 0) {
            if (new Set(cleanSingleUps.map(u => u.name.toLowerCase())).size !== cleanSingleUps.length) {
              return alert(say('Nom d’upgrade en double.', 'Duplicate upgrade name.'));
            }
            sizes = [{ name: 'Standard', price: basePrice, upgrades: cleanSingleUps }];
          }
        } else {
          const parsedVars = draftVariations
            .map(v => ({
              name: (v.name || '').trim(),
              price: parseFloat(v.price),
              upgrades: cleanUpgradesList(v.upgrades)
            }))
            .filter(v => !isNaN(v.price) && v.price >= 0);

          if (parsedVars.length === 0) {
            return alert(say('Veuillez renseigner au moins un prix valide.', 'Please enter at least one valid price.'));
          }

          if (parsedVars.some(v => new Set(v.upgrades.map(u => u.name.toLowerCase())).size !== v.upgrades.length)) {
            return alert(say('Nom d’upgrade en double dans un même format.', 'Duplicate upgrade name in the same size.'));
          }

          if (parsedVars.length === 1) {
            basePrice = parsedVars[0].price;
            if (parsedVars[0].upgrades.length > 0) {
              sizes = [{ name: parsedVars[0].name || 'Standard', price: basePrice, upgrades: parsedVars[0].upgrades }];
            }
          } else {
            if (parsedVars.some(v => !v.name)) {
              return alert(say('Veuillez donner un nom à chaque format (ex: Small, Large, Menu).', 'Please enter a name for each size (e.g. Small, Large, Meal).'));
            }
            sizes = parsedVars.map(v => v.upgrades.length > 0
              ? { name: v.name, price: v.price, upgrades: v.upgrades }
              : { name: v.name, price: v.price });
            basePrice = Math.min(...sizes.map(s => s.price));
          }
        }

        // Clean secondary_variation
        let cleanSecondaryVariation = null;
        if (draftSecondaryVariation) {
          const secOpts = (draftSecondaryVariation.options || [])
            .map(o => ({ name: (o.name || '').trim(), price: Math.max(0, parseFloat(o.price) || 0) }))
            .filter(o => o.name.length > 0);
          if (secOpts.length > 0) {
            cleanSecondaryVariation = {
              title: (draftSecondaryVariation.title || '').trim() || (currentLang === 'en' ? 'Formula' : 'Formule'),
              options: secOpts
            };
          }
        }

        // Clean option_groups (steps)
        const cleanOptionGroups = [];
        for (const step of draftSteps) {
          const title = (step.title || '').trim();
          const cleanOpts = (step.options || [])
            .map(o => {
              const cleanedUps = cleanUpgradesList(o.upgrades);
              const next = {
                ...o,
                name: (o.name || '').trim(),
                price: Math.max(0, parseFloat(o.price) || 0),
                include_free: o.include_free !== false
              };
              if (cleanedUps.length) next.upgrades = cleanedUps;
              else delete next.upgrades;
              return next;
            })
            .filter(o => o.name.length > 0);
          if (new Set(cleanOpts.map(o=>o.name.toLowerCase())).size!==cleanOpts.length)
            return alert(say('Nom de variante en double','Duplicate option name'));
          if (cleanOpts.some(o => o.upgrades && new Set(o.upgrades.map(u => u.name.toLowerCase())).size !== o.upgrades.length))
            return alert(say('Nom d’upgrade en double dans une même variante.','Duplicate upgrade name in the same option.'));
          if (title && cleanOpts.length > 0) {
            const freeCount = Math.max(0, parseInt(step.free_count, 10) || 0);
            const effectiveType = freeCount > 1 ? 'multiple' : (step.type === 'multiple' ? 'multiple' : 'single');
            cleanOptionGroups.push({
              id: step.id,
              title,
              type: effectiveType,
              required: !!step.required,
              free_count: freeCount,
              options: cleanOpts
            });
          } else if ((title && cleanOpts.length === 0) || (!title && cleanOpts.length > 0)) {
            return alert(currentLang === 'en'
              ? 'Each step needs both a step title and at least one option name.'
              : 'Chaque étape doit avoir un titre et au moins une option.');
          }
        }

        const payload = {
          store_id: store.id,
          category_id: catId,
          name: name,
          description: desc || null,
          image_url: draftImageUrl || null,
          price: basePrice,
          sizes: sizes,
          secondary_variation: cleanSecondaryVariation,
          base_sauces: [],
          extras: [],
          option_groups: cleanOptionGroups,
          is_available: itemToEdit ? itemToEdit.is_available : true
        };

        if (isEdit) {
          const { error } = await supabase
            .from('restaurant_items')
            .update(payload)
            .eq('id', itemToEdit.id);

          if (!error) {
            modal.remove();
            refreshMenuItems();
          } else {
            alert(`Erreur lors de la modification de l'article : ${error.message}`);
          }
        } else {
          const { error } = await supabase
            .from('restaurant_items')
            .insert(payload);

          if (!error) {
            modal.remove();
            refreshMenuItems();
          } else {
            alert(`Erreur lors de l'enregistrement de l'article : ${error.message}`);
          }
        }
      });
    }

    modal.addEventListener('click', (e) => { if (e.target === modal) modal.remove(); });
    document.body.appendChild(modal);
    renderModalBody();
  }

  // Helper for Printing Thermal Receipts, Z Reports, and A4 Documents
  function printHtmlContent(htmlContent, title, isThermal = true) {
    const printWindow = window.open("", "_blank", isThermal ? "width=340,height=650" : "width=800,height=900");
    if (!printWindow) {
      alert("Veuillez autoriser les fenêtres pop-up pour imprimer le ticket.");
      return;
    }
    const thermalStyles = `
      @page { margin: 0; }
      body {
        box-sizing: border-box;
        width: 100%;
        max-width: 80mm;
        margin: 0 auto;
        padding: 0 4mm;
        font: 15px/1.4 "Courier New", Courier, monospace;
        color: #000;
        background: #fff;
        overflow-wrap: anywhere;
      }
      .center { text-align: center; }
      .right { text-align: right; }
      .bold { font-weight: bold; }
      .uppercase { text-transform: uppercase; }
      .sep { border-bottom: 1px dashed #000; margin: 5px 0; }
      .row {
        display: grid;
        grid-template-columns: minmax(0, 1fr) max-content;
        align-items: baseline;
        column-gap: 2mm;
        margin: 2px 0;
        break-inside: avoid;
      }
      .row > span:last-child { white-space: nowrap; text-align: right; }
      .pl-2 { padding-left: 6px; }
    `;
    const useRollSize = isThermal;
    const rollStyles = `
      body {
        max-width: ${rollWidth}mm;
        padding: 2mm ${rollWidth === 80 ? 4 : 3}mm 6mm;
        font: 600 ${rollWidth === 80 ? 14 : 13}px/1.25 Arial, sans-serif;
      }
      .row { column-gap: 1mm; }
      .row > span:first-child { min-width: 0; }
    `;
    const a4Styles = `
      @page { size: A4; margin: 12mm; }
      body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; font-size: 12px; line-height: 1.4; color: #000; margin: 0; }
      .center { text-align: center; }
      .right { text-align: right; }
      .bold { font-weight: bold; }
      .sep { border-bottom: 1px dashed #444; margin: 8px 0; }
      .row { display: flex; justify-content: space-between; margin: 2px 0; }
    `;
    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>${title}</title>
          <meta charset="utf-8">
          <style>${isThermal ? thermalStyles : a4Styles}${useRollSize ? rollStyles : ""}</style>
        </head>
        <body>
          ${htmlContent}
          <script>
            window.onafterprint = function() {
              if (${useRollSize}) setTimeout(() => window.close(), 1500);
              else window.close();
            };
            window.onload = async function() {
              if (${useRollSize}) {
                // Measure at roll width after fonts settle. Keep the footer clear of the cutter.
                await document.fonts.ready;
                const height = Math.ceil(document.body.getBoundingClientRect().height * 25.4 / 96) + 2;
                const page = document.createElement('style');
                page.textContent = '@page { size: ${rollWidth}mm ' + height + 'mm; margin: 0; }';
                document.head.appendChild(page);
                await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
              }
              window.focus();
              window.print();
            };
          <\/script>
        </body>
      </html>
    `);
    printWindow.document.close();
  }

  function printElementContent(elementId, title) {
    const el = document.getElementById(elementId);
    if (!el) return;
    const isThermal = elementId === "thermal-receipt-content" || elementId === "thermal-z-content";
    printHtmlContent(el.innerHTML, title, isThermal);
  }

  function formatPaymentMethod(method) {
    const normalized = String(method || '').trim().toLowerCase();
    const en = currentLang === 'en';
    if (normalized === 'cash') return en ? 'Cash' : 'Espèces';
    if (normalized === 'card') return en ? 'Card' : 'Carte';
    return '';
  }

  function royalTicket(order, lines) {
    const en = currentLang === 'en';
    const mode = order.order_type;
    const label = mode === 'takeaway' ? (en ? 'Pickup' : 'À emporter')
      : mode === 'delivery' ? (en ? 'Delivery' : 'Livraison')
      : mode === 'counter' ? (en ? 'Counter' : 'Comptoir') : (en ? 'Order' : 'Commande');
    const date = new Date(order.created_at || Date.now());
    const time = date.toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour:'2-digit', minute:'2-digit' });
    const day = date.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' });
    const pickup = mode === 'takeaway' && order.pickup_time;
    const money = value => Number(value).toFixed(2) + ' €';
    const groups = new Map();
    let count = 0;
    for (const line of lines) {
      const name = line.name || line.item_name;
      const matches = items.filter(item => line.item_id ? item.id === line.item_id : item.name === name);
      const match = matches.find(item => line.selected_size && item.sizes?.some(size => size.name === line.selected_size))
        || (matches.length === 1 ? matches[0] : null);
      const group = categories.find(c => c.id === match?.category_id)?.name || 'Articles';
      if (!groups.has(group)) groups.set(group, { count: 0, rows: [] });
      const qty = Number(line.quantity || 1);
      count += qty;
      const section = groups.get(group);
      section.count += qty;
      section.rows.push(`<div class="rf-item">
        <div class="rf-pair"><b>${qty}x ${escapeHtml(name)}</b><span>${money(line.total_price ?? line.unit_price * qty)}</span></div>
        <div class="rf-options">${formatLineOptionsHtml(line)}</div>
      </div>`);
    }
    const discount = Number(order.discount_amount || 0);
    const paymentLabel = formatPaymentMethod(order.payment_method);
    return `<style>
      .rf-slip { color:#000; font:400 ${rollWidth === 80 ? 15 : 13}px/1.26 Arial,sans-serif; overflow-wrap:anywhere; }
      .rf-slip .rf-head { text-align:center; font-weight:700; font-size:1.25em; }
      .rf-slip svg { display:block; width:100%; margin:1.5mm 0; print-color-adjust:exact; -webkit-print-color-adjust:exact; }
      .rf-slip .rf-num { font:bold 3.4em/1.08 Arial,sans-serif; letter-spacing:-.03em; margin:1mm 0; }
      .rf-slip .rf-block { border-top:1px dashed #000; margin-top:2.5mm; padding-top:2mm; }
      .rf-slip .rf-group { margin:2mm 0 1mm; text-transform:uppercase; font-size:.94em; }
      .rf-slip .rf-pair { display:flex; justify-content:space-between; gap:1.5mm; align-items:baseline; }
      .rf-slip .rf-pair > :first-child { min-width:0; }
      .rf-slip .rf-pair > :last-child { white-space:nowrap; }
      .rf-slip .rf-item { margin-bottom:1.5mm; break-inside:avoid; }
      .rf-slip .rf-item + .rf-item,
      .rf-slip .rf-item + .rf-group { border-top:1px solid #000; padding-top:1.5mm; }
      .rf-slip .rf-group { break-after:avoid; }
      .rf-slip .rf-options { padding-left:3mm; font-size:.95em; }
      .rf-slip .rf-options div::before { content:"• "; }
      .rf-slip .rf-options div.rf-size-opt::before { content:none; }
      .rf-slip .rf-options * { color:#000; }
      .rf-slip .rf-total { font-weight:700; font-size:1.2em; }
      .rf-slip .rf-foot { text-align:center; margin-top:2mm; font-weight:700; }
      .rf-slip .rf-pay-small { text-align:center; font-size:.82em; font-weight:400; margin-bottom:1.2mm; }
    </style>
    <div class="rf-slip">
      <div class="rf-head">
        ${escapeHtml(store.name || 'Royal Food')}
        <svg viewBox="0 0 260 36" xmlns="http://www.w3.org/2000/svg"><rect width="260" height="36" fill="black"/><text x="130" y="26" text-anchor="middle" fill="white" font-size="23" font-weight="bold">${label}</text></svg>
        <div class="rf-num">#${escapeHtml(displayOrderNumber(order).padStart(3,'0'))}</div>
        ${pickup ? (en ? 'Collection time' : 'Heure de retrait') : (en ? 'Order time' : 'Heure de commande')}<br>${escapeHtml(pickup || time)}
      </div>
      ${order.notes ? `<div class="rf-block"><b>Notes</b> · ${escapeHtml(order.notes)}</div>` : ''}
      <div class="rf-block">${Array.from(groups, ([name, group]) =>
        `<div class="rf-group">${escapeHtml(name)} (${group.count})</div>${group.rows.join('')}`).join('')}</div>
      <div class="rf-block">
        <div class="rf-pair"><span>${en ? 'Items' : 'Nombre d’articles'}</span><b>${count}</b></div>
        ${discount > 0 ? `<div class="rf-pair"><span>${en ? 'Subtotal' : 'Sous-total'}</span><span>${money(order.subtotal_price ?? Number(order.total_price) + discount)}</span></div>
        <div class="rf-pair"><span>${escapeHtml(order.discount_name || (en ? 'Discount' : 'Remise'))}</span><span>−${money(discount)}</span></div>` : ''}
        <div class="rf-pair rf-total"><span>Total</span><span>${money(order.total_price)}</span></div>
      </div>
      <div class="rf-block">${en ? 'Submitted' : 'Commande du'} ${day} · ${time}
        ${order.customer_name && order.customer_name !== 'Comptoir' ? `<div>${en ? 'Customer' : 'Client'} : ${escapeHtml(order.customer_name)}</div>` : ''}
      </div>
      <div class="rf-block rf-foot">
        ${paymentLabel ? `<div class="rf-pay-small">${t('receipt_method', currentLang)} ${escapeHtml(paymentLabel)}</div>` : ''}
        ${en ? 'Thank you for your order!' : 'Merci pour votre commande !'}
      </div>
    </div>`;
  }

  function buildThermalReceiptHtml(order, optItems = null) {
    const orderLines = optItems || order.restaurant_order_items || [];
    if (store.template_id === 1) return royalTicket(order, orderLines);
    const totalTtc = Number(order.total_price || 0);
    const orderDate = new Date(order.created_at || Date.now());
    const formattedDate = orderDate.toLocaleDateString('fr-FR');
    const formattedTime = orderDate.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    const paymentLabel = formatPaymentMethod(order.payment_method);

    return `
            <div class="center bold text-base uppercase" style="font-size: 19px; letter-spacing: 0.5px;">${escapeHtml(store.name)}</div>
            <div class="center text-[11px] text-slate-600" style="margin-top: 2px;">${formattedDate} - ${formattedTime}</div>
            <div class="center bold text-sm" style="font-size: 17px; margin-top: 4px;">
              ${currentLang === "en" ? "Order" : "Commande"} #${displayOrderNumber(order).padStart(3, '0')}
            </div>
            ${order.customer_name && order.customer_name !== 'Comptoir' ? `<div class="center bold" style="font-size: 15px; margin-top: 3px;">${escapeHtml(order.customer_name)}</div>` : ''}
            <div class="sep"></div>

            <!-- Items -->
            ${orderLines.map(line => {
              const printableSize = getPrintableSize(line);
              return `
              <div class="row">
                <span class="bold">${line.quantity || 1}x ${escapeHtml(line.name || line.item_name)}</span>
                <span class="bold">${Number(line.total_price || (line.unit_price * (line.quantity || 1))).toFixed(2)} €</span>
              </div>
              ${printableSize ? `<div class="text-[10px] text-slate-600 pl-2">+ ${escapeHtml(printableSize)}</div>` : ""}
              ${line.selected_secondary ? `<div class="text-[10px] text-slate-600 pl-2">- ${escapeHtml(line.selected_secondary)}</div>` : ""}
              ${Array.isArray(line.selected_options) && line.selected_options.length > 0
                ? line.selected_options.map(g => `<div class="text-[10px] text-slate-600 pl-2">- ${escapeHtml(g.step)}: ${(g.choices || []).map(c => escapeHtml(c.name)).join(", ")}${Number(g.extra_surcharge) > 0 ? ` (+${Number(g.extra_surcharge).toFixed(2)}€)` : ""}</div>`).join("")
                : `
                  ${line.selected_sauce ? `<div class="text-[10px] text-slate-600 pl-2">- Sauce: ${escapeHtml(line.selected_sauce)}</div>` : ""}
                  ${Array.isArray(line.selected_extras) && line.selected_extras.length > 0 ? `<div class="text-[10px] text-slate-600 pl-2">- ${line.selected_extras.map(e => escapeHtml(e.name)).join(", ")}</div>` : ""}
                `
              }
              ${line.notes ? `<div class="text-[10px] bold pl-2">* ${escapeHtml(line.notes)}</div>` : ""}
            `;
            }).join("")}

            <div class="sep"></div>

            ${Number(order.discount_amount) > 0 ? `
              <div class="row">
                <span>${t("subtotal_label", currentLang)}</span>
                <span>${Number(order.subtotal_price || (totalTtc + Number(order.discount_amount))).toFixed(2)} €</span>
              </div>
              <div class="row">
                <span>${escapeHtml(order.discount_name || t("discount_apply", currentLang))}</span>
                <span>-${Number(order.discount_amount).toFixed(2)} €</span>
              </div>
              <div class="sep"></div>
            ` : ""}

            <div class="row bold text-sm pt-0.5" style="font-size: 17px;">
              <span>TOTAL</span>
              <span>${totalTtc.toFixed(2)} €</span>
            </div>
            <div class="sep"></div>
            ${paymentLabel ? `
              <div class="center" style="font-size: 11px; margin-top: 4px;">
                ${t('receipt_method', currentLang)} ${escapeHtml(paymentLabel)}
              </div>
            ` : ""}
            <div class="center text-[11px]" style="margin-top: 6px;">
              ${currentLang === "en" ? "Thank you for your order!" : "Merci pour votre commande !"}
            </div>
            <div style="border-bottom: 1px solid #000; margin: 10px 0 6px 0;"></div>
    `;
  }

  function printThermalReceiptDirect(order, optItems = null) {
    const html = buildThermalReceiptHtml(order, optItems);
    printHtmlContent(html, `Ticket #${displayOrderNumber(order)}`, true);
  }

  // Compliant French Restaurant Receipt (Note de restaurant)
  function openReceiptModal(order, optItems = null) {
    let modal = document.getElementById('receipt-modal');
    if (modal) modal.remove();

    modal = document.createElement('div');
    modal.id = 'receipt-modal';
    modal.className = 'fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4 animate-fade-in';
    modal.innerHTML = `
      <div class="bg-white w-full max-w-sm rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 shadow-2xl flex flex-col max-h-[90vh] overflow-hidden safe-bottom">
        <div class="w-10 h-1 bg-slate-300 rounded-full mx-auto mb-2 sm:hidden shrink-0"></div>
        <div class="flex justify-between items-center pb-2 border-b border-slate-100 shrink-0">
          <div class="flex items-center space-x-2">
            <span class="text-base">🧾</span>
            <h3 class="font-black text-slate-900 text-sm">Note de Restaurant #${displayOrderNumber(order)}</h3>
          </div>
          <button id="close-receipt-modal" class="p-1 text-slate-400 hover:text-slate-600">✕</button>
        </div>

        <!-- Thermal Receipt Container (Clean Order Details) -->
        <div class="flex-1 overflow-y-auto my-3 bg-slate-50 p-4 rounded-2xl border border-slate-200">
          <div id="thermal-receipt-content" class="font-mono text-xs leading-relaxed text-slate-900"> 
            ${buildThermalReceiptHtml(order, optItems)}
          </div>
        </div>

        <!-- Action Buttons -->
        <div class="flex items-center space-x-2 pt-2 border-t border-slate-100 shrink-0">
          <button id="print-receipt-btn" class="flex-1 bg-orange-600 hover:bg-orange-700 text-white font-bold py-2.5 rounded-xl text-xs flex items-center justify-center space-x-1.5 shadow-md shadow-orange-600/25 transition-transform active:scale-95">
            <span>${t('receipt_btn_print', currentLang)}</span>
          </button>
          <button id="close-receipt-btn-2" class="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs">
            Fermer
          </button>
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    modal.querySelector('#close-receipt-modal')?.addEventListener('click', () => modal.remove());
    modal.querySelector('#close-receipt-btn-2')?.addEventListener('click', () => modal.remove());
    modal.querySelector('#print-receipt-btn')?.addEventListener('click', () => {
      printElementContent('thermal-receipt-content', `Note_${displayOrderNumber(order)}_${store.slug}`);
    });
  }

  // Floating Calculator Overlay (non-blocking, toggled from top bar)
  function calcOpSymbol(op) {
    if (op === '+') return '+';
    if (op === '-') return '−';
    if (op === '*') return '×';
    if (op === '/') return '÷';
    return '';
  }

  function computeCalc(a, b, op) {
    if (op === '+') return a + b;
    if (op === '-') return a - b;
    if (op === '*') return a * b;
    if (op === '/') return b === 0 ? null : a / b;
    return b;
  }

  function formatCalcNumber(val) {
    if (!Number.isFinite(val)) return 'Error';
    const rounded = Math.round(val * 1e10) / 1e10;
    const normalized = Object.is(rounded, -0) ? 0 : rounded;
    const str = String(normalized);
    return str.length > 14 ? Number(normalized.toPrecision(10)).toString() : str;
  }

  function updateCalcButtonState() {
    const btn = container.querySelector('#toggle-calculator-btn');
    if (!btn) return;
    btn.setAttribute('aria-pressed', String(calcState.open));
    btn.className = `px-2.5 sm:px-3 py-2 rounded-xl border text-xs font-extrabold flex items-center gap-1.5 transition-all active:scale-95 ${calcState.open ? 'bg-orange-600 text-white border-orange-500 shadow-md shadow-orange-600/30' : 'bg-slate-800 hover:bg-slate-700 text-white border-slate-600'}`;
  }

  function syncCalculatorDisplay() {
    const panel = document.getElementById('pos-calculator-panel');
    if (!panel) return;
    const exprEl = panel.querySelector('#pos-calc-expr');
    const dispEl = panel.querySelector('#pos-calc-display');
    if (exprEl) exprEl.textContent = calcState.expr || '\u00a0';
    if (dispEl) dispEl.textContent = calcState.display;
  }

  function syncCalculatorHeaderLabel() {
    const panel = document.getElementById('pos-calculator-panel');
    if (!panel) return;
    const titleEl = panel.querySelector('#pos-calc-title');
    if (titleEl) titleEl.textContent = say('Calculatrice', 'Calculator');
    const closeBtn = panel.querySelector('#pos-calc-close');
    if (closeBtn) closeBtn.setAttribute('aria-label', t('close', currentLang));
  }

  function handleCalcKey(key) {
    if (key >= '0' && key <= '9') {
      if (calcState.display === 'Error' || calcState.resetNext) {
        if (calcState.display === 'Error') calcState.expr = '';
        calcState.display = key;
        calcState.resetNext = false;
      } else if (calcState.display === '0') {
        calcState.display = key;
      } else if (calcState.display.replace('-', '').length < 14) {
        calcState.display += key;
      }
      syncCalculatorDisplay();
      return;
    }

    if (key === '.') {
      if (calcState.display === 'Error' || calcState.resetNext) {
        if (calcState.display === 'Error') calcState.expr = '';
        calcState.display = '0.';
        calcState.resetNext = false;
      } else if (!calcState.display.includes('.')) {
        calcState.display += '.';
      }
      syncCalculatorDisplay();
      return;
    }

    if (key === 'C') {
      calcState.display = '0';
      calcState.prev = null;
      calcState.op = null;
      calcState.resetNext = false;
      calcState.expr = '';
      syncCalculatorDisplay();
      return;
    }

    if (key === 'BS') {
      if (calcState.display === 'Error' || calcState.resetNext) {
        calcState.display = '0';
        calcState.resetNext = false;
      } else {
        const next = calcState.display.slice(0, -1);
        calcState.display = (next === '' || next === '-') ? '0' : next;
      }
      syncCalculatorDisplay();
      return;
    }

    if (key === 'SIGN') {
      if (calcState.display === 'Error' || calcState.display === '0') return;
      calcState.display = calcState.display.startsWith('-')
        ? calcState.display.slice(1)
        : `-${calcState.display}`;
      syncCalculatorDisplay();
      return;
    }

    if (key === '%') {
      if (calcState.display === 'Error') return;
      const curr = Number(calcState.display);
      const nextVal = (calcState.prev !== null && (calcState.op === '+' || calcState.op === '-'))
        ? calcState.prev * (curr / 100)
        : curr / 100;
      calcState.display = formatCalcNumber(nextVal);
      calcState.resetNext = true;
      syncCalculatorDisplay();
      return;
    }

    if (key === '+' || key === '-' || key === '*' || key === '/') {
      if (calcState.display === 'Error') {
        handleCalcKey('C');
        return;
      }
      const curr = Number(calcState.display);
      if (calcState.op && !calcState.resetNext && calcState.prev !== null) {
        const res = computeCalc(calcState.prev, curr, calcState.op);
        if (res === null) {
          calcState.display = 'Error';
          calcState.prev = null;
          calcState.op = null;
          calcState.expr = '';
          calcState.resetNext = true;
          syncCalculatorDisplay();
          return;
        }
        calcState.prev = res;
        calcState.display = formatCalcNumber(res);
      } else {
        calcState.prev = curr;
      }
      calcState.op = key;
      calcState.resetNext = true;
      calcState.expr = `${formatCalcNumber(calcState.prev)} ${calcOpSymbol(key)}`;
      syncCalculatorDisplay();
      return;
    }

    if (key === '=') {
      if (calcState.op === null || calcState.prev === null || calcState.display === 'Error') return;
      const curr = Number(calcState.display);
      const res = computeCalc(calcState.prev, curr, calcState.op);
      calcState.expr = `${formatCalcNumber(calcState.prev)} ${calcOpSymbol(calcState.op)} ${formatCalcNumber(curr)} =`;
      calcState.display = res === null ? 'Error' : formatCalcNumber(res);
      calcState.prev = null;
      calcState.op = null;
      calcState.resetNext = true;
      syncCalculatorDisplay();
    }
  }

  function onCalcKeydown(e) {
    if (!calcState.open || e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return;
    if (e.key === 'Enter' && e.target?.closest?.('button, a')) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      closeCalculator();
      return;
    }
    if (e.key >= '0' && e.key <= '9') { e.preventDefault(); handleCalcKey(e.key); }
    else if (e.key === '.' || e.key === ',') { e.preventDefault(); handleCalcKey('.'); }
    else if (e.key === '+' || e.key === '-' || e.key === '*' || e.key === '/' || e.key === '%') { e.preventDefault(); handleCalcKey(e.key); }
    else if (e.key === 'Enter' || e.key === '=') { e.preventDefault(); handleCalcKey('='); }
    else if (e.key === 'Backspace') { e.preventDefault(); handleCalcKey('BS'); }
    else if (e.key === 'Delete' || e.key === 'c' || e.key === 'C') { e.preventDefault(); handleCalcKey('C'); }
  }

  function closeCalculator() {
    calcState.open = false;
    document.getElementById('pos-calculator-panel')?.remove();
    window.removeEventListener('keydown', onCalcKeydown);
    updateCalcButtonState();
  }

  function openCalculator() {
    calcState.open = true;
    document.getElementById('pos-calculator-panel')?.remove();

    const panel = document.createElement('div');
    panel.id = 'pos-calculator-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', say('Calculatrice', 'Calculator'));
    panel.className = 'fixed bg-slate-900 text-white rounded-2xl shadow-2xl border border-slate-700 overflow-hidden select-none';
    panel.style.width = 'min(280px, calc(100vw - 24px))';
    panel.style.zIndex = '60';
    if (calcState.pos) {
      const left = Math.min(Math.max(8, calcState.pos.left), Math.max(8, window.innerWidth - 288));
      const top = Math.min(Math.max(8, calcState.pos.top), Math.max(8, window.innerHeight - 120));
      panel.style.left = `${left}px`;
      panel.style.top = `${top}px`;
    } else {
      const headerRect = container.querySelector('header')?.getBoundingClientRect();
      const topPx = headerRect ? Math.min(headerRect.bottom + 8, Math.max(8, window.innerHeight - 380)) : 68;
      panel.style.top = `${topPx}px`;
      panel.style.right = '12px';
    }

    const numBtn = 'h-12 rounded-xl bg-slate-800 hover:bg-slate-700 active:scale-95 text-white font-bold text-lg transition-all';
    const fnBtn = 'h-12 rounded-xl bg-slate-700 hover:bg-slate-600 active:scale-95 text-slate-100 font-bold text-sm transition-all';
    const opBtn = 'h-12 rounded-xl bg-orange-600 hover:bg-orange-500 active:scale-95 text-white font-black text-xl transition-all';

    panel.innerHTML = `
      <div id="pos-calc-drag-handle" class="flex items-center justify-between px-3.5 py-2.5 bg-slate-950/70 border-b border-slate-800 cursor-move touch-none">
        <span id="pos-calc-title" class="text-xs font-black tracking-wide uppercase text-slate-200">${say('Calculatrice', 'Calculator')}</span>
        <button id="pos-calc-close" type="button" aria-label="${t('close', currentLang)}" class="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center text-sm font-bold transition-colors">✕</button>
      </div>
      <div class="p-3 space-y-2.5">
        <div class="bg-slate-950 rounded-xl px-3.5 py-2.5 text-right border border-slate-800">
          <div id="pos-calc-expr" class="text-[11px] text-slate-400 font-mono min-h-[16px] truncate">&nbsp;</div>
          <div id="pos-calc-display" class="text-3xl font-black tabular-nums tracking-tight text-white truncate">0</div>
        </div>
        <div class="grid grid-cols-4 gap-2">
          <button type="button" data-calc-key="C" class="${fnBtn} text-red-300">C</button>
          <button type="button" data-calc-key="BS" class="${fnBtn}" aria-label="Backspace">⌫</button>
          <button type="button" data-calc-key="%" class="${fnBtn}">%</button>
          <button type="button" data-calc-key="/" class="${opBtn}">÷</button>

          <button type="button" data-calc-key="7" class="${numBtn}">7</button>
          <button type="button" data-calc-key="8" class="${numBtn}">8</button>
          <button type="button" data-calc-key="9" class="${numBtn}">9</button>
          <button type="button" data-calc-key="*" class="${opBtn}">×</button>

          <button type="button" data-calc-key="4" class="${numBtn}">4</button>
          <button type="button" data-calc-key="5" class="${numBtn}">5</button>
          <button type="button" data-calc-key="6" class="${numBtn}">6</button>
          <button type="button" data-calc-key="-" class="${opBtn}">−</button>

          <button type="button" data-calc-key="1" class="${numBtn}">1</button>
          <button type="button" data-calc-key="2" class="${numBtn}">2</button>
          <button type="button" data-calc-key="3" class="${numBtn}">3</button>
          <button type="button" data-calc-key="+" class="${opBtn}">+</button>

          <button type="button" data-calc-key="SIGN" class="${fnBtn}">±</button>
          <button type="button" data-calc-key="0" class="${numBtn}">0</button>
          <button type="button" data-calc-key="." class="${numBtn}">.</button>
          <button type="button" data-calc-key="=" class="h-12 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white font-black text-xl transition-all">=</button>
        </div>
      </div>
    `;

    document.body.appendChild(panel);
    syncCalculatorDisplay();
    updateCalcButtonState();

    panel.querySelector('#pos-calc-close')?.addEventListener('click', closeCalculator);
    panel.querySelectorAll('[data-calc-key]').forEach(btn => {
      btn.addEventListener('click', () => handleCalcKey(btn.getAttribute('data-calc-key')));
    });

    // Pointer-based dragging by the title bar
    const handle = panel.querySelector('#pos-calc-drag-handle');
    let dragOffset = null;
    handle?.addEventListener('pointerdown', (e) => {
      if (e.target.closest('#pos-calc-close')) return;
      const rect = panel.getBoundingClientRect();
      dragOffset = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      panel.style.right = 'auto';
      panel.style.left = `${rect.left}px`;
      panel.style.top = `${rect.top}px`;
      handle.setPointerCapture?.(e.pointerId);
    });
    handle?.addEventListener('pointermove', (e) => {
      if (!dragOffset) return;
      const left = Math.min(Math.max(8, e.clientX - dragOffset.x), Math.max(8, window.innerWidth - panel.offsetWidth - 8));
      const top = Math.min(Math.max(8, e.clientY - dragOffset.y), Math.max(8, window.innerHeight - 60));
      panel.style.left = `${left}px`;
      panel.style.top = `${top}px`;
      calcState.pos = { left, top };
    });
    const endDrag = () => { dragOffset = null; };
    handle?.addEventListener('pointerup', endDrag);
    handle?.addEventListener('pointercancel', endDrag);

    window.addEventListener('keydown', onCalcKeydown);
  }

  function toggleCalculator() {
    if (calcState.open) closeCalculator();
    else openCalculator();
  }

  // Official Daily Z-Report Modal
  function openZReportModal(z) {
    let modal = document.getElementById('z-report-modal');
    if (modal) modal.remove();

    const zNum = z.z_number || 1;
    const pStart = new Date(z.period_start || Date.now()).toLocaleString('fr-FR');
    const pEnd = new Date(z.period_end || Date.now()).toLocaleString('fr-FR');

    modal = document.createElement('div');
    modal.id = 'z-report-modal';
    modal.className = 'fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4 animate-fade-in';
    modal.innerHTML = `
      <div class="bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 shadow-2xl flex flex-col max-h-[90vh] overflow-hidden safe-bottom">
        <div class="w-10 h-1 bg-slate-300 rounded-full mx-auto mb-2 sm:hidden shrink-0"></div>
        <div class="flex justify-between items-center pb-2 border-b border-slate-100 shrink-0">
          <div class="flex items-center space-x-2">
            <span class="text-base">🔒</span>
            <h3 class="font-black text-slate-900 text-sm">${t('z_modal_title', currentLang)} #${zNum}</h3>
          </div>
          <button id="close-z-modal" class="p-1 text-slate-400 hover:text-slate-600">✕</button>
        </div>

        <div class="flex-1 overflow-y-auto my-3 bg-slate-50 p-4 rounded-2xl border border-slate-200">
          <div id="thermal-z-content" class="font-mono text-xs leading-relaxed text-slate-800">
            ${(isTestMode || z.is_test) ? `<div class="center bold text-[11px] bg-amber-100 text-amber-900 py-1 mb-2 rounded">*** SIMULATION TEST - NON FISCAL ***</div>` : ''}
            <div class="center bold text-sm uppercase">${store.name}</div>
            <div class="center text-[11px] text-slate-600">${store.address}, ${store.city}</div>
            <div class="center text-[10px] text-slate-500">SIRET: ${royalFood ? '928 345 812 00018' : '—'}</div>
            <div class="sep"></div>
            <div class="center bold text-sm">*** ${t('z_report_num', currentLang, zNum)} ***</div>
            <div class="center text-[10px] text-slate-500">Clôture journalière inaltérable</div>
            <div class="sep"></div>

            <div class="text-[11px]">Début: ${pStart}</div>
            <div class="text-[11px]">Fin:   ${pEnd}</div>
            <div class="text-[11px]">Clôturé par: ${z.closed_by_staff_name || 'Gérant'}</div>
            <div class="text-[11px]">Tickets encaissés: ${z.order_count || 0}</div>
            <div class="sep"></div>

            <div class="row bold">
              <span>CHIFFRE D'AFFAIRES TTC :</span>
              <span>${Number(z.total_ttc || 0).toFixed(2)} €</span>
            </div>
            <div class="row">
              <span>Chiffre d'Affaires HT :</span>
              <span>${Number(z.total_ht || 0).toFixed(2)} €</span>
            </div>
            <div class="row">
              <span>Total TVA 10.0% :</span>
              <span>${Number(z.total_tva_10 || 0).toFixed(2)} €</span>
            </div>
            <div class="row">
              <span>Total TVA 5.5% :</span>
              <span>${Number(z.total_tva_5_5 || 0).toFixed(2)} €</span>
            </div>
            <div class="sep"></div>

            <div class="bold text-[11px] uppercase pb-1">Ventilation des Règlements :</div>
            <div class="row">
              <span>• Total ${t('cash', currentLang)} :</span>
              <span class="bold">${Number(z.total_cash || 0).toFixed(2)} €</span>
            </div>
            <div class="row">
              <span>• Total Carte Bancaire (TPE) :</span>
              <span class="bold">${Number(z.total_card || 0).toFixed(2)} €</span>
            </div>
            <div class="sep"></div>

            <div class="row bold text-xs text-orange-950 bg-orange-100/60 p-1.5 rounded">
              <span>GRAND TOTAL PERPÉTUEL :</span>
              <span>${Number(z.grand_total_perpetuel || 0).toFixed(2)} €</span>
            </div>
            <div class="text-[9px] text-slate-500 pt-0.5">Cumul non réinitialisable obligatoire CGI art. 286</div>
            <div class="sep"></div>

            <div class="text-[9px] text-slate-400 break-all text-center">
              SHA-256: ${z.signature_hash}
            </div>
            <div class="center text-[9px] text-slate-500 mt-1">
              Document certifié inaltérable • À archiver 6 ans
            </div>
          </div>
        </div>

        <div class="flex items-center space-x-2 pt-2 border-t border-slate-100 shrink-0">
          <button id="print-z-btn" class="flex-1 bg-slate-900 hover:bg-black text-white font-bold py-2.5 rounded-xl text-xs flex items-center justify-center space-x-1.5 shadow transition-transform active:scale-95">
            <span>🖨️ Imprimer Rapport Z</span>
          </button>
          <button id="close-z-btn-2" class="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs">
            Fermer
          </button>
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    modal.querySelector('#close-z-modal')?.addEventListener('click', () => modal.remove());
    modal.querySelector('#close-z-btn-2')?.addEventListener('click', () => modal.remove());
    modal.querySelector('#print-z-btn')?.addEventListener('click', () => {
      printElementContent('thermal-z-content', `Rapport_Z_${zNum}_${store.slug}`);
    });
  }

  // Official Editor's Certificate Modal (BOI-TVA-DECLA-30-10-30)
  function openTaxCertificateModal() {
    let modal = document.getElementById('tax-cert-modal');
    if (modal) modal.remove();

    const todayStr = new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

    modal = document.createElement('div');
    modal.id = 'tax-cert-modal';
    modal.className = 'fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4 animate-fade-in';
    modal.innerHTML = `
      <div class="bg-white w-full max-w-lg rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 shadow-2xl flex flex-col max-h-[92vh] overflow-hidden safe-bottom">
        <div class="w-10 h-1 bg-slate-300 rounded-full mx-auto mb-2 sm:hidden shrink-0"></div>
        <div class="flex justify-between items-center pb-2 border-b border-slate-100 shrink-0">
          <div class="flex items-center space-x-2">
            <span class="text-base">📜</span>
            <h3 class="font-black text-slate-900 text-sm">Attestation de Conformité Fiscale (DGFiP)</h3>
          </div>
          <button id="close-tax-cert-modal" class="p-1 text-slate-400 hover:text-slate-600">✕</button>
        </div>

        <div class="flex-1 overflow-y-auto my-3 p-4 bg-slate-50 rounded-2xl border border-slate-200">
          <div id="tax-cert-content" class="bg-white p-6 rounded-xl border border-slate-200 text-xs text-slate-800 leading-relaxed space-y-4 shadow-sm font-sans">
            <div class="text-center pb-2 border-b border-slate-200 space-y-1">
              <div class="font-black text-sm tracking-wider uppercase text-slate-900">RÉPUBLIQUE FRANÇAISE</div>
              <div class="text-[10px] text-slate-500 font-semibold uppercase">Direction Générale des Finances Publiques</div>
              <div class="font-bold text-xs text-orange-600 pt-1">
                ATTESTATION INDIVIDUELLE DE CONFORMITÉ
              </div>
              <div class="text-[10px] text-slate-400">
                (Délivrée en application du 3° bis du I de l'article 286 du code général des impôts)
              </div>
            </div>

            <div>
              <div class="bg-slate-900 text-white p-2 rounded-lg font-black text-xs uppercase tracking-wide text-center mb-3">
                VOLET 1 – ATTESTATION DE L'ÉDITEUR DU LOGICIEL
              </div>
              <p class="text-[11px] text-slate-600 mb-2">
                <strong>Société éditrice :</strong> TRADISTER SAS<br>
                <strong>Numéro SIREN :</strong> 988 318 945 | <strong>SIRET :</strong> 988 318 945 00017<br>
                <strong>Code NAF :</strong> 62.02A (Conseil en systèmes et logiciels informatiques)<br>
                <strong>Siège social :</strong> 11 Rue du Château d'Eau, 91130 Ris-Orangis, France<br>
                <strong>Représentant légal :</strong> Bisma KASHIF, Président de SAS<br>
                <strong>Nom du logiciel :</strong> Allonssy Restaurant POS<br>
                <strong>Version certifiée :</strong> 1.0.0 (Web Cloud Architecture)<br>
                <strong>Date de mise sur le marché :</strong> ${royalFood ? '22 Novembre 2026' : '—'}
              </p>
              
              <div class="p-3 bg-slate-50 rounded-xl border border-slate-200 my-2">
                <p class="text-[11px] text-slate-700 text-justify">
                  Je soussigné(e), Bisma KASHIF, agissant en qualité de Président de la société éditrice <strong>TRADISTER SAS</strong>, atteste sur l'honneur que le logiciel ci-dessus désigné satisfait à l'ensemble des conditions d'<strong>inaltérabilité</strong>, de <strong>sécurisation</strong>, de <strong>conservation</strong> et d'<strong>archivage</strong> des données prévues au 3° bis du I de l'article 286 du CGI.
                </p>
                <ul class="list-disc pl-4 text-[10px] text-slate-600 mt-2 space-y-1">
                  <li><strong>Inaltérabilité :</strong> Interdiction stricte de toute suppression ou modification de règlement enregistré (verrouillage PostgreSQL au niveau serveur).</li>
                  <li><strong>Sécurisation :</strong> Chaînage cryptographique continu de chaque transaction avec signature hachée SHA-256.</li>
                  <li><strong>Conservation :</strong> Clôtures journalières Z obligatoires avec incrémentation du Grand Total Perpétuel non réinitialisable.</li>
                  <li><strong>Archivage :</strong> Génération instantanée d'un journal des écritures de caisse inaltérable pour contrôle fiscal DGFiP (Art. L. 80 O LPF).</li>
                </ul>
              </div>

              <div class="flex justify-between items-end text-[10px] pt-1">
                <div>
                  <p>Fait à Ris-Orangis, le ${todayStr}</p>
                  <p class="text-slate-400">Pour valoir ce que de droit.</p>
                </div>
                <div class="text-right">
                  <span class="font-bold text-slate-900">Pour TRADISTER SAS</span>
                  <div class="text-[9px] text-amber-700 font-bold mt-0.5">ℹ Journal SHA-256 · Certification tierce NF525/LNE à vérifier avant usage fiscal principal</div>
                </div>
              </div>
            </div>

            <div class="pt-3 border-t border-dashed border-slate-300">
              <div class="bg-orange-600 text-white p-2 rounded-lg font-black text-xs uppercase tracking-wide text-center mb-3">
                VOLET 2 – ATTESTATION DE L'ENTREPRISE UTILISATRICE
              </div>
              <p class="text-[11px] text-slate-600 mb-2">
                <strong>Établissement exploitant :</strong> ${store.name}<br>
                <strong>Adresse d'exploitation :</strong> ${store.address}, ${store.city}<br>
                <strong>Sous-domaine sécurisé :</strong> ${store.slug}.allonssy.com<br>
                <strong>Numéro SIRET client :</strong> ${royalFood ? '928 345 812 00018' : '—'}<br>
                <strong>Date de début d'utilisation :</strong> ${royalFood ? '22 Novembre 2026' : '—'}
              </p>
              
              <div class="p-3 bg-amber-50/60 rounded-xl border border-amber-200 text-[10px] text-slate-700 space-y-1">
                <p>
                  L'entreprise utilisatrice certifie utiliser le logiciel Allonssy Restaurant POS (v1.0.0) édité par TRADISTER SAS pour l'enregistrement de l'ensemble des encaissements de ses clients particuliers.
                </p>
                <p class="text-slate-500 italic">
                  Ce document (Volet 1 et Volet 2) doit être conservé dans l'établissement et être présenté immédiatement à toute réquisition des agents de l'administration fiscale (Article L. 80 O du LPF).
                </p>
              </div>

              <div class="flex justify-between items-end text-[10px] pt-2">
                <div>
                  <p>Signature et cachet du restaurateur :</p>
                  <div class="w-36 h-12 border border-dashed border-slate-300 rounded mt-1 flex items-center justify-center text-[9px] text-slate-400">
                    Cachet & Signature
                  </div>
                </div>
                <div class="text-right">
                  <span class="font-bold text-slate-900">Statut Conformité DGFiP</span>
                  <div class="text-[10px] text-emerald-600 font-bold mt-1">✓ Conforme Art. 286 CGI</div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="flex items-center space-x-2 pt-2 border-t border-slate-100 shrink-0">
          <button id="print-tax-cert-btn" class="flex-1 bg-slate-900 hover:bg-black text-white font-bold py-2.5 rounded-xl text-xs flex items-center justify-center space-x-1.5 shadow transition-transform active:scale-95">
            <span>🖨️ Imprimer l'Attestation Officielle</span>
          </button>
          <button id="close-tax-cert-btn-2" class="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs">
            Fermer
          </button>
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    modal.querySelector('#close-tax-cert-modal')?.addEventListener('click', () => modal.remove());
    modal.querySelector('#close-tax-cert-btn-2')?.addEventListener('click', () => modal.remove());
    modal.querySelector('#print-tax-cert-btn')?.addEventListener('click', () => {
      printElementContent('tax-cert-content', `Attestation_Fiscale_Allonssy_POS_${store.slug}`);
    });
  }

  // Official Technical File Modal (Article L. 80 O LPF & Art. 286 I-3° bis CGI)
  function openTechDossierModal() {
    let modal = document.getElementById('tech-dossier-modal');
    if (modal) modal.remove();

    modal = document.createElement('div');
    modal.id = 'tech-dossier-modal';
    modal.className = 'fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4 animate-fade-in';
    modal.innerHTML = `
      <div class="bg-white w-full max-w-2xl rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 shadow-2xl flex flex-col max-h-[92vh] overflow-hidden safe-bottom">
        <div class="w-10 h-1 bg-slate-300 rounded-full mx-auto mb-2 sm:hidden shrink-0"></div>
        <div class="flex justify-between items-center pb-2 border-b border-slate-100 shrink-0">
          <div class="flex items-center space-x-2">
            <span class="text-base">📄</span>
            <h3 class="font-black text-slate-900 text-sm">Dossier Technique de Conformité (DGFiP)</h3>
          </div>
          <button id="close-tech-dossier-modal" class="p-1 text-slate-400 hover:text-slate-600">✕</button>
        </div>

        <div class="flex-1 overflow-y-auto my-3 p-4 bg-slate-50 rounded-2xl border border-slate-200">
          <div id="tech-dossier-content" class="bg-white p-6 rounded-xl border border-slate-200 text-xs text-slate-800 leading-relaxed space-y-4 shadow-sm font-sans">
            <div class="text-center pb-3 border-b border-slate-200 space-y-1">
              <div class="font-black text-sm tracking-wider uppercase text-slate-900">DOSSIER TECHNIQUE D'HOMOLOGATION FISCALE</div>
              <div class="text-[10px] text-slate-500 font-semibold uppercase">Système de Caisse Sécurisé – Article 286, I-3° bis du CGI</div>
              <div class="text-[10px] text-orange-600 font-bold">Réf. Doctrine BOFiP BOI-TVA-DECLA-30-10-30 & Article L. 80 O du LPF</div>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11px] bg-slate-50 p-3 rounded-xl border border-slate-200">
              <div>
                <strong class="text-slate-900">Éditeur :</strong> TRADISTER SAS<br>
                <strong class="text-slate-900">SIRET :</strong> 988 318 945 00017<br>
                <strong class="text-slate-900">Siège :</strong> 11 Rue du Château d'Eau, 91130 Ris-Orangis<br>
                <strong class="text-slate-900">Dirigeant :</strong> Bisma KASHIF, Président
              </div>
              <div>
                <strong class="text-slate-900">Logiciel :</strong> Allonssy Restaurant POS<br>
                <strong class="text-slate-900">Version :</strong> 1.0.0 (Production)<br>
                <strong class="text-slate-900">Établissement :</strong> ${store.name}<br>
                <strong class="text-slate-900">Sous-domaine :</strong> ${store.slug}.allonssy.com
              </div>
            </div>

            <div class="space-y-3">
              <div>
                <h4 class="font-black text-slate-900 text-xs uppercase text-orange-600">1. Inaltérabilité des Écritures</h4>
                <p class="text-[11px] text-slate-600 text-justify">
                  Le système interdit formellement la suppression ou la modification discrète de règlements encaissés via un verrouillage au niveau du moteur de base de données PostgreSQL (<code>trg_guard_order_inalterability</code>). Toute tentative de DELETE sur un ticket payé lève une exception SQL bloquante. Tout remboursement ou correction s'effectue obligatoirement sous forme d'un avoir lié (<code>is_refund = TRUE</code>).
                </p>
              </div>

              <div>
                <h4 class="font-black text-slate-900 text-xs uppercase text-orange-600">2. Sécurisation & Chaînage Cryptographique</h4>
                <p class="text-[11px] text-slate-600 text-justify">
                  Chaque ticket est scellé à l'encaissement via une empreinte cryptographique SHA-256 (<code>trg_seal_order_trigger</code>). Le calcul intègre les identifiants, montants, ventilations TVA (10% et 5.5%), horodatage et la signature du ticket précédent (<code>previous_signature_hash</code>), formant une chaîne séquentielle continue et infalsifiable.
                </p>
              </div>

              <div>
                <h4 class="font-black text-slate-900 text-xs uppercase text-orange-600">3. Conservation & Clôture Z (Grand Total Perpétuel)</h4>
                <p class="text-[11px] text-slate-600 text-justify">
                  À la fin de chaque journée de vente, la fonction <code>close_daily_z_report</code> consolide les encaissements par moyen de paiement et incrémente le <strong>Grand Total Perpétuel (GTP)</strong>. Ce compteur est strictement cumulatif et non réinitialisable, garantissant une cohérence permanente entre le tiroir-caisse et la comptabilité.
                </p>
              </div>

              <div>
                <h4 class="font-black text-slate-900 text-xs uppercase text-orange-600">4. Archivage & Contrôle Fiscal (Art. L. 80 O LPF)</h4>
                <p class="text-[11px] text-slate-600 text-justify">
                  La fonction <code>get_fiscal_audit_data</code> exporte en un clic l'intégralité du journal d'audit scellé pour remise immédiate aux inspecteurs des impôts. Les archives sont sauvegardées automatiquement chaque nuit sur serveur dédié et conservées pendant <strong>6 années</strong> conformément à l'article L. 102 B du Livre des procédures fiscales.
                </p>
              </div>
            </div>

            <div class="pt-3 border-t border-slate-200 flex justify-between items-center text-[10px] text-slate-500">
              <span>Document interne d'homologation – TRADISTER SAS</span>
              <span class="text-emerald-600 font-bold">✓ Homologation Active v1.0.0</span>
            </div>
          </div>
        </div>

        <div class="flex items-center space-x-2 pt-2 border-t border-slate-100 shrink-0">
          <button id="print-tech-dossier-btn" class="flex-1 bg-slate-900 hover:bg-black text-white font-bold py-2.5 rounded-xl text-xs flex items-center justify-center space-x-1.5 shadow transition-transform active:scale-95">
            <span>🖨️ Imprimer le Dossier Technique</span>
          </button>
          <button id="close-tech-dossier-btn-2" class="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl text-xs">
            Fermer
          </button>
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    modal.querySelector('#close-tech-dossier-modal')?.addEventListener('click', () => modal.remove());
    modal.querySelector('#close-tech-dossier-btn-2')?.addEventListener('click', () => modal.remove());
    modal.querySelector('#print-tech-dossier-btn')?.addEventListener('click', () => {
      printElementContent('tech-dossier-content', `Dossier_Technique_Conformite_DGFiP_${store.slug}`);
    });
  }

  if (demo) { isUnlocked = true; return initPos(); }
  if(store.is_test_mode||supabase.liveOwner){
    return restoreOwnerSession().then(ok=>{
      if(!ok){container.textContent='Accès refusé · Access denied';return;}
      isUnlocked=true;
      return initPos();
    });
  }
  renderPinLock();
}
