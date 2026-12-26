import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AppImageComponent } from '@cartjoin/dashboard-core/image';
import { TranslatePipe } from '@ngx-translate/core';

import { Category } from '@domain/models/catalog.model';
import { SkeletonComponent } from '@shared/components';
import { IconComponent } from '@shared/icons';
import { directoryImages } from './directory-images';

@Component({
  selector: 'app-home-departments',
  imports: [AppImageComponent, RouterLink, IconComponent, TranslatePipe, SkeletonComponent],
  templateUrl: './home-departments.component.html',
  styleUrl: './home-departments.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HomeDepartmentsComponent {
  readonly categories = input.required<readonly Category[]>();
  readonly loading = input.required<boolean>();
  protected readonly images = directoryImages(this.categories);
  protected readonly departments = computed(() =>
    this.categories().map((category) => ({
      id: category.id,
      name: category.name,
      count: category.products_count ?? null,
      hasArtwork: !!category.image_url?.trim(),
      image: this.images.resolve(category.image_url),
      icon: this.images.resolve(category.icon_url),
    })),
  );
}
