<script lang="ts">
  import type { Translate } from '../../lib/format';

  interface Props { tr: Translate; open: boolean; name: string; secret: string; onClose: () => void; onCopy: () => void }
  let { tr, open, name, secret, onClose, onCopy }: Props = $props();
</script>

<dialog class="modal" {open} onclose={onClose} aria-labelledby="api-key-secret-title">
  <div class="modal-head">
    <div><h2 id="api-key-secret-title">{tr('Key created')}</h2><p>{tr('Copy it now — it will not be shown again.')}</p></div>
    <button class="modal-close" type="button" aria-label={tr('Close')} onclick={onClose}>×</button>
  </div>
  <div class="modal-body">
    <div class="otp-warn mb-12"><span aria-hidden="true">⚠</span><div><strong>{tr('Key created')}</strong></div></div>
    <label class="field"><span>{tr('Key name')}</span><input class="input" type="text" value={name} readonly /></label>
    <div class="field"><span class="field-label">{tr('API key')}</span><div class="secret-box"><code>{secret}</code><button class="btn btn--sm btn--solid" type="button" onclick={onCopy}>{tr('Copy')}</button></div></div>
    <p class="form-note">{tr('Set Base URL')}: <code class="code-inline">http://127.0.0.1:8686/v1</code> · {tr('Pass the key as a Bearer token')}: <code class="code-inline">Authorization: Bearer &lt;key&gt;</code></p>
  </div>
  <div class="modal-actions"><button class="btn btn--solid" type="button" onclick={onClose}>{tr('I saved the key')}</button></div>
</dialog>
