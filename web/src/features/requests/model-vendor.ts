import subqLogo from '../../../../assets/providers/subq.svg';

const VENDOR_ALIASES: ReadonlyArray<readonly [stem: string, tokens: readonly string[]]> = [
  ['subq', ['subq', 'savant']],
  ['devinai', ['devin', 'swe']],
  ['openai', ['gpt', 'o1', 'o3', 'o4', 'codex', 'chatgpt', 'davinci']],
  ['claude', ['claude', 'anthropic']],
  ['gemini', ['gemini', 'google', 'imagen', 'palm']],
  ['grok', ['grok', 'xai']],
  ['deepseek', ['deepseek']],
  ['kimi', ['kimi', 'moonshot']],
  ['minimax', ['minimax', 'abab']],
  ['xiaomi', ['mimo', 'xiaomi']],
  ['z-ai', ['glm', 'zai', 'zhipu']],
  ['qwen', ['qwen', 'qwq']],
  ['nvidia', ['nemotron']],
  ['meta', ['llama', 'meta']],
  ['mistral', ['mistral', 'mixtral', 'codestral', 'magistral', 'devstral', 'pixtral']],
  ['tencenthy', ['hy', 'hunyuan', 'tencent']],
  ['poolside', ['poolside', 'laguna']],
  ['sakana', ['sakana', 'fugu']],
  ['inclusion', ['ling', 'ring']],
  ['perplexity', ['perplexity', 'sonar', 'pplx']],
  ['groq', ['groq']],
  ['cerebras', ['cerebras']],
  ['together', ['together']],
  ['fireworks', ['fireworks']],
];

function modelTokens(model: string): string[] {
  return model
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 1 && /[a-z]/.test(token));
}

function matchesAlias(token: string, alias: string): boolean {
  if (token === alias) return true;
  if (!token.startsWith(alias)) return false;

  const suffix = token.slice(alias.length);
  return suffix.length > 0 && /^\d/.test(suffix);
}

function aliasStem(token: string): string | null {
  for (const [stem, aliases] of VENDOR_ALIASES) {
    if (aliases.some((alias) => matchesAlias(token, alias))) return stem;
  }
  return null;
}

export function pickModelVendor(model: string | null | undefined, available: ReadonlySet<string>): string | null {
  if (!model) return null;
  for (const token of modelTokens(model)) {
    const stem = aliasStem(token) ?? token;
    if (available.has(stem)) return stem;
  }
  return null;
}

const MODEL_LOGOS: Readonly<Record<string, string>> = { subq: subqLogo };

export function modelLogoSrc(model: string | null | undefined): string | null {
  const vendor = pickModelVendor(model, new Set(Object.keys(MODEL_LOGOS)));
  return vendor ? (MODEL_LOGOS[vendor] ?? null) : null;
}
