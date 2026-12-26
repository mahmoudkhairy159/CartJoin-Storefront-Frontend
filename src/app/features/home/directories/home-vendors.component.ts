import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AppImageComponent } from '@cartjoin/dashboard-core/image';
import { TranslatePipe } from '@ngx-translate/core';

import { Vendor } from '@domain/models/catalog.model';
import { IconComponent } from '@shared/icons';
import { directoryImages, directoryInitials } from './directory-images';

@Component({
  selector: 'app-home-vendors',
  imports: [AppImageComponent, RouterLink, IconComponent, TranslatePipe],
  templateUrl: './home-vendors.component.html',
  styleUrl: './home-vendors.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HomeVendorsComponent {
  readonly vendors = input.required<readonly Vendor[]>();
  protected readonly images = directoryImages(this.vendors);
  protected readonly layout = computed(() => {
    const count = this.vendors().length;
    return count <= 1 ? 'single' : count <= 3 ? 'few' : 'many';
  });

  protected readonly rows = computed(() =>
    this.vendors().map((vendor) => ({
      id: vendor.id,
      name: vendor.name,
      slug: vendor.slug,
      initials: directoryInitials(vendor.name),
      logo: this.images.resolve(vendor.logo_url),
      tag: vendor.description?.trim() || null,
      rating: vendor.rating ? Number(vendor.rating) : null,
      count: vendor.products_count ?? null,
      since: vendor.approved_since ? new Date(vendor.approved_since).getFullYear().toString() : null,
    })),
  );
}
