import { describe, expect, it } from 'vitest';
import { availableChannels, SERVICES_PACKAGE } from './index';

describe('@live-manager/services', () => {
  it('voit les canaux du moteur', () => {
    expect(SERVICES_PACKAGE).toBe('@live-manager/services');
    expect(availableChannels().length).toBeGreaterThan(0);
  });
});
