import { DOCUMENT, NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { Router, RouterLink, UrlTree } from '@angular/router';

import { I18nService } from '@core/i18n/i18n.service';
import { NavigationMenuItem } from '@domain/models/storefront.model';
import { cmsHttpUrl } from '@features/cms/cms-paths';

interface MenuEntry {
  id: number;
  label: string;
  labelLocale: string | null;
  href: string | null;
  route: UrlTree | null;
  newWindow: boolean;
  children: MenuEntry[];
}

@Component({
  selector: 'app-cms-menu',
  imports: [NgTemplateOutlet, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-template #list let-items>
      <ul class="cms-menu">
        @for (item of items; track item.id ?? item.label) {
          <li>
            @if (item.route && !item.newWindow) {
              <a [routerLink]="item.route" (click)="activated.emit()"><bdi [attr.lang]="item.labelLocale">{{ item.label }}</bdi></a>
            } @else if (item.href) {
              <a
                [href]="item.href"
                [attr.target]="item.newWindow ? '_blank' : null"
                rel="noopener noreferrer"
                (click)="activated.emit()"
              ><bdi [attr.lang]="item.labelLocale">{{ item.label }}</bdi></a>
            } @else {
              <span><bdi [attr.lang]="item.labelLocale">{{ item.label }}</bdi></span>
            }
            @if (item.children.length) {
              <ng-container *ngTemplateOutlet="list; context: { $implicit: item.children }" />
            }
          </li>
        }
      </ul>
    </ng-template>
    <ng-container *ngTemplateOutlet="list; context: { $implicit: entries() }" />
  `,
  styles: `
    :host {
      display: block;
      min-inline-size: 0;
    }
    .cms-menu {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    .cms-menu .cms-menu {
      padding-inline-start: var(--cj-space-4);
    }
    a,
    span {
      display: flex;
      align-items: center;
      min-block-size: var(--cj-size-touch);
      font-size: var(--cj-text-md);
      color: var(--text);
      overflow-wrap: anywhere;
    }
    a {
      transition: color var(--dur-fast) var(--ease);
    }
    a:hover,
    a:focus-visible {
      color: var(--ink);
      text-decoration: underline;
      text-underline-offset: 4px;
    }
  `,
})
export class CmsMenuComponent {
  private readonly router = inject(Router);
  private readonly origin = inject(DOCUMENT).location.origin;
  private readonly language = inject(I18nService).language;

  readonly items = input.required<NavigationMenuItem[]>();
  readonly activated = output<void>();
  readonly entries = computed(() => this.items().map((item) => this.entry(item, this.language())));

  private entry(item: NavigationMenuItem, language: string): MenuEntry {
    const target = item.href === undefined ? item.url : item.href;
    const url = cmsHttpUrl(target, this.origin);
    const local = url?.origin === this.origin;
    if (url && local && !url.searchParams.has('lang') && language === 'ar') {
      url.searchParams.set('lang', language);
    }
    return {
      id: item.id,
      label: item.label,
      labelLocale: item.label_locale ?? null,
      href: url?.href ?? null,
      route: url && local ? this.router.parseUrl(url.pathname + url.search + url.hash) : null,
      newWindow: item.target === '_blank',
      children: (item.children ?? []).map((child) => this.entry(child, language)),
    };
  }

}
