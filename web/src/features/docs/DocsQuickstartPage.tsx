import { ArrowRight, Check, ShieldCheck } from 'lucide-solid';
import type { Locale } from '../../lib/i18n';
import { t } from '../../lib/i18n';
import { pagePaths } from '../../lib/navigation';
import { docsCopy } from './docsCopy';
import DocsCodeBlockSolid from './DocsCodeBlock';

interface Props { locale: Locale; }

const kicker = 'inline-flex items-center gap-2 text-[11px] font-semibold tracking-[.08em] uppercase text-ink-2';
const kickerLine = 'h-px w-[22px] bg-ink-2';
const articleSection = 'mt-2.5 grid grid-cols-[minmax(0,1fr)] gap-4';
const sectionHeading = 'grid gap-2';
const sectionTitle = 'text-[19px] font-[650] leading-[1.25] tracking-[-0.01em] [@media(max-width:640px)]:text-[17px]';
const sectionBody = 'm-0 text-[13px] leading-[1.6] text-ink-2 [overflow-wrap:anywhere]';
const inlineNote = 'flex gap-[7px] rounded-[7px] border border-rule bg-surface-2 px-[9px] py-2 text-[11px] leading-[1.45] text-ink-2';
const primaryButton = 'inline-flex h-[38px] items-center gap-2 rounded-[8px] bg-accent px-4 text-[13px] font-medium text-accent-contrast no-underline';

export default function DocsQuickstartPageSolid(props: Props) {
  const copy = () => docsCopy(props.locale);

  return (
    <div class="grid max-w-[920px] grid-cols-[minmax(0,1fr)] gap-[34px]">
      <header>
        <div class={kicker}><span class={kickerLine}></span>{copy().quickstart.eyebrow}</div>
        <h1 class="mt-2.5 mb-0 tracking-[-0.03em] [font-size:clamp(24px,2.6vw,26px)]">{copy().quickstart.title}</h1>
        <p class="mt-2.5 max-w-[70ch] text-[15px] leading-[1.65] text-ink-2">{copy().quickstart.intro}</p>
      </header>

      <div class="grid grid-cols-[repeat(3,minmax(0,1fr))] gap-3 [@media(max-width:1100px)]:grid-cols-[1fr]">
        {copy().quickstart.steps.map((step) => (
          <article class="flex gap-3 rounded-[12px] border border-rule bg-surface p-4">
            <div class="grid size-[26px] flex-none place-items-center rounded-[8px] bg-accent-tint text-accent [font:700_11px_var(--mono)]">{step.number}</div>
            <div class="grid min-w-0 gap-2">
              <h2 class="text-[14px] tracking-[-0.01em]">{step.title}</h2>
              <p class="text-[12px] leading-[1.55] text-ink-2">{step.body}</p>
              {step.code && <DocsCodeBlockSolid sample={step.code} copyLabel={copy().shell.copy} copiedLabel={copy().shell.copied} copyFailedLabel={copy().shell.copyFailed} />}
              {step.note && <div class={inlineNote}><ShieldCheck size={15} /><span>{step.note}</span></div>}
            </div>
          </article>
        ))}
      </div>

      <section class={articleSection}>
        <div class={sectionHeading}><span class={kicker}>02</span><h2 class={sectionTitle}>{copy().quickstart.requestTitle}</h2><p class={sectionBody}>{copy().quickstart.requestBody}</p></div>
        <DocsCodeBlockSolid sample={copy().quickstart.request} copyLabel={copy().shell.copy} copiedLabel={copy().shell.copied} copyFailedLabel={copy().shell.copyFailed} />
        <DocsCodeBlockSolid sample={copy().quickstart.powershell} copyLabel={copy().shell.copy} copiedLabel={copy().shell.copied} copyFailedLabel={copy().shell.copyFailed} />
      </section>

      <section class={articleSection}>
        <div class={sectionHeading}><span class={kicker}>03</span><h2 class={sectionTitle}>{copy().quickstart.checklistTitle}</h2></div>
        <ul class="grid gap-[9px]">
          {copy().quickstart.checklist.map((item) => <li class="flex items-start gap-[9px] text-[13px] leading-[1.55] text-ink-2"><span class="grid size-[19px] flex-none place-items-center rounded-[50%] bg-ok-bg text-ok"><Check size={14} /></span>{item}</li>)}
        </ul>
      </section>

      <section class="flex flex-wrap items-center justify-between gap-4 rounded-[12px] border border-rule bg-surface p-[18px]">
        <div><span class={kicker}>{t(props.locale, 'Next')}</span><h2 class="mt-1.5 text-[16px] tracking-[-0.01em]">{copy().quickstart.nextTitle}</h2><p class="mt-1 text-[12.5px] text-ink-2">{copy().quickstart.nextBody}</p></div>
        <a class={primaryButton} href={pagePaths['docs-integrations']}>{copy().shell.documentation}<ArrowRight size={16} /></a>
      </section>
    </div>
  );
}
