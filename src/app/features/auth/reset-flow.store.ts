import { Injectable, computed, signal } from '@angular/core';

export const RESET_CODE_LENGTH = 6;

/**
 * Carries `identity` (and the verified `code`) between the three reset
 * screens: forgot → verify → reset. Memory only — refreshing the tab sends the
 * customer back to the start, which is the safe default for a reset flow.
 */
@Injectable({ providedIn: 'root' })
export class ResetFlowStore {
  private readonly identitySignal = signal('');
  private readonly codeSignal = signal('');

  readonly identity = this.identitySignal.asReadonly();
  readonly code = this.codeSignal.asReadonly();
  readonly hasIdentity = computed(() => this.identitySignal().trim().length > 0);
  readonly hasCode = computed(() => this.codeSignal().length === RESET_CODE_LENGTH);

  start(identity: string): void {
    this.identitySignal.set(identity.trim());
    this.codeSignal.set('');
  }

  verified(code: string): void {
    this.codeSignal.set(code);
  }

  clear(): void {
    this.identitySignal.set('');
    this.codeSignal.set('');
  }
}
