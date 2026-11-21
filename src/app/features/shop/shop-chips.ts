import { ShopFilterPatch, ShopFilters } from './shop-filters';

/**
 * One removable chip per active refinement. `text` is shown as-is (real
 * names, the search term, a price range); `i18n` is a translation key used
 * when the name is not known (yet) or the label is generic.
 */
export interface ActiveChip {
  id: string;
  text?: string;
  i18n?: string;
  params?: Record<string, unknown>;
  /** Rating chips render "4 ★ & up" with a star icon. */
  stars?: number;
  /** Patch that removes this chip from the applied filters. */
  remove: ShopFilterPatch;
}

export interface ChipNames {
  category: (id: number) => string | null;
  brand: (id: number) => string | null;
  vendor: (id: number) => string | null;
  attribute: (id: number) => string | null;
  currency: string;
}

export function buildChips(f: ShopFilters, names: ChipNames): ActiveChip[] {
  const chips: ActiveChip[] = [];
  if (f.search) {
    chips.push({ id: 'search', text: `“${f.search}”`, remove: { search: null } });
  }
  const ids = (
    key: 'categoryIds' | 'brandIds' | 'vendorIds' | 'attributeValueIds',
    lookup: (id: number) => string | null,
    fallback: string,
  ) => {
    for (const id of f[key]) {
      const name = lookup(id);
      chips.push({
        id: `${key}:${id}`,
        ...(name ? { text: name } : { i18n: fallback }),
        remove: { [key]: f[key].filter((x) => x !== id) },
      });
    }
  };
  ids('categoryIds', names.category, 'shopFilters.category');
  ids('brandIds', names.brand, 'shopFilters.brand');
  ids('vendorIds', names.vendor, 'shopFilters.vendor');
  ids('attributeValueIds', names.attribute, 'shopFilters.attribute');

  if (f.minPrice || f.maxPrice) {
    const currency = names.currency;
    const i18n = f.minPrice && f.maxPrice ? 'shopFilters.priceRange' : f.minPrice ? 'shopFilters.priceFrom' : 'shopFilters.priceUpTo';
    chips.push({
      id: 'price',
      i18n,
      params: { min: f.minPrice, max: f.maxPrice, currency },
      remove: { minPrice: null, maxPrice: null },
    });
  }
  if (f.minRating) {
    chips.push({ id: 'rating', i18n: 'shopFilters.ratingUp', params: { score: f.minRating }, stars: f.minRating, remove: { minRating: null } });
  }
  if (f.inStock) {
    chips.push({ id: 'inStock', i18n: 'shopFilters.inStock', remove: { inStock: false } });
  }
  return chips;
}
