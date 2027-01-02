import { ArrowRight, ExternalLink } from 'lucide-solid';
import type { Locale } from '../../lib/i18n';
import { t } from '../../lib/i18n';
import { pagePaths } from '../../lib/navigation/navigation';
import { docsCopy } from './docsCopy';
import DocsCodeBlockSolid from './DocsCodeBlock';

interface Props { locale: Locale; }

const kicker = 'inline-flex items-center gap-2 text-[11px] font-semibold tracking-[.08em] uppercase text-ink-2';
const kickerLine = 'h-px w-[22px] bg-ink-2';
const sectionHeading = 'grid gap-2';
const sectionTitle = 'text-[19px] font-[650] leading-[1.25] tracking-[-0.01em] [@media(max-width:640px)]:text-[17px]';
const sectionBody = 'm-0 text-[13px] leading-[1.6] text-ink-2 [overflow-wrap:anywhere]';
const tableWrap = 'docs-table-wrap max-w-full overflow-x-auto rounded-[10px] border border-rule bg-surface px-3 pt-1 pb-0.5';
const table = 'docs-table w-full min-w-[560px] border-collapse text-[12.5px]';
const tableRow = 'even:bg-[color-mix(in_srgb,var(--surface-2)_55%,transparent)] hover:bg-hover last:[&_td]:[border-bottom:0]';
const tableCell = 'border-b border-b-rule px-3 py-2.5 align-top text-ink-2 leading-[1.55] [overflow-wrap:anywhere] first:text-ink';
const tableCode = 'text-ink text-caption [font-family:var(--mono)]';
const inlineNote = 'flex gap-[7px] rounded-control border border-rule bg-surface-2 px-[9px] py-2 text-[11px] leading-[1.45] text-ink-2';
const primaryButton = 'inline-flex h-[38px] items-center gap-2 rounded-[8px] bg-action px-4 text-[13px] font-medium text-action-contrast no-underline';

export default function DocsIntegrationsPageSolid(props: Props) {
  const copy = () => docsCopy(props.locale);

  return (
    <div class="grid max-w-[920px] grid-cols-[minmax(0,1fr)] gap-[34px]">
      <header>
        <div class={kicker}><span class={kickerLine}></span>{copy().integrations.eyebrow}</div>
        <h1 class="mt-2.5 mb-0 tracking-[-0.03em] [font-size:clamp(24px,2.6vw,26px)]">{copy().integrations.title}</h1>
        <p class="mt-2.5 max-w-[70ch] text-[15px] leading-[1.65] text-ink-2">{copy().integrations.intro}</p>
      </header>

      <section class="grid gap-[18px]">
        <div class={sectionHeading}><span class={kicker}><span class={kickerLine}></span>01</span><h2 class={sectionTitle}>{copy().integrations.connectionTitle}</h2><p class={sectionBody}>{copy().integrations.connectionBody}</p></div>
        <div class={tableWrap}><table class={table}><tbody>{copy().integrations.connectionFields.map((field) => <tr class={tableRow}><td class={tableCell}>{field.label}</td><td class={tableCell}><code class={tableCode}>{field.value}</code></td></tr>)}</tbody></table></div>
        <div class="rounded-[8px] border border-rule border-l-[3px] border-l-accent bg-surface-2 px-3.5 py-3 text-[12.5px] leading-[1.55] text-ink-2"><strong class="text-ink">{copy().integrations.compatibilityNote}</strong></div>
      </section>

      <section class="grid gap-[18px]">
        <div class={sectionHeading}><span class={kicker}><span class={kickerLine}></span>02</span><h2 class={sectionTitle}>{t(props.locale, 'Choose your client')}</h2><p class={sectionBody}>{t(props.locale, 'Jump to')}</p></div>
        <div class="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-3.5 [@media(max-width:1023px)]:grid-cols-[1fr]">
          {copy().integrations.guides.map((guide, index) => (
            <article class="flex min-w-0 flex-col gap-2.5 rounded-[12px] border border-rule bg-surface p-[18px]" id={guide.id}>
              <div><span class="text-ink-3 [font:600_11px_var(--mono)]">{String(index + 1).padStart(2, '0')}</span><div><h3 class="text-[14px] font-semibold">{guide.title}</h3><p class="text-[12.5px] leading-[1.55] text-ink-2">{guide.summary}</p></div></div>
              {guide.fields.length > 0 && <div class={tableWrap}><table class={table}><tbody>{guide.fields.map((field) => <tr class={tableRow}><td class={tableCell}>{field.label}</td><td class={tableCell}><code class={tableCode}>{field.value}</code></td></tr>)}</tbody></table></div>}
              <ol class="grid list-decimal gap-[5px] pl-[18px] text-[12px] leading-[1.55] text-ink-2">{guide.steps.map((step) => <li>{step}</li>)}</ol>
              {guide.code && <DocsCodeBlockSolid sample={guide.code} copyLabel={copy().shell.copy} copiedLabel={copy().shell.copied} copyFailedLabel={copy().shell.copyFailed} />}
              {guide.note && <div class={inlineNote}><ExternalLink size={15} /><span>{guide.note}</span></div>}
            </article>
          ))}
        </div>
      </section>

      <section class="grid gap-[18px]">
        <div class={sectionHeading}><span class={kicker}><span class={kickerLine}></span>03</span><h2 class={sectionTitle}>{copy().integrations.troubleshootingTitle}</h2></div>
        <div class="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-3 [@media(max-width:760px)]:grid-cols-[1fr]">{copy().integrations.troubleshooting.map((item) => <div class="rounded-[10px] border border-rule bg-surface p-3.5"><strong class="mb-1 block text-[12.5px]">{item.title}</strong><p class="text-[12px] leading-[1.55] text-ink-2">{item.body}</p></div>)}</div>
      </section>

      <section class="flex flex-wrap items-center justify-between gap-4 rounded-[12px] border border-rule bg-surface p-[18px]"><div><span class={kicker}><ArrowRight size={14} /></span><h2 class="mt-1.5 text-[16px] tracking-[-0.01em]">{t(props.locale, 'Next')}</h2><p class="mt-1 text-[12.5px] text-ink-2">{copy().integrations.title}</p></div><a class={primaryButton} href={pagePaths['docs-reference']}>{t(props.locale, 'API reference')} <ArrowRight size={16} /></a></section>
    </div>
  );
}
