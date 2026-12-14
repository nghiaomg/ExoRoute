// English is the synchronous fallback catalog (it is also the key list), so
// the entry bundle carries only `en`. Every other locale loads on demand
// via `ensureLocale`/`loadLocale`; until it arrives `t()` falls back to
// English templates, never to raw keys.
import { storageGet, storageSet } from './storage';
import { en } from './locales/en';
export { en };

interface LocaleDeclaration { value: string; label: string; intl: string; loader?: () => Promise<{ default?: TranslationCatalog } & Record<string, unknown>> }

/** Single locale table: Locale union, options, loaders, and intl mapping all derive from it. */
const LOCALES: ReadonlyArray<LocaleDeclaration> = [
  { value: 'en', label: 'English', intl: 'en-US' },
  { value: 'vi', label: 'Tiếng Việt', intl: 'vi-VN', loader: () => import('./locales/vi') },
  { value: 'zh', label: '简体中文', intl: 'zh-CN', loader: () => import('./locales/zh') },
  { value: 'es', label: 'Español', intl: 'es-ES', loader: () => import('./locales/es') },
  { value: 'pt', label: 'Português (Brasil)', intl: 'pt-BR', loader: () => import('./locales/pt') },
  { value: 'ja', label: '日本語', intl: 'ja-JP', loader: () => import('./locales/ja') },
  { value: 'id', label: 'Bahasa Indonesia', intl: 'id-ID', loader: () => import('./locales/id') },
  { value: 'ko', label: '한국어', intl: 'ko-KR', loader: () => import('./locales/ko') },
  { value: 'de', label: 'Deutsch', intl: 'de-DE', loader: () => import('./locales/de') },
  { value: 'fr', label: 'Français', intl: 'fr-FR', loader: () => import('./locales/fr') },
  { value: 'hi', label: 'हिन्दी', intl: 'hi-IN', loader: () => import('./locales/hi') },
  { value: 'ar', label: 'العربية', intl: 'ar-SA', loader: () => import('./locales/ar') },
];

export type Locale = (typeof LOCALES)[number]['value'];

export const localeOptions: ReadonlyArray<{ value: Locale; label: string }> = LOCALES.map((l) => ({ value: l.value as Locale, label: l.label }));



export type TranslationKey = keyof typeof en;
export type TranslationCatalog = Partial<Record<TranslationKey, string>>;

const catalogs: Partial<Record<Locale, TranslationCatalog>> = { en };


const pendingLocales = new Map<Locale, Promise<boolean>>();

/** Loads (once) the catalog for `locale`; resolves false on any failure. */
export function ensureLocale(locale: Locale): Promise<boolean> {
  if (Object.hasOwn(catalogs, locale)) return Promise.resolve(true);
  const pending = pendingLocales.get(locale);
  if (pending) return pending;
  const loader = LOCALES.find((l) => l.value === locale)?.loader;
  if (!loader) return Promise.resolve(false);
  const promise = loader()
    .then((module) => {
      const catalog = (module.default ?? module[locale]) as TranslationCatalog | undefined;
      if (!catalog || typeof catalog !== 'object') return false;
      catalogs[locale] = catalog;
      return true;
    })
    .catch(() => false)
    .finally(() => pendingLocales.delete(locale));
  pendingLocales.set(locale, promise);
  return promise;
}

/** Synchronous peek for tests and diagnostics; prefer `ensureLocale`. */
export function getCatalog(locale: Locale): TranslationCatalog | undefined {
  return catalogs[locale];
}

/** Every catalog loaded so far; tests enumerate parity through this. */
export function loadedCatalogs(): Partial<Record<Locale, TranslationCatalog>> {
  return { ...catalogs };
}


const LOCALE_STORAGE_KEY = 'exoroute.locale';

export function getIntlLocale(locale: Locale): string {
  return LOCALES.find((l) => l.value === locale)?.intl ?? 'en-US';
}

function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && localeOptions.some((option) => option.value === value);
}

export function getStoredLocale(): Locale {
  try {
    { const saved = storageGet(LOCALE_STORAGE_KEY);
      if (isLocale(saved)) return saved;
    }
  } catch {
    // Storage can be unavailable in private browsing or restricted contexts.
  }

  return 'en';
}

export function saveLocale(locale: Locale): void {
  if (!isLocale(locale)) return;
  try {
    storageSet(LOCALE_STORAGE_KEY, locale);
  } catch {
    // The active locale still applies for this page even if it cannot be persisted.
  }
}

function lookupTemplate(catalog: TranslationCatalog | undefined, key: string): string | undefined {
  if (!catalog) return undefined;
  if (!Object.hasOwn(catalog, key)) return undefined;
  const value = catalog[key as TranslationKey];
  return typeof value === 'string' ? value : undefined;
}

const reportedMissingKeys = new Set<string>();
const reportedMissingPlurals = new Set<string>();

function reportMissing(kind: 'key' | 'plural', locale: string, key: string): void {
  if (typeof console === 'undefined' || typeof (console as { warn?: unknown }).warn !== 'function') return;
  const seen = kind === 'key' ? reportedMissingKeys : reportedMissingPlurals;
  const id = `${locale}:${key}`;
  if (seen.has(id)) return;
  seen.add(id);
  console.warn(`[i18n] missing ${kind} for locale "${locale}": ${key}`);
}

function selectPluralTemplate(
  catalog: TranslationCatalog | undefined,
  intlLocale: string,
  key: string,
  count: number,
): string | undefined {
  if (!catalog) return undefined;
  if (!Number.isFinite(count)) return undefined;
  const rules = new Intl.PluralRules(intlLocale);
  const category = rules.select(count) as string;
  const rest = rules.resolvedOptions().pluralCategories.filter((form) => form !== category);
  const ordered = [category, ...rest.filter((form) => form !== 'other'), ...(rest.includes('other') ? ['other'] : [])];
  for (const form of ordered) {
    const template = lookupTemplate(catalog, `${key}.${form}`);
    if (template !== undefined) return template;
  }
  return undefined;
}

export function t(locale: Locale, key: string, vars?: Record<string, string | number>): string {
  if (typeof key !== 'string') return '';
  const catalog = Object.hasOwn(catalogs, locale) ? catalogs[locale] : undefined;
  // Fire-and-forget warm-up: a later render/lookup picks the locale up.
  if (locale !== 'en' && !catalog) void ensureLocale(locale);
  const count = vars && Object.hasOwn(vars, 'count') ? Number(vars.count) : Number.NaN;
  let template: string | undefined;
  if (Number.isFinite(count) && catalog) {
    template = selectPluralTemplate(catalog, getIntlLocale(locale), key, count);
    if (template === undefined) reportMissing('plural', locale, key);
  }
  if (template === undefined) template = lookupTemplate(catalog, key);
  if (template === undefined) template = lookupTemplate(en, key);
  if (template === undefined) {
    reportMissing('key', locale, key);
    template = key;
  }
  return template.replace(/\{(\w+)\}/g, (placeholder: string, name: string) =>
    vars && Object.hasOwn(vars, name) ? String(vars[name]) : placeholder,
  );
}
