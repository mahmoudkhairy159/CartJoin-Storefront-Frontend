import {
  AfterViewInit,
  Directive,
  ElementRef,
  Injectable,
  OnDestroy,
  OnInit,
  inject,
  input,
  numberAttribute,
} from '@angular/core';

import { prefersReducedMotion } from './motion.util';

/**
 * One shared `IntersectionObserver` for every revealed element
 * (rootMargin `0px 0px -8% 0px`, threshold `.08`, exactly as the prototype).
 * Elements are unobserved after their first entry so nothing re-animates.
 */
@Injectable({ providedIn: 'root' })
export class RevealObserver {
  private observer: IntersectionObserver | null = null;
  private readonly callbacks = new Map<Element, () => void>();

  observe(element: Element, onEnter: () => void): void {
    if (typeof IntersectionObserver === 'undefined' || prefersReducedMotion()) {
      onEnter();
      return;
    }
    this.observer ??= new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) {
            continue;
          }
          const callback = this.callbacks.get(entry.target);
          this.unobserve(entry.target);
          callback?.();
        }
      },
      { rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
    );
    this.callbacks.set(element, onEnter);
    this.observer.observe(element);
  }

  unobserve(element: Element): void {
    this.callbacks.delete(element);
    this.observer?.unobserve(element);
  }
}

/** Puts an element into its hidden `.io` state with the given stagger delay. */
export function prepareReveal(element: HTMLElement, delayMs: number): void {
  element.classList.add('io');
  element.style.transitionDelay = `${Math.max(0, delayMs)}ms`;
}

/**
 * `[appReveal]` — scroll reveal. Adds `.io` on init (hidden, translated 28px)
 * and `.in` once the element intersects; `revealDelay` (ms) staggers siblings.
 * Styles live in `styles/_motion.scss`.
 */
@Directive({ selector: '[appReveal]' })
export class RevealDirective implements OnInit, OnDestroy {
  readonly revealDelay = input(0, { transform: numberAttribute });

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly observer = inject(RevealObserver);

  ngOnInit(): void {
    prepareReveal(this.host, this.revealDelay());
    this.observer.observe(this.host, () => this.host.classList.add('in'));
  }

  ngOnDestroy(): void {
    this.observer.unobserve(this.host);
  }
}

/**
 * `[appRevealStagger]` — applies the reveal to every direct child with an
 * `index * staggerStep` delay (wrapping every `staggerWrap` children so long
 * grids never wait seconds). Children added later (e.g. "load more") are
 * picked up through a `MutationObserver`.
 */
@Directive({ selector: '[appRevealStagger]' })
export class RevealStaggerDirective implements AfterViewInit, OnDestroy {
  readonly staggerStep = input(70, { transform: numberAttribute });
  readonly staggerWrap = input(8, { transform: numberAttribute });

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly observer = inject(RevealObserver);
  private mutations: MutationObserver | null = null;
  private readonly tracked = new Set<HTMLElement>();

  ngAfterViewInit(): void {
    this.apply();
    if (typeof MutationObserver !== 'undefined') {
      this.mutations = new MutationObserver(() => this.apply());
      this.mutations.observe(this.host, { childList: true });
    }
  }

  ngOnDestroy(): void {
    this.mutations?.disconnect();
    for (const child of this.tracked) {
      this.observer.unobserve(child);
    }
    this.tracked.clear();
  }

  private apply(): void {
    const children = Array.from(this.host.children) as HTMLElement[];
    const wrap = Math.max(1, this.staggerWrap());
    children.forEach((child, index) => {
      if (this.tracked.has(child)) {
        return;
      }
      this.tracked.add(child);
      prepareReveal(child, (index % wrap) * this.staggerStep());
      this.observer.observe(child, () => child.classList.add('in'));
    });
  }
}
