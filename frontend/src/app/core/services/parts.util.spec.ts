import { describeParts } from './parts.util';

describe('describeParts', () => {
  it('shows linked parts with quantity and keeps free text as typed', () => {
    const text = describeParts([
      { partId: 1, partNumber: 'BRG-6205', description: 'Bearing 6205', quantity: 2 },
      'Grease',
    ]);
    expect(text).toBe('BRG-6205 — Bearing 6205 ×2, Grease');
  });

  it('drops the dash when a linked part has no description', () => {
    expect(describeParts([{ partId: 1, partNumber: 'BRG-6205', description: '', quantity: 1 }])).toBe('BRG-6205 ×1');
  });

  it('is empty when there are no parts', () => {
    expect(describeParts(undefined)).toBe('');
  });
});
