import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import { Paginated } from '@core/models/paginated.model';
import {
  Product,
  RecommendationRail,
  RecommendedProduct,
  VendorSummary,
} from '@domain/models/catalog.model';
import { ApiClient } from './api-client.service';

/**
 * Public product, trending and vendor search used by the ⌘K palette.
 */
@Injectable({ providedIn: 'root' })
export class SearchApi {
  private readonly api = inject(ApiClient);

  /** `GET search/products?q=` — `q` is required by the backend (1–255 chars). */
  products(q: string, perPage = 6): Observable<Paginated<Product>> {
    return this.api.list<Product>('search/products', { params: { q, per_page: perPage, preview: 1 } });
  }

  /** `GET recommendations/trending` → the trending rail's products. */
  trending(limit = 6): Observable<RecommendedProduct[]> {
    return this.api
      .get<RecommendationRail | RecommendedProduct[]>('recommendations/trending', { params: { limit } })
      .pipe(map((rail) => (Array.isArray(rail) ? rail : (rail?.products ?? []))));
  }

  /** `GET vendors?search=` */
  vendors(q: string, perPage = 4): Observable<Paginated<VendorSummary>> {
    return this.api.list<VendorSummary>('vendors', { params: { search: q, per_page: perPage } });
  }
}
