import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { ArrowUp, LucideAngularModule } from 'lucide-angular';

import { StorefrontSettingsStore } from '@core/state/storefront-settings.store';
import { DrawerComponent } from '@shared/components/drawer/drawer.component';
import { GuestSheetComponent } from '@shared/components/guest-sheet/guest-sheet.component';
import { LightboxComponent } from '@shared/components/lightbox/lightbox.component';
import { PeekService } from '@shared/effects/peek.directive';
import { ScrollService } from '@shared/effects/scroll.service';
import { provideLucideIcons } from '@shared/icons';
import { CookieConsentComponent } from '../cookie-consent/cookie-consent.component';
import { CursorComponent } from '../cursor/cursor.component';
import { FooterComponent } from '../footer/footer.component';
import { HeaderComponent } from '../header/header.component';
import { PaletteComponent } from '../palette/palette.component';
import { PreloaderComponent } from '../preloader/preloader.component';
import { ScrollProgressComponent } from '../scroll-progress/scroll-progress.component';
import { TabbarComponent } from '../tabbar/tabbar.component';
import { TickerComponent } from '../ticker/ticker.component';
import { ToastHostComponent } from '../toast-host/toast-host.component';

/**
 * The storefront shell: preloader, gridlines, ticker, header, page, footer,
 * mobile tab bar and every global overlay (⌘K palette, toast, cookie bar,
 * guest sheet, drawer, lightbox, custom cursor, back-to-top, the hover-follow
 * `#peek` preview and the scroll-progress hairline).
 */
@Component({
  selector: 'app-storefront-layout',
  imports: [
    RouterOutlet,
    TranslatePipe,
    LucideAngularModule,
    PreloaderComponent,
    ScrollProgressComponent,
    TickerComponent,
    HeaderComponent,
    FooterComponent,
    TabbarComponent,
    PaletteComponent,
    ToastHostComponent,
    CookieConsentComponent,
    GuestSheetComponent,
    DrawerComponent,
    LightboxComponent,
    CursorComponent,
  ],
  providers: [provideLucideIcons({ ArrowUp })],
  templateUrl: './storefront-layout.component.html',
  styleUrl: './storefront-layout.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StorefrontLayoutComponent {
  readonly scroll = inject(ScrollService);
  readonly peek = inject(PeekService);
  private readonly document = inject(DOCUMENT);

  readonly peekImg = computed(() => {
    const url = this.peek.image();
    return url ? `url("${url.replace(/["\\]/g, encodeURIComponent)}")` : null;
  });

  constructor() {
    // Kick off settings + navigation fetches as soon as the shell exists.
    inject(StorefrontSettingsStore).load();
  }

  toTop(): void {
    this.document.defaultView?.scrollTo({ top: 0, behavior: 'smooth' });
  }
}
