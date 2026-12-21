import { storageGet, storageRemove, storageSet } from '../../lib/storage';
import { nextId } from './chat.ids';

export interface SavedPrompt {
  id: string;
  name: string;
  
  body: string;
  createdAt: number;
}

const PROMPT_STORAGE_KEY = 'exoroute.workspace-chat.prompts.v1';
const MAX_SAVED_PROMPTS = 200;
const MAX_PROMPT_NAME_CHARS = 120;
const MAX_PROMPT_BODY_CHARS = 32 * 1024;

export function loadPrompts(): SavedPrompt[] {
  try {
    const raw = storageGet(PROMPT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((entry): entry is Partial<SavedPrompt> => Boolean(entry) && typeof entry === 'object')
      .filter(
        (entry) =>
          typeof entry.id === 'string' &&
          typeof entry.name === 'string' &&
          typeof entry.body === 'string',
      )
      .slice(0, MAX_SAVED_PROMPTS)
      .map((entry) => ({
        id: entry.id as string,
        name: (entry.name as string).slice(0, MAX_PROMPT_NAME_CHARS),
        body: (entry.body as string).slice(0, MAX_PROMPT_BODY_CHARS),
        createdAt: typeof entry.createdAt === 'number' ? entry.createdAt : 0,
      }));
  } catch {
    return [];
  }
}

export function savePrompts(prompts: SavedPrompt[]): void {
  try {
    storageSet(
      PROMPT_STORAGE_KEY,
      JSON.stringify(prompts.slice(0, MAX_SAVED_PROMPTS)),
    );
  } catch {

  }
}

export function makePrompt(name: string, body: string): SavedPrompt {
  const trimmedName = name.trim().slice(0, MAX_PROMPT_NAME_CHARS) || 'Prompt';
  return {
    id: `prompt-${Date.now()}-${nextId()}`,
    name: trimmedName,
    body: body.slice(0, MAX_PROMPT_BODY_CHARS),
    createdAt: Date.now(),
  };
}

export function parseSlashSave(text: string): { name: string; body: string } | null {
  const match = /^\/save\s+(\S+)\s*([\s\S]+)$/.exec(text.trim());
  if (!match) return null;
  return { name: match[1].slice(0, MAX_PROMPT_NAME_CHARS), body: match[2].trim() };
}

export function parseSlashUse(text: string, prompts: SavedPrompt[]): SavedPrompt | null {
  const match = /^\/use\s+(.+)$/.exec(text.trim());
  if (!match) return null;
  const wanted = match[1].trim().toLowerCase();
  if (!wanted) return null;
  return prompts.find((prompt) => prompt.name.toLowerCase() === wanted) ?? null;
}

export function findPromptByName(prompts: SavedPrompt[], name: string): SavedPrompt | null {
  const wanted = name.trim().toLowerCase();
  if (!wanted) return null;
  return prompts.find((prompt) => prompt.name.toLowerCase() === wanted) ?? null;
}
