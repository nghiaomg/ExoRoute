import { createEffect, createMemo, createSignal, Show } from 'solid-js';
import { providerLogo } from '../../lib/provider-logo';

interface ProviderAvatarSolidProps {
  name: string;
  logoUrl?: string | null;
  adapterId?: string | null;
  providerId?: string | null;
  size?: 'card' | 'table' | 'header';
}

function getInitial(value?: string | null): string {
  const trimmed = value?.trim();
  if (!trimmed) return 'P';
  const match = trimmed.match(/[\p{L}\p{N}]/u);
  return (match?.[0] ?? trimmed.charAt(0)).toUpperCase();
}

export default function ProviderAvatarSolid(props: ProviderAvatarSolidProps) {
  const [imageFailed, setImageFailed] = createSignal(false);
  const logo = createMemo(() => providerLogo(props.logoUrl, props.adapterId, props.providerId, props.name));
  const initial = createMemo(() => getInitial(props.name));
  const sizeClass = () => props.size === 'table' ? 'size-[30px] rounded-[8px] text-[11px]' : props.size === 'header' ? 'size-[42px] rounded-[10px] text-sm' : 'size-[38px] rounded-[10px] text-[14px]';
  createEffect(() => { logo(); setImageFailed(false); });

  return (
    <span class={`grid shrink-0 place-items-center overflow-hidden border border-[var(--rule)] bg-surface-sunken font-bold text-ink ${sizeClass()} ${logo() && !imageFailed() ? 'p-0' : ''}`} aria-hidden="true">
      <Show when={logo() && !imageFailed()} fallback={<span class="grid place-items-center">{initial()}</span>}>
        <img class="h-full w-full object-cover" src={logo()!} alt="" loading="lazy" referrerpolicy="no-referrer" onError={() => setImageFailed(true)} />
      </Show>
    </span>
  );
}
