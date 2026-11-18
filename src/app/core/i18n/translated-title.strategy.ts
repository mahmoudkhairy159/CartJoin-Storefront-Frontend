import { Injectable, inject, INJECTOR } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';

/** Route `title` values are translation keys; the tenant name is appended. */
@Injectable({ providedIn: 'root' })
export class TranslatedTitleStrategy extends TitleStrategy {
  private readonly title = inject(Title);
  private readonly injector = inject(INJECTOR);
  private translate: TranslateService | null = null;

  /**
   * `TranslateService` is resolved LAZILY, on first title update. Eager
   * injection makes the Router → TitleStrategy → TranslateService chain
   * construct the translate service while the Router itself is being built;
   * when the translate loader then fires an HTTP request during boot,
   * `errorInterceptor → Router` re-enters the half-built Router → NG0200
   * (circular DI) that blanks the whole app.
   */
  private get translator(): TranslateService {
    if (!this.translate) {
      this.translate = this.injector.get(TranslateService);
    }
    return this.translate;
  }

  override updateTitle(snapshot: RouterStateSnapshot): void {
    const canonical = document.querySelector<HTMLLinkElement>('link[data-storefront-seo][rel="canonical"]');
    if (canonical) {
      // Keep the first response's product title through bootstrap. Remove head tags when leaving that URL.
      const initial = document.documentElement.dataset['storefrontUrl'];
      if (initial === snapshot.url) return;
      document.querySelectorAll('[data-storefront-seo]').forEach(node => node.remove());
    }
    const key = this.buildTitle(snapshot);
    const page = key ? this.translator.instant(key) : '';
    this.title.setTitle(page ? `${page} · CartJoin` : 'CartJoin');
  }
}
