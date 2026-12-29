import { For, Show, onCleanup, onMount, type JSX } from 'solid-js';
import type { DashboardPage } from '../../lib/navigation';
import type { Locale } from '../../lib/i18n';
import type { Translate } from '../../lib/format';
import { formatUptime } from '../../lib/format';
import { createHelpStore } from './help.store';
import DiagnosticPreviewSolid from './DiagnosticPreview';
import { DASHBOARD_VERSION } from '../../lib/version';

export interface DashboardHelpPageSolidProps {
  tr: Translate;
  locale: Locale;
  onNavigate: (page: DashboardPage) => void;
}

const iconBase = 'flex-none fill-none stroke-current [stroke-linecap:round] [stroke-linejoin:round] [stroke-width:1.8]';
const iconBtn = `${iconBase} size-3.5`;
const buttonTransition = '[transition:background-color_120ms_ease,border-color_120ms_ease,color_120ms_ease,opacity_120ms_ease]';
const buttonBox = 'border border-transparent';
const buttonBase = `inline-flex items-center justify-center gap-[7px] min-h-(--control-height) ${buttonBox} text-[12px] font-medium leading-none text-ink no-underline cursor-pointer py-0 ${buttonTransition} disabled:cursor-not-allowed disabled:opacity-50`;
const button = `${buttonBase} rounded-[var(--radius-sm)] [background:transparent] px-2.5 enabled:hover:bg-hover`;
const panel = 'flex min-w-0 flex-col gap-1 rounded-xl border border-rule bg-surface p-3';
const sectionTitle = 'm-0 text-xl font-semibold leading-tight text-ink';
const lead = 'm-0 text-xs leading-normal text-muted';
const linkRow = 'group/hlink flex min-w-0 items-center gap-2.5 rounded-xl p-2 text-left no-underline transition-colors duration-150 hover:bg-surface-sunken';
const linkTile = 'flex size-8.5 shrink-0 items-center justify-center rounded-xl bg-accent-tint text-accent transition-colors duration-200 group-hover/hlink:bg-accent group-hover/hlink:text-surface';
const linkArrow = `${iconBase} size-3.75 shrink-0 text-muted transition-[color,translate] duration-150 group-hover/hlink:translate-x-1 group-hover/hlink:text-accent`;
const infoRow = 'flex justify-between gap-3 rounded-lg bg-surface-sunken px-2 py-2 text-xs';
const healthRow = `inline-flex items-center justify-between gap-[7px] min-h-(--control-height) w-full ${buttonBox} border-b-rule rounded-[var(--radius-sm)] [background:transparent] px-0 py-2 text-[12px] font-medium leading-none text-ink no-underline cursor-pointer ${buttonTransition} enabled:hover:bg-hover last:border-b-0`;
const jumpChip = `inline-flex items-center justify-center gap-[7px] min-h-(--control-height) ${buttonBox} rounded-full [background:transparent] px-2.5 py-1 text-sm font-medium text-muted no-underline cursor-pointer ${buttonTransition} hover:bg-surface hover:text-ink`;
const clearSearch = `grid place-items-center gap-[7px] min-h-(--control-height) size-4.5 shrink-0 rounded-full border-0 border-transparent [background:transparent] p-0 text-[12px] font-medium leading-none text-muted no-underline cursor-pointer ${buttonTransition} hover:bg-rule hover:text-ink`;
const linkButton = 'justify-center min-h-(--control-height) border-0 border-transparent [background:transparent] text-[12px] font-medium leading-none text-ink cursor-pointer';
const groupLabel = 'eyebrow mt-3.5 mb-0.5 scroll-mt-4';

function HelpCard(props: { title: string; children: JSX.Element }) {
  return (
    <section class={panel}>
      <h2 class={sectionTitle}>{props.title}</h2>
      {props.children}
    </section>
  );
}

function HelpLinkContent(props: { icon: string; title: string; hint: string }) {
  return (
    <>
      <span class={linkTile}><svg class={`${iconBase} size-4.25`}><use href={`#${props.icon}`} /></svg></span>
      <span class="flex min-w-0 flex-1 flex-col gap-px">
        <strong class="text-body font-medium leading-snug">{props.title}</strong>
        <small class="text-xs leading-snug text-muted">{props.hint}</small>
      </span>
      <svg class={linkArrow}><use href="#i-arrow-right" /></svg>
    </>
  );
}

function MetricTile(props: { label: string; value: string | number; note: string; warn?: boolean }) {
  return (
    <article class="surface-tile">
      <span class="eyebrow">{props.label}</span>
      <strong class={props.warn ? 'metric-value text-warn' : 'metric-value'}>{props.value}</strong>
      <small class="text-xs leading-4 text-muted">{props.note}</small>
    </article>
  );
}

export default function DashboardHelpPageSolid(props: DashboardHelpPageSolidProps) {
  const store = createHelpStore(() => props.tr, () => props.locale);
  const healthy = () => Boolean(store.health && store.health.keyless === 0 && store.health.apiKeys > 0);
  const gatewayDown = () => store.gatewayStatus === 'unavailable';

  onMount(() => store.loadHelp());
  onCleanup(store.dispose);

  return (
    <>
      <div class="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div>
          <h1 class="text-2xl font-semibold leading-tight tracking-[-0.02em]">{props.tr('Help Center')}</h1>
          <p class="mt-1.5 max-w-[72ch] text-base text-muted">{props.tr('Guides, troubleshooting, and system status for your ExoRoute gateway.')}</p>
        </div>
        <div class="flex flex-wrap gap-2">
          <button class={button} type="button" onClick={store.copyDiagnostics}>
            <span><svg class={iconBtn}><use href="#i-clipboard" /></svg></span>
            <span>{props.tr('Copy diagnostics')}</span>
          </button>
        </div>
      </div>

      <Show when={store.loadError}>
        <p class="notice-fail m-0 leading-normal" role="alert">{store.loadError}</p>
      </Show>

      <div class="grid gap-4.5">
        <div class="grid items-start gap-4.5 min-[1001px]:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
          <section class="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3.5 rounded-xl border border-rule bg-surface p-5 max-[760px]:grid-cols-[minmax(0,1fr)]" aria-label={props.tr('Gateway endpoint')}>
            <div class="grid size-10.5 place-items-center rounded-xl bg-accent-tint text-accent"><svg class={`${iconBase} size-5`} aria-hidden="true"><use href="#i-server" /></svg></div>
            <div class="flex min-w-0 flex-col gap-1.5">
              <div class="flex flex-wrap items-center gap-2.5">
                <strong class="text-body font-bold text-ink">{props.tr('Gateway endpoint')}</strong>
                <span class={`inline-flex items-center gap-1.5 rounded-full py-0.5 ps-1.5 pe-2 text-sm font-semibold ${gatewayDown() ? 'bg-fail/10 text-fail' : 'bg-ok/10 text-ok'}`}>
                  <span class={`size-1.75 shrink-0 rounded-full bg-current ${gatewayDown() ? '' : 'animate-[pulse_2.2s_ease-in-out_infinite]'}`} aria-hidden="true"></span>
                  {store.gatewayStatus === 'running' ? props.tr('Running') : gatewayDown() ? props.tr('Gateway unavailable') : '—'}
                </span>
              </div>
              <p class={lead}>{props.tr('Point any OpenAI- or Anthropic-compatible client at this base URL, then send the matching protocol path.')}</p>
              <div class="mt-0.5 flex flex-wrap items-center gap-2.5">
                <code class="min-w-0 flex-1 truncate rounded-lg border border-rule bg-surface-sunken px-2.5 py-2 font-mono text-xs text-ink">{store.endpointUrl}</code>
                <button class={`${buttonBase} h-9.5 rounded-lg px-3.5 ${store.endpointCopied ? 'bg-ok/10 text-ok' : '[background:transparent] enabled:hover:bg-hover'}`} type="button" onClick={store.copyEndpoint}>
                  <svg class={iconBtn} aria-hidden="true"><use href={store.endpointCopied ? '#i-check' : '#i-copy'} /></svg>{store.endpointCopied ? props.tr('Copied') : props.tr('Copy')}
                </button>
                <button class={`${button} h-9.5`} type="button" disabled={store.pinging} onClick={() => void store.pingGateway()}>
                  {store.pinging ? props.tr('Testing…') : props.tr('Check endpoint')}{store.pingMs != null ? ` · ${store.pingMs < 0 ? props.tr('Unavailable') : `${store.pingMs} ms`}` : ''}
                </button>
              </div>
              <div class="mt-1.5 grid grid-cols-2 gap-2 [&>*]:min-w-0 min-[761px]:grid-cols-4">
                <For each={store.protocols}>{(item) =>
                  <button
                    type="button"
                    class="group flex min-w-0 cursor-pointer flex-col gap-1.5 rounded-lg border border-rule bg-surface px-3 py-2.5 text-left transition-colors duration-150 hover:border-accent hover:bg-surface-sunken"
                    aria-label={`${item.method} ${store.endpointBase}${item.path}`}
                    onClick={() => { store.selectedProtocol = store.selectedProtocol === item.path ? null : item.path; }}
                  >
                    <span class="flex min-w-0 items-center gap-2">
                      <span class={`shrink-0 rounded-md px-1 py-px font-mono text-micro font-bold ${item.method === 'GET' ? 'bg-ok/10 text-ok' : 'bg-accent-tint text-accent'}`}>{item.method}</span>
                      <code class="min-w-0 flex-1 truncate font-mono text-caption text-ink">{item.path}</code>
                      <svg class={`${iconBase} size-3.5 shrink-0 text-muted opacity-0 transition-opacity duration-150 group-hover:opacity-100`} aria-hidden="true"><use href="#i-copy" /></svg>
                    </span>
                    <span class="text-sm leading-relaxed text-muted">{props.tr(item.label)}</span>
                  </button>
                }</For>
              </div>
              <Show when={store.selectedProtocolInfo} fallback={<p class="m-0 text-xs leading-4.5 text-muted">{props.tr('Select a protocol tile to view its full URL, headers and cURL example.')}</p>}>
                {(protocol) => <div class="grid gap-2 rounded-lg border border-rule bg-surface p-2.5 text-xs text-muted">
                  <strong class="text-ink">{protocol().method} {store.endpointBase}{protocol().path}</strong>
                  <pre class="overflow-auto whitespace-pre-wrap font-mono text-caption">{protocol().auth}</pre>
                  <button class={button} type="button" onClick={() => void store.copyValue(`${store.endpointBase}${protocol().path}`, props.tr('Endpoint copied'))}>{props.tr('Copy')}</button>
                </div>}
              </Show>
            </div>
          </section>

          <section class="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3" aria-label={props.tr('System info')}>
            <MetricTile
              label={props.tr('Uptime')}
              value={store.overview ? formatUptime(store.overview.uptime_seconds, props.tr) : '—'}
              note={props.tr('Current process')}
            />
            <MetricTile
              label={props.tr('Requests')}
              value={store.overview ? store.overview.request_count.toLocaleString() : '—'}
              note={props.tr('Request log retention stored in LMDB.')}
            />
            <MetricTile label={props.tr('Success rate')} value={store.successRate} note={props.tr('Last 24 hours')} />
            <MetricTile label={props.tr('Average latency')} value={store.latency} note={props.tr('Last 24 hours')} warn={store.latencyWarn} />
            <MetricTile
              label={props.tr('Providers')}
              value={store.overview ? store.overview.provider_count : '—'}
              note={store.overview ? props.tr('{count} combos configured', { count: store.overview.combo_count }) : props.tr('Configured upstreams')}
            />
            <MetricTile label={props.tr('Storage')} value="LMDB" note={props.tr('Local embedded environment')} />
          </section>
        </div>

        <section class={panel} aria-label={props.tr('Configuration health')}>
          <div class="grid gap-1">
            <h2 class={sectionTitle}>{props.tr('Configuration health')}</h2>
            <span class={`text-micro font-medium ${healthy() ? 'text-ok' : 'text-ink'}`}>{healthy() ? props.tr('Checks passed') : props.tr('Needs attention')}</span>
          </div>
          <div class="mt-2 flex flex-col">
            <button class={healthRow} type="button" onClick={() => props.onNavigate('providers')}><span>{props.tr('Providers without API keys')}</span><strong>{store.health?.keyless ?? '—'}</strong><span>{props.tr('Providers')} →</span></button>
            <button class={healthRow} type="button" onClick={() => props.onNavigate('api-keys')}><span>{props.tr('Active API keys')}</span><strong>{store.health?.apiKeys ?? '—'}</strong><span>{props.tr('API keys')} →</span></button>
            <button class={healthRow} type="button" onClick={() => props.onNavigate('requests')}><span>{props.tr('Error rate')}</span><strong>{store.stats ? `${(100 - store.stats.success_rate).toFixed(1)}%` : '—'}</strong><span>{props.tr('Requests')} →</span></button>
          </div>
        </section>

        <div class="grid items-start gap-3 max-[1100px]:grid-cols-1 min-[1101px]:grid-cols-[minmax(0,1.62fr)_minmax(0,1fr)]">
          <section class="flex min-w-0 flex-col rounded-xl border border-rule bg-surface p-3" aria-labelledby="help-reference-heading">
            <div class="grid gap-3">
              <div class="min-w-0">
                <h2 id="help-reference-heading" class={`${sectionTitle} truncate`}>{props.tr('Troubleshooting')}</h2>
                <p class={lead}>{store.query ? props.tr('{count} of {total} topics match your search.', { count: store.matchCount, total: store.topics.length + store.codes.length }) : props.tr('Common questions, then the status codes the gateway can return.')}</p>
              </div>
              <div class="flex min-w-0 flex-wrap items-center gap-2">
                <Show when={store.visibleTopics.length > 0 && store.visibleCodes.length > 0}>
                  <div class="flex shrink-0 items-center gap-0.5 rounded-full border border-rule bg-surface-sunken p-0.75" role="group" aria-label={props.tr('Jump to section')}>
                    <button class={jumpChip} type="button" onClick={() => store.scrollToSection('help-topics')}>{props.tr('Questions')}</button>
                    <button class={jumpChip} type="button" onClick={() => store.scrollToSection('help-codes')}>{props.tr('Status codes')}</button>
                  </div>
                </Show>
                <label class="box-border flex w-full min-w-0 max-w-110 flex-none items-center gap-1.5 rounded-full border border-rule bg-surface px-2.5 py-2 text-muted transition-[border-color,box-shadow] duration-150 focus-within:border-accent focus-within:ring-3 focus-within:ring-accent-tint min-[761px]:w-auto min-[761px]:flex-1">
                  <svg class={`${iconBase} size-3.5 shrink-0`} aria-hidden="true"><use href="#i-search" /></svg>
                  <input type="search" class="w-full appearance-none border-0 bg-transparent p-0 text-sm text-ink outline-none placeholder:text-muted" value={store.query} onInput={(event) => { store.query = event.currentTarget.value; }} placeholder={props.tr('Search topics and status codes…')} aria-label={props.tr('Search help topics')} />
                  <Show when={store.query}>
                    <button class={clearSearch} type="button" aria-label={props.tr('Clear search')} onClick={() => { store.query = ''; }}><svg class={`${iconBase} size-2.75`} aria-hidden="true"><use href="#i-close" /></svg></button>
                  </Show>
                </label>
              </div>
            </div>

            <Show when={store.matchCount === 0} fallback={<>
              <Show when={store.visibleTopics.length > 0}>
                <h3 id="help-topics" class={groupLabel}>{props.tr('Questions')}</h3>
                <div>
                  <For each={store.visibleTopics}>{(topic) => <details class="group/faq border-b border-rule last:border-b-0">
                    <summary class="-mx-3 flex cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-3 py-3 text-body font-medium text-ink transition-colors duration-150 hover:bg-surface-sunken hover:text-accent [&::-webkit-details-marker]:hidden">{topic.title}<span class="size-2 shrink-0 rotate-45 border-b-2 border-e-2 border-muted transition-transform duration-200 group-open/faq:-rotate-[135deg]"></span></summary>
                    <div class="flex flex-col items-start gap-1.5 px-1 pb-3.5">
                      <p class="m-0 text-xs leading-relaxed text-muted">{topic.body}</p>
                      <Show when={topic.target}>{(target) => <button class={button} type="button" onClick={() => props.onNavigate(target())}>{props.tr('Open {page}', { page: props.tr(store.targetLabel(target())) })} <svg class={iconBtn}><use href="#i-arrow-right" /></svg></button>}</Show>
                    </div>
                  </details>}</For>
                </div>
              </Show>
              <Show when={store.visibleCodes.length > 0}>
                <h3 id="help-codes" class={groupLabel}>{props.tr('Status codes')}</h3>
                <dl class="mt-1 mb-0 flex flex-col">
                  <For each={store.visibleCodes}>{(code) => {
                    const tone = store.statusTone(code.status);
                    return <div class="flex items-baseline gap-3.5 border-b border-rule px-1 py-2 last:border-b-0 max-[760px]:flex-col max-[760px]:items-start max-[760px]:gap-1">
                      <dt class="flex min-w-33 shrink-0 items-center gap-0.5 max-[760px]:min-w-0"><span class={`inline-grid min-w-9.5 place-items-center rounded-md px-1.5 py-0.5 font-mono text-caption font-medium ${tone === 'critical' ? 'bg-fail/10 text-fail' : tone === 'warn' ? 'bg-accent-tint text-accent' : 'bg-surface-sunken text-muted'}`}>{code.status}</span><span class="text-xs font-medium text-ink">{code.reason}</span></dt>
                      <dd class="m-0 text-xs leading-relaxed text-muted">{code.detail}</dd>
                    </div>;
                  }}</For>
                </dl>
              </Show>
            </>}>
              <div class="flex flex-col items-center gap-2 px-4 pt-6 pb-5 text-center">
                <svg class={`${iconBase} size-6 text-muted`} aria-hidden="true"><use href="#i-search" /></svg>
                <strong class="text-body text-ink">{props.tr('No topic matches that search.')}</strong>
                <span class="max-w-85 text-xs leading-normal text-muted">{props.tr('Try a status code, a provider name, or a feature such as backup.')}</span>
                <button class={button} type="button" onClick={() => { store.query = ''; }}>{props.tr('Clear search')}</button>
              </div>
            </Show>
          </section>

          <div class="flex flex-col gap-3">
            <HelpCard title={props.tr('Common tasks')}>
              <div class="flex flex-col gap-0.5">
                <For each={store.guides}>{(guide) => <button class={`${linkRow} ${linkButton}`} type="button" onClick={() => props.onNavigate(guide.page)}>
                  <HelpLinkContent icon={guide.icon} title={guide.title} hint={guide.hint} />
                </button>}</For>
              </div>
            </HelpCard>

            <HelpCard title={props.tr('Documentation')}>
              <div class="flex flex-col gap-0.5">
                <For each={store.docsLinks}>{(link) => <a class={`${linkRow} text-ink`} href={link.href}>
                  <HelpLinkContent icon={link.icon} title={link.title} hint={link.hint} />
                </a>}</For>
              </div>
            </HelpCard>

            <a class={`${linkRow} border border-rule bg-surface text-muted`} href="/docs">
              <HelpLinkContent icon="i-book" title={props.tr('Documentation')} hint={props.tr('API reference and guides')} />
            </a>

            <HelpCard title={props.tr('System info')}>
              <dl class="flex flex-col gap-1.5">
                <div class={infoRow}><dt class="text-muted">{props.tr('Version')}</dt><dd class="truncate font-mono text-caption font-semibold text-ink">{DASHBOARD_VERSION}</dd></div>
                <div class={infoRow}><dt class="text-muted">{props.tr('Endpoint')}</dt><dd class="truncate font-mono text-caption font-semibold text-ink">{store.endpointBase}</dd></div>
                <div class={infoRow}><dt class="text-muted">{props.tr('Protocols')}</dt><dd class="truncate font-mono text-caption font-semibold text-ink">OpenAI · Anthropic</dd></div>
                <div class={infoRow}><dt class="text-muted">{props.tr('Database')}</dt><dd class="truncate font-mono text-caption font-semibold text-ink">LMDB</dd></div>
                <div class={infoRow}><dt class="text-muted">{props.tr('Dropped request logs')}</dt><dd class="truncate font-mono text-caption font-semibold text-ink">{store.overview ? store.overview.dropped_request_logs.toLocaleString() : '—'}</dd></div>
              </dl>
              <button class={`${button} self-start`} type="button" onClick={store.copyDiagnostics}><svg class={iconBtn} aria-hidden="true"><use href="#i-clipboard" /></svg>{props.tr('Copy diagnostics')}</button>
            </HelpCard>
          </div>
        </div>
      </div>

      <DiagnosticPreviewSolid tr={props.tr} report={store.report} open={store.previewOpen} onClose={() => { store.previewOpen = false; }} />
    </>
  );
}
