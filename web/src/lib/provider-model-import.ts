
export interface ProviderModelImportMerge {
  available: boolean;
  
  authoritative: boolean;
  importedModels: readonly string[];
  previousModels: readonly string[];
  manualModels: readonly string[];
  pruned: readonly string[];
}

export interface MergedProviderModels {
  models: string[];
  manualModels: string[];
}

export function mergeImportedModels(input: ProviderModelImportMerge): MergedProviderModels {
  const imported = unique(input.importedModels);
  let models: string[];
  if (!input.available) {
    models = [...input.previousModels];
  } else if (input.pruned.length > 0) {
    const pruned = new Set(input.pruned);
    models = unique([
      ...input.previousModels.filter((model) => !pruned.has(model)),
      ...imported,
    ]);
  } else if (!input.authoritative) {
    models = unique([...input.previousModels, ...imported]);
  } else {
    const discovered = new Set(imported);

    models = unique([
      ...imported,
      ...input.manualModels.filter((model) => !discovered.has(model)),
    ]);
  }
  if (input.available) {
    models.sort((left, right) => left.localeCompare(right));
  }
  const listed = new Set(models);
  return { models, manualModels: input.manualModels.filter((model) => listed.has(model)) };
}

function unique(models: readonly string[]): string[] {
  return Array.from(new Set(models));
}
