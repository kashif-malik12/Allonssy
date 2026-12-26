import { mountStorefrontExtras, trackStoreEvent, getSavedUtm } from './storefront_enhancer.js?v=market2';
import { tileState, mountTiles, variantTile } from './variant_tiles.js';
import { catalogEntriesByName } from './catalog_sort.js';

import { t, getLang, setLang } from './i18n.js';

import { bindStorefrontCategories, renderStorefront } from './storefront.js?v=shopify1';

export function renderMenuView(container, store, categories, items, supabase, demoCart=[]) {
  let currentLang = getLang();
  localStorage.removeItem(`allonssy_cart_${store.id}`);
  let cart = store.demo ? demoCart : JSON.parse(localStorage.getItem(`allonssy_cart_v2_${store.id}`) || '[]');
  let customizerItem = null;
  let customizerSteps = [];
  let selectedSize = null;
  let selectedSizeUpgrade = null;
  let selectedSecondary = null;
  let selectedStepChoices = {}; // { [stepIdx]: Array<{ name, price, include_free, upgrade }> }
  let itemNote = '';
  let itemQty = 1;
  let isCartOpen = false;
  let activeOrder = null;
  let appliedPromo = null;
  let pickupSlots = [];
  let pickupSlotsLoaded = false;
  let selectedSlotIso = '';
  let selectedPaymentPref = 'at_pickup';
  let promoInputCode = getSavedUtm().promo || '';
  let promoFeedback = '';
  let orderTrackingTimer = null;
  let isSubmitting = false;
  const pickupMinutes = Number(store.estimated_pickup_minutes);
  const pickupDefault = pickupMinutes > 0 ? `Dès que possible (~${pickupMinutes} min)` : "Dès que possible";

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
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

  function saveCart() {
    if(!store.demo) localStorage.setItem(`allonssy_cart_v2_${store.id}`, JSON.stringify(cart));
    
    renderCartBar();
    if (isCartOpen) renderCartDrawer();
  }

  function getCartTotal() {
    return cart.reduce((sum, line) => sum + (line.unit_price * line.quantity), 0);
  }

  function getCartItemCount() {
    return cart.reduce((sum, line) => sum + line.quantity, 0);
  }

  function cleanUpgradesList(list) {
    if (!Array.isArray(list)) return [];
    return list
      .map(u => ({ name: String(u?.name || '').trim(), price: Number(u?.price ?? 0) }))
      .filter(u => u.name.length > 0 && Number.isFinite(u.price) && u.price >= 0);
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

  function openCustomizer(item) {
    customizerItem = item;
    customizerSteps = getItemSteps(item);
    itemQty = 1;
    itemNote = '';
    selectedStepChoices = {};
    selectedSizeUpgrade = null;

    // Default size
    if (item.sizes && item.sizes.length > 0) {
      selectedSize = item.sizes[0];
    } else {
      selectedSize = null;
    }

    // Default secondary variation
    const secOpts = item.secondary_variation?.options;
    if (Array.isArray(secOpts) && secOpts.length > 0) {
      selectedSecondary = secOpts[0];
    } else {
      selectedSecondary = null;
    }

    // Auto-select first option for required single-choice steps (or legacy base_sauces)
    customizerSteps.forEach((step, idx) => {
      if ((step.required || step.id === 'legacy_sauce') && step.type === 'single' && step.options && step.options.length > 0) {
        const firstOpt = step.options[0];
        selectedStepChoices[idx] = [{ name: firstOpt.name, price: Number(firstOpt.price || 0), include_free: firstOpt.include_free !== false, upgrade: null }];
      } else {
        selectedStepChoices[idx] = [];
      }
    });

    renderCustomizerModal();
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

  function getStepsExtrasTotal() {
    let sum = 0;
    customizerSteps.forEach((step, idx) => {
      sum += calculateStepCost(step, selectedStepChoices[idx] || []);
    });
    return sum;
  }

  function calculateModalPrice() {
    if (!customizerItem) return 0;
    const base = (selectedSize ? Number(selectedSize.price) : Number(customizerItem.price))
      + (selectedSizeUpgrade ? Math.max(0, Number(selectedSizeUpgrade.price || 0)) : 0);
    const sec = selectedSecondary ? Number(selectedSecondary.price || 0) : 0;
    return (base + sec + getStepsExtrasTotal()) * itemQty;
  }

  function addToCart() {
    if (!customizerItem) return;

    // Validate required steps
    for (let i = 0; i < customizerSteps.length; i++) {
      const step = customizerSteps[i];
      if (step.required && (!selectedStepChoices[i] || selectedStepChoices[i].length === 0)) {
        const missing = document.querySelector('#customizer-modal [data-tile="'+i+'"]');
        if (missing) missing.open = true;
        alert(currentLang === 'en' ? `Please select an option for "${step.title}".` : `Veuillez choisir une option pour "${step.title}".`);
        return;
      }
    }

    const basePrice = (selectedSize ? Number(selectedSize.price) : Number(customizerItem.price))
      + (selectedSizeUpgrade ? Math.max(0, Number(selectedSizeUpgrade.price || 0)) : 0);
    const secPrice = selectedSecondary ? Number(selectedSecondary.price || 0) : 0;
    const unitPrice = basePrice + secPrice + getStepsExtrasTotal();

    const selectedOptions = [];
    let legacySauce = null;
    const legacyExtras = [];

    customizerSteps.forEach((step, idx) => {
      const picks = selectedStepChoices[idx] || [];
      if (picks.length > 0) {
        const stepCost = calculateStepCost(step, picks);
        const formattedChoices = picks.map(p => ({
          name: formatPickLabel(p),
          base_name: p.name,
          price: Number(p.price || 0),
          include_free: p.include_free !== false,
          ...(p.upgrade ? { upgrade: { name: p.upgrade.name, price: Number(p.upgrade.price || 0) } } : {})
        }));
        selectedOptions.push({
          step: step.title,
          choices: formattedChoices,
          extra_surcharge: stepCost
        });
        if (step.id === 'legacy_sauce') {
          legacySauce = formattedChoices[0].name;
        } else if (step.id === 'legacy_extras') {
          formattedChoices.forEach(p => legacyExtras.push({ name: p.name, price: Number(p.price || 0) }));
        }
      }
    });

    const cartLine = {
      id: Math.random().toString(36).substring(2, 9),
      item_id: customizerItem.id,
      name: customizerItem.name,
      selected_size: formatSelectedSizeLabel(selectedSize, selectedSizeUpgrade, customizerItem.sizes?.length === 1),
      selected_secondary: selectedSecondary ? selectedSecondary.name : null,
      selected_secondary_title: customizerItem.secondary_variation?.title || null,
      selected_sauce: legacySauce,
      selected_extras: legacyExtras,
      selected_options: selectedOptions,
      unit_price: unitPrice,
      quantity: itemQty,
      notes: itemNote.trim() || null
    };

    cart.push(cartLine);
    saveCart();
    closeCustomizer();
  }

  function closeCustomizer() {
    customizerItem = null;
    customizerSteps = [];
    const modal = document.getElementById('customizer-modal');
    if (modal) modal.remove();
  }

  function renderCustomizerModal() {
    let existing = document.getElementById('customizer-modal');
    const previousTiles = tileState(existing);
    if (existing) existing.remove();

    if (!customizerItem) return;

    const modal = document.createElement('div');
    modal.id = 'customizer-modal';
    modal.className = 'fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4 animate-fade-in';

    const currentPrice = calculateModalPrice();
    const hasSizes = customizerItem.sizes && customizerItem.sizes.length > 0;
    const showSizeGrid = hasSizes && customizerItem.sizes.length > 1;
    const activeSizeUpgrades = cleanUpgradesList(selectedSize?.upgrades);
    const sizeSummaryLabel = formatSelectedSizeLabel(selectedSize, selectedSizeUpgrade, customizerItem.sizes?.length === 1);
    const sizeSummaryPicks = sizeSummaryLabel ? [{ name: sizeSummaryLabel }] : [];
    const sizeGridCols = hasSizes
      ? (customizerItem.sizes.length === 1 ? 'grid-cols-1' : customizerItem.sizes.length === 2 ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3')
      : 'grid-cols-1';
    const secVar = customizerItem.secondary_variation;
    const hasSecondary = secVar && Array.isArray(secVar.options) && secVar.options.length > 0;
    const secGridCols = hasSecondary
      ? (secVar.options.length === 1 ? 'grid-cols-1' : secVar.options.length === 2 ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3')
      : 'grid-cols-1';

    modal.innerHTML = `
      <div class="bg-white w-full max-w-lg rounded-t-3xl sm:rounded-3xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl safe-bottom">
        <div class="w-10 h-1 bg-slate-300 rounded-full mx-auto mt-2.5 mb-1 sm:hidden shrink-0"></div>
        <!-- Header -->
        <div class="border-b border-slate-100 bg-slate-50/70 shrink-0">
          ${customizerItem.image_url ? `
            <div class="w-full h-44 sm:h-52 overflow-hidden bg-slate-200">
              <img src="${escapeHtml(customizerItem.image_url)}" alt="${escapeHtml(customizerItem.name)}" class="w-full h-full object-cover">
            </div>
          ` : ''}
          <div class="p-4 sm:p-5 flex items-start justify-between">
            <div class="pr-3">
              <h3 class="text-lg sm:text-xl font-black text-slate-900 leading-tight">${escapeHtml(customizerItem.name)}</h3>
              ${customizerItem.description ? `<p class="text-xs text-slate-500 mt-1 line-clamp-2 leading-relaxed">${escapeHtml(customizerItem.description)}</p>` : ''}
            </div>
            <button id="close-modal-btn" class="p-2 text-slate-400 hover:text-slate-700 bg-white rounded-full shadow-sm border border-slate-200 shrink-0">
              <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/></svg>
            </button>
          </div>
        </div>

        <!-- Options Body -->
        <div data-options-body class="p-5 overflow-y-auto space-y-3 flex-1 text-sm">
          <!-- Size / Variation Selector -->
          ${showSizeGrid || activeSizeUpgrades.length > 0 ? `
              ${variantTile('size', showSizeGrid ? (currentLang==='en'?'Size':'Format') : 'Upgrade', sizeSummaryPicks, 'Standard', Number(selectedSizeUpgrade?.price || 0), null, escapeHtml)}
              ${showSizeGrid ? `
                <div class="grid ${sizeGridCols} gap-2.5">
                  ${catalogEntriesByName(customizerItem.sizes).map(([idx, s]) => {
                    const sUps = cleanUpgradesList(s.upgrades);
                    return `
                    <button type="button" data-size-idx="${idx}" class="size-btn p-3 rounded-xl border text-left transition-all ${selectedSize?.name === s.name ? 'border-orange-500 bg-orange-50/60 ring-2 ring-orange-500/20' : 'border-slate-200 hover:border-slate-300'}">
                      <div class="font-bold text-slate-900">${escapeHtml(s.name)}</div>
                      <div class="flex items-center justify-between gap-1 mt-1">
                        <span class="text-xs text-slate-600 font-semibold">${Number(s.price).toFixed(2)} €</span>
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
                  <button type="button" data-size-up-idx="" class="size-up-btn px-2.5 py-1.5 rounded-lg border text-xs font-bold transition-all ${!selectedSizeUpgrade ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'}">
                    ${currentLang === 'en' ? 'Base (incl.)' : 'Normal (incl.)'}
                  </button>
                  ${activeSizeUpgrades.map((u, uIdx) => {
                    const active = selectedSizeUpgrade?.name === u.name;
                    return `<button type="button" data-size-up-idx="${uIdx}" class="size-up-btn px-2.5 py-1.5 rounded-lg border text-xs font-bold transition-all ${active ? 'bg-amber-500 text-white border-amber-500 shadow-sm' : 'bg-amber-50 text-amber-900 border-amber-200 hover:border-amber-400'}">
                      ${escapeHtml(u.name)} <span class="${active ? 'text-amber-100' : 'text-amber-700'}">+${u.price.toFixed(2)} €</span>
                    </button>`;
                  }).join('')}
                </div>
              ` : ''}
              </div></details>
          ` : ''}

          <!-- Secondary Variation Selector (e.g. Seul / Avec Boisson / Frites + Boisson) -->
          ${hasSecondary ? `
              ${variantTile('secondary',secVar.title || 'Options',selectedSecondary?[selectedSecondary]:[], '',Number(selectedSecondary?.price||0),null,escapeHtml)}
              <div class="grid ${secGridCols} gap-2.5">
                ${catalogEntriesByName(secVar.options).map(([idx, opt]) => {
                  const p = Number(opt.price || 0);
                  return `
                    <button type="button" data-sec-idx="${idx}" class="sec-btn p-3 rounded-xl border text-left transition-all ${selectedSecondary?.name === opt.name ? 'border-orange-500 bg-orange-50/60 ring-2 ring-orange-500/20' : 'border-slate-200 hover:border-slate-300'}">
                      <div class="font-bold text-slate-900 text-xs sm:text-sm">${escapeHtml(opt.name)}</div>
                      <div class="text-xs font-semibold mt-1 ${p > 0 ? 'text-orange-600' : 'text-emerald-600'}">${p > 0 ? `+${p.toFixed(2)} €` : (currentLang === 'en' ? 'Included' : 'Inclus')}</div>
                    </button>
                  `;
                }).join('')}
              </div>
              </div></details>
          ` : ''}

          <!-- Dynamic Steps (Sauce, Fries, Supplements, Custom...) -->
          ${customizerSteps.map((step,stepIdx) => {
            const currentPicks = selectedStepChoices[stepIdx] || [];
            const displayPicks = currentPicks.map(p => ({ ...p, name: formatPickLabel(p) }));
            const isSingle = step.type === 'single';
            const freeCount = Math.max(0, Number(step.free_count || 0));
            const freePicksCount = currentPicks.filter(p => p.include_free !== false).length;
            const freeRemaining = Math.max(0, freeCount - freePicksCount);
            const stepCost = calculateStepCost(step, currentPicks);
            const freePicks = currentPicks.filter(pick => pick.include_free !== false).slice(0, freeCount);
            const selectedWithUpgrades = currentPicks
              .map(p => {
                const oIdx = (step.options || []).findIndex(o => o.name === p.name);
                const ups = cleanUpgradesList(step.options?.[oIdx]?.upgrades);
                return ups.length ? { pick: p, oIdx, ups } : null;
              })
              .filter(Boolean);
            return `
                ${variantTile(stepIdx, step.title, displayPicks,
                    [step.required ? (currentLang==='en'?'Required':'Obligatoire') : (currentLang==='en'?'Optional':'Facultatif'),
                     freeCount ? freeCount + (currentLang==='en'?' free':' inclus') : step.options.length + (currentLang==='en'?' choices':' choix')].join(' · '),
                    stepCost,step.image_url || step.options.find(o=>o.image_url)?.image_url,escapeHtml)}
                ${freeCount > 0 ? `
                  <div class="mb-2 text-[11px] font-semibold flex items-center justify-between px-2.5 py-1.5 rounded-lg ${stepCost > 0 ? 'bg-orange-50 text-orange-800 border border-orange-200' : 'bg-emerald-50 text-emerald-800 border border-emerald-200'}">
                    <span>
                      ${currentLang === 'en' ? `${freeCount} free included (extra priced per item)` : `${freeCount} gratuit${freeCount > 1 ? 's' : ''} inclus (suppl. au tarif de l'option)`}
                    </span>
                    ${currentPicks.length > 0 ? `
                      <span>${stepCost > 0 ? `+${stepCost.toFixed(2)} €` : (currentLang === 'en' ? `${Math.min(freePicksCount, freeCount)}/${freeCount} free` : `${Math.min(freePicksCount, freeCount)}/${freeCount} gratuit`)}</span>
                    ` : ''}
                  </div>
                ` : ''}

                ${isSingle ? `
                  <div class="grid grid-cols-2 gap-2">
                    ${catalogEntriesByName(step.options || []).map(([optIdx, opt]) => {
                      const isSelected = currentPicks.some(p => p.name === opt.name);
                      const optPrice = Number(opt.price || 0);
                      const isFreeEligible = opt.include_free !== false && freeCount > 0;
                      const priceLabel = isFreeEligible
                        ? (currentLang === 'en' ? 'Free' : 'Gratuit')
                        : (optPrice > 0 ? `+${optPrice.toFixed(2)}€` : (currentLang === 'en' ? 'Incl.' : 'Inclus'));
                      return `
                        <button type="button" data-step-idx="${stepIdx}" data-opt-idx="${optIdx}" class="step-single-btn p-3 rounded-xl border text-left transition-all flex items-center justify-between gap-2 ${isSelected ? 'border-orange-500 bg-orange-50/70 text-orange-950 ring-2 ring-orange-500/20' : 'border-slate-200 text-slate-700 hover:border-slate-300'}">
                          ${opt.image_url ? `<img alt="" class="w-8 h-8 object-cover rounded-lg shrink-0" src="${escapeHtml(opt.image_url)}">` : ''}<span class="font-semibold text-xs sm:text-sm truncate">${escapeHtml(opt.name)}</span>
                          <span class="text-xs font-bold shrink-0 ${isFreeEligible ? 'text-emerald-600' : optPrice > 0 ? 'text-orange-600' : 'text-slate-400'}">${priceLabel}</span>
                        </button>
                      `;
                    }).join('')}
                  </div>
                ` : `
                  <div class="space-y-2">
                    ${catalogEntriesByName(step.options || []).map(([optIdx, opt]) => {
                      const isChecked = currentPicks.some(p => p.name === opt.name);
                      const optUps = cleanUpgradesList(opt.upgrades);
                      const optPrice = Number(opt.price || 0);
                      const isFreeEligible = opt.include_free !== false && freeCount > 0;
                      const coveredByFree = freePicks.some(pick => pick.name === opt.name);
                      const showAsFree = isFreeEligible && (coveredByFree || (!isChecked && freeRemaining > 0));
                      const badgeText = showAsFree
                        ? (currentLang === 'en' ? 'Free' : 'Gratuit')
                        : (optPrice > 0 ? `+${optPrice.toFixed(2)} €` : (currentLang === 'en' ? 'Free' : 'Inclus'));
                      return `
                        <label class="flex items-center justify-between p-3 rounded-xl border ${isChecked ? 'border-orange-500 bg-orange-50/40' : 'border-slate-200 hover:border-slate-300'} cursor-pointer">
                          <div class="flex items-center space-x-3">
                            <input type="checkbox" data-step-idx="${stepIdx}" data-opt-idx="${optIdx}" class="step-multi-cb w-4 h-4 text-orange-600 rounded border-slate-300 focus:ring-orange-500" ${isChecked ? 'checked' : ''}>
                            ${opt.image_url ? `<img alt="" class="w-8 h-8 object-cover rounded-lg shrink-0" src="${escapeHtml(opt.image_url)}">` : ''}<span><span class="font-medium text-slate-800 block">${escapeHtml(opt.name)}</span>${optUps.length ? `<span class="text-[10px] font-bold text-amber-700 block">↳ +${escapeHtml(optUps.map(u=>u.name).join('/'))}</span>` : ''}</span>
                          </div>
                          <span class="font-semibold ${showAsFree ? 'text-emerald-600' : optPrice > 0 ? 'text-orange-600' : 'text-slate-400'}">${badgeText}</span>
                        </label>
                      `;
                    }).join('')}
                  </div>
                `}
                ${selectedWithUpgrades.map(({ pick, oIdx, ups }) => `
                  <div class="mt-2 pt-2 border-t border-amber-200/70 flex flex-wrap items-center gap-1.5 bg-amber-50/50 rounded-xl p-2">
                    <span class="text-[11px] font-extrabold text-amber-900 mr-1">↳ ${escapeHtml(pick.name)} :</span>
                    <button type="button" data-opt-up="${stepIdx}:${oIdx}:" class="opt-up-btn px-2 py-1 rounded-lg border text-[11px] font-bold transition-all ${!pick.upgrade ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'}">
                      Normal
                    </button>
                    ${ups.map((u, uIdx) => {
                      const active = pick.upgrade?.name === u.name;
                      return `<button type="button" data-opt-up="${stepIdx}:${oIdx}:${uIdx}" class="opt-up-btn px-2 py-1 rounded-lg border text-[11px] font-bold transition-all ${active ? 'bg-amber-500 text-white border-amber-500 shadow-sm' : 'bg-white text-amber-900 border-amber-200 hover:border-amber-400'}">
                        ${escapeHtml(u.name)} <span class="${active ? 'text-amber-100' : 'text-amber-700'}">+${u.price.toFixed(2)} €</span>
                      </button>`;
                    }).join('')}
                  </div>
                `).join('')}
              </div></details>
            `;
          }).join('')}

          <!-- Special Note -->
          <div>
            <label class="block font-bold text-slate-900 mb-2">${currentLang === 'en' ? 'Special instructions' : 'Instructions spéciales'}</label>
            <input type="text" id="item-note-input" placeholder="Ex: Sans oignons, bien cuit..." value="${escapeHtml(itemNote)}" class="w-full px-4 py-2.5 rounded-xl border border-slate-200 focus:ring-2 focus:ring-orange-500 focus:border-orange-500 text-sm">
          </div>
        </div>

        <!-- Footer / Add to Cart -->
        <div class="p-4 border-t border-slate-100 bg-slate-50 flex items-center justify-between gap-4">
          <div class="flex items-center border border-slate-200 rounded-xl bg-white shadow-sm overflow-hidden">
            <button id="qty-minus" class="px-3 py-2 text-slate-600 hover:bg-slate-100 font-bold text-base">-</button>
            <span id="qty-display" class="px-3 font-bold text-slate-800">${itemQty}</span>
            <button id="qty-plus" class="px-3 py-2 text-slate-600 hover:bg-slate-100 font-bold text-base">+</button>
          </div>

          <button id="add-to-cart-btn" class="flex-1 bg-orange-600 hover:bg-orange-700 text-white font-bold py-3.5 px-6 rounded-xl shadow-lg shadow-orange-600/25 flex items-center justify-between transition-transform active:scale-[0.98]">
            <span>${currentLang === 'en' ? 'Add to cart' : 'Ajouter au panier'}</span>
            <span id="modal-price-display">${currentPrice.toFixed(2)} €</span>
          </button>
        </div>
      </div>
    `;

    document.body.appendChild(modal);
    mountTiles(modal,previousTiles);

    // Event bindings
    modal.querySelector('#close-modal-btn').addEventListener('click', closeCustomizer);
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeCustomizer();
    });

    // Size selection
    modal.querySelectorAll('.size-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-size-idx'));
        selectedSize = customizerItem.sizes[idx];
        selectedSizeUpgrade = null;
        renderCustomizerModal();
      });
    });

    // Size upgrade selection
    modal.querySelectorAll('.size-up-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const val = btn.getAttribute('data-size-up-idx');
        const ups = cleanUpgradesList(selectedSize?.upgrades);
        selectedSizeUpgrade = val === '' ? null : (ups[Number(val)] || null);
        renderCustomizerModal();
      });
    });

    // Secondary variation selection
    modal.querySelectorAll('.sec-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-sec-idx'));
        selectedSecondary = customizerItem.secondary_variation.options[idx];
        renderCustomizerModal();
      });
    });

    // Single-choice step buttons
    modal.querySelectorAll('.step-single-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const stepIdx = Number(btn.getAttribute('data-step-idx'));
        const optIdx = Number(btn.getAttribute('data-opt-idx'));
        const step = customizerSteps[stepIdx];
        const opt = step?.options?.[optIdx];
        if (!opt) return;
        const already = (selectedStepChoices[stepIdx] || []).some(p => p.name === opt.name);
        if (already && !step.required) {
          selectedStepChoices[stepIdx] = [];
        } else {
          selectedStepChoices[stepIdx] = [{ name: opt.name, price: Number(opt.price || 0), include_free: opt.include_free !== false, upgrade: null }];
        }
        renderCustomizerModal();
      });
    });

    // Multi-choice step checkboxes
    modal.querySelectorAll('.step-multi-cb').forEach(cb => {
      cb.addEventListener('change', () => {
        const stepIdx = Number(cb.getAttribute('data-step-idx'));
        const optIdx = Number(cb.getAttribute('data-opt-idx'));
        const opt = customizerSteps[stepIdx]?.options?.[optIdx];
        if (!opt) return;
        const list = selectedStepChoices[stepIdx] || [];
        if (cb.checked) {
          selectedStepChoices[stepIdx] = [...list.filter(p => p.name !== opt.name), { name: opt.name, price: Number(opt.price || 0), include_free: opt.include_free !== false, upgrade: null }];
        } else {
          selectedStepChoices[stepIdx] = list.filter(p => p.name !== opt.name);
        }
        renderCustomizerModal();
      });
    });

    // Option upgrade buttons
    modal.querySelectorAll('.opt-up-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const [stepIdx, optIdx, upRaw] = btn.getAttribute('data-opt-up').split(':');
        const opt = customizerSteps[Number(stepIdx)]?.options?.[Number(optIdx)];
        const pick = (selectedStepChoices[Number(stepIdx)] || []).find(p => p.name === opt?.name);
        if (!pick) return;
        const ups = cleanUpgradesList(opt?.upgrades);
        pick.upgrade = upRaw === '' ? null : (ups[Number(upRaw)] || null);
        renderCustomizerModal();
      });
    });

    // Notes
    modal.querySelector('#item-note-input').addEventListener('input', (e) => {
      itemNote = e.target.value;
    });

    // Qty
    modal.querySelector('#qty-minus').addEventListener('click', () => {
      if (itemQty > 1) {
        itemQty--;
        modal.querySelector('#qty-display').innerText = itemQty;
        modal.querySelector('#modal-price-display').innerText = `${calculateModalPrice().toFixed(2)} €`;
      }
    });

    modal.querySelector('#qty-plus').addEventListener('click', () => {
      itemQty++;
      modal.querySelector('#qty-display').innerText = itemQty;
      modal.querySelector('#modal-price-display').innerText = `${calculateModalPrice().toFixed(2)} €`;
    });

    // Confirm Add
    modal.querySelector('#add-to-cart-btn').addEventListener('click', addToCart);
  }

  function renderCartBar() {
    container.querySelector('#storefront-cart-count').textContent = getCartItemCount();
  }

  function renderCartDrawer() {
    let drawer = document.getElementById('cart-drawer');
    if (drawer) drawer.remove();

    if (!isCartOpen) return;

    drawer = document.createElement('div');
    drawer.id = 'cart-drawer';
    drawer.className = 'fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm animate-fade-in';

    const total = getCartTotal();

    if (cart.length === 0) {
      drawer.innerHTML = `<div class="bg-white w-full max-w-md h-full p-6 shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="empty-cart-title">
        <h2 id="empty-cart-title" class="text-xl font-bold">${currentLang === 'en' ? 'Your cart is empty' : 'Votre panier est vide'}</h2>
        <button type="button" class="mt-4 px-4 py-2 bg-slate-900 rounded-md text-white">${currentLang === 'en' ? 'Browse the menu' : 'Voir la carte'}</button>
      </div>`;
      document.body.appendChild(drawer);
      const button = drawer.querySelector('button');
      button.addEventListener('click', () => {
        isCartOpen = false;
        drawer.remove();
        document.getElementById('menu')?.scrollIntoView();
        container.querySelector('#storefront-cart')?.focus({ preventScroll: true });
      });
      button.focus();
      return;
    }

    drawer.innerHTML = `
      <div class="bg-white w-full max-w-md h-full flex flex-col shadow-2xl">
        <!-- Header -->
        <div class="p-5 border-b border-slate-100 flex items-center justify-between">
          <div class="flex items-center space-x-2">
            <h2 class="text-lg font-bold text-slate-900">Mon Panier</h2>
            <span class="text-xs bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full font-bold">${cart.length}</span>
          </div>
          <button id="close-cart-btn" class="p-2 text-slate-400 hover:text-slate-700 rounded-full hover:bg-slate-100">
            <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/></svg>
          </button>
        </div>

        <!-- Items List -->
        <div class="p-5 overflow-y-auto flex-1 space-y-4">
          ${cart.map((line, idx) => `
            <div class="p-3.5 rounded-xl border border-slate-100 bg-slate-50/50 flex flex-col space-y-2">
              <div class="flex justify-between items-start">
                <div>
                  <h4 class="font-bold text-slate-900">${escapeHtml(line.name)}</h4>
                  <div class="text-xs text-slate-500 space-y-0.5 mt-0.5">
                    ${line.selected_size ? `<div>Format: <span class="font-semibold text-slate-700">${escapeHtml(line.selected_size)}</span></div>` : ''}
                    ${line.selected_secondary ? `<div>${escapeHtml(line.selected_secondary_title || 'Formule')}: <span class="font-semibold text-slate-700">${escapeHtml(line.selected_secondary)}</span></div>` : ''}
                    ${line.selected_options && line.selected_options.length > 0
                      ? line.selected_options.map(g => `<div>${escapeHtml(g.step)}: <span class="font-semibold text-slate-700">${g.choices.map(c => escapeHtml(c.name)).join(', ')}${Number(g.extra_surcharge) > 0 ? ` (+${Number(g.extra_surcharge).toFixed(2)}€)` : ''}</span></div>`).join('')
                      : `
                        ${line.selected_sauce ? `<div>Sauce: <span class="font-semibold text-slate-700">${escapeHtml(line.selected_sauce)}</span></div>` : ''}
                        ${line.selected_extras && line.selected_extras.length > 0 ? `<div>Suppléments: ${line.selected_extras.map(e => escapeHtml(e.name)).join(', ')}</div>` : ''}
                      `
                    }
                    ${line.notes ? `<div class="italic text-orange-600 font-medium">"${escapeHtml(line.notes)}"</div>` : ''}
                  </div>
                </div>
                <div class="font-bold text-slate-900">${(line.unit_price * line.quantity).toFixed(2)} €</div>
              </div>

              <!-- Line quantity controls -->
              <div class="flex items-center justify-between pt-1 border-t border-slate-100">
                <button data-remove-idx="${idx}" class="remove-line-btn text-xs text-red-500 hover:text-red-700 font-semibold">Supprimer</button>
                <div class="flex items-center space-x-2 bg-white rounded-lg border border-slate-200 px-2 py-0.5 text-xs">
                  <button data-minus-idx="${idx}" class="minus-line-btn font-bold px-1 text-slate-600">-</button>
                  <span class="font-bold text-slate-800">${line.quantity}</span>
                  <button data-plus-idx="${idx}" class="plus-line-btn font-bold px-1 text-slate-600">+</button>
                </div>
              </div>
            </div>
          `).join('')}

          <!-- Checkout Form -->
          <div class="mt-6 pt-5 border-t border-slate-200 space-y-4">
            <h3 class="font-bold text-slate-900">Coordonnées pour le retrait</h3>
            <div>
              <label class="block text-xs font-semibold text-slate-600 mb-1">Votre Nom & Prénom *</label>
              <input type="text" id="cust-name-input" ${store.demo?'value="Alex Demo" readonly':''} placeholder="Ex: Karim Dupont" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:ring-2 focus:ring-orange-500 text-sm">
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-600 mb-1">Téléphone (pour vous avertir) *</label>
              <input type="tel" id="cust-phone-input" ${store.demo?'value="00 00 00 00 00" readonly':''} placeholder="06 12 34 56 78" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:ring-2 focus:ring-orange-500 text-sm">
            </div>
            <div>
              <label class="block text-xs font-semibold text-slate-600 mb-1">${currentLang === 'en' ? 'Preferred pickup time' : 'Créneau de retrait souhaité'}</label>
              <select id="cust-time-select" class="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 focus:ring-2 focus:ring-orange-500 text-sm bg-white">
                <option value="${escapeHtml(pickupDefault)}" data-iso="">${escapeHtml(pickupDefault)}</option>
                ${pickupSlots.length ? pickupSlots.map(sl => `<option value="${currentLang === 'en' ? 'Pickup at ' : 'Retrait à '}${escapeHtml(sl.label)}" data-iso="${escapeHtml(sl.iso)}" ${selectedSlotIso === sl.iso ? 'selected' : ''} ${sl.available ? '' : 'disabled'}>${escapeHtml(sl.label)}${sl.available ? ` (${Math.max(0, Number(sl.max) - Number(sl.used))} ${currentLang === 'en' ? 'left' : 'dispo'})` : (currentLang === 'en' ? ' (Full)' : ' (Complet)')}</option>`).join('') : `
                <option value="Dans 30 minutes" data-iso="">Dans 30 minutes</option>
                <option value="Dans 45 minutes" data-iso="">Dans 45 minutes</option>
                <option value="Dans 1 heure" data-iso="">Dans 1 heure</option>`}
              </select>
            </div>

            <!-- Cart Upsells -->
            ${(() => {
              const inCart = new Set(cart.map(c => c.item_id));
              const upsells = items.filter(i => i.is_upsell && !inCart.has(i.id)).slice(0, 3);
              if (!upsells.length) return '';
              return `<div class="space-y-2 pt-2 border-t border-slate-100">
                <div class="text-xs font-extrabold text-slate-700">${currentLang === 'en' ? 'Complete your meal' : 'Complétez votre commande'}</div>
                <div class="flex gap-2 overflow-x-auto pb-1">
                  ${upsells.map(u => `<button type="button" data-upsell-id="${escapeHtml(u.id)}" class="shrink-0 flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-left hover:border-orange-400">
                    ${u.image_url ? `<img src="${escapeHtml(u.image_url)}" class="w-9 h-9 rounded-lg object-cover">` : ''}
                    <div><div class="text-[11px] font-bold text-slate-900 max-w-[110px] truncate">${escapeHtml(u.name)}</div><div class="text-[10px] font-extrabold text-orange-600">+${Number(u.price || 0).toFixed(2)} €</div></div>
                  </button>`).join('')}
                </div>
              </div>`;
            })()}

            <!-- Promo Code Input -->
            ${!store.demo ? `<div class="pt-2 border-t border-slate-100 space-y-1.5">
              <label class="block text-xs font-semibold text-slate-600">${currentLang === 'en' ? 'Promo code' : 'Code promo'}</label>
              <div class="flex gap-2">
                <input type="text" id="promo-code-input" value="${escapeHtml(promoInputCode)}" placeholder="WELCOME10" class="flex-1 px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold uppercase">
                <button type="button" id="apply-promo-btn" class="px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold">${currentLang === 'en' ? 'Apply' : 'Appliquer'}</button>
              </div>
              ${promoFeedback ? `<p class="text-[11px] font-bold ${appliedPromo ? 'text-emerald-700' : 'text-red-600'}">${escapeHtml(promoFeedback)}</p>` : ''}
            </div>` : ''}

            <!-- Payment mode selector -->
            ${store.online_payments_enabled && !store.demo ? `
            <div class="space-y-1.5">
              <label class="block text-xs font-semibold text-slate-600">${currentLang === 'en' ? 'Payment method' : 'Mode de paiement'}</label>
              <div class="grid grid-cols-2 gap-2">
                <button type="button" data-pay-pref="at_pickup" class="px-3 py-2.5 rounded-xl border text-xs font-bold ${selectedPaymentPref === 'at_pickup' ? 'border-orange-600 bg-orange-50 text-orange-900' : 'border-slate-200 bg-white text-slate-700'}">🏪 ${currentLang === 'en' ? 'Pay at pickup' : 'Au retrait'}</button>
                <button type="button" data-pay-pref="card_online" class="px-3 py-2.5 rounded-xl border text-xs font-bold ${selectedPaymentPref === 'card_online' ? 'border-orange-600 bg-orange-50 text-orange-900' : 'border-slate-200 bg-white text-slate-700'}">💳 ${currentLang === 'en' ? 'Card online' : 'Carte en ligne'}</button>
              </div>
            </div>` : `
            <div class="p-3 bg-orange-50/70 border border-orange-100 rounded-xl text-xs text-orange-900 flex items-start space-x-2">
              <svg class="w-4 h-4 text-orange-600 mt-0.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
              <span><strong>${currentLang === 'en' ? 'Pay at pickup' : 'Paiement au comptoir'}</strong> : ${currentLang === 'en' ? 'pay directly by cash or card when collecting your order.' : 'vous réglez directement en espèces ou par carte bancaire lors du retrait de votre commande.'}</span>
            </div>`}
          </div>
        </div>

        <!-- Footer -->
        <div class="p-4 border-t border-slate-100 bg-slate-50">
          <div class="flex justify-between items-center mb-3">
            <span class="text-sm font-semibold text-slate-600">Total à régler au retrait :</span>
            <span class="text-xl font-extrabold text-slate-900">${appliedPromo ? `${Math.max(0, total - Number(appliedPromo.discount_amount || 0)).toFixed(2)} € <span class="text-xs font-bold text-emerald-700">(-${Number(appliedPromo.discount_amount || 0).toFixed(2)} €)</span>` : `${total.toFixed(2)} €`}</span>
          </div>

          <button id="submit-order-btn" class="w-full bg-orange-600 hover:bg-orange-700 text-white font-bold py-3.5 px-4 rounded-xl shadow-lg shadow-orange-600/30 flex items-center justify-center space-x-2 transition-transform active:scale-[0.99]">
            <span>Confirmer la commande</span>
            <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M14 5l7 7m0 0l-7 7m7-7H3"/></svg>
          </button>
        </div>
      </div>
    `;

    document.body.appendChild(drawer);

    // Event bindings for drawer
    drawer.querySelectorAll('[data-upsell-id]').forEach(btn => {
      btn.addEventListener('click', () => {
        const up = items.find(i => i.id === btn.dataset.upsellId);
        if (!up) return;
        const unit = Array.isArray(up.sizes) && up.sizes.length ? Number(up.sizes[0].price) : Number(up.price || 0);
        cart.push({ item_id: up.id, name: up.name, size: null, secondary_choice: null, base_sauce: null, extras: [], note: '', quantity: 1, unit_price: unit });
        trackStoreEvent(supabase, store, 'add_to_cart', unit);
        saveCart();
      });
    });
    drawer.querySelector('#promo-code-input')?.addEventListener('input', e => { promoInputCode = e.target.value; });
    drawer.querySelector('#apply-promo-btn')?.addEventListener('click', async () => {
      const code = promoInputCode.trim().toUpperCase();
      if (!code) { appliedPromo = null; promoFeedback = ''; renderCartDrawer(); return; }
      const phone = drawer.querySelector('#cust-phone-input')?.value?.trim() || null;
      const { data: res } = await supabase.rpc('restaurant_validate_promo', { p_store_id: store.id, p_code: code, p_subtotal: total, p_phone: phone });
      if (res?.valid) {
        appliedPromo = res;
        promoFeedback = (currentLang === 'en' ? 'Applied! -' : 'Appliqué ! -') + Number(res.discount_amount).toFixed(2) + ' €';
      } else {
        appliedPromo = null;
        promoFeedback = currentLang === 'en' ? 'Invalid or ineligible promo code.' : 'Code invalide ou conditions non remplies.';
      }
      renderCartDrawer();
    });

    drawer.querySelector('#close-cart-btn').addEventListener('click', () => {
      isCartOpen = false;
      renderCartDrawer();
    });

    drawer.addEventListener('click', (e) => {
      if (e.target === drawer) {
        isCartOpen = false;
        renderCartDrawer();
      }
    });

    drawer.querySelectorAll('.remove-line-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-remove-idx'));
        cart.splice(idx, 1);
        saveCart();
      });
    });

    drawer.querySelectorAll('.minus-line-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-minus-idx'));
        if (cart[idx].quantity > 1) {
          cart[idx].quantity--;
        } else {
          cart.splice(idx, 1);
        }
        saveCart();
      });
    });

    drawer.querySelectorAll('.plus-line-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-plus-idx'));
        cart[idx].quantity++;
        saveCart();
      });
    });

    drawer.querySelector('#cust-time-select')?.addEventListener('change', (e) => {
      const opt = e.target.selectedOptions?.[0];
      selectedSlotIso = opt?.dataset?.iso || '';
    });
    drawer.querySelectorAll('[data-pay-pref]').forEach(btn => {
      btn.addEventListener('click', () => {
        selectedPaymentPref = btn.getAttribute('data-pay-pref') || 'at_pickup';
        renderCartDrawer();
      });
    });
    if (!pickupSlotsLoaded && !store.demo && store.pickup_slots_enabled !== false) {
      pickupSlotsLoaded = true;
      supabase.rpc('restaurant_get_pickup_slots', { p_store_id: store.id, p_lang: currentLang })
        .then(({ data }) => { if (Array.isArray(data) && data.length) { pickupSlots = data; if (isCartOpen) renderCartDrawer(); } })
        .catch(() => {});
    }
    drawer.querySelector('#submit-order-btn').addEventListener('click', submitOrder);
  }

  async function submitOrder() {
    if (isSubmitting || !cart.length || store.accepting_orders === false) return;
    const nameInput = document.getElementById('cust-name-input');
    const phoneInput = document.getElementById('cust-phone-input');
    const timeSelect = document.getElementById('cust-time-select');

    const name = nameInput?.value.trim();
    const phone = phoneInput?.value.trim();
    const pickupTime = timeSelect?.value || pickupDefault;

    if (!name || name.length < 2) {
      alert('Veuillez renseigner votre nom pour le retrait.');
      nameInput?.focus();
      return;
    }

    if (!phone || phone.length < 8) {
      alert('Veuillez renseigner un numéro de téléphone valide.');
      phoneInput?.focus();
      return;
    }

    isSubmitting = true;
    const submitBtn = document.getElementById('submit-order-btn');
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.innerText = 'Envoi de votre commande...';
    }

    try {
      const lines = cart.map(line => ({
        test_mode: !!store.is_test_mode,
        item_id: line.item_id,
        selected_size: line.selected_size,
        selected_secondary: line.selected_secondary || null,
        selected_sauce: line.selected_sauce,
        selected_extras: line.selected_extras || [],
        selected_options: line.selected_options || [],
        quantity: line.quantity,
        unit_price: line.unit_price,
        notes: line.notes
      }));
      let orderData = null, error = null;
      if (!store.demo) {
        const resV2 = await supabase.rpc('restaurant_pickup_submit_v2', {
          p_store_id: store.id, p_name: name, p_phone: phone, p_pickup: pickupTime, p_lines: lines,
          p_promo_code: appliedPromo?.code || null,
          p_pickup_slot_at: selectedSlotIso || null,
          p_payment_preference: selectedPaymentPref || 'at_pickup',
        });
        orderData = resV2.data; error = resV2.error;
      } else {
        const submitFn = appliedPromo?.code ? 'restaurant_pickup_submit_promo' : 'restaurant_pickup_submit';
        const res = await supabase.rpc(submitFn, {
          p_store_id: store.id, p_name: name, p_phone: phone, p_pickup: pickupTime, p_lines: lines,
          ...(appliedPromo?.code ? { p_promo_code: appliedPromo.code } : {})
        });
        orderData = res.data; error = res.error;
      }
      if (error) throw error;

      // Success: clear cart & show confirmation
      cart = [];
      isCartOpen = false;
      saveCart();
      renderCartDrawer();

      const finalVal = Number(orderData?.total_price ?? Math.max(0, total - Number(appliedPromo?.discount_amount || 0)));
      trackStoreEvent(supabase, store, 'order_complete', finalVal);
      appliedPromo = null; promoInputCode = ''; promoFeedback = '';
      const wantedCard = selectedPaymentPref === 'card_online' && store.online_payments_enabled && !store.demo && orderData?.tracking_token;
      activeOrder = { ...orderData, customer_name: name, customer_phone: phone, pickup_time: pickupTime, payment_notice: '' };
      selectedSlotIso = '';
      selectedPaymentPref = 'at_pickup';
      if (wantedCard) {
        try {
          const fnRes = await supabase.functions.invoke('stripe-checkout', {
            body: {
              tracking_token: orderData.tracking_token,
              success_url: `${location.origin}/?order=${orderData.tracking_token}&paid=1`,
              cancel_url: `${location.origin}/?order=${orderData.tracking_token}&paid=0`,
            }
          });
          if (fnRes.data?.url) {
            location.href = fnRes.data.url;
            return;
          }
          activeOrder.payment_notice = currentLang === 'en'
            ? 'Online payment is currently unavailable — your order is confirmed for pay at pickup.'
            : 'Le paiement en ligne est temporairement indisponible — votre commande est confirmée avec règlement au retrait.';
        } catch {
          activeOrder.payment_notice = currentLang === 'en'
            ? 'Online payment is currently unavailable — your order is confirmed for pay at pickup.'
            : 'Le paiement en ligne est temporairement indisponible — votre commande est confirmée avec règlement au retrait.';
        }
      }
      listenToOrder(orderData.id);
      renderOrderTrackingModal();

    } catch (err) {
      if(store.demo&&err?.message==='Demo menu changed'){
        alert(currentLang==='en'?'The menu changed. Review your cart before ordering.':'La carte a changé. Vérifiez le panier avant de commander.');
        renderCartDrawer();return;
      }
      console.error('Order placement failed:', err);
      alert("Une erreur est survenue lors de l'enregistrement de votre commande. Veuillez réessayer.");
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerText = 'Confirmer la commande';
      }
    } finally {
      isSubmitting = false;
    }
  }

  function listenToOrder(orderId) {
    clearInterval(orderTrackingTimer);
    orderTrackingTimer = setInterval(async () => {
      const { data: status, error } = await supabase.rpc('restaurant_pickup_status', {
        p_store_id: store.id, p_order_id: orderId
      });
      if (error || !status || activeOrder?.id !== orderId || orderTrackingTimer === null) return;
      if(store.demo&&status==='reset'){
        clearInterval(orderTrackingTimer);orderTrackingTimer=null;
        activeOrder=null;document.getElementById('order-tracking-modal')?.remove();return;
      }
      if (status !== activeOrder.status) {
        activeOrder.status = status;
        renderOrderTrackingModal();
      }
      if (['completed', 'cancelled'].includes(status)) {
        clearInterval(orderTrackingTimer);
        orderTrackingTimer = null;
      }
    }, store.demo?1800:5000);
  }

  function renderOrderTrackingModal() {
    let existing = document.getElementById('order-tracking-modal');
    if (existing) existing.remove();

    if (!activeOrder) return;

    const modal = document.createElement('div');
    modal.id = 'order-tracking-modal';
    modal.className = 'fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 animate-fade-in';

    const statusMap = {
      received: {
        label: 'Reçue en cuisine',
        desc: 'Le restaurant a bien reçu votre commande et va la préparer.',
        badge: 'bg-amber-100 text-amber-900 border-amber-200',
        dot: 'bg-amber-500 animate-pulse'
      },
      preparing: {
        label: 'En préparation au four',
        desc: 'Votre pizza est en cours de cuisson !',
        badge: 'bg-blue-100 text-blue-900 border-blue-200',
        dot: 'bg-blue-500 animate-pulse'
      },
      ready: {
        label: 'Prête ! Vous pouvez la retirer',
        desc: 'Votre commande est prête et vous attend au comptoir.',
        badge: 'bg-green-100 text-green-900 border-green-200',
        dot: 'bg-green-500'
      },
      completed: {
        label: 'Terminée & Récupérée',
        desc: 'Merci pour votre confiance et bon appétit !',
        badge: 'bg-slate-100 text-slate-800 border-slate-200',
        dot: 'bg-slate-500'
      }
    };

    if(store.demo){
      const descriptions=currentLang==='en'
        ? ['Demo order received','Preparing your demo order','Demo order ready','Demo complete']
        : ['Commande démo reçue','Préparation en cours','Commande démo prête','Démo terminée'];
      ['received','preparing','ready','completed'].forEach((key,i)=>{
        statusMap[key].label=descriptions[i];
        statusMap[key].desc=supabase.pair.guest?(currentLang==='en'?'Demo only. No real order was placed.':'Démonstration uniquement. Aucune commande réelle.') : currentLang==='en'?'Connected to the demo POS. No real order was placed.':'Reliée à la caisse de démo. Aucune commande réelle.';
      });
    }
    const st = statusMap[activeOrder.status] || statusMap.received;
    const revUrl = store.marketing_config?.reviews?.enabled && /^https?:\/\//.test(store.marketing_config?.reviews?.google_review_url || '')
      ? store.marketing_config.reviews.google_review_url : null;
    if (activeOrder.status === 'completed' && revUrl) {
      st.desc += ` <a href="${escapeHtml(revUrl)}" target="_blank" rel="noopener noreferrer" class="underline font-bold text-teal-700">${currentLang === 'en' ? 'Rate us on Google ★' : 'Laissez-nous un avis Google ★'}</a>`;
    }

    modal.innerHTML = `
      <div class="bg-white w-full max-w-md rounded-3xl overflow-hidden shadow-2xl p-6 text-center space-y-6">
        <div class="w-16 h-16 bg-orange-100 text-orange-600 rounded-full flex items-center justify-center mx-auto shadow-inner">
          <svg class="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"/></svg>
        </div>

        <div>
          ${store.is_test_mode ? `<div class="inline-block bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-black px-2.5 py-0.5 rounded-full mb-2">🧪 MODE TEST (FICTIF)</div>` : ''}
          <span class="block text-xs uppercase tracking-wider font-extrabold text-slate-400">Numéro de Commande</span>
          <div class="text-4xl font-black text-slate-900 tracking-tight mt-1">#${activeOrder.daily_number == null ? activeOrder.order_number : String(activeOrder.daily_number).padStart(3, '0')}</div>
        </div>

        <!-- Status Card -->
        <div class="p-4 rounded-2xl border ${st.badge} text-left">
          <div class="flex items-center space-x-2">
            <span class="w-3 h-3 rounded-full ${st.dot}"></span>
            <span class="font-extrabold text-sm uppercase tracking-wide">${st.label}</span>
          </div>
          <p class="text-xs mt-1.5 opacity-90">${st.desc}</p>
        </div>

        <!-- Details -->
        <div class="bg-slate-50 rounded-2xl p-4 text-xs text-slate-600 space-y-2 text-left border border-slate-100">
          <div class="flex justify-between">
            <span class="text-slate-500">Client :</span>
            <span class="font-bold text-slate-900">${escapeHtml(activeOrder.customer_name)}</span>
          </div>
          <div class="flex justify-between">
            <span class="text-slate-500">Téléphone :</span>
            <span class="font-bold text-slate-900">${escapeHtml(activeOrder.customer_phone)}</span>
          </div>
          <div class="flex justify-between">
            <span class="text-slate-500">Heure souhaitée :</span>
            <span class="font-bold text-orange-600">${escapeHtml(activeOrder.pickup_time || 'Dès que possible')}</span>
          </div>
          <div class="flex justify-between pt-2 border-t border-slate-200">
            <span class="text-slate-500 font-bold">Total à payer au retrait :</span>
            <span class="font-extrabold text-slate-900 text-sm">${Number(activeOrder.total_price).toFixed(2)} €</span>
          </div>
        </div>

        ${store.demo&&!supabase.pair.guest?`<a class="block text-center text-teal-800 underline font-bold mb-3" target="_blank" rel="noopener noreferrer" href="${supabase.pair.link(false)}">${currentLang==='en'?'Open paired POS ↗':'Ouvrir la caisse associée ↗'}</a>`:''}
        <button id="close-tracking-btn" class="w-full bg-slate-900 hover:bg-black text-white font-bold py-3.5 rounded-xl shadow-md transition-colors">
          Nouvelle commande
        </button>
      </div>
    `;

    document.body.appendChild(modal);

    modal.querySelector('#close-tracking-btn').addEventListener('click', () => {
      activeOrder = null;
      clearInterval(orderTrackingTimer);
      orderTrackingTimer = null;
      modal.remove();
    });
  }

  function draw(preferred){
  document.documentElement.lang = currentLang;
  container.innerHTML = renderStorefront(store, categories, items, currentLang, escapeHtml);
  mountStorefrontExtras(container, store, supabase, currentLang);
  bindStorefrontCategories(container,preferred);
  container.querySelector('#storefront-cart').addEventListener('click', () => { trackStoreEvent(supabase, store, 'begin_checkout');
    if (activeOrder) {
      renderOrderTrackingModal();
      return;
    }
    isCartOpen = true;
    renderCartDrawer();
  });

  // Bind add item buttons
  container.querySelectorAll('.add-item-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const itemId = btn.getAttribute('data-item-id');
      const item = items.find(i => i.id === itemId);
      if (item) openCustomizer(item);
    });
  });

  
    container.querySelectorAll('.lang-switch-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const newLang = btn.getAttribute('data-set-lang');
        if (newLang && newLang !== currentLang) {
          currentLang = newLang;
          setLang(newLang);
          draw();
        }
      });
    });

  renderCartBar();
  }
  draw();
  if(store.demo){
    supabase.catalog.watch(next=>{
      const open=container.querySelector('.sf-category-toggle[aria-expanded="true"]')?.closest('.sf-category')?.id;
      const previous=new Map(items.map(item=>[item.id,JSON.stringify(item)]));
      const changed=next.items.find(item=>previous.get(item.id)!==JSON.stringify(item));
      const newCategory=next.categories.find(c=>!categories.some(old=>old.id===c.id&&old.name===c.name));
      const focus=changed?.category_id||newCategory?.id;
      const updated=supabase.updateCart(cart,items,next.items);
      const cartChanged=JSON.stringify(updated)!==JSON.stringify(cart);
      if(customizerItem&&previous.get(customizerItem.id)!==JSON.stringify(next.items.find(i=>i.id===customizerItem.id)))closeCustomizer();
      categories=next.categories; items=next.items; cart=updated;
      draw(focus?'category-section-'+focus:open);
      if(isCartOpen&&cartChanged){
        const pickup=document.getElementById('cust-time-select')?.value;
        renderCartDrawer();
        const select=document.getElementById('cust-time-select');
        if(select&&pickup)select.value=pickup;
      }
      supabase.pair.notice(cartChanged?'Panier actualisé · Vérifiez le total':'Carte actualisée',cartChanged?'Cart updated · Check your total':'Menu updated');
    });
  }
}
