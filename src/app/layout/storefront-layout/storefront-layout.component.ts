import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';
import { TranslatePipe } from '@ngx-translate/core';
import { ArrowUp, LucideAngularModule } from 'lucide-angular';

import { isCmsEditorPreview } from '@core/state/cms-editor-preview-path';
import { StorefrontSettingsStore } from '@core/state/storefront-settings.store';
import { StorefrontDesignPreviewService } from '@core/state/storefront-design-preview.service';
import { DrawerComponent } from '@shared/components/drawer/drawer.component';
import { GuestSheetComponent } from '@shared/components/guest-sheet/guest-sheet.component';
import { LightboxComponent } from '@shared/components/lightbox/lightbox.component';
import { ScrollService } from '@shared/effects/scroll.service';
import { provideLucideIcons } from '@shared/icons';
import { ShoppingMeasurementChoiceComponent } from '../shopping-measurement-choice/shopping-measurement-choice.component';
import { CookieConsentComponent } from '../cookie-consent/cookie-consent.component';
import { FooterComponent } from '../footer/footer.component';
import { HeaderComponent } from '../header/header.component';
import { PaletteComponent } from '../palette/palette.component';
import { ScrollProgressComponent } from '../scroll-progress/scroll-progress.component';
import { TabbarComponent } from '../tabbar/tabbar.component';
import { TickerComponent } from '../ticker/ticker.component';
import { ToastHostComponent } from '../toast-host/toast-host.component';
import { TemplateCopyComponent } from '../template-copy/template-copy.component';

/** Storefront shell and shared shopping overlays. */
@Component({
  selector: 'app-storefront-layout',
  imports: [
    RouterOutlet,
    TemplateCopyComponent,
    TranslatePipe,
    LucideAngularModule,
    ScrollProgressComponent,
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
  providers: [provideLucideIcons({ ArrowUp })],
  templateUrl: './storefront-layout.component.html',
  styleUrl: './storefront-layout.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StorefrontLayoutComponent {
  readonly scroll = inject(ScrollService);
  readonly preview = inject(StorefrontDesignPreviewService);
  private readonly document = inject(DOCUMENT);
  readonly cmsEditor = isCmsEditorPreview(this.document.location.pathname);

  constructor() {
    const settings = inject(StorefrontSettingsStore);
    settings.load();
    inject(Router).events.pipe(
      filter((event) => event instanceof NavigationEnd),
      takeUntilDestroyed(),
    ).subscribe(() => settings.refreshMenus());
  }

  toTop(): void {
    this.document.defaultView?.scrollTo({ top: 0, behavior: 'auto' });
  }
}
