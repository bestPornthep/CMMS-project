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

// What Inventory booked against a PM task, per part. `net` = issued - returned (may be negative if more was returned than issued).
export interface PartUsage {
  partId: number;
  partNumber: string;
  issued: number;
  returned: number;
  net: number;
}

// Sums Inventory transactions that reference one PM task. Only `issue` (+) and `return` (-) count;
// receive, return_out, adjustment and unknown types are ignored. Types are compared case-insensitively
// and a repeated transaction_id is counted once, so reading the same rows twice never double counts.
export function computePartUsage(transactions: unknown): PartUsage[] {
  if (!Array.isArray(transactions)) return [];
  const byPart = new Map<number, PartUsage>();
  const seen = new Set<unknown>();
  for (const tx of transactions) {
    if (!tx || typeof tx !== 'object') continue;
    const t = tx as Record<string, unknown>;
    const type = String(t.transaction_type ?? '').trim().toLowerCase();
    if (type !== 'issue' && type !== 'return') continue;
    const quantity = Number(t.quantity);
    if (!Number.isInteger(t.part_id) || !Number.isFinite(quantity) || quantity <= 0) continue;
    if (t.transaction_id !== undefined && t.transaction_id !== null) {
      if (seen.has(t.transaction_id)) continue;
      seen.add(t.transaction_id);
    }
    const partId = t.part_id as number;
    const usage = byPart.get(partId) ?? {
      partId,
      partNumber: String(t.part_number ?? '').trim(),
      issued: 0,
      returned: 0,
      net: 0,
    };
    if (type === 'issue') usage.issued += quantity;
    else usage.returned += quantity;
    usage.net = usage.issued - usage.returned;
    byPart.set(partId, usage);
  }
  return [...byPart.values()].sort((a, b) => a.partId - b.partId);
}

export function assertPartsRequired(value: unknown): void {
  if (value === undefined) return;
  if (!isPartsRequired(value)) {
    throw new BadRequestException(
      'partsRequired must be a list of text or linked parts { partId, partNumber, description, quantity > 0 }',
    );
  }
}
