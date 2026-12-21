<script lang="ts">
  import { providerLogo } from '../../lib/provider-logo';

  interface Props {
    name: string;
    logoUrl?: string | null;
    adapterId?: string | null;
    providerId?: string | null;
    className?: string;
  }
  let { name, logoUrl = null, adapterId = null, providerId = null, className = '' }: Props = $props();

  let imageFailed = $state(false);
  const logoSrc = $derived(providerLogo(logoUrl, adapterId, providerId, name));
  const showImage = $derived(Boolean(logoSrc && !imageFailed));
  const initial = $derived(getInitial(name));

  $effect(() => { if (logoSrc) imageFailed = false; });

  function getInitial(str?: string | null): string {
    if (!str) return 'P';
    const trimmed = str.trim();
    if (!trimmed) return 'P';
    const match = trimmed.match(/[\p{L}\p{N}]/u);
    return (match ? match[0] : trimmed.charAt(0)).toUpperCase();
  }
</script>

<span class={'provider-avatar grid shrink-0 place-items-center overflow-hidden rounded-[9px] border border-[var(--rule)] bg-surface-sunken text-xs font-bold text-ink ' + (showImage ? 'p-0 ' : '') + className} aria-hidden="true">
  {#if showImage}
    <img
      src={logoSrc}
      alt=""
      loading="lazy"
      referrerpolicy="no-referrer"
      onload={() => { imageFailed = false; }}
      onerror={() => { imageFailed = true; }}
    />
  {:else}
    <span class="grid place-items-center">{initial}</span>
  {/if}
</span>
