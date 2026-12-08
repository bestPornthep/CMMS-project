import { BadRequestException } from '@nestjs/common';
import { isLinkedPart } from './parts.util';

// A checklist step can name the Inventory parts it uses (`partIds`, taken from the task's linked partsRequired).
// Such a step always needs a photo, whatever its own requiresPhoto flag says.
interface Step {
  text?: unknown;
  partIds?: unknown;
  photoUrl?: unknown;
  [key: string]: unknown;
}

const asList = (raw: unknown): unknown[] => {
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const partIdsOf = (step: unknown): number[] => {
  const ids = (step as Step | null)?.partIds;
  return Array.isArray(ids) ? ids.filter((id): id is number => Number.isInteger(id)) : [];
};

const linkedPartIds = (partsRequired: unknown): Set<number> =>
  new Set(asList(partsRequired).filter(isLinkedPart).map((p) => p.partId));

const label = (step: unknown) => String((step as Step | null)?.text ?? '').trim() || '(unnamed step)';

// Rejects a checklist whose steps name parts that are not Inventory-linked parts of the same plan.
export function assertStepParts(checklist: unknown, partsRequired: unknown): void {
  if (checklist === undefined || checklist === null) return;
  const known = linkedPartIds(partsRequired);
  for (const step of asList(checklist)) {
    const ids = (step as Step | null)?.partIds;
    if (ids === undefined) continue;
    if (!Array.isArray(ids) || ids.some((id) => !Number.isInteger(id))) {
      throw new BadRequestException(`Checklist step "${label(step)}": partIds must be a list of part ids`);
    }
    if (ids.some((id) => !known.has(id))) {
      throw new BadRequestException(`Checklist step "${label(step)}" uses a part that is not in this plan's parts list`);
    }
  }
}

// Drops step links to parts a task does not have. Used when a series edit reaches tasks whose own parts list is not updated.
export function stripUnknownStepParts<T>(checklist: T[], partsRequired: unknown): T[] {
  const known = linkedPartIds(partsRequired);
  return checklist.map((step) => {
    if (!Array.isArray((step as Step | null)?.partIds)) return step;
    const kept = partIdsOf(step).filter((id) => known.has(id));
    const { partIds: _dropped, ...rest } = step as Step;
    return (kept.length > 0 ? { ...rest, partIds: kept } : rest) as T;
  });
}

// Steps that use a part but have no photo yet. The stored checklist decides which steps use parts,
// so a client cannot dodge the rule by sending the step back without its partIds.
export function stepsMissingPhoto(stored: unknown, submitted: unknown): string[] {
  const storedSteps = asList(stored);
  return asList(submitted)
    .filter((step, index) => {
      const old = storedSteps[index] as Step | undefined;
      const sameStep = old && String(old.text ?? '') === String((step as Step | null)?.text ?? '');
      const usesPart = partIdsOf(step).length > 0 || (sameStep && partIdsOf(old).length > 0);
      const photo = (step as Step | null)?.photoUrl;
      return usesPart && !(typeof photo === 'string' && photo.trim() !== '');
    })
    .map(label);
}

export function assertStepPhotos(stored: unknown, submitted: unknown): void {
  const missing = stepsMissingPhoto(stored, submitted);
  if (missing.length > 0) {
    throw new BadRequestException(`A photo is required for steps that use a spare part: ${missing.join(', ')}`);
  }
}
