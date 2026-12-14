<script lang="ts">
  import Button from "../ui/Button.svelte";
  import { Radio, RefreshCw } from '@lucide/svelte';
  import type { Translate } from '../../lib/format';

  interface Props { message: string; tr: Translate; onRetry: () => void }
  let { message, tr, onRetry }: Props = $props();
</script>

<section class="state-card error-state">
  <div class="state-icon error-icon"><Radio size={21} /></div>
  <div class="state-copy">
    <h2>{tr('We couldn’t reach your gateway')}</h2>
    <p>{message}</p>
    <div class="state-hint"><code>/api/v1/admin</code><span>{tr('Check the server, then try again.')}</span></div>
  </div>
  <Button class="secondary-button" onclick={onRetry}><RefreshCw size={15} />{tr('Retry')}</Button>
</section>
