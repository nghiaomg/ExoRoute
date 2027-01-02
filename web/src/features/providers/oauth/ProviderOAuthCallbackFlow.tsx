import { createEffect, onCleanup, onMount } from 'solid-js';
import type { Translate } from '../../../lib/format';
import type { DashboardPage } from '../../../lib/navigation/navigation';
import { createOAuthCallbackStore } from './oauth-callback.store';

interface Props {
  tr: Translate;
  mustChangePassword?: boolean;
  authVersion?: number;
  onNavigate: (page: DashboardPage, updatePath?: boolean) => void;
  onRefresh: () => void;
  notice?: string;
  noticeTone?: 'info' | 'success' | 'error';
  onNoticeChange?: (notice: string) => void;
  onNoticeToneChange?: (tone: 'info' | 'success' | 'error') => void;
}

export default function ProviderOAuthCallbackFlowSolid(props: Props) {
  const store = createOAuthCallbackStore(
    () => props.tr,
    () => props.mustChangePassword ?? false,
    () => props.authVersion ?? 0,
    (page, updatePath) => props.onNavigate(page, updatePath),
    props.onRefresh,
    () => props.notice ?? '',
    (notice) => props.onNoticeChange?.(notice),
    () => props.noticeTone ?? 'info',
    (tone) => props.onNoticeToneChange?.(tone),
  );

  onMount(() => {
    const unmount = store.mount();
    onCleanup(() => {
      unmount();
      store.dispose();
    });
  });
  createEffect(() => store.syncAuthVersion());

  return null;
}
