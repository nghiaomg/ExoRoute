const THEME_ATTRIBUTE_IDS = 'light,dark,tokyo-night,catppuccin,linear,cyber-neon,minimal-light,claude-light,claude-dark';

export function themeBootstrapCatalogIds(): string[] {
  return THEME_ATTRIBUTE_IDS.split(',');
}
