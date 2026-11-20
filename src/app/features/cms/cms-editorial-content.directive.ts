import { DOCUMENT } from '@angular/common';
import {
  ApplicationRef,
  Directive,
  ElementRef,
  EnvironmentInjector,
  SecurityContext,
  createComponent,
  effect,
  inject,
  input,
  untracked,
} from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { AppImageComponent } from '@cartjoin/dashboard-core/image';

@Directive({ selector: '[appCmsEditorialContent]' })
export class CmsEditorialContentDirective {
  readonly html = input.required<string | null | undefined>({ alias: 'appCmsEditorialContent' });

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const document = inject(DOCUMENT);
    const sanitizer = inject(DomSanitizer);
    const environmentInjector = inject(EnvironmentInjector);
    const application = inject(ApplicationRef);

    effect((cleanup) => {
      const content = document.createElement('template');
      content.innerHTML = sanitizer.sanitize(SecurityContext.HTML, this.html() ?? null) ?? '';

      // Images remain inert until the fragment is placed in the document.
      const images = untracked(() => Array.from(content.content.querySelectorAll('img'), (image) => {
        image.classList.add('cms-editorial-image');
        const ref = createComponent(AppImageComponent, { environmentInjector, hostElement: image });
        ref.setInput('appImagePlaceholder', true);
        application.attachView(ref.hostView);
        ref.changeDetectorRef.detectChanges();
        return ref;
      }));

      host.replaceChildren(content.content);
      cleanup(() => images.forEach((image) => image.destroy()));
    });
  }
}
