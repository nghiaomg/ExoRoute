export type ButtonTone = 'default' | 'solid' | 'ghost' | 'danger';
export type ButtonSize = 'default' | 'sm' | 'icon';

const BASE = 'inline-flex items-center justify-center gap-[7px] py-0 font-medium no-underline cursor-pointer [transition:background-color_120ms_ease,border-color_120ms_ease,color_120ms_ease,opacity_120ms_ease] rounded-[8px] border disabled:cursor-not-allowed disabled:opacity-50';

const TONE: Record<ButtonTone, string> = {
  default: 'border-rule bg-surface hover:bg-hover',
  solid: 'border-accent bg-accent text-accent-contrast hover:bg-accent hover:opacity-[0.88]',
  ghost: 'border-transparent bg-transparent text-ink-2 hover:bg-hover hover:text-ink',
  danger: 'border-[color-mix(in_srgb,var(--fail)_34%,var(--rule))] bg-fail-bg text-fail hover:bg-[color-mix(in_srgb,var(--fail)_14%,var(--surface))]',
};

const SIZE: Record<ButtonSize, string> = {
  default: 'h-[34px] px-3.5 text-[13px] [&_svg]:h-[15px] [&_svg]:w-[15px]',
  sm: 'h-7 px-2.5 text-[12px] [&_svg]:h-[15px] [&_svg]:w-[15px]',
  icon: 'h-[30px] w-[30px] p-0 text-[13px] [&_svg]:h-[14px] [&_svg]:w-[14px]',
};

/** Tailwind classes that reproduce the legacy `.btn` family from styles/components.css. */
export function buttonClass(tone: ButtonTone = 'default', size: ButtonSize = 'default'): string {
  return [BASE, TONE[tone], SIZE[size]].join(' ');
}
