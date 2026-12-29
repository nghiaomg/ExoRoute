import SelectSearchSolid, { type SelectSearchDisplay, type SelectSearchItem } from '../../components/ui/SelectSearch';

export type ComboSelectItem = SelectSearchItem;
export type ComboSelectDisplay = SelectSearchDisplay;

export const comboInputClass = 'w-full min-w-0 h-[34px] px-2.5 border border-rule rounded-[8px] bg-surface text-ink [outline:0] [transition:border-color_120ms_ease] placeholder:text-ink-3 focus:border-ink';
export const comboSelectClass = 'w-full min-w-0 h-[34px] px-2.5 border border-rule rounded-[8px] bg-surface text-ink [outline:0] [transition:border-color_120ms_ease] focus:border-ink';

export default SelectSearchSolid;
