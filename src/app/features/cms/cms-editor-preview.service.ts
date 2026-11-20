import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, effect, inject, signal } from '@angular/core';

import { I18nService } from '@core/i18n/i18n.service';
import { isCmsEditorPreview } from '@core/state/cms-editor-preview-path';
import { StorefrontSettingsStore } from '@core/state/storefront-settings.store';
import { environment } from '@env/environment';

import { CmsEditorPreviewPayload, parseCmsEditorPreview } from './cms-editor-preview-payload';

const NONCE = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu;

function local(hostname: string): boolean {
  return hostname === 'localhost' || hostname.endsWith('.localhost') ||
    hostname === '127.0.0.1' || hostname === '[::1]';
}

export function cmsEditorOrigin(value: string | null, storefront: URL): string | null {
  if (!value) return null;
  try {
    const candidate = new URL(value);
    if (candidate.origin !== value || !['http:', 'https:'].includes(candidate.protocol)) return null;
    const trusted = candidate.protocol === 'https:' && environment.cmsEditorPreviewOrigins.includes(value);
    return trusted || (local(candidate.hostname) && local(storefront.hostname)) ? value : null;
  } catch {
    return null;
  }
}

@Injectable()
export class CmsEditorPreviewService {
  private readonly document = inject(DOCUMENT);
  private readonly settings = inject(StorefrontSettingsStore);
  private readonly locale = inject(I18nService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly content = signal<CmsEditorPreviewPayload | null>(null);
  private readonly stateSignal = signal<'idle' | 'waiting' | 'ready' | 'unavailable'>('idle');
  readonly payload = this.content.asReadonly();
  readonly state = this.stateSignal.asReadonly();

  constructor() {
    const window = this.document.defaultView;
    if (!window || !isCmsEditorPreview(window.location.pathname)) return;

    const url = new URL(window.location.href);
    const parent = window.parent;
    const origin = cmsEditorOrigin(url.searchParams.get('previewOrigin'), url);
    const nonce = url.searchParams.get('previewNonce') ?? '';
    if (parent === window || !origin || !NONCE.test(nonce)) {
      this.stateSignal.set('unavailable');
      return;
    }
    this.stateSignal.set('waiting');

    let readyKey: string | undefined;
    let newest = 0;
    const receive = (event: MessageEvent<unknown>) => {
      if (event.source !== parent || event.origin !== origin ||
          !isCmsEditorPreview(window.location.pathname) || !readyKey ||
          readyKey !== this.settings.previewTenantKey()) return;
      const message = event.data as {
        type?: string; nonce?: string; tenantKey?: string; payload?: unknown;
      } | null;
      if (message?.type !== 'cartjoin:cms-editor:update' ||
          message.nonce !== nonce || message.tenantKey !== readyKey) return;
      const payload = parseCmsEditorPreview(message.payload);
      if (!payload) return;
      const generation = ++newest;
      const currentKey = readyKey;
      void renderMarkdown(payload).then((rendered) => {
        if (generation !== newest || currentKey !== this.settings.previewTenantKey()) return;
        apply(rendered, currentKey);
      });
    };

    const apply = (payload: CmsEditorPreviewPayload, tenantKey: string) => {
      const previous = this.content();
      this.locale.use(payload.locale, false);
      this.settings.previewCmsMenu(payload.kind === 'navigation-menus' ? payload.menu : null);
      this.content.set(payload);
      this.stateSignal.set('ready');
      if (payload.kind === 'navigation-menus' && (previous?.kind !== payload.kind || previous.location !== payload.location)) {
        window.requestAnimationFrame(() => {
          const section = payload.location === 'footer' ? 'app-footer' : 'app-header';
          this.document.querySelector(section)?.scrollIntoView({ block: 'start' });
        });
      }
      parent.postMessage({ type: 'cartjoin:cms-editor:applied', nonce, tenantKey }, origin);
    };

    const preventNavigation = (event: Event) => {
      const target = event.target;
      if (event.type === 'submit' || target instanceof Element && target.closest('a[href]')) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    window.addEventListener('message', receive);
    for (const name of ['click', 'auxclick', 'contextmenu', 'submit']) {
      this.document.addEventListener(name, preventNavigation, true);
    }
    this.destroyRef.onDestroy(() => {
      newest++;
      window.removeEventListener('message', receive);
      for (const name of ['click', 'auxclick', 'contextmenu', 'submit']) {
        this.document.removeEventListener(name, preventNavigation, true);
      }
      this.settings.previewCmsMenu(null);
    });

    effect(() => {
      if (!this.settings.settingsLoaded() || readyKey) return;
      const key = this.settings.previewTenantKey();
      if (!key) {
        this.stateSignal.set('unavailable');
        return;
      }
      readyKey = key;
      parent.postMessage({ type: 'cartjoin:cms-editor:ready', nonce, tenantKey: key }, origin);
    });
  }
}

async function renderMarkdown(payload: CmsEditorPreviewPayload): Promise<CmsEditorPreviewPayload> {
  if (payload.kind === 'navigation-menus') return payload;
  const blocks = payload.kind === 'pages' ? payload.page.blocks ?? [] : [payload.block];
  if (!blocks.some((block) => block.format === 'markdown' && block.rendered_html == null && block.body)) {
    return payload;
  }

  try {
    const { editorialMarkdown } = await import('./cms-editor-preview-markdown');
    return payload.kind === 'pages'
      ? { ...payload, page: { ...payload.page, blocks: blocks.map(editorialMarkdown) } }
      : { ...payload, block: editorialMarkdown(payload.block) };
  } catch {
    return payload;
  }
}
