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
  import './auth-v2.css';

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
</script>

<main class="auth-screen">
  <section class="auth-card" aria-labelledby="login-title">
    <div class="auth-top">
      <a class="auth-brand" href="/docs"><FlyingFishLogo size={22} variant="mark" />ExoRoute <small>v{DASHBOARD_VERSION}</small></a>
      <div class="auth-tools">
        <LanguageSelect locale={preferences.locale} {tr} onLocaleChange={preferences.setLocale} />
        <button class="icon-btn" type="button" aria-label={tr(preferences.scheme === 'light' ? 'Switch to dark mode' : 'Switch to light mode')} onclick={preferences.toggleTheme}>
          {#if preferences.scheme === 'light'}<Moon size={16} />{:else}<Sun size={16} />{/if}
        </button>
      </div>
    </div>

    <div class="auth-heading">
      <h1 id="login-title">{tr(mustChangePassword ? 'Set new password' : 'Sign in')}</h1>
      <p>{tr(mustChangePassword ? 'Please set a new password to continue.' : 'Enter your admin password to continue.')}</p>
    </div>

    <div class="auth-tabs" role="group" aria-label={tr('Sign in method')} hidden={mustChangePassword}>
      <button type="button" aria-pressed={store.loginMode === 'admin'} onclick={() => store.switchMode('admin')}>{tr('Admin')}</button>
      <button type="button" aria-pressed={store.loginMode === 'key'} onclick={() => store.switchMode('key')}>{tr('API key')}</button>
    </div>

    {#if sessionCheckStatus}<div class="banner {sessionCheckStatus === 'rate_limited' ? 'banner--warn' : 'banner--info'}" role={sessionCheckStatus === 'rate_limited' ? 'alert' : 'status'}><div class="banner-body"><p>{#if sessionCheckStatus === 'checking'}{tr('Checking admin session…')}{:else if sessionCheckStatus === 'rate_limited'}{tr('Session restoration is temporarily rate limited. You can still sign in. Try again in {seconds} seconds.', { seconds: sessionRetryAfterSeconds })}{:else}{tr('Could not restore a saved session. You can still sign in or retry the check.')}{/if}</p></div>{#if sessionCheckStatus !== 'checking'}<button class="btn btn--sm" type="button" disabled={sessionRetryAfterSeconds > 0} onclick={onRetrySessionCheck}>{tr('Retry session check')}</button>{/if}</div>{/if}

    <div class="auth-mode" hidden={!mustChangePassword || store.loginMode !== 'admin'}>
      <AdminPasswordChangeForm {tr} forced initialCurrentPassword={currentPassword} onComplete={onPasswordChanged} />
    </div>

    <div class="auth-mode" hidden={mustChangePassword || store.loginMode !== 'key'}>
      <form class="auth-form" onsubmit={(e) => void store.signInWithKey(e)}>
        <label class="field"><span>{tr('API key')}</span><input class="input" type="password" placeholder="exo_..." autocomplete="off" bind:value={store.apiKeyDraft} disabled={store.saving} required /></label>
        <p class="form-note">{tr('Sign in with your API key to view its usage and stats.')}</p>
        {#if store.errorMessage}<div class="form-error" role="alert">{store.errorMessage}</div>{/if}
        <button class="btn btn--solid btn--block" type="submit" disabled={store.saving}>{#if store.saving}<LoaderCircle size={15} />{:else}<Check size={15} />{/if}{tr('View stats')}</button>
      </form>
    </div>

    <div class="auth-mode" hidden={mustChangePassword || store.loginMode !== 'admin'}>
      <form class="auth-form" onsubmit={(e) => void store.signIn(e)}>
        <PasswordInput label={tr('Admin password')} bind:value={store.passwordDraft} visibilityToggleLabel={tr('Toggle [REDACTED CREDENTIAL]')} input={{ required: true, disabled: store.saving || sessionCheckStatus === 'checking', autocomplete: 'current-password' }} />
        {#if store.errorMessage}<div class="form-error" role="alert">{store.errorMessage}</div>{/if}
        <button class="btn btn--solid btn--block" type="submit" disabled={store.saving || sessionCheckStatus === 'checking'}>{#if store.saving}<LoaderCircle size={15} />{:else}<Check size={15} />{/if}{tr('Sign in')}</button>
      </form>
    </div>

    <div class="auth-foot"><a href="/docs">{tr('Documentation')}</a><span aria-hidden="true">·</span><a href="/help">{tr('Help Center')}</a><span style="flex:1"></span><span>v{DASHBOARD_VERSION}</span></div>
  </section>
</main>
