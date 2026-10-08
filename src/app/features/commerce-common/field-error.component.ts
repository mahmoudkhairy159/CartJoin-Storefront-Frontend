import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl } from '@angular/forms';
import { TranslatePipe } from '@ngx-translate/core';
import { map, startWith, switchMap } from 'rxjs';

import { describeControlError } from './form.utils';

/**
 * Inline validation copy under a field. Listens to the control's unified
 * `events` stream so it re-renders on value, status and touched changes under
 * zoneless change detection. `role="alert"` announces backend 422 messages.
 */
@Component({
  selector: 'app-field-error',
  imports: [TranslatePipe],
  template: `
    @if (message(); as m) {
      <span class="app-field-error" role="alert">
        <span class="mark" aria-hidden="true">⚠</span>
        {{ m.translate ? (m.text | translate: m.params) : m.text }}
      </span>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .mark {
      font-size: 11px;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FieldErrorComponent {
  readonly control = input.required<AbstractControl>();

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
