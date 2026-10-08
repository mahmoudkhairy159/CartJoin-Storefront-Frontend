import {
  Directive,
  ElementRef,
  Renderer2,
  RendererStyleFlags2,
  afterNextRender,
  effect,
  inject,
  input,
  numberAttribute,
} from '@angular/core';

/**
 * `[appWords]` — masked word-by-word rise for headlines. Each word becomes
 * `<span class="w"><i style="--i:n">word</i></span>` (built with the
 * Renderer, never `innerHTML`); `.w i` in `_motion.scss` animates on `--i`.
 *
 * Prefer binding the text — `<h1 [appWords]="'home.hero1' | translate">` —
 * so translations that arrive asynchronously re-split correctly. With a bare
 * `appWords` attribute the host's text content is split once after first
 * render. `wordsStart` offsets the stagger index (for a second headline line).
 */
@Directive({ selector: '[appWords]' })
export class WordsDirective {
  readonly appWords = input<string | undefined>(undefined);
  readonly wordsStart = input(0, { transform: numberAttribute });

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly renderer = inject(Renderer2);

  constructor() {
    afterNextRender(() => {
      if (!this.appWords()) {
        this.render(this.host.textContent ?? '');
      }
    });
    effect(() => {
      const text = this.appWords();
      if (text) {
        this.render(text);
      }
    });
  }

  private render(text: string): void {
    while (this.host.firstChild) {
      this.renderer.removeChild(this.host, this.host.firstChild);
    }
    const words = text.split(/\s+/).filter((word) => word.length > 0);
    const start = this.wordsStart();
    words.forEach((word, index) => {
      if (index > 0) {
        this.renderer.appendChild(this.host, this.renderer.createText(' '));
      }
      const mask: HTMLElement = this.renderer.createElement('span');
      this.renderer.addClass(mask, 'w');
      const inner: HTMLElement = this.renderer.createElement('i');
      this.renderer.setStyle(inner, '--i', String(start + index), RendererStyleFlags2.DashCase);
      this.renderer.appendChild(inner, this.renderer.createText(word));
      this.renderer.appendChild(mask, inner);
      this.renderer.appendChild(this.host, mask);
    });
  }
}
