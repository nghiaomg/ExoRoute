import { createSignal, onCleanup } from 'solid-js';
import { Check, Clipboard, Copy } from 'lucide-solid';
import { copyText } from '../../lib/browser/clipboard';
import type { DocsCodeSample } from './docsCopy';

interface Props {
  sample: DocsCodeSample;
  copyLabel?: string;
  copiedLabel?: string;
  copyFailedLabel?: string;
}

export default function DocsCodeBlockSolid(props: Props) {
  const [copied, setCopied] = createSignal(false);
  const [copyFailed, setCopyFailed] = createSignal(false);
  let resetTimer: ReturnType<typeof setTimeout> | undefined;

  function clearResetTimer(): void {
    if (resetTimer !== undefined) clearTimeout(resetTimer);
    resetTimer = undefined;
  }

  async function copyCode(): Promise<void> {
    try {
      if (!(await copyText(props.sample.code))) throw new Error('clipboard unavailable');
      setCopied(true);
      setCopyFailed(false);
    } catch {
      setCopied(false);
      setCopyFailed(true);
    }
    clearResetTimer();
    resetTimer = setTimeout(() => {
      setCopied(false);
      setCopyFailed(false);
      resetTimer = undefined;
    }, 2200);
  }

  onCleanup(clearResetTimer);

  return (
    <div class="docs-code-block min-w-0 overflow-hidden rounded-[8px] border border-rule bg-surface-2 text-ink">
      <div class="flex flex-wrap items-center justify-between gap-2 border-b border-b-rule bg-surface-2 px-2.5 py-[7px]">
        <div class="flex items-center gap-[7px] text-caption text-ink-2">
          <span class="size-[7px] rounded-[50%] bg-accent"></span>
          <span>{props.sample.label}</span>
          <code class="rounded-[4px] bg-surface px-1.5 py-0.5 text-micro text-ink-2 [font:var(--text-micro)_var(--mono)]">{props.sample.language}</code>
        </div>
        <button
          class={`inline-flex min-h-[28px] cursor-pointer items-center justify-center gap-[7px] rounded-[6px] border px-2 py-0 text-caption leading-none font-medium no-underline [transition:background-color_120ms_ease,border-color_120ms_ease,color_120ms_ease,opacity_120ms_ease] focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-accent focus-visible:outline-offset-2 [&_svg]:size-3.5 [&_svg]:flex-none ${copied() ? 'copied border-ok bg-ok-bg text-ok' : copyFailed() ? 'failed border-fail bg-fail-bg text-fail' : 'border-rule bg-surface text-ink-2 hover:border-rule-strong hover:bg-hover hover:text-ink'}`}
          type="button"
          onClick={copyCode}
          aria-label={`${props.copyLabel ?? 'Copy'}: ${props.sample.label}`}
          title={copied() ? (props.copiedLabel ?? 'Copied') : (props.copyLabel ?? 'Copy')}
          aria-live="polite"
        >
          {copied()
            ? <><Check size={14} />{props.copiedLabel ?? 'Copied'}</>
            : copyFailed()
              ? <><Clipboard size={14} />{props.copyFailedLabel ?? 'Could not copy'}</>
              : <><Copy size={14} />{props.copyLabel ?? 'Copy'}</>}
        </button>
      </div>
      <pre class="m-0 max-w-full overflow-x-auto whitespace-pre p-3 text-ink [font:12.5px/1.6_var(--mono)] tab-2 [@media(max-width:640px)]:text-[12px]"><code class="[font:inherit] [overflow-wrap:normal]">{props.sample.code}</code></pre>
    </div>
  );
}
