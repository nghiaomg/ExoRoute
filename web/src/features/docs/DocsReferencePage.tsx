import { AlertTriangle, Database, KeyRound, ShieldCheck } from 'lucide-solid';
import type { Locale } from '../../lib/i18n';
import { docsCopy } from './docsCopy';
import DocsCodeBlockSolid from './DocsCodeBlock';

interface Props { locale: Locale; }

const kicker = 'inline-flex items-center gap-2 text-[11px] font-semibold tracking-[.08em] uppercase text-ink-2';
const kickerLine = 'h-px w-[22px] bg-ink-2';
const sectionHeading = 'grid gap-2';
const sectionNumber = 'docs-section-number inline-grid h-6 w-8 place-items-center rounded-[6px] bg-accent-tint text-accent [font:700_var(--text-micro)_var(--mono)]';
const sectionTitle = 'group m-0 text-[19px] font-[650] leading-[1.25] tracking-[-0.01em] [@media(max-width:640px)]:text-[17px]';
const anchor = 'docs-anchor ml-2 text-[0.8em] text-ink-3 no-underline opacity-0 [transition:opacity_120ms_ease] group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-accent focus-visible:outline-offset-2';
const sectionBody = 'm-0 text-body leading-[1.6] text-ink-2 [overflow-wrap:anywhere]';
const referenceSection = 'grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 scroll-mt-[76px]';
const tableWrap = 'docs-table-wrap max-w-full overflow-x-auto rounded-[10px] border border-rule bg-surface px-3 pt-1 pb-0.5';
const table = 'docs-table w-full min-w-[560px] border-collapse text-[12.5px]';
const tableHead = 'border-b border-b-rule bg-surface-2 px-3 py-2.5 text-left align-top text-caption font-bold tracking-[0.02em] text-ink [overflow-wrap:anywhere]';
const tableRow = 'even:bg-[color-mix(in_srgb,var(--surface-2)_55%,transparent)] hover:bg-hover last:[&_td]:[border-bottom:0]';
const tableCell = 'border-b border-b-rule px-3 py-2.5 text-left align-top leading-[1.55] text-ink-2 [overflow-wrap:anywhere] first:text-ink';
const tableCode = 'text-caption text-ink [font-family:var(--mono)]';
const referenceCard = 'grid min-w-0 [align-content:start] gap-2.5 scroll-mt-[76px] rounded-[12px] border border-rule bg-surface p-[18px]';
const referenceIcon = 'grid size-9 place-items-center rounded-[9px] bg-accent-tint text-accent';
const safetyItem = 'flex items-start gap-2.5 rounded-[8px] border border-[color-mix(in_srgb,var(--warn)_30%,var(--rule))] border-l-4 border-l-warn bg-warn-bg px-3.5 py-3 text-body leading-[1.55] text-ink [overflow-wrap:break-word]';

export default function DocsReferencePageSolid(props: Props) {
  const copy = () => docsCopy(props.locale);

  return (
    <div class="grid max-w-[920px] grid-cols-[minmax(0,1fr)] gap-[34px]">
      <header>
        <div class={kicker}><span class={kickerLine}></span>{copy().reference.eyebrow}</div>
        <h1 class="mt-2.5 mb-0 tracking-[-0.03em] [font-size:clamp(24px,2.6vw,26px)]">{copy().reference.title}</h1>
        <p class="mt-2.5 max-w-[70ch] text-[15px] leading-[1.65] text-ink-2">{copy().reference.intro}</p>
      </header>

      <section class={`${referenceSection} mt-2.5`}>
        <div class={sectionHeading} id="endpoints"><span class={sectionNumber}>01</span><h2 class={sectionTitle}>{copy().reference.endpointTitle}<a class={anchor} href="#endpoints" aria-label={`#${copy().reference.endpointTitle}`}>#</a></h2></div>
        <div class={tableWrap}><table class={table}>
          <thead><tr>{copy().reference.endpointHeaders.map((header) => <th class={tableHead}>{header}</th>)}</tr></thead>
          <tbody>{copy().reference.endpoints.map((endpoint) => <tr class={tableRow}><td class={tableCell}><span>{endpoint.method}</span></td><td class={tableCell}><code class={tableCode}>{endpoint.path}</code></td><td class={tableCell}>{endpoint.protocol}</td><td class={tableCell}>{endpoint.description}</td></tr>)}</tbody>
        </table></div>
      </section>

      <section class="grid min-w-0 grid-cols-[repeat(2,minmax(0,1fr))] gap-4 [@media(max-width:900px)]:grid-cols-[1fr]">
        <article class={referenceCard} id="authentication"><div class={referenceIcon}><KeyRound size={18} aria-hidden="true" /></div><span class={sectionNumber}>02</span><h2 class={sectionTitle}>{copy().reference.authTitle}<a class={anchor} href="#authentication" aria-label={`#${copy().reference.authTitle}`}>#</a></h2><p class={sectionBody}>{copy().reference.authBody}</p><DocsCodeBlockSolid sample={copy().reference.authCode} copyLabel={copy().shell.copy} copiedLabel={copy().shell.copied} copyFailedLabel={copy().shell.copyFailed} /></article>
        <article class={referenceCard} id="model-resolution"><div class={referenceIcon}><Database size={18} aria-hidden="true" /></div><span class={sectionNumber}>03</span><h2 class={sectionTitle}>{copy().reference.modelTitle}<a class={anchor} href="#model-resolution" aria-label={`#${copy().reference.modelTitle}`}>#</a></h2><p class={sectionBody}>{copy().reference.modelBody}</p><DocsCodeBlockSolid sample={copy().reference.modelCode} copyLabel={copy().shell.copy} copiedLabel={copy().shell.copied} copyFailedLabel={copy().shell.copyFailed} /></article>
      </section>

      <section class={`${referenceSection} mt-2.5`}>
        <div class={sectionHeading} id="runtime-configuration"><span class={sectionNumber}>04</span><h2 class={sectionTitle}>{copy().reference.environmentTitle}<a class={anchor} href="#runtime-configuration" aria-label={`#${copy().reference.environmentTitle}`}>#</a></h2><p class={sectionBody}>{copy().reference.environmentBody}</p></div>
        <div class={tableWrap}><table class={table}><thead><tr>{copy().reference.environmentHeaders.map((header) => <th class={tableHead}>{header}</th>)}</tr></thead><tbody>{copy().reference.environmentRows.map((row) => <tr class={tableRow}><td class={tableCell}><code class={tableCode}>{row.name}</code></td><td class={tableCell}><code class={tableCode}>{row.value}</code></td><td class={tableCell}>{row.description}</td></tr>)}</tbody></table></div>
      </section>

      <section class={referenceSection}>
        <div class={sectionHeading} id="operational-boundaries"><div class="grid size-9 flex-none place-items-center rounded-[9px] bg-accent-tint text-accent"><ShieldCheck size={18} aria-hidden="true" /></div><div><span class={sectionNumber}>05</span><h2 class={sectionTitle}>{copy().reference.safetyTitle}<a class={anchor} href="#operational-boundaries" aria-label={`#${copy().reference.safetyTitle}`}>#</a></h2></div></div>
        <ul class="docs-safety-list m-0 grid list-none gap-2.5 p-0" aria-live="polite">{copy().reference.safetyItems.map((item) => <li class={safetyItem}><span class="docs-warning-icon inline-flex flex-none text-warn"><AlertTriangle size={15} aria-hidden="true" /></span><span>{item}</span></li>)}</ul>
      </section>
    </div>
  );
}
