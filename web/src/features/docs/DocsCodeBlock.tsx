import { createSignal, onCleanup } from 'solid-js';
import { Check, Clipboard, Copy } from 'lucide-solid';
import { copyText } from '../../lib/clipboard';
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
    <div class="docs-code-block">
      <div class="docs-code-toolbar">
        <div class="docs-code-meta">
          <span class="docs-code-dot"></span>
          <span>{props.sample.label}</span>
          <code>{props.sample.language}</code>
        </div>
        <button
          class="shared-button button-control button-custom button-size-default docs-copy-button"
          classList={{ copied: copied(), failed: copyFailed() }}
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
      <pre><code>{props.sample.code}</code></pre>
    </div>
  );
}
