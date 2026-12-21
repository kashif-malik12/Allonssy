// Both order dialogs redraw when a selection changes. Restore only this item's open tiles.
export function tileState(modal) {
  if (!modal?.querySelector("[data-options-body]")) return {open:new Set(["size"]),top:0};
  return {
    open: new Set(Array.from(modal?.querySelectorAll('details[data-tile][open]') || [], el => el.dataset.tile)),
    top: modal?.querySelector('[data-options-body]')?.scrollTop || 0
  };
}

export function mountTiles(modal, state) {
  modal.querySelectorAll('[data-tile]').forEach(tile => {
    tile.open = state.open.has(tile.dataset.tile);
    tile.addEventListener('toggle', () => {
      if (tile.open && !state.open.has(tile.dataset.tile)) {
        tile.querySelector('summary').scrollIntoView({block:'nearest'});
      }
    });
  });
  modal.querySelector('[data-options-body]').scrollTop = state.top;
}

export function variantTile(key, title, picks, hint, amount, image, escape) {
  const selected = picks.map(p => p.name).join(', ');
  return `<details data-tile="${key}" class="group rounded-2xl border ${selected ? 'border-orange-300' : 'border-slate-200'} bg-white">
    <summary class="flex items-center gap-3 p-3 cursor-pointer list-none rounded-2xl hover:bg-orange-50">
      ${image ? `<img alt="" src="${escape(image)}" class="rounded-xl object-cover w-11 h-11 shrink-0">` : ''}
      <span class="flex-1 min-w-0">
        <strong class="block text-sm text-slate-900">${key==='size' ? (title==='Size' ? 'Step 1 · ' : 'Étape 1 · ') : ''}${escape(title)}</strong>
        <span class="block text-xs break-words ${selected ? 'text-orange-700' : 'text-slate-500'}">${escape(selected || hint)}</span>
      </span>
      ${amount>0 ? `<b class="text-xs text-orange-700">+${amount.toFixed(2)} €</b>` : ''}
      <svg class="w-5 h-5 text-slate-500 group-open:rotate-180" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M5 7.5 10 12.5 15 7.5"/></svg>
    </summary>
    <div class="p-3 pt-0">`;
}

