import { BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreatePmTaskDto } from './dto/create-pm-task.dto';
import { assertPartsRequired, computePartUsage, isPartsRequired } from './parts.util';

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

describe('computePartUsage', () => {
  const tx = (transaction_id: number, transaction_type: string, quantity: number, part_id = 7) => ({
    transaction_id, part_id, part_number: 'BRG-6204', transaction_type, quantity,
  });

  it('nets issue minus return per part, ignoring other types', () => {
    expect(
      computePartUsage([
        tx(1, 'issue', 3),
        tx(2, 'return', 1),
        tx(3, 'receive', 50),
        tx(4, 'return_out', 2),
        tx(5, 'adjustment', 9),
        tx(6, 'issue', 4, 8),
      ]),
    ).toEqual([
      { partId: 7, partNumber: 'BRG-6204', issued: 3, returned: 1, net: 2 },
      { partId: 8, partNumber: 'BRG-6204', issued: 4, returned: 0, net: 4 },
    ]);
  });

  it('compares types case-insensitively', () => {
    expect(computePartUsage([tx(1, 'Issue', 2), tx(2, ' RETURN ', 1)])[0]).toMatchObject({ issued: 2, returned: 1, net: 1 });
  });

  it('counts a repeated transaction_id once', () => {
    expect(computePartUsage([tx(1, 'issue', 3), tx(1, 'issue', 3)])[0]).toMatchObject({ issued: 3, net: 3 });
  });

  it('keeps a negative net when more was returned than issued', () => {
    expect(computePartUsage([tx(1, 'issue', 1), tx(2, 'return', 3)])[0].net).toBe(-2);
  });

  it('skips malformed rows and non-array input', () => {
    expect(computePartUsage([null, 5, { transaction_type: 'issue', quantity: 1 }, tx(1, 'issue', 0), tx(2, 'issue', -1)])).toEqual([]);
    expect(computePartUsage({ error: 'x' })).toEqual([]);
  });
});
