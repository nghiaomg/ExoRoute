import { createMemo, createSignal, For, Show } from 'solid-js';
import { Minus, Plus, RotateCcw } from 'lucide-solid';
import { buttonClass } from '../../../components/ui/button-classes';
import { errorRateTone } from '../../../lib/failure-rate';
import { formatCompactTokenTotal, formatCount, formatPercent, type Translate } from '../../../lib/format';
import type { Locale } from '../../../lib/i18n';
import { providerLogo } from '../../../lib/provider-logo';
import type { Provider, RequestLiveRow, RequestStatistics } from '../../../lib/types';
import { flowEdgePath, flowLayout, flowProviders, visibleFlowProviders, type FlowBox, type FlowProvider } from './request-flow.model';
import { createFlowViewport } from './request-flow.viewport';
import './request-flow.css';

interface RequestFlowDiagramProps {
  tr: Translate;
  locale: Locale;
  rangeLabel: string;
  stats: RequestStatistics | null;
  providers: Provider[];
  liveRows: RequestLiveRow[];
  activeCount: number;
  selectedProviderId: string;
  onSelectProvider: (providerId: string) => void;
}

const MORE = 'more';
const ZOOM_STEP = 1.2;
const TONE_TEXT = { ok: '', warn: 'text-warn', fail: 'text-fail' } as const;
const NODE = 'request-flow-node absolute flex flex-col justify-center gap-1 overflow-hidden rounded-[10px] border bg-surface px-4 text-start text-ink shadow-sm select-none cursor-grab active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-accent';
const LINE = 'block w-full overflow-hidden text-ellipsis whitespace-nowrap text-[12px] leading-[1.4] text-muted tabular-nums';
const TITLE = 'flex w-full min-w-0 items-center gap-2 text-[13px] font-semibold leading-[1.4]';

export default function RequestFlowDiagram(props: RequestFlowDiagramProps) {
  const [expanded, setExpanded] = createSignal(false);
  const [highlight, setHighlight] = createSignal('');

  const providers = createMemo(() => flowProviders({
    rows: props.stats?.providers.rows ?? [],
    configured: props.providers,
    liveProviderIds: props.liveRows.map((row) => row.provider_id),
    totalRequests: props.stats?.total_requests ?? 0,
  }));
  const visible = createMemo(() => visibleFlowProviders(providers(), expanded()));
  const providersById = createMemo(() => new Map(visible().shown.map((provider) => [provider.id, provider])));
  const targetIds = createMemo(() => [...visible().shown.map((provider) => `p:${provider.id}`), ...(visible().hidden > 0 ? [MORE] : [])]);
  // Rank changes move nodes by position only; keeping DOM order stable lets CSS animate the move.
  const mountedIds = createMemo<string[]>((previous) => {
    const shown = new Set(visible().shown.map((provider) => provider.id));
    const kept = previous.filter((id) => shown.has(id));
    return [...kept, ...[...shown].filter((id) => !kept.includes(id))];
  }, []);
  const hiddenSelection = () => props.selectedProviderId !== '' && !providersById().has(props.selectedProviderId) && providers().some((provider) => provider.id === props.selectedProviderId);
  const viewport = createFlowViewport((stacked) => flowLayout(targetIds(), stacked));
  const layout = createMemo(() => flowLayout(targetIds(), viewport.stacked()));

  const place = (box: FlowBox): FlowBox => {
    const offset = viewport.offsets()[box.id];
    return offset ? { ...box, x: box.x + offset.x, y: box.y + offset.y } : box;
  };
  const boxes = createMemo(() => new Map([layout().client, layout().gateway, ...layout().targets].map((box) => [box.id, place(box)])));
  const streaming = (id: string) => id === MORE
    ? providers().some((provider) => provider.active > 0 && !providersById().has(provider.id))
    : (providersById().get(id.slice(2))?.active ?? 0) > 0;
  const edges = createMemo(() => [
    { from: 'client', to: 'gateway', active: props.activeCount > 0 },
    ...targetIds().map((id) => ({ from: 'gateway', to: id, active: streaming(id) })),
  ]);
  const edgeState = (from: string, to: string) => {
    const focus = highlight() || (props.selectedProviderId ? `p:${props.selectedProviderId}` : '');
    if (!focus || focus === 'gateway' || focus === from || focus === to) return 'on';
    return to === 'gateway' && focus.startsWith('p:') ? 'on' : 'dim';
  };

  const count = (value: number) => formatCount(value, props.locale);
  const percent = (value: number | null) => value === null ? '—' : formatPercent(value, props.locale);
  const latency = (value: number | null | undefined) => value ? `${count(Math.round(value))} ms` : '—';
  const tone = (successRate: number | null) => successRate === null ? '' : TONE_TEXT[errorRateTone(100 - successRate, 100)];

  function nodeProps(id: string) {
    return {
      'data-node': id,
      style: {
        left: `${boxes().get(id)?.x ?? 0}px`,
        top: `${boxes().get(id)?.y ?? 0}px`,
        width: `${boxes().get(id)?.width ?? 0}px`,
        height: `${boxes().get(id)?.height ?? 0}px`,
      },
      // Ranked slots stay put: dragging a provider pans the canvas instead of moving it out of order.
      onPointerDown: (event: PointerEvent) => viewport.pointerDown(event, id === 'client' || id === 'gateway' ? id : null),
      onPointerEnter: () => setHighlight(id),
      onPointerLeave: () => setHighlight(''),
      onFocus: () => setHighlight(id),
      onBlur: () => setHighlight(''),
    };
  }

  function select(action: () => void): void {
    if (!viewport.consumeDragClick()) action();
  }

  function providerNode(provider: FlowProvider) {
    const id = `p:${provider.id}`;
    const selected = () => props.selectedProviderId === provider.id;
    const logo = () => {
      const configured = props.providers.find((item) => item.id === provider.id);
      return providerLogo(configured?.logo_url, configured?.adapter_id ?? '', provider.id, current().name);
    };
    const current = () => providersById().get(provider.id) ?? provider;
    return <button type="button" {...nodeProps(id)} class={`${NODE} request-flow-ranked ${selected() ? 'border-ink ring-1 ring-ink' : 'border-rule hover:border-rule-strong'}`} aria-pressed={selected()} onClick={() => select(() => props.onSelectProvider(selected() ? '' : provider.id))}>
      <span class={TITLE}>
        <Show when={logo()}>{(source) => <img class="size-4 shrink-0 object-contain" src={source()} alt="" draggable={false} referrerpolicy="no-referrer" />}</Show>
        <span class="min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap" title={current().name}>{current().name}</span>
        <Show when={current().active > 0}><span class="badge badge--warn" title={props.tr('Active now')}>{count(current().active)}</span></Show>
      </span>
      <span class={LINE}>{props.tr('Requests')}: {count(current().requests)} · {percent(current().share)}</span>
      <span class={LINE}><span class={tone(current().successRate)}>{props.tr('Success Rate')}: {percent(current().successRate)}</span> · {latency(current().latencyMs)}</span>
    </button>;
  }

  return <section class="request-flow min-w-0 max-w-full overflow-hidden rounded-xl border border-rule bg-surface" aria-label={props.tr('Request flow')}>
    <div class="flex flex-wrap items-center justify-between gap-2 border-b border-rule px-4 py-2.5">
      <div class="min-w-0">
        <h2 class="m-0 text-base font-semibold">{props.tr('Request flow')} <span class="text-xs font-normal text-muted">· {props.rangeLabel}</span></h2>
        <p class="m-0 mt-0.5 text-xs text-muted">{props.tr('Drag to pan. Select a provider to filter the requests below.')}</p>
      </div>
      <div class="flex items-center gap-1">
        <Show when={expanded()}><button type="button" class={buttonClass('ghost', 'sm')} onClick={() => setExpanded(false)}>{props.tr('Show fewer')}</button></Show>
        <button type="button" class={buttonClass('ghost', 'sm')} aria-label={props.tr('Zoom out')} title={props.tr('Zoom out')} onClick={() => viewport.zoom(1 / ZOOM_STEP)}><Minus size={14} aria-hidden="true" /></button>
        <button type="button" class={buttonClass('ghost', 'sm')} aria-label={props.tr('Zoom in')} title={props.tr('Zoom in')} onClick={() => viewport.zoom(ZOOM_STEP)}><Plus size={14} aria-hidden="true" /></button>
        <button type="button" class={buttonClass('ghost', 'sm')} aria-label={props.tr('Reset view')} title={props.tr('Reset view')} onClick={viewport.reset}><RotateCcw size={14} aria-hidden="true" /></button>
      </div>
    </div>
    <div
      class="request-flow-canvas relative w-full cursor-grab overflow-clip active:cursor-grabbing"
      ref={viewport.observe}
      style={{ height: `${viewport.canvasHeight()}px`, 'background-position': `${viewport.view().x}px ${viewport.view().y}px`, 'background-size': `${18 * viewport.view().scale}px ${18 * viewport.view().scale}px` }}
      onPointerDown={(event) => viewport.pointerDown(event, null)}
      onPointerMove={viewport.pointerMove}
      onPointerUp={viewport.pointerEnd}
      onPointerCancel={viewport.pointerEnd}
      onWheel={(event) => {
        if (!event.ctrlKey && !event.metaKey) return;
        event.preventDefault();
        const bounds = event.currentTarget.getBoundingClientRect();
        viewport.zoom(event.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP, event.clientX - bounds.left, event.clientY - bounds.top);
      }}
    >
      <div class="absolute left-0 top-0 origin-top-left" dir="ltr" style={{ transform: `translate(${viewport.view().x}px, ${viewport.view().y}px) scale(${viewport.view().scale})` }}>
        <svg class="pointer-events-none absolute left-0 top-0 overflow-visible" width={layout().width} height={layout().height} aria-hidden="true">
          <For each={edges()}>{(edge) => <path
            class="request-flow-edge"
            data-edge={edge.to}
            data-active={edge.active ? 'true' : undefined}
            data-state={edgeState(edge.from, edge.to)}
            d={flowEdgePath(boxes().get(edge.from)!, boxes().get(edge.to)!, viewport.stacked())}
          />}</For>
        </svg>
        <div {...nodeProps('client')} class={`${NODE} border-rule`}>
          <span class={TITLE}>{props.tr('Clients')}</span>
          <span class={LINE}>{props.tr('Requests')}: {props.stats ? count(props.stats.total_requests) : '—'}</span>
          <span class={LINE}>{props.tr('Tokens (in / out)')}: {props.stats ? `${formatCompactTokenTotal(props.stats.input_tokens, props.locale)} / ${formatCompactTokenTotal(props.stats.output_tokens, props.locale)}` : '—'}</span>
        </div>
        <button type="button" {...nodeProps('gateway')} class={`${NODE} border-rule hover:border-rule-strong`} onClick={() => select(() => props.onSelectProvider(''))}>
          <span class={TITLE}>ExoRoute</span>
          <span class={`${LINE} ${tone(props.stats?.total_requests ? props.stats.success_rate : null)}`}>{props.tr('Success Rate')}: {percent(props.stats?.total_requests ? props.stats.success_rate : null)}</span>
          <span class={LINE}>{latency(props.stats?.average_latency_ms)} · {props.tr('Active now')}: {count(props.activeCount)}</span>
        </button>
        <For each={mountedIds()}>{(id) => providerNode(providersById().get(id)!)}</For>
        <Show when={visible().hidden > 0}>
          <button type="button" {...nodeProps(MORE)} class={`${NODE} items-center border-dashed text-[13px] font-medium ${hiddenSelection() ? 'border-ink ring-1 ring-ink' : 'border-rule-strong'}`} onClick={() => select(() => setExpanded(true))}>{props.tr('Show {count} more', { count: visible().hidden })}</button>
        </Show>
      </div>
      <Show when={providers().length === 0}><p class="pointer-events-none absolute bottom-2 end-3 m-0 text-xs text-muted">{props.tr('No providers yet')}</p></Show>
    </div>
  </section>;
}
