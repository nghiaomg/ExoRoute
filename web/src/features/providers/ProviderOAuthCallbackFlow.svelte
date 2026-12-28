<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import type { DashboardPage } from '../../lib/navigation';
  import type { Translate } from '../../lib/format';
  import { createOAuthCallbackStore } from './oauth-callback.store.svelte';
  interface Props { tr: Translate; mustChangePassword?: boolean; authVersion?: number; onNavigate: (page: DashboardPage, updatePath?: boolean) => void; onRefresh: () => void; notice?: string; noticeTone?: 'info' | 'success' | 'error'; onNoticeChange?: (notice: string) => void; onNoticeToneChange?: (tone: 'info' | 'success' | 'error') => void }
  let { tr, mustChangePassword = false, authVersion = 0, onNavigate, onRefresh, notice = $bindable(''), noticeTone = $bindable<'info' | 'success' | 'error'>('info'), onNoticeChange, onNoticeToneChange }: Props = $props();
  const store = createOAuthCallbackStore(() => tr, () => mustChangePassword, () => authVersion, (page, updatePath) => onNavigate(page, updatePath), () => onRefresh(), () => notice, (value) => { notice = value; onNoticeChange?.(value); }, () => noticeTone, (value) => { noticeTone = value; onNoticeToneChange?.(value); });
  let unmount = () => {};
  onMount(() => { unmount = store.mount(); });
  onDestroy(() => { unmount(); store.dispose(); });
  $effect(() => { store.syncAuthVersion(); });
</script>
