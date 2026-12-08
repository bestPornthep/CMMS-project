import { LinkedPart, PartsRequiredItem } from '../models/pm.model';

export function isLinkedPart(item: PartsRequiredItem): item is LinkedPart {
  return typeof item !== 'string';
}

// One line per part: "PN-100 — Bearing ×2" for a linked part, the text itself for an older free-text one.
export function describePart(item: PartsRequiredItem): string {
  if (!isLinkedPart(item)) return item;
  const name = item.description ? `${item.partNumber} — ${item.description}` : item.partNumber;
  return `${name} ×${item.quantity}`;
}

export function describeParts(items: readonly PartsRequiredItem[] | undefined): string {
  return (items ?? []).map(describePart).join(', ');
}
