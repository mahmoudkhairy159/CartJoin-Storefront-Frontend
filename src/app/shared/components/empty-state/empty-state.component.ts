import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/**
 * `<app-empty-state [title] [body]>` — the dashed `.empty` panel. Project
 * actions (buttons / links) as children; they render under the copy.
 */
@Component({
  selector: 'app-empty-state',
  template: `
    <div class="empty">
      <h3 class="display"><span [attr.role]="announce() ? 'alert' : null">{{ title() }}</span></h3>
      @if (body(); as b) {
        <p class="muted">{{ b }}</p>
      }
      <div class="actions">
        <ng-content />
      </div>
    </div>
  `,
  styles: `
    :host {
      display: block;
    }

    p {
      font-size: var(--cj-text-base);
      color: var(--text);
      max-width: 44ch;
      margin-inline: auto;
    }

    .actions {
      display: flex;
      gap: var(--cj-space-2);
      justify-content: center;
      flex-wrap: wrap;
      margin-block-start: var(--cj-space-6);

      &:empty {
        display: none;
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EmptyStateComponent {
  readonly title = input.required<string>();
  readonly body = input<string | null | undefined>(null);
  readonly announce = input(false);
}
