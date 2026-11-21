import { ResetFlowStore } from './reset-flow.store';

describe('ResetFlowStore', () => {
  it('requires the six-digit verification code before continuing to reset', () => {
    const flow = new ResetFlowStore();
    flow.start('buyer@example.test');

    flow.verified('1234');
    expect(flow.hasCode()).toBe(false);

    flow.verified('123456');
    expect(flow.hasCode()).toBe(true);
  });
});
