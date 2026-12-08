import { describeParts, pruneStepLinks, stepRequiresPhoto, toggleStepPart } from './parts.util';

describe('step part links', () => {
  const parts = [{ partId: 1, partNumber: 'A', description: '', quantity: 1 }, 'Grease'];

  it('requires a photo when the step has a linked part, whatever its own flag says', () => {
    expect(stepRequiresPhoto({ requiresPhoto: false, partIds: [1] })).toBe(true);
    expect(stepRequiresPhoto({ requiresPhoto: true })).toBe(true);
    expect(stepRequiresPhoto({ requiresPhoto: false, partIds: [] })).toBe(false);
  });

  it('toggles a link and drops partIds when none is left, keeping the manual flag', () => {
    const linked = toggleStepPart<{ text: string; requiresPhoto: boolean; partIds?: number[] }>({ text: 's', requiresPhoto: true }, 1);
    expect(linked.partIds).toEqual([1]);
    const unlinked = toggleStepPart(linked, 1);
    expect('partIds' in unlinked).toBe(false);
    expect(unlinked.requiresPhoto).toBe(true);
  });

  it('prunes links to parts that left the plan and names the steps it changed', () => {
    const { steps, cleared } = pruneStepLinks(
      [{ text: 'one', partIds: [1, 9] }, { text: 'two', partIds: [9] }, { text: 'three' }],
      parts,
    );
    expect(steps).toEqual([{ text: 'one', partIds: [1] }, { text: 'two' }, { text: 'three' }]);
    expect(cleared).toEqual(['one', 'two']);
  });
});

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
