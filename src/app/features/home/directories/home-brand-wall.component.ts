import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AppImageComponent } from '@cartjoin/dashboard-core/image';

import { Brand } from '@domain/models/catalog.model';
import { IconComponent } from '@shared/icons';
import { directoryImages, directoryInitials } from './directory-images';

@Component({
  selector: 'app-home-brand-wall',
  imports: [AppImageComponent, RouterLink, IconComponent],
  templateUrl: './home-brand-wall.component.html',
  styleUrl: './home-brand-wall.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HomeBrandWallComponent {
  readonly brands = input.required<readonly Brand[]>();
  protected readonly images = directoryImages(this.brands);
  protected readonly rows = computed(() =>
    this.brands().map((brand) => ({
      id: brand.id,
      name: brand.name,
      logo: this.images.resolve(brand.image_url),
      initials: directoryInitials(brand.name),
    })),
  );

  protected readonly stagedBrand = signal<number | null>(null);
  protected readonly stagedBrandId = computed(() => {
    const brands = this.brands();
    const staged = this.stagedBrand();
    return brands.some((brand) => brand.id === staged) ? staged : (brands[0]?.id ?? null);
  });
}
