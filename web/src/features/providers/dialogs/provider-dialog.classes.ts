import { buttonClass } from '../../../components/ui/button-classes';

export const providerDrawerFullscreen = 'max-[720px]:fixed! max-[720px]:inset-0! max-[720px]:m-0! max-[720px]:h-[100dvh]! max-[720px]:max-h-[100dvh]! max-[720px]:w-full! max-[720px]:max-w-none! max-[720px]:rounded-none! max-[720px]:border-0!';

export const providerIconButton = 'inline-grid size-6.5 min-h-[var(--control-height)] shrink-0 cursor-pointer place-items-center rounded-md border border-rule bg-surface p-0 text-muted transition-colors hover:border-rule-strong hover:bg-hover hover:text-accent focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)] focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:size-3.5 [&_svg]:shrink-0';

export const providerConfigControl = 'min-h-[var(--control-height)] w-full min-w-0 rounded-[var(--radius-control)] border border-rule bg-surface px-3.5 py-1.5 text-xs text-ink placeholder:text-muted transition-[border-color,outline-color] duration-150 focus:border-accent-text focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-[var(--focus-ring)] focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-55 disabled:bg-surface-sunken';

export const providerConfigSelect = 'min-h-[var(--control-height)] w-full cursor-pointer appearance-none rounded-[var(--radius-control)] border border-rule bg-surface-sunken py-1.5 ps-3 pe-9 text-ink transition-[border-color,outline-color] duration-150 hover:border-muted focus:border-accent-text focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-[var(--focus-ring)] focus-visible:outline-offset-2 disabled:cursor-default disabled:opacity-55';

export const providerConfigSection = 'grid gap-3 border-b border-rule pb-4 last:border-b-0 last:pb-0';

export const providerTextControl = 'h-[var(--control-height)] w-full min-w-0 rounded-[var(--radius-control)] border border-rule bg-surface px-3.5 text-xs text-ink placeholder:text-muted focus:border-accent-text focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]';

export const providerPlainInput = 'h-[var(--control-height)] w-full min-w-0 rounded-[8px] border border-rule bg-surface px-2.5 text-ink outline-0 [transition:border-color_120ms_ease] placeholder:text-ink-3 focus:border-ink';

export const providerFormError = 'm-0 rounded-[8px] border border-[color-mix(in_srgb,var(--fail)_35%,var(--rule))] bg-fail-bg px-[11px] py-[9px] text-[12px] leading-[1.45] text-fail';

export const providerDrawerHeading = 'modal-heading drawer-header sticky top-0 z-2 m-0 flex flex-none items-start justify-between gap-4 border-b border-rule bg-surface px-5 py-4';

export const providerModalHeading = 'flex items-start justify-between gap-4 px-5 pt-[18px]';

export const providerModalKicker = 'text-[10px] font-semibold uppercase tracking-[0.08em] text-ink-2';

export const providerModalTitle = 'm-0 text-[17px] font-semibold';

export const providerRemoveKeyButton = 'inline-flex h-7 items-center justify-center rounded-[8px] border border-fail/35 bg-fail/10 px-2 text-[12px] font-medium text-fail no-underline [transition:background-color_120ms_ease,border-color_120ms_ease,color_120ms_ease,opacity_120ms_ease] hover:bg-fail/15 disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:size-[15px]';

export const providerSolidIconButton = buttonClass('solid', 'default', 'gap-1.5');

const providerButtonBase = 'inline-flex items-center justify-center rounded-control border font-medium leading-none no-underline cursor-pointer [transition:background-color_120ms_ease,border-color_120ms_ease,color_120ms_ease,opacity_120ms_ease] focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-[var(--focus-ring)] focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:size-3.5 [&_svg]:shrink-0';

export const providerButtonPrimary = `${providerButtonBase} min-h-[var(--control-height)] gap-1.5 border-action bg-action px-2.5 text-[12px] text-action-contrast hover:not-disabled:opacity-[0.88]`;

export const providerButtonSecondary = `${providerButtonBase} min-h-[var(--control-height)] gap-[7px] border-rule bg-surface px-2.5 text-[12px] text-ink hover:not-disabled:bg-hover`;

export const providerButtonSecondaryCompact = `${providerButtonBase} min-h-[var(--control-height-compact)] gap-[7px] border-rule bg-surface px-2 text-[11.5px] text-ink hover:not-disabled:bg-hover`;
