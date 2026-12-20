<script lang="ts">
  import { Check, LoaderCircle, Moon, Sun } from '@lucide/svelte';
  import PasswordInput from '../../components/ui/PasswordInput.svelte';
  import FlyingFishLogo from '../../components/layout/FlyingFishLogo.svelte';
  import LanguageSelect from '../../components/layout/LanguageSelect.svelte';
  import AdminPasswordChangeForm from './AdminPasswordChangeForm.svelte';
  import type { AdminAccessResult, AdminLoginResult } from '../../lib/api';
  import type { KeyPortalSession } from '../../lib/api/keyPortal';
  import type { Translate } from '../../lib/format';
  import type { Locale } from '../../lib/i18n';
  import type { ThemeId, ThemeScheme } from '../../lib/theme';
  import { DASHBOARD_VERSION } from '../../lib/version';
  import { createLoginStore } from './login.store.svelte';

  interface Preferences { locale: Locale; theme: ThemeId; scheme: ThemeScheme; setLocale: (locale: Locale) => void; toggleTheme: () => void }
  export interface LoginActions { onLogin: (result: AdminLoginResult, enteredPassword: string) => void; onPasswordChanged: (result: AdminAccessResult) => void; onKeyPortalLogin?: (session: KeyPortalSession) => void; onRetrySessionCheck?: () => Promise<void> }
  export interface LoginSessionState { mustChangePassword?: boolean; currentPassword?: string; sessionCheckStatus?: 'checking' | 'rate_limited' | 'unavailable' | null; sessionRetryAfterSeconds?: number }
  let { tr, preferences, session = {}, actions }: { tr: Translate; preferences: Preferences; session?: LoginSessionState; actions: LoginActions } = $props();
  const onLogin = $derived(actions.onLogin);
  const onPasswordChanged = $derived(actions.onPasswordChanged);
  const onKeyPortalLogin = $derived(actions.onKeyPortalLogin ?? (() => {}));
  const onRetrySessionCheck = $derived(actions.onRetrySessionCheck ?? (async () => {}));
  const mustChangePassword = $derived(session.mustChangePassword ?? false);
  const currentPassword = $derived(session.currentPassword ?? '');
  const sessionCheckStatus = $derived(session.sessionCheckStatus ?? null);
  const sessionRetryAfterSeconds = $derived(session.sessionRetryAfterSeconds ?? 0);
  const store = createLoginStore(() => tr, (r, p) => onLogin(r, p), (s) => onKeyPortalLogin(s));

  const tabClass = 'h-[30px] [flex:1] rounded-[6px] border-0 border-current bg-transparent text-[12px]! font-semibold! text-[var(--ink-2)]!';
  const errorClass = 'm-0 rounded-[8px] border border-[color-mix(in_srgb,var(--fail)_35%,var(--rule))] bg-[var(--fail-bg)] px-[11px] py-[9px] text-[12px] leading-[1.45] text-[var(--fail)]';
  const submitClass = 'inline-flex h-[38px] w-full items-center justify-center gap-[7px] rounded-[8px] border border-[var(--accent)] bg-[var(--accent)] px-[14px] py-0 text-[13px]! font-medium! text-[var(--accent-ink)]! transition-[background-color,border-color,color,opacity] duration-[120ms] hover:opacity-[0.88] disabled:cursor-not-allowed disabled:opacity-50';
</script>

<main class="grid min-h-screen place-items-center bg-paper px-[16px] py-[28px] [align-content:center]">
  <section class="w-[min(440px,100%)] rounded-[16px] border border-[var(--rule)] bg-surface p-[26px] [box-shadow:0_1px_0_rgba(0,0,0,0.02)]" aria-labelledby="login-title">
    <div class="mb-[26px] flex items-center justify-between gap-[12px]">
      <a class="flex items-center gap-[8px] text-[15px] font-semibold tracking-[-0.02em] no-underline" href="/docs"><FlyingFishLogo size={22} variant="mark" />ExoRoute <small class="text-[11px] font-medium text-[var(--ink-2)]">v{DASHBOARD_VERSION}</small></a>
      <div class="flex items-center gap-[6px] [&>select]:h-[30px]! [&>select]:px-[6px]! [&>select]:text-[11px]!">
        <LanguageSelect locale={preferences.locale} {tr} onLocaleChange={preferences.setLocale} />
        <button class="grid size-[30px] place-items-center rounded-[8px] border border-[var(--rule)] bg-surface hover:bg-[var(--hover)]" type="button" aria-label={tr(preferences.scheme === 'light' ? 'Switch to dark mode' : 'Switch to light mode')} onclick={preferences.toggleTheme}>
          {#if preferences.scheme === 'light'}<Moon size={16} />{:else}<Sun size={16} />{/if}
        </button>
      </div>
    </div>

    <div>
      <h1 id="login-title" class="text-[24px] tracking-[-0.025em]">{tr(mustChangePassword ? 'Set new password' : 'Sign in')}</h1>
      <p class="mt-[6px]! text-[13px] text-[var(--ink-2)]">{tr(mustChangePassword ? 'Please set a new password to continue.' : 'Enter your admin password to continue.')}</p>
    </div>

    <div class="mt-[20px] inline-flex w-full gap-[4px] rounded-[9px] border border-[var(--rule)] bg-surface-sunken p-[3px]" role="group" aria-label={tr('Sign in method')} hidden={mustChangePassword}>
      <button type="button" class={tabClass} aria-pressed={store.loginMode === 'admin'} onclick={() => store.switchMode('admin')}>{tr('Admin')}</button>
      <button type="button" class={tabClass} aria-pressed={store.loginMode === 'key'} onclick={() => store.switchMode('key')}>{tr('API key')}</button>
    </div>

    {#if sessionCheckStatus}
      <div class="flex items-start gap-[10px] rounded-[9px] border px-[13px] py-[11px] text-[12.5px] leading-[1.5] {sessionCheckStatus === 'rate_limited' ? 'border-[color-mix(in_srgb,var(--warn)_35%,var(--rule))] bg-[var(--warn-bg)] text-[var(--warn)]' : 'border-[color-mix(in_srgb,var(--accent)_22%,var(--rule))] bg-[var(--accent-tint)]'}" role={sessionCheckStatus === 'rate_limited' ? 'alert' : 'status'}>
        <div class="min-w-0"><p class="opacity-90">{#if sessionCheckStatus === 'checking'}{tr('Checking admin session…')}{:else if sessionCheckStatus === 'rate_limited'}{tr('Session restoration is temporarily rate limited. You can still sign in. Try again in {seconds} seconds.', { seconds: sessionRetryAfterSeconds })}{:else}{tr('Could not restore a saved session. You can still sign in or retry the check.')}{/if}</p></div>
        {#if sessionCheckStatus !== 'checking'}<button class="inline-flex h-[28px] items-center justify-center gap-[7px] rounded-[8px] border border-[var(--rule)] bg-surface px-[10px] py-0 text-[12px]! font-medium! text-[var(--ink)] transition-[background-color,border-color,color,opacity] duration-[120ms] hover:bg-[var(--hover)] disabled:!cursor-not-allowed disabled:opacity-50" type="button" disabled={sessionRetryAfterSeconds > 0} onclick={onRetrySessionCheck}>{tr('Retry session check')}</button>{/if}
      </div>
    {/if}

    <div hidden={!mustChangePassword || store.loginMode !== 'admin'}>
      <AdminPasswordChangeForm {tr} forced initialCurrentPassword={currentPassword} onComplete={onPasswordChanged} />
    </div>

    <div hidden={mustChangePassword || store.loginMode !== 'key'}>
      <form class="mt-[18px] grid gap-[14px]" onsubmit={(e) => void store.signInWithKey(e)}>
        <label class="grid min-w-0 gap-[6px]"><span class="text-[12px] text-[var(--ink-2)]">{tr('API key')}</span><input class="h-[34px] w-full min-w-0 rounded-[8px] border border-[var(--rule)] bg-surface px-[10px] py-0 text-[var(--ink)] [outline:0_none] transition-[border-color] duration-[120ms] placeholder:text-[var(--ink-3)] focus:border-[var(--ink)]" type="password" placeholder="exo_..." autocomplete="off" bind:value={store.apiKeyDraft} disabled={store.saving} required /></label>
        <p class="m-0 text-[12px] leading-[1.5] text-[var(--ink-2)]">{tr('Sign in with your API key to view its usage and stats.')}</p>
        {#if store.errorMessage}<div class={errorClass} role="alert">{store.errorMessage}</div>{/if}
        <button class={submitClass} type="submit" disabled={store.saving}>{#if store.saving}<LoaderCircle size={15} />{:else}<Check size={15} />{/if}{tr('View stats')}</button>
      </form>
    </div>

    <div hidden={mustChangePassword || store.loginMode !== 'admin'}>
      <form class="mt-[18px] grid gap-[14px]" onsubmit={(e) => void store.signIn(e)}>
        <PasswordInput label={tr('Admin password')} bind:value={store.passwordDraft} visibilityToggleLabel={tr('Toggle password visibility')} input={{ required: true, disabled: store.saving || sessionCheckStatus === 'checking', autocomplete: 'current-password' }} />
        {#if store.errorMessage}<div class={errorClass} role="alert">{store.errorMessage}</div>{/if}
        <button class={submitClass} type="submit" disabled={store.saving || sessionCheckStatus === 'checking'}>{#if store.saving}<LoaderCircle size={15} />{:else}<Check size={15} />{/if}{tr('Sign in')}</button>
      </form>
    </div>

    <div class="mt-[22px] flex items-center justify-between gap-[10px] border-t border-[var(--rule)] pt-[16px] text-[12px] text-[var(--ink-2)]"><a class="text-[var(--ink)]! underline-offset-[3px]" href="/docs">{tr('Documentation')}</a><span aria-hidden="true">·</span><a class="text-[var(--ink)]! underline-offset-[3px]" href="/help">{tr('Help Center')}</a><span class="[flex:1]"></span><span>v{DASHBOARD_VERSION}</span></div>
  </section>
</main>
