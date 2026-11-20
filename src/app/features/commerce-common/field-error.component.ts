import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl } from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { map, startWith, switchMap } from 'rxjs';

import { describeControlError } from './form.utils';
import { IconComponent } from '@shared/icons';

/**
 * Inline validation copy under a field. Listens to the control's unified
 * `events` stream so it re-renders on value, status and touched changes under
 * zoneless change detection. `role="alert"` announces backend 422 messages.
 * Pass `errorId` and reference it from the input's `aria-describedby`.
 */
@Component({
  selector: 'app-field-error',
  imports: [TranslatePipe, IconComponent],
  template: `
    @if (message(); as m) {
      <span class="app-field-error" role="alert" [attr.id]="errorId()">
        <app-icon name="triangle-alert" aria-hidden="true" />
        {{ m.translate ? (m.text | translate: m.params) : m.text }}
      </span>
    }
  `,
  styles: `
    :host {
      display: block;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FieldErrorComponent {
  readonly control = input.required<AbstractControl>();
  /** Id for the message, so the input can point at it with `aria-describedby`. */
  readonly errorId = input<string | null>(null);

  readonly message = toSignal(
    toObservable(this.control).pipe(
      switchMap((control) =>
        control.events.pipe(
          startWith(null),
          map(() => describeControlError(control)),
        ),
      ),
    ),
    { initialValue: null },
  );
}
