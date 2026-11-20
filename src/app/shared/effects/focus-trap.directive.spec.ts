import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FocusTrapDirective } from './focus-trap.directive';

@Component({
  imports: [FocusTrapDirective],
  template: `<button id="trigger">Open</button>
    <div role="dialog" aria-modal="true" [appFocusTrap]="open()"><button>Close</button></div>`,
})
class Host {
  readonly open = signal(false);
}

describe('FocusTrapDirective', () => {
  it('moves focus into the dialog when opened and returns it to the trigger when closed', async () => {
    const fixture = TestBed.createComponent(Host);
    document.body.append(fixture.nativeElement);
    fixture.detectChanges();
    const trigger = fixture.nativeElement.querySelector('#trigger') as HTMLButtonElement;
    const dialog = fixture.nativeElement.querySelector('[role=dialog]') as HTMLElement;
    trigger.focus();

    fixture.componentInstance.open.set(true);
    fixture.detectChanges();
    await Promise.resolve();
    expect(dialog.contains(document.activeElement)).toBe(true);

    fixture.componentInstance.open.set(false);
    fixture.detectChanges();
    expect(document.activeElement).toBe(trigger);
    fixture.nativeElement.remove();
  });
});
