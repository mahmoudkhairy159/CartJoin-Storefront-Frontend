import { buildChips, ChipNames } from './shop-chips';
import { EMPTY_FILTERS } from './shop-filters';

const table = (entries: Record<number, string>) => (id: number) => entries[id] ?? null;
const names: ChipNames = {
  category: table({ 2: 'Kitchen' }),
  brand: table({ 4: 'Nile Clay' }),
  vendor: table({ 1: 'Delta Ceramics' }),
  attribute: table({ 11: 'Colour Sand' }),
  currency: 'EGP',
};

describe('active filter chips', () => {
  it('shows the real names, not the filter type', () => {
    const chips = buildChips(
      { ...EMPTY_FILTERS, search: 'mug', brandIds: [4], categoryIds: [2], vendorIds: [1], attributeValueIds: [11] },
      names,
    );
    expect(chips.map((c) => c.text)).toEqual(['“mug”', 'Kitchen', 'Nile Clay', 'Delta Ceramics', 'Colour Sand']);
  });

  it('falls back to a generic label while a name is unknown', () => {
    const [chip] = buildChips({ ...EMPTY_FILTERS, brandIds: [99] }, names);
    expect(chip?.text).toBeUndefined();
    expect(chip?.i18n).toBe('shopFilters.brand');
  });

  it('labels price, rating and stock, and each chip removes only itself', () => {
    const chips = buildChips(
      { ...EMPTY_FILTERS, brandIds: [4, 99], minPrice: '100', maxPrice: '500', minRating: 4, inStock: true },
      names,
    );
    const price = chips.find((c) => c.id === 'price');
    expect(price?.i18n).toBe('shopFilters.priceRange');
    expect(price?.params).toEqual({ min: '100', max: '500', currency: 'EGP' });
    expect(chips.find((c) => c.id === 'rating')?.stars).toBe(4);
    expect(chips.find((c) => c.id === 'brandIds:4')?.remove).toEqual({ brandIds: [99] });
    expect(chips.find((c) => c.id === 'inStock')?.remove).toEqual({ inStock: false });
  });

  it('uses open-ended price labels', () => {
    expect(buildChips({ ...EMPTY_FILTERS, minPrice: '100' }, names)[0]?.i18n).toBe('shopFilters.priceFrom');
    expect(buildChips({ ...EMPTY_FILTERS, maxPrice: '100' }, names)[0]?.i18n).toBe('shopFilters.priceUpTo');
  });
});
