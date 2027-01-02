import { createSignal, For, Show } from 'solid-js';
import { buttonClass } from './button-classes';
import type { Translate } from '../../lib/format';
import { replyText } from '../../lib/requests/reply-text';
import { createCapture } from '../../lib/requests/capture.store';

interface Props {
  id: string;
  tr: Translate;
}

const field = 'h-8 min-w-0 rounded-lg border border-rule bg-surface px-2 text-xs text-ink';

function pretty(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

export default function CapturedContentPanel(props: Props) {
  const capture = createCapture(props.id);
  const [key, setKey] = createSignal('');

  function connect(event: Event): void {
    event.preventDefault();
    void capture.connect(key());
    setKey('');
  }

  return (
    <div class="grid min-w-0 gap-3">
      <Show when={capture.status() === 'loading'}><p class="m-0 text-[12px] text-muted">{props.tr('Loading…')}</p></Show>
      <Show when={capture.status() === 'missing'}><p class="m-0 text-[12px] text-muted">{props.tr('Nothing was captured for this request. Turn on capture for its API key first.')}</p></Show>
      <Show when={capture.status() === 'deleted'}><p class="m-0 text-[12px] text-muted">{props.tr('Captured content deleted')}</p></Show>
      <Show when={capture.error() && capture.status() !== 'missing'}><p class="notice-fail m-0" role="alert">{capture.error()}</p></Show>
      <Show when={capture.captured()}>{(content) => (
        <>
          <Show when={content().request_truncated || content().response_truncated}><p class="m-0 text-[12px] text-muted">{props.tr('Truncated: only the first part was kept.')}</p></Show>
          <h3 class="field-label m-0">{props.tr('Request')}</h3>
          <pre class="json-block max-h-[35dvh] overflow-auto">{pretty(content().request)}</pre>
          <h3 class="field-label m-0">{props.tr('Original reply')}</h3>
          <pre class="json-block max-h-[35dvh] overflow-auto whitespace-pre-wrap">{replyText(content().response) || content().response}</pre>
          <button class={`${buttonClass('danger', 'sm')} justify-self-start`} type="button" onClick={() => void capture.remove()}>{props.tr('Delete captured content')}</button>

          <h3 class="field-label m-0 mt-2">{props.tr('Replay with another model')}</h3>
          <p class="m-0 text-[12px] text-muted">{props.tr('Replaying sends a new billed request through the gateway.')}</p>
          <Show when={!content().request_truncated} fallback={<p class="m-0 text-[12px] text-muted">{props.tr('A truncated request cannot be replayed.')}</p>}>
            <form class="flex flex-wrap items-center gap-2" onSubmit={connect}>
              <input class={`${field} w-56`} type="password" autocomplete="off" aria-label={props.tr('Gateway API key')} placeholder={props.tr('Gateway API key')} value={key()} onInput={(event) => setKey(event.currentTarget.value)} />
              <button class={buttonClass('default', 'sm')} type="submit" disabled={!key().trim()}>{props.tr('Connect')}</button>
            </form>
            <Show when={capture.models().length}>
              <div class="flex flex-wrap items-center gap-2">
                <select class={field} aria-label={props.tr('Model')} value={capture.model()} onChange={(event) => capture.setModel(event.currentTarget.value)}>
                  <For each={capture.models()}>{(id) => <option value={id}>{id}</option>}</For>
                </select>
                <button class={buttonClass('solid', 'sm')} type="button" disabled={capture.busy()} onClick={() => void capture.replay()}>{props.tr(capture.busy() ? 'Loading…' : 'Replay')}</button>
              </div>
            </Show>
            <Show when={capture.replayed() !== null}>
              <h3 class="field-label m-0">{props.tr('Replayed reply')}</h3>
              <pre class="json-block max-h-[35dvh] overflow-auto whitespace-pre-wrap">{replyText(capture.replayed()!) || capture.replayed()}</pre>
            </Show>
          </Show>
        </>
      )}</Show>
    </div>
  );
}
