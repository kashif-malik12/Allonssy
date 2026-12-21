const nameOrder = new Intl.Collator('fr', { sensitivity: 'base', numeric: true });

export function byCatalogName(items, getName = item => item.name) {
  return [...items].sort((a, b) => {
    const first = String(getName(a) ?? '').trim();
    const second = String(getName(b) ?? '').trim();
    if (!first || !second) return Number(!first) - Number(!second);
    return nameOrder.compare(first, second);
  });
}

// Keep each option's original index so click handlers and edit fields address the saved entry.
export function catalogEntriesByName(items, getName = item => item.name) {
  return byCatalogName([...items.entries()], ([, item]) => getName(item));
}

