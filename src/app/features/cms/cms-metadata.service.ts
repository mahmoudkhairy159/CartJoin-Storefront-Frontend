import { Injectable, inject } from '@angular/core';
import { StorefrontMetadataService } from '@core/seo/storefront-metadata.service';
import { CmsPage } from '@domain/models/storefront.model';

@Injectable({ providedIn: 'root' })
export class CmsMetadataService {
  private readonly metadata = inject(StorefrontMetadataService);

  apply(page: CmsPage, preview: boolean): void {
    this.metadata.apply({ kind: 'page', content: page, seo: page.seo, preview });
  }

  protectPreview(): void {
    this.metadata.protectPreview();
  }

  clear(): void {
    this.metadata.clear();
  }
}
