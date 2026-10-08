import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { LogIn, LucideAngularModule } from 'lucide-angular';
import { provideLucideIcons } from '@shared/icons';

import { EmptyStateComponent } from '@shared/components';

/**
 * Shown in place of an auth-gated directory (categories, brands, vendors,
 * FAQs) when the visitor is a guest. Sends them to sign-in and back here.
 */
@Component({
  selector: 'app-sign-in-nudge',
  imports: [RouterLink, TranslatePipe, EmptyStateComponent, LucideAngularModule],
  providers: [provideLucideIcons({ LogIn })],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-empty-state [title]="title() | translate" [body]="body() | translate">
      <a class="btn" routerLink="/auth/sign-in" [queryParams]="{ returnUrl: returnUrl() }">
        <lucide-icon name="log-in" />
        {{ 'common.signIn' | translate }}
      </a>
    </app-empty-state>
  `,
})
export class SignInNudgeComponent {
  private readonly router = inject(Router);

  readonly title = input('common.signInToSee');
  readonly body = input('common.signInNudgeBody');

  returnUrl(): string {
    return this.router.url;
  }
}
