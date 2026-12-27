import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { TranslatePipe } from '@ngx-translate/core';

import { SessionStore } from '@core/auth/session.store';
import { authGuard } from '@core/guards/auth.guard';
import { I18nService } from '@core/i18n/i18n.service';
import { isCmsEditorPreview } from '@core/state/cms-editor-preview-path';
import { StorefrontSettingsStore } from '@core/state/storefront-settings.store';
import { StorefrontDesignPreviewService } from '@core/state/storefront-design-preview.service';
import { DrawerComponent } from '@shared/components/drawer/drawer.component';
import { GuestSheetComponent } from '@shared/components/guest-sheet/guest-sheet.component';
import { LightboxComponent } from '@shared/components/lightbox/lightbox.component';
import { ScrollService } from '@shared/effects/scroll.service';
import { ShoppingMeasurementChoiceComponent } from '../shopping-measurement-choice/shopping-measurement-choice.component';
import { CookieConsentComponent } from '../cookie-consent/cookie-consent.component';
import { FooterComponent } from '../footer/footer.component';
import { HeaderComponent } from '../header/header.component';
import { PaletteComponent } from '../palette/palette.component';
import { TabbarComponent } from '../tabbar/tabbar.component';
import { TickerComponent } from '../ticker/ticker.component';
import { ToastHostComponent } from '../toast-host/toast-host.component';
import { TemplateCopyComponent } from '../template-copy/template-copy.component';
import { IconComponent } from '@shared/icons';

/** Storefront shell and shared shopping overlays. */
@Component({
  selector: 'app-storefront-layout',
  imports: [
    RouterOutlet,
    TemplateCopyComponent,
    TranslatePipe,
    IconComponent,
    TickerComponent,
    HeaderComponent,
    FooterComponent,
    TabbarComponent,
    PaletteComponent,
    ToastHostComponent,
    CookieConsentComponent,
    ShoppingMeasurementChoiceComponent,
    GuestSheetComponent,
    DrawerComponent,
    LightboxComponent,
  ],
  templateUrl: './storefront-layout.component.html',
  styleUrl: './storefront-layout.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StorefrontLayoutComponent {
  readonly scroll = inject(ScrollService);
  readonly i18n = inject(I18nService);
  readonly preview = inject(StorefrontDesignPreviewService);
  private readonly document = inject(DOCUMENT);
  readonly cmsEditor = isCmsEditorPreview(this.document.location.pathname);
  private readonly session = inject(SessionStore);
  private readonly privateRoute = signal(false);
  readonly lostAccess = computed(() => this.privateRoute() && this.session.endedElsewhere());

  constructor() {
    const settings = inject(StorefrontSettingsStore);
    settings.load();
    const route = inject(ActivatedRoute);
    const router = inject(Router);
    router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      takeUntilDestroyed(),
    ).subscribe(() => {
      this.privateRoute.set(route.firstChild?.routeConfig?.canMatch?.includes(authGuard) ?? false);
      settings.refreshMenus();
    });
    // canMatch protects new navigations only. Drop the open customer's view
    // immediately, even if loading the sign-in route takes time.
    effect(() => {
      if (this.lostAccess()) void router.navigate(['/auth/sign-in'], { replaceUrl: true });
    });
  }

  toTop(): void {
    this.document.defaultView?.scrollTo({ top: 0, behavior: 'auto' });
  }
}
