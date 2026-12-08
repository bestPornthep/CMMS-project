import { BadRequestException } from '@nestjs/common';
import { assertStepParts, assertStepPhotos, stepsMissingPhoto, stripUnknownStepParts } from './step-parts.util';

const part = (partId: number) => ({ partId, partNumber: `P-${partId}`, description: 'x', quantity: 1 });

describe('assertStepParts', () => {
  it('accepts steps that link parts of the plan', () => {
    expect(() => assertStepParts([{ text: 'a', partIds: [1, 2] }, { text: 'b' }], [part(1), part(2), 'grease'])).not.toThrow();
  });

  it('rejects a link to a part that is not in the plan or is free text', () => {
    expect(() => assertStepParts([{ text: 'a', partIds: [3] }], [part(1)])).toThrow(BadRequestException);
    expect(() => assertStepParts([{ text: 'a', partIds: [1] }], ['grease'])).toThrow(BadRequestException);
  });

  it('rejects partIds that are not integers', () => {
    expect(() => assertStepParts([{ text: 'a', partIds: ['1'] }], [part(1)])).toThrow(BadRequestException);
  });

  it('reads JSON strings as stored in the database', () => {
    expect(() => assertStepParts(JSON.stringify([{ text: 'a', partIds: [1] }]), JSON.stringify([part(1)]))).not.toThrow();
  });
});

describe('stripUnknownStepParts', () => {
  it('drops links to parts the task does not have and keeps the rest', () => {
    const result = stripUnknownStepParts(
      [{ text: 'a', partIds: [1, 9], done: true }, { text: 'b', partIds: [9] }, { text: 'c' }],
      [part(1)],
    );
    expect(result).toEqual([{ text: 'a', partIds: [1], done: true }, { text: 'b' }, { text: 'c' }]);
  });
});

describe('assertStepPhotos', () => {
  const stored = [{ text: 'Replace belt', partIds: [1] }, { text: 'Wipe' }];

  it('requires a photo on steps that use a part', () => {
    expect(stepsMissingPhoto(stored, [{ text: 'Replace belt', partIds: [1], done: true }, { text: 'Wipe', done: true }])).toEqual(['Replace belt']);
    expect(() => assertStepPhotos(stored, [{ text: 'Replace belt', partIds: [1] }])).toThrow(BadRequestException);
  });

  it('passes when the part step has a photo, and ignores steps without parts', () => {
    expect(() => assertStepPhotos(stored, [{ text: 'Replace belt', partIds: [1], photoUrl: 'data:image/png;base64,xx' }, { text: 'Wipe' }])).not.toThrow();
  });

  it('cannot be dodged by sending the step back without its partIds', () => {
    expect(stepsMissingPhoto(stored, [{ text: 'Replace belt' }, { text: 'Wipe' }])).toEqual(['Replace belt']);
  });
});
