import { describe, expect, it } from 'vitest';
import { ENGINE_PACKAGE, SERVICES_PACKAGE } from './index';

describe('@live-manager/services', () => {
  it('se charge et voit le moteur', () => {
    expect(SERVICES_PACKAGE).toBe('@live-manager/services');
    expect(ENGINE_PACKAGE).toBe('@live-manager/core');
  });
});
