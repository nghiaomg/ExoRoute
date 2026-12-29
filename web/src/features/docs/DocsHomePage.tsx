import { ArrowRight, Boxes, CheckCircle2, LockKeyhole, Route, Server } from 'lucide-solid';
import { t, type Locale } from '../../lib/i18n';
import { pagePaths, type DocsPage } from '../../lib/navigation';
import { docsCopy } from './docsCopy';

interface Props {
  locale: Locale;
  onNavigate: (page: DocsPage) => void;
}

const kicker = 'inline-flex items-center gap-2 text-[11px] font-semibold tracking-[.08em] uppercase text-ink-2';
const kickerLine = 'h-px w-[22px] bg-ink-2';
const primaryButton = 'inline-flex h-[38px] items-center gap-2 rounded-[8px] bg-accent px-4 text-[13px] font-medium text-accent-contrast no-underline';
const visualNode = 'absolute flex items-center gap-1.5 rounded-[9px] border border-rule bg-surface px-[9px] py-1.5 text-[11px] text-ink-2';
const visualNodeIcon = 'grid size-[22px] place-items-center rounded-[6px] bg-accent-tint text-accent';

export default function DocsHomePageSolid(props: Props) {
  const copy = () => docsCopy(props.locale);
  const cardIcons = [Route, Boxes, Server] as const;

  function openPage(event: MouseEvent, page: DocsPage): void {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    props.onNavigate(page);
  }

  return (
    <div class="grid max-w-[920px] grid-cols-[minmax(0,1fr)] gap-[34px]">
      <section class="grid items-center gap-7 min-[900px]:grid-cols-[minmax(0,1.25fr)_minmax(0,0.75fr)]">
        <div class="min-w-0">
          <div class={kicker}><span class={kickerLine}></span>{copy().home.eyebrow}</div>
          <h1 class="mt-3 mb-0 leading-[1.08] tracking-[-0.035em] [font-size:clamp(26px,3vw,26px)]">{copy().home.title}</h1>
          <p class="mt-3.5 max-w-[62ch] text-[16px] leading-[1.65] text-ink-2">{copy().home.intro}</p>
          <div class="mt-[22px] flex flex-wrap gap-2.5">
            <a class={primaryButton} href={pagePaths['docs-quickstart']} onClick={(event) => openPage(event, 'docs-quickstart')}>{copy().home.primaryCta}<ArrowRight size={16} /></a>
            <a class="inline-flex h-[38px] items-center gap-2 rounded-[8px] border border-rule bg-surface px-4 text-[13px] font-medium text-ink no-underline" href={pagePaths['docs-integrations']} onClick={(event) => openPage(event, 'docs-integrations')}>{copy().home.secondaryCta}</a>
          </div>
          <div class="mt-[18px] flex flex-wrap gap-x-4 gap-y-2 text-[12px] text-ink-2">
            {copy().home.badges.map((badge) => <span class="inline-flex items-center gap-[5px]"><CheckCircle2 size={14} />{badge}</span>)}
          </div>
        </div>
        <div class="relative min-h-[260px] overflow-hidden rounded-[16px] border border-rule bg-surface" aria-label={copy().home.architectureTitle}>
          <div class="absolute rounded-[50%] bg-accent-tint [filter:blur(30px)] [inset:35%_30%]"></div>
          <div class="absolute rounded-[50%] border border-dashed border-rule [inset:24%_16%]"></div>
          <div class="absolute rounded-[50%] border border-dashed border-rule [inset:34%_28%]"></div>
          <div class="absolute grid justify-items-center gap-[3px] text-center [inset:50%_auto_auto_50%] [transform:translate(-50%,-50%)]"><span class="grid size-11 place-items-center rounded-[12px] bg-solid [font:700_14px_var(--mono)] text-[color:var(--solid-ink)]">ER</span><strong>ExoRoute</strong><small class="text-[10px] text-ink-2">{copy().shell.localFirst}</small></div>
          <div class={`${visualNode} left-[7%] top-[16%]`}><span class={visualNodeIcon}><Route size={16} /></span><small>{copy().home.flow[0].label}</small></div>
          <div class={`${visualNode} right-[7%] top-[18%]`}><span class={visualNodeIcon}><Server size={16} /></span><small>{copy().home.flow[2].label}</small></div>
          <div class={`${visualNode} right-[12%] bottom-[14%]`}><span class={visualNodeIcon}><LockKeyhole size={15} /></span><small>{t(props.locale, 'API key')}</small></div>
        </div>
      </section>

      <section class="grid grid-cols-[repeat(3,minmax(0,1fr))] gap-3.5 [@media(max-width:900px)]:grid-cols-[1fr]" aria-label={copy().shell.documentation}>
        {copy().home.cards.map((card, index) => {
          const Icon = cardIcons[index] ?? Route;
          return (
            <a class="flex gap-[13px] rounded-[12px] border border-rule bg-surface p-[18px] no-underline [transition:border-color_120ms_ease,transform_120ms_ease] hover:border-ink hover:[transform:translateY(-1px)]" href={pagePaths[card.page]} onClick={(event) => openPage(event, card.page)}>
              <div class="grid size-[38px] flex-none place-items-center rounded-[10px] bg-accent-tint text-accent"><Icon size={20} strokeWidth={1.8} /></div>
              <div><span><ArrowRight size={16} /></span><h2 class="text-[14px] font-semibold tracking-[-0.01em]">{card.title}</h2><p class="mt-1 text-[12px] leading-[1.5] text-ink-2">{card.description}</p><strong class="mt-2.5 inline-flex items-center gap-1 text-[12px] font-medium">{card.cta} <ArrowRight size={14} /></strong></div>
            </a>
          );
        })}
      </section>

      <section class="grid scroll-mt-5 gap-[18px] [&_h2]:text-body">
        <div class="grid gap-2"><span class={kicker}>{copy().home.eyebrow}</span><h2 class="font-[650] leading-[1.25] tracking-[-0.01em] [@media(max-width:640px)]:text-[17px]">{copy().home.architectureTitle}</h2><p class="m-0 text-[13px] leading-[1.6] text-ink-2 [overflow-wrap:anywhere]">{copy().home.architectureIntro}</p></div>
        <div class="grid grid-cols-[repeat(4,minmax(0,1fr))] gap-3 [@media(max-width:900px)]:grid-cols-[1fr]">
          {copy().home.flow.map((item, index) => (
            <div class="flex gap-2.5 rounded-[10px] border border-rule bg-surface p-[13px]"><span class="text-ink-3 [font:600_11px_var(--mono)]">0{index + 1}</span><div><strong class="text-[12.5px]">{item.label}</strong><p class="mt-[3px] text-[11.5px] leading-[1.6] text-ink-2">{item.description}</p></div>{index < copy().home.flow.length - 1 && <ArrowRight size={19} />}</div>
          ))}
        </div>
      </section>

      <section class="flex gap-[13px] rounded-[12px] border border-rule bg-surface-2 p-4">
        <div class="grid size-9 flex-none place-items-center rounded-[9px] bg-accent-tint text-accent"><LockKeyhole size={19} /></div>
        <div><strong>{copy().home.securityTitle}</strong><p class="mt-[3px] text-[12px] leading-[1.55] text-ink-2">{copy().home.securityBody}</p></div>
      </section>
    </div>
  );
}
