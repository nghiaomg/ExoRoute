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
    const match = trimmed.match(/[p{L}p{N}]/u);
    return (match ? match[0] : trimmed.charAt(0)).toUpperCase();
  }
</script>

<span class="provider-avatar provider-logo {className}" class:has-image={showImage} aria-hidden="true">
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
    <span class="provider-avatar-fallback">{initial}</span>
  {/if}
</span>
