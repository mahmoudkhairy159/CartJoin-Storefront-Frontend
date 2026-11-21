import { convertToParamMap } from '@angular/router';

import { toHttpParams } from '@core/api/api-client.service';
import { idParam } from '@core/api/catalog.api';
import {
  EMPTY_FILTERS,
  ShopFilters,
  activeFilterCount,
  clampPriceRange,
  filtersFromParams,
  filtersToParams,
  filtersToRequest,
} from './shop-filters';

describe('shop filters URL state', () => {
  it('keeps reading legacy single-id links', () => {
    const f = filtersFromParams(convertToParamMap({ brandId: '4' }));
    expect(f.brandIds).toEqual([4]);
    expect(f.categoryIds).toEqual([]);
  });

  it('reads repeated, bracket and comma forms and drops junk', () => {
    const f = filtersFromParams(
      convertToParamMap({
        brandId: ['1', '3', '3'],
        'vendorId[]': ['7', '8'],
        categoryId: '2,5',
        attributeValueId: 'x',
      }),
    );
    expect(f.brandIds).toEqual([1, 3]);
    expect(f.vendorIds).toEqual([7, 8]);
    expect(f.categoryIds).toEqual([2, 5]);
    expect(f.attributeValueIds).toEqual([]);
  });

  it('round-trips through router params with repeated keys', () => {
    const start: ShopFilters = {
      ...EMPTY_FILTERS,
      search: 'mug',
      categoryIds: [2, 9],
      brandIds: [1, 3],
      vendorIds: [5],
      attributeValueIds: [11],
      minRating: 4,
      minPrice: '100',
      maxPrice: '500.50',
      inStock: true,
      sort: 'price_asc',
    };
    const params = filtersToParams(start);
    expect(params['brandId']).toEqual([1, 3]);
    expect(params['brandId[]']).toBeNull();
    const clean = Object.fromEntries(
      Object.entries(params)
        .filter(([, v]) => v !== null)
        .map(([k, v]) => [k, Array.isArray(v) ? v.map(String) : String(v)]),
    );
    expect(filtersFromParams(convertToParamMap(clean))).toEqual(start);
  });

  it('drops empty values from the URL', () => {
    const params = filtersToParams(EMPTY_FILTERS);
    expect(Object.values(params).every((v) => v === null)).toBe(true);
  });

  it('counts active refinements for the Filters button', () => {
    expect(
      activeFilterCount({ ...EMPTY_FILTERS, brandIds: [1, 2], inStock: true, minPrice: '5', search: 'x' }),
    ).toBe(4);
  });
});

describe('shop filters API params', () => {
  it('sends one id plainly and several as repeated [] params', () => {
    expect(idParam([4])).toBe(4);
    expect(idParam([])).toBeUndefined();
    const req = filtersToRequest({ ...EMPTY_FILTERS, brandIds: [1, 3], categoryIds: [7] });
    const http = toHttpParams({ brandId: idParam(req.brandId), categoryId: idParam(req.categoryId) });
    expect(http?.getAll('brandId[]')).toEqual(['1', '3']);
    expect(http?.get('categoryId')).toBe('7');
  });
});

describe('clampPriceRange', () => {
  const limits = { min: 10, max: 900 };

  it('clamps into the limits and opens a side that sits on its limit', () => {
    expect(clampPriceRange('0', '5000', limits)).toEqual({ minPrice: null, maxPrice: null });
    expect(clampPriceRange('50', '900', limits)).toEqual({ minPrice: '50', maxPrice: null });
  });

  it('swaps a reversed range', () => {
    expect(clampPriceRange('500', '100', limits)).toEqual({ minPrice: '100', maxPrice: '500' });
  });

  it('keeps two decimals and ignores garbage', () => {
    expect(clampPriceRange('12.345', 'abc', limits)).toEqual({ minPrice: '12.35', maxPrice: null });
    expect(clampPriceRange('', '', null)).toEqual({ minPrice: null, maxPrice: null });
  });
});
