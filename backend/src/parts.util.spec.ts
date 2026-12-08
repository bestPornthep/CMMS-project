import { BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreatePmTaskDto } from './dto/create-pm-task.dto';
import { assertPartsRequired, isPartsRequired } from './parts.util';

describe('CreatePmTaskDto.partsRequired', () => {
  const base = {
    title: 'T', frequency: 'Monthly', assetId: 'A1', productId: 'P1', department: 'D',
    nextDueDate: '2027-01-01', estimatedHours: 1,
  };
  const errorsFor = async (partsRequired: unknown) =>
    (await validate(plainToInstance(CreatePmTaskDto, { ...base, partsRequired }))).map((e) => e.property);

  it('accepts text and linked parts, rejects malformed ones', async () => {
    expect(await errorsFor(['M3 screw', { partId: 7, partNumber: 'BRG', description: 'Bearing', quantity: 2 }])).toEqual([]);
    expect(await errorsFor([{ partId: 7, partNumber: 'BRG', description: 'Bearing', quantity: 0 }])).toEqual(['partsRequired']);
  });
});

describe('partsRequired validation', () => {
  const linked = { partId: 7, partNumber: 'BRG-6204', description: 'Bearing', quantity: 2 };

  it('accepts legacy text, linked parts and a mix of both', () => {
    expect(isPartsRequired([])).toBe(true);
    expect(isPartsRequired(['M3 screw'])).toBe(true);
    expect(isPartsRequired([linked, 'M3 screw'])).toBe(true);
  });

  it.each([
    ['non-integer partId', { ...linked, partId: 1.5 }],
    ['blank partNumber', { ...linked, partNumber: ' ' }],
    ['zero quantity', { ...linked, quantity: 0 }],
    ['fractional quantity', { ...linked, quantity: 1.5 }],
    ['missing description', { partId: 7, partNumber: 'X', quantity: 1 }],
    ['number item', 5],
    ['null item', null],
  ])('rejects %s', (_name, item) => {
    expect(isPartsRequired([item])).toBe(false);
    expect(() => assertPartsRequired([item])).toThrow(BadRequestException);
  });

  it('rejects a non-array and ignores an omitted field', () => {
    expect(() => assertPartsRequired('M3 screw')).toThrow(BadRequestException);
    expect(() => assertPartsRequired(undefined)).not.toThrow();
  });
});
