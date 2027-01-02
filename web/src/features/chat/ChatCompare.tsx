import { For, Show } from 'solid-js';
import { Copy } from 'lucide-solid';
import SelectOptions from '../../components/ui/SelectOptions';
import { buttonClass } from '../../components/ui/button-classes';
import { formatCostMicroUsd, formatCount, type Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import ChatMarkdown from './ChatMarkdown';
import { MAX_COMPARED, MIN_COMPARED, type Compare, type ComparedColumn } from './chat.compare';

interface Props {
  compare: Compare;
  models: Array<{ label: string; value: string; hint?: string }>;
  tr: Translate;
  locale: Locale;
  onCopy: (text: string) => void;
}

export default function ChatCompare(props: Props) {
  const name = (id: string) => props.models.find((model) => model.value === id)?.value ?? id;

  function stats(column: ComparedColumn): string {
    if (column.state === 'running') return props.tr('Loading…');
    if (column.state === 'stopped') return props.tr('Generation stopped');
    if (column.state === 'error') return '';
    const parts = [`${formatCount(column.duration_ms, props.locale)} ms`];
    if (column.usage) parts.push(`${formatCount(column.usage.input_tokens, props.locale)} in · ${formatCount(column.usage.output_tokens, props.locale)} out`);
    if (column.cost_micro_usd !== null) parts.push(formatCostMicroUsd(column.cost_micro_usd, props.locale));
    return parts.join(' · ');
  }

  return (
    <section class="chat-compare grid min-w-0 gap-3 rounded-xl border border-rule bg-surface p-4">
      <div class="flex min-w-0 flex-wrap items-center gap-2">
        <Show when={props.compare.models().length < MAX_COMPARED}>
          <SelectOptions display={{ ariaLabel: props.tr('Add model to compare') }} value="" items={[{ value: '', label: props.tr('Add model to compare') }, ...props.models.filter((model) => !props.compare.models().includes(model.value)).map((model) => ({ value: model.value, label: model.value }))]} onValueChange={props.compare.addModel} />
        </Show>
        <For each={props.compare.models()}>{(id) => (
          <span class="filter-chip-base">{name(id)}<button class="ml-1 size-[18px] cursor-pointer rounded-full border-0 bg-transparent p-0 text-[13px] leading-none text-muted" type="button" aria-label={`${props.tr('Dismiss')} ${id}`} onClick={() => props.compare.removeModel(id)}>×</button></span>
        )}</For>
      </div>
      <form class="grid gap-2" onSubmit={(event) => { event.preventDefault(); void props.compare.run(); }}>
        <textarea class="min-h-20 rounded-lg border border-rule bg-surface px-3 py-2 text-sm text-ink" aria-label={props.tr('Prompt to compare')} placeholder={props.tr('Prompt to compare')} value={props.compare.prompt()} onInput={(event) => props.compare.setPrompt(event.currentTarget.value)} />
        <div class="flex flex-wrap items-center gap-2">
          <button class={buttonClass('solid', 'sm')} type="submit" disabled={props.compare.running() > 0 || props.compare.models().length < MIN_COMPARED || !props.compare.prompt().trim()}>{props.tr('Send to all')}</button>
          <Show when={props.compare.running() > 0}><button class={buttonClass('default', 'sm')} type="button" onClick={props.compare.stop}>{props.tr('Stop generating')}</button></Show>
          <span class="text-[12px] text-muted">{props.tr('Pick 2 to 4 models. Each reply is a separate billed request; comparisons are not saved.')}</span>
        </div>
      </form>
      <div class="grid min-w-0 items-start gap-3 md:grid-cols-2 2xl:grid-cols-4">
        <For each={props.compare.columns}>{(column) => (
          <article class="compare-column grid min-w-0 content-start gap-2 rounded-lg border border-rule p-3" aria-label={column.modelId} aria-busy={column.state === 'running'}>
            <header class="flex items-start justify-between gap-2">
              <h2 class="m-0 min-w-0 text-[13px] font-semibold [overflow-wrap:anywhere]">{column.modelId}</h2>
              <button class="shrink-0 rounded-md border-0 bg-transparent p-1 text-muted hover:text-ink" type="button" aria-label={props.tr('Copy message')} onClick={() => props.onCopy(column.text)}><Copy size={13} aria-hidden="true" /></button>
            </header>
            <Show when={column.reasoning}>
              <details class="text-[12px] text-muted"><summary class="cursor-pointer">{props.tr('Reasoning')}</summary><div class="max-h-40 overflow-y-auto whitespace-pre-wrap">{column.reasoning}</div></details>
            </Show>
            <div class="max-h-[50dvh] overflow-y-auto break-words text-sm leading-6 text-ink"><ChatMarkdown source={column.text} copyLabel={props.tr('Copy')} onCopy={props.onCopy} /></div>
            <Show when={column.state === 'error'}><p role="alert" class="m-0 text-[12px] text-fail">{column.detail}</p></Show>
            <p class="m-0 text-[11px] tabular-nums text-muted">{stats(column)}</p>
          </article>
        )}</For>
      </div>
    </section>
  );
}
