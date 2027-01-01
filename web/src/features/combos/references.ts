import type { GatewayCombo } from '../../lib/types';

export function cyclingComboIds(
  loadedCombos: GatewayCombo[],
  rootId: string | undefined,
): Set<string> {
  const blocking = new Set<string>();
  if (!rootId) return blocking;
  const parentsByChild = new Map<string, string[]>();
  for (const combo of loadedCombos) {
    for (const target of combo.targets) {
      if (!target.combo_id) continue;
      const parents = parentsByChild.get(target.combo_id);
      if (parents) {
        parents.push(combo.id);
      } else {
        parentsByChild.set(target.combo_id, [combo.id]);
      }
    }
  }
  const pending = [rootId];
  while (pending.length > 0) {
    const comboId = pending.pop();
    if (comboId === undefined || blocking.has(comboId)) continue;
    blocking.add(comboId);
    pending.push(...(parentsByChild.get(comboId) ?? []));
  }
  return blocking;
}

const MAX_NESTING_DEPTH = 8;

const MAX_EXPANSION_NODES = 4_096;

interface Walk {
  byId: Map<string, GatewayCombo>;
  budget: number;
}

export function flattenedTargetCount(combo: GatewayCombo, combos: GatewayCombo[]): number {
  const walk: Walk = {
    byId: new Map(combos.map((entry) => [entry.id, entry])),
    budget: MAX_EXPANSION_NODES,
  };
  return countTargets(combo, walk, new Set<string>(), 0);
}

function countTargets(
  combo: GatewayCombo,
  walk: Walk,
  branch: ReadonlySet<string>,
  depth: number,
): number {

  if (depth > MAX_NESTING_DEPTH || branch.has(combo.id) || walk.budget <= 0) return 0;
  walk.budget -= 1;
  const nextBranch = new Set(branch).add(combo.id);
  let total = 0;
  for (const target of combo.targets) {
    if (!target.combo_id) {
      total += 1;
      continue;
    }
    const nested = walk.byId.get(target.combo_id);
    if (nested) total += countTargets(nested, walk, nextBranch, depth + 1);
  }
  return total;
}
