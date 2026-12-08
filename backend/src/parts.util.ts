import { BadRequestException } from '@nestjs/common';

// A part picked from the Inventory system. Stock and locations are never stored; they are fetched live.
export interface LinkedPart {
  partId: number;
  partNumber: string;
  description: string;
  quantity: number;
}

// Legacy PM plans store free-text strings; new ones store linked parts.
export type PartsRequiredItem = string | LinkedPart;

export function isLinkedPart(value: unknown): value is LinkedPart {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    Number.isInteger(v.partId) &&
    typeof v.partNumber === 'string' && v.partNumber.trim() !== '' &&
    typeof v.description === 'string' &&
    Number.isInteger(v.quantity) && (v.quantity as number) > 0
  );
}

export function isPartsRequired(value: unknown): value is PartsRequiredItem[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string' || isLinkedPart(item));
}

export function assertPartsRequired(value: unknown): void {
  if (value === undefined) return;
  if (!isPartsRequired(value)) {
    throw new BadRequestException(
      'partsRequired must be a list of text or linked parts { partId, partNumber, description, quantity > 0 }',
    );
  }
}
