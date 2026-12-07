import { describe, expect, it } from 'vitest';
import { CORE_PACKAGE } from './index';

describe('@live-manager/core', () => {
  it('se charge', () => {
    expect(CORE_PACKAGE).toBe('@live-manager/core');
  });
});
