import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRouteSnapshot, NavigationEnd, Router } from '@angular/router';
import { filter, map } from 'rxjs';

import { I18nService } from '@core/i18n/i18n.service';
import { StorefrontSettingsStore } from '@core/state/storefront-settings.store';
import { StorefrontTemplateKey } from '@domain/models/storefront.model';

function templateKey(route: ActivatedRouteSnapshot): StorefrontTemplateKey | undefined {
  let current = route;
  while (current.firstChild) {
    current = current.firstChild;
  }
  return current.data['storefrontTemplate'] as StorefrontTemplateKey | undefined;
}

/** Optional tenant-authored introduction preceding the existing routed content. */
@Component({
  selector: 'app-storefront-template-copy',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (copy(); as content) {
      <div
        class="template-copy"
        data-testid="storefront-template-copy"
        [attr.data-template-key]="key()"
      >
        @if (content.heading) {
          <p class="display title" dir="auto">{{ content.heading }}</p>
        }
        @if (content.description) {
          <p class="description" dir="auto">{{ content.description }}</p>
        }
      </div>
    }
  `,
  styles: `
    .template-copy {
      margin: 0 auto;
      max-width: var(--maxw);
      padding: var(--cj-space-10) var(--gutter) 0;
    }

    .title {
      font-size: clamp(var(--cj-text-3xl), 5vw, var(--cj-text-5xl));
      overflow-wrap: anywhere;
    }

    .description {
      font-size: clamp(var(--cj-text-md), 2vw, var(--cj-text-lg));
      max-width: 70ch;
      overflow-wrap: anywhere;
      white-space: pre-line;
      color: var(--text);
    }

    .title + .description {
      margin-block-start: var(--cj-space-3);
    }

    :host-context(.auth) .template-copy {
      padding: 0;
    }
  `,
})
export class TemplateCopyComponent {
  private readonly router = inject(Router);
  private readonly settings = inject(StorefrontSettingsStore);
  private readonly i18n = inject(I18nService);

  readonly key = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map(() => templateKey(this.router.routerState.snapshot.root)),
    ),
    { initialValue: templateKey(this.router.routerState.snapshot.root) },
  );

  readonly copy = computed(() => {
    const key = this.key();
    const copy = key ? this.settings.design()?.templates?.[key]?.[this.i18n.language()] : null;
    return copy?.heading || copy?.description ? copy : null;
  });
}
