import { describe, expect, it } from 'vitest';
import { gpsMapsHref } from './saleLocation';

describe('gpsMapsHref', () => {
  it('links a latitude, longitude pair', () => {
    expect(gpsMapsHref('49.895136, -97.138374')).toBe('https://www.google.com/maps?q=49.895136,-97.138374');
    expect(gpsMapsHref(' 53.5,-113.49 ')).toBe('https://www.google.com/maps?q=53.5,-113.49');
  });
  it('leaves anything else as plain text', () => {
    expect(gpsMapsHref('near the gas station')).toBeNull();
    expect(gpsMapsHref('95, 10')).toBeNull();
    expect(gpsMapsHref(null)).toBeNull();
  });
});
