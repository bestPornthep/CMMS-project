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

export function linkedPartsOf(items: readonly PartsRequiredItem[] | undefined): LinkedPart[] {
  return (items ?? []).filter(isLinkedPart);
}

interface PartStep {
  text: string;
  requiresPhoto?: boolean;
  partIds?: number[];
}

// A step that uses a part always needs a photo; the stored requiresPhoto flag is kept so unlinking restores it.
export function stepRequiresPhoto(step: Pick<PartStep, 'requiresPhoto' | 'partIds'>): boolean {
  return !!step.requiresPhoto || (step.partIds?.length ?? 0) > 0;
}

export function toggleStepPart<T extends PartStep>(step: T, partId: number): T {
  const ids = step.partIds ?? [];
  const next = ids.includes(partId) ? ids.filter(id => id !== partId) : [...ids, partId];
  const { partIds: _old, ...rest } = step;
  return (next.length > 0 ? { ...rest, partIds: next } : rest) as T;
}

// Removes links to parts that are no longer in the plan; `cleared` names the steps that lost a link.
export function pruneStepLinks<T extends PartStep>(
  steps: readonly T[],
  parts: readonly PartsRequiredItem[],
): { steps: T[]; cleared: string[] } {
  const known = new Set(linkedPartsOf(parts).map(p => p.partId));
  const cleared: string[] = [];
  const pruned = steps.map(step => {
    const ids = step.partIds ?? [];
    const kept = ids.filter(id => known.has(id));
    if (kept.length === ids.length) return step;
    cleared.push(step.text);
    const { partIds: _old, ...rest } = step;
    return (kept.length > 0 ? { ...rest, partIds: kept } : rest) as T;
  });
  return { steps: pruned, cleared };
}

export function stepPartNames(step: Pick<PartStep, 'partIds'>, parts: readonly PartsRequiredItem[] | undefined): string {
  const byId = new Map(linkedPartsOf(parts).map(p => [p.partId, p]));
  return (step.partIds ?? [])
    .map(id => byId.get(id))
    .filter((p): p is LinkedPart => !!p)
    .map(p => p.partNumber)
    .join(', ');
}
