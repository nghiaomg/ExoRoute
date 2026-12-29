import { Check, LoaderCircle, Moon, Sun } from 'lucide-solid';
import { Show } from 'solid-js';
import AdminPasswordChangeFormSolid from './AdminPasswordChangeForm';
import { createLoginStore } from './login.store';
import PasswordInputSolid from '../../components/ui/PasswordInput';
import LanguageSelectSolid from '../../components/layout/LanguageSelect';
import FlyingFishLogoSolid from '../../components/layout/FlyingFishLogo';
import type { AdminAccessResult, AdminLoginResult } from '../../lib/api';
import type { KeyPortalSession } from '../../lib/api/keyPortal';
import type { Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import { pagePaths } from '../../lib/navigation';
import type { ThemeId, ThemeScheme } from '../../lib/theme';
import { DASHBOARD_VERSION } from '../../lib/version';

export interface LoginPreferences {
  locale: Locale;
  theme: ThemeId;
  scheme: ThemeScheme;
  setLocale: (locale: Locale) => void;
  toggleTheme: () => void;
}

export interface LoginActions {
  onLogin: (result: AdminLoginResult, enteredPassword: string) => void;
  onPasswordChanged: (result: AdminAccessResult) => void;
  onKeyPortalLogin?: (session: KeyPortalSession) => void;
  onRetrySessionCheck?: () => Promise<void>;
}

export interface LoginSessionState {
  mustChangePassword?: boolean;
  currentPassword?: string;
  sessionCheckStatus?: 'checking' | 'rate_limited' | 'unavailable' | null;
  sessionRetryAfterSeconds?: number;
}

export interface LoginPageSolidProps {
  tr: Translate;
  preferences: LoginPreferences;
  session?: LoginSessionState;
  actions: LoginActions;
}

const errorClass = 'rounded-lg border border-[color-mix(in_srgb,var(--fail)_35%,var(--rule))] bg-[var(--fail-bg)] px-[11px] py-[9px] text-[12px] leading-[1.45] text-fail';

export default function LoginPageSolid(props: LoginPageSolidProps) {
  const store = createLoginStore(
    () => props.tr,
    (result, enteredPassword) => props.actions.onLogin(result, enteredPassword),
    (session) => props.actions.onKeyPortalLogin?.(session),
  );
  const mustChangePassword = () => props.session?.mustChangePassword ?? false;
  const currentPassword = () => props.session?.currentPassword ?? '';
  const sessionCheckStatus = () => props.session?.sessionCheckStatus ?? null;
  const sessionRetryAfterSeconds = () => props.session?.sessionRetryAfterSeconds ?? 0;
  const retrySessionCheck = () => props.actions.onRetrySessionCheck?.();

  return (
    <main class="grid min-h-screen content-center place-items-center bg-paper px-4 py-7">
      <section class="box-border! w-[min(440px,100%)] rounded-2xl border border-[var(--rule)] bg-surface p-[26px] shadow-[0_1px_0_rgba(0,0,0,0.02)]" aria-labelledby="login-title">
        <div class="mb-[26px] flex items-center justify-between gap-3">
          <a class="inline-flex items-center gap-[8px] text-[15px] font-semibold tracking-[-0.02em] text-ink no-underline" href={pagePaths.docs}>
            <FlyingFishLogoSolid size={22} />
            ExoRoute <small class="text-[11px] font-medium text-muted">v{DASHBOARD_VERSION}</small>
          </a>
          <div class="flex items-center gap-1.5">
            <div class="contents [&>select]:h-[30px]! [&>select]:px-1.5! [&>select]:text-[11px]!"><LanguageSelectSolid locale={props.preferences.locale} tr={props.tr} onLocaleChange={props.preferences.setLocale} /></div>
            <button class="grid size-[30px] place-items-center rounded-[8px] border border-[var(--rule)] bg-surface text-ink hover:bg-[var(--hover)]" type="button" aria-label={props.tr(props.preferences.scheme === 'light' ? 'Switch to dark mode' : 'Switch to light mode')} onClick={props.preferences.toggleTheme}>
              {props.preferences.scheme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
            </button>
          </div>
        </div>

        <h1 id="login-title" class="block text-[24px] leading-[37.1875px] tracking-[-0.025em]">{props.tr(mustChangePassword() ? 'Set new password' : 'Sign in')}</h1>
        <p class="mt-1.5! block text-[13px] leading-[20.1406px] text-muted">{props.tr(mustChangePassword() ? 'Please set a new password to continue.' : 'Enter your admin password to continue.')}</p>

        <div class="mt-5 inline-flex w-full gap-1 rounded-[9px] border border-[var(--rule)] bg-surface-sunken p-[3px]" role="group" aria-label={props.tr('Sign in method')} hidden={mustChangePassword()}>
          <button type="button" class="h-[30px] flex-1 rounded-md border-0! bg-transparent text-[12px]! font-semibold! text-muted! [border-color:currentColor]!" aria-pressed={store.loginMode === 'admin'} onClick={() => store.switchMode('admin')}>{props.tr('Admin')}</button>
          <button type="button" class="h-[30px] flex-1 rounded-md border-0! bg-transparent text-[12px]! font-semibold! text-muted! [border-color:currentColor]!" aria-pressed={store.loginMode === 'key'} onClick={() => store.switchMode('key')}>{props.tr('API key')}</button>
        </div>

        <Show when={sessionCheckStatus()}>
          <div class={`flex items-start gap-2.5 rounded-[9px] border px-[13px] py-[11px] text-[12.5px] leading-[1.5] ${sessionCheckStatus() === 'rate_limited' ? 'border-[color-mix(in_srgb,var(--warn)_35%,var(--rule))] bg-[var(--warn-bg)] text-warn' : 'border-[color-mix(in_srgb,var(--accent)_22%,var(--rule))] bg-[var(--accent-tint)] text-ink'}`} role={sessionCheckStatus() === 'rate_limited' ? 'alert' : 'status'}>
            <div class="min-w-0"><p class="opacity-90">{sessionCheckStatus() === 'checking'
              ? props.tr('Checking admin session…')
              : sessionCheckStatus() === 'rate_limited'
                ? props.tr('Session restoration is temporarily rate limited. You can still sign in. Try again in {seconds} seconds.', { seconds: sessionRetryAfterSeconds() })
                : props.tr('Could not restore a saved session. You can still sign in or retry the check.')}</p></div>
            <Show when={sessionCheckStatus() !== 'checking'}>
              <button class="inline-flex h-7 shrink-0 items-center justify-center gap-[7px] rounded-lg border border-[var(--rule)] bg-surface px-2.5 text-[12px]! font-medium! text-ink transition-colors duration-[120ms] hover:bg-[var(--hover)] disabled:cursor-not-allowed! disabled:opacity-50" type="button" disabled={sessionRetryAfterSeconds() > 0} onClick={retrySessionCheck}>{props.tr('Retry session check')}</button>
            </Show>
          </div>
        </Show>

        <div hidden={!mustChangePassword() || store.loginMode !== 'admin'}>
          <AdminPasswordChangeFormSolid tr={props.tr} forced initialCurrentPassword={currentPassword()} onComplete={props.actions.onPasswordChanged} onCancel={() => {}} />
        </div>

        <div hidden={mustChangePassword() || store.loginMode !== 'key'}>
          <form class="grid gap-[14px] pt-[18px]" onSubmit={(event) => void store.signInWithKey(event)}>
            <label class="grid min-w-0 gap-1.5"><span class="text-[12px] text-muted">{props.tr('API key')}</span><input class="box-border! h-[34px] w-full min-w-0 rounded-[8px] border border-[var(--rule)] bg-surface px-2.5 py-0 text-ink outline-0 transition-[border-color] duration-[120ms] placeholder:text-[var(--ink-3)] focus:border-ink" type="password" placeholder="exo_..." autocomplete="off" value={store.apiKeyDraft} onInput={(event) => { store.apiKeyDraft = event.currentTarget.value; }} disabled={store.saving} required /></label>
            <p class="text-[12px] leading-[1.5] text-muted">{props.tr('Sign in with your API key to view its usage and stats.')}</p>
            <Show when={store.errorMessage}><div class={errorClass} role="alert">{store.errorMessage}</div></Show>
            <button class="inline-flex h-[38px] w-full items-center justify-center gap-[7px] rounded-[8px]! border border-accent bg-accent px-3.5 py-0 text-[13px]! font-medium! text-[var(--accent-ink)]! transition duration-[120ms] hover:opacity-[0.88] disabled:cursor-not-allowed disabled:opacity-50" type="submit" disabled={store.saving}>
              {store.saving ? <LoaderCircle size={15} class="spin" /> : <Check size={15} />}{props.tr('View stats')}
            </button>
          </form>
        </div>

        <div hidden={mustChangePassword() || store.loginMode !== 'admin'}>
          <form class="grid gap-[14px] pt-[18px]" onSubmit={(event) => void store.signIn(event)}>
            <PasswordInputSolid label={props.tr('Admin password')} value={store.passwordDraft} onValueChange={(value) => { store.passwordDraft = value; }} visibilityToggleLabel={props.tr('Toggle password visibility')} input={{ required: true, disabled: store.saving || sessionCheckStatus() === 'checking', autocomplete: 'current-password' }} className="" ariaLabel="" errorText="" helperText="" />
            <Show when={store.errorMessage}><div class={errorClass} role="alert">{store.errorMessage}</div></Show>
            <button class="inline-flex h-[38px] w-full items-center justify-center gap-[7px] rounded-[8px]! border border-accent bg-accent px-3.5 py-0 text-[13px]! font-medium! text-[var(--accent-ink)]! transition duration-[120ms] hover:opacity-[0.88] disabled:cursor-not-allowed disabled:opacity-50" type="submit" disabled={store.saving || sessionCheckStatus() === 'checking'}>
              {store.saving ? <LoaderCircle size={15} class="spin" /> : <Check size={15} />}{props.tr('Sign in')}
            </button>
          </form>
        </div>

        <div class="mt-[22px] flex items-center justify-between gap-2.5 border-t border-[var(--rule)] pt-4 text-[12px] text-muted [&_a]:text-ink! [&_a]:underline-offset-[3px]"><a href={pagePaths.docs}>{props.tr('Documentation')}</a><span aria-hidden="true">·</span><a href={pagePaths.help}>{props.tr('Help Center')}</a><span class="grow"></span><span>v{DASHBOARD_VERSION}</span></div>
      </section>
    </main>
  );
}
