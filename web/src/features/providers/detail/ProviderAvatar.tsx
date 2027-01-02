import { createEffect, createMemo, createSignal, Show } from 'solid-js';
import { providerLogo } from '../../../lib/catalog/provider-logo';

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

const sizeClasses = {
  card: 'size-9.5 rounded-[var(--radius)] text-sm',
  table: 'size-7.5 rounded-sm text-micro',
  header: 'size-10.5 rounded-[var(--radius)] text-sm',
} as const;

export default function ProviderAvatarSolid(props: ProviderAvatarSolidProps) {
  const [imageFailed, setImageFailed] = createSignal(false);
  const logo = createMemo(() => providerLogo(props.logoUrl, props.adapterId, props.providerId, props.name));
  const initial = createMemo(() => getInitial(props.name));
  const sizeClass = () => sizeClasses[props.size ?? 'card'];
  createEffect(() => { logo(); setImageFailed(false); });

  return (
    <span class={`grid shrink-0 place-items-center overflow-hidden border border-rule bg-surface-sunken font-bold text-ink ${sizeClass()}`} aria-hidden="true">
      <Show when={logo() && !imageFailed()} fallback={<span class="grid place-items-center">{initial()}</span>}>
        <img class="h-full w-full object-cover" src={logo()!} alt="" loading="lazy" referrerpolicy="no-referrer" onError={() => setImageFailed(true)} />
      </Show>
    </span>
  );
}
