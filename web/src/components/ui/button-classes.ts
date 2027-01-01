export type ButtonTone = 'default' | 'solid' | 'ghost' | 'danger';
export type ButtonSize = 'default' | 'sm' | 'icon';

const BASE = 'inline-flex items-center justify-center py-0 font-medium no-underline cursor-pointer [transition:background-color_120ms_ease,border-color_120ms_ease,color_120ms_ease,opacity_120ms_ease] rounded-control border disabled:cursor-not-allowed disabled:opacity-50';

const TONE: Record<ButtonTone, string> = {
  default: 'border-rule bg-surface hover:bg-hover',
  solid: 'border-accent bg-accent text-accent-contrast hover:bg-accent hover:opacity-[0.88]',
  ghost: 'border-transparent bg-transparent text-ink-2 hover:bg-hover hover:text-ink',
  danger: 'border-danger-line bg-fail-bg text-fail hover:bg-danger-hover',
};

const SIZE: Record<ButtonSize, string> = {
  default: 'h-[34px] px-3.5 text-[13px] [&_svg]:h-[15px] [&_svg]:w-[15px]',
  sm: 'h-7 px-2.5 text-[12px] [&_svg]:h-[15px] [&_svg]:w-[15px]',
  icon: 'h-[30px] w-[30px] p-0 text-[13px] [&_svg]:h-[14px] [&_svg]:w-[14px]',
};

/** Tailwind classes that reproduce the legacy `.btn` family from styles/components.css. `gap` keeps a
 * caller's legacy spacing when it differs from the default 7px. */
export function buttonClass(tone: ButtonTone = 'default', size: ButtonSize = 'default', gap = 'gap-[7px]'): string {
  return [BASE, gap, TONE[tone], SIZE[size]].join(' ');
}

/** Replaces hover utilities of an icon button with the destructive hover state. */
export function dangerIconClass(base: string, options: { staticDanger?: boolean } = {}): string {
  const kept = base.split(' ').filter((token) => token && !token.startsWith('hover:') && !(options.staticDanger && token === 'text-muted'));
  return [...kept, options.staticDanger ? 'text-fail' : '', 'hover:border-fail/35', 'hover:bg-fail/10', 'hover:text-fail'].filter(Boolean).join(' ');
}

/** Compact text button used by the provider model panels. Size and colour are added by the caller. */
export const compactTextButton = 'inline-flex items-center justify-center min-h-(--control-height-compact) px-2 py-0 rounded-control border border-transparent bg-transparent font-medium leading-none no-underline text-ink cursor-pointer [transition:background-color_120ms_ease,border-color_120ms_ease,color_120ms_ease,opacity_120ms_ease] hover:not-disabled:bg-hover focus-visible:outline-2 focus-visible:outline-focus-ring focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:size-3.5 [&_svg]:flex-none';
