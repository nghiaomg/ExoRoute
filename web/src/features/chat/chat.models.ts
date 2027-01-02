import { storageGet, storageRemove, storageSet } from '../../lib/browser/storage';
import type { WorkspaceChatModelOption } from '../../lib/types';

export function splitModelId(id: string): { prefix: string; model: string } {
  const [prefix = '', ...rest] = id.split('/');
  return { prefix, model: rest.join('/') };
}

export function modelDisplayName(id: string): string {
  const segments = id.split('/').filter((segment) => segment.length > 0);
  return segments.length ? segments[segments.length - 1] : id;
}

export function modelProviderPrefix(id: string): string {
  const { prefix, model } = splitModelId(id);
  return model ? prefix : '';
}

const MODEL_STORAGE_KEY = 'exoroute.workspace-chat.model.v1';
const MAX_MODEL_ID_CHARS = 256;

export function loadLastModelId(): string {
  try {
    const raw = storageGet(MODEL_STORAGE_KEY);
    return raw && raw.length <= MAX_MODEL_ID_CHARS ? raw : '';
  } catch {
    return '';
  }
}

export function saveLastModelId(modelId: string): void {
  try {
    if (modelId) storageSet(MODEL_STORAGE_KEY, modelId.slice(0, MAX_MODEL_ID_CHARS));
    else storageRemove(MODEL_STORAGE_KEY);
  } catch {

  }
}

export function defaultModelId(
  options: WorkspaceChatModelOption[],
  current: string,
  remembered = '',
): string {
  const available = (id: string): boolean => Boolean(id) && options.some((option) => option.id === id);
  if (available(current)) return current;
  if (available(remembered)) return remembered;
  return options[0]?.id ?? '';
}
