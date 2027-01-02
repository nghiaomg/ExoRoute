import { Check, LoaderCircle, Moon, Sun } from 'lucide-solid';
import { Show } from 'solid-js';
import AdminPasswordChangeFormSolid from './AdminPasswordChangeForm';
import { createLoginStore } from './login.store';
import PasswordInputSolid from '../../components/ui/PasswordInput';
import LanguageSelectSolid from '../../components/layout/LanguageSelect';
import FlyingFishLogoSolid from '../../components/layout/FlyingFishLogo';
import type { AdminAccessResult, AdminLoginResult } from '../../lib/api';
import type { KeyPortalSession } from '../../lib/api/endpoints/keyPortal';
import type { Translate } from '../../lib/format';
import type { Locale } from '../../lib/i18n';
import { pagePaths } from '../../lib/navigation/navigation';
import type { ThemeId, ThemeScheme } from '../../lib/theme';
import { DASHBOARD_VERSION } from '../../lib/release/version';
import { buttonClass } from '../../components/ui/button-classes';

interface LoginPreferences {
  locale: Locale;
  theme: ThemeId;
  scheme: ThemeScheme;
  setLocale: (locale: Locale) => void;
  toggleTheme: () => void;
}

interface LoginActions {
  onLogin: (result: AdminLoginResult, enteredPassword: string) => void;
  onPasswordChanged: (result: AdminAccessResult) => void;
  onKeyPortalLogin?: (session: KeyPortalSession) => void;
  onRetrySessionCheck?: () => Promise<void>;
}

interface LoginSessionState {
  mustChangePassword?: boolean;
  currentPassword?: string;
  sessionCheckStatus?: 'checking' | 'rate_limited' | 'unavailable' | null;
  sessionRetryAfterSeconds?: number;
}

interface LoginPageSolidProps {
  tr: Translate;
  preferences: LoginPreferences;
  session?: LoginSessionState;
  actions: LoginActions;
}

const submitButtonClass = 'inline-flex h-9.5 w-full items-center justify-center gap-[7px] rounded-[8px] border border-action bg-action px-3.5 py-0 text-[13px] font-medium text-action-contrast no-underline cursor-pointer [transition:background-color_120ms_ease,border-color_120ms_ease,color_120ms_ease,opacity_120ms_ease] hover:opacity-[0.88] disabled:cursor-not-allowed disabled:opacity-50 [&_svg]:h-[15px] [&_svg]:w-[15px]';
const fieldLabel = 'grid min-w-0 gap-1.5 [&>span]:text-[12px] [&>span]:text-ink-2';
const textInput = 'w-full min-w-0 h-[34px] rounded-[8px] border border-rule bg-surface px-2.5 text-ink outline-none [transition:border-color_120ms_ease] placeholder:text-ink-3 focus:border-ink';
const formError = 'm-0 px-[11px] py-[9px] rounded-[8px] border border-[color-mix(in_srgb,var(--fail)_35%,var(--rule))] bg-fail-bg text-[12px] leading-[1.45] text-fail';
const formNote = 'm-0 text-[12px] leading-[1.5] text-ink-2';
const spinIcon = '[animation:spin_900ms_linear_infinite]';
const smButton = buttonClass('default', 'sm');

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
      <section class="box-border w-[min(440px,100%)] rounded-2xl border border-rule bg-surface p-6.5 shadow-[0_1px_0_rgba(0,0,0,0.02)]" aria-labelledby="login-title">
        <div class="mb-6.5 flex items-center justify-between gap-3">
          <a class="inline-flex items-center gap-2 text-[15px] font-semibold tracking-[-0.02em] text-ink no-underline" href={pagePaths.docs}>
            <FlyingFishLogoSolid size={22} />
            ExoRoute <small class="text-micro font-medium text-muted">v{DASHBOARD_VERSION}</small>
          </a>
          <div class="flex items-center gap-1.5">
            <div class="contents [&>select]:h-7.5 [&>select]:px-1.5 [&>select]:text-micro"><LanguageSelectSolid locale={props.preferences.locale} tr={props.tr} onLocaleChange={props.preferences.setLocale} /></div>
            <button class="grid size-7.5 place-items-center rounded-lg border border-rule bg-surface text-ink hover:bg-hover" type="button" aria-label={props.tr(props.preferences.scheme === 'light' ? 'Switch to dark mode' : 'Switch to light mode')} onClick={props.preferences.toggleTheme}>
              {props.preferences.scheme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
            </button>
          </div>
        </div>

        <h1 id="login-title" class="text-2xl leading-[1.55] tracking-tight">{props.tr(mustChangePassword() ? 'Set new password' : 'Sign in')}</h1>
        <p class="mt-1.5 text-body leading-[1.55] text-muted">{props.tr(mustChangePassword() ? 'Please set a new password to continue.' : 'Enter your admin password to continue.')}</p>

        <div class="mt-5 inline-flex w-full gap-1 rounded-lg border border-rule bg-surface-sunken p-1" role="group" aria-label={props.tr('Sign in method')} hidden={mustChangePassword()}>
          <button type="button" class="h-7.5 flex-1 rounded-md border-0 bg-transparent text-xs font-semibold text-muted aria-pressed:bg-surface aria-pressed:text-ink aria-pressed:shadow-sm" aria-pressed={store.loginMode === 'admin'} onClick={() => store.switchMode('admin')}>{props.tr('Admin')}</button>
          <button type="button" class="h-7.5 flex-1 rounded-md border-0 bg-transparent text-xs font-semibold text-muted aria-pressed:bg-surface aria-pressed:text-ink aria-pressed:shadow-sm" aria-pressed={store.loginMode === 'key'} onClick={() => store.switchMode('key')}>{props.tr('API key')}</button>
        </div>

        <Show when={sessionCheckStatus()}>
          <div class={`flex items-start gap-2.5 rounded-lg border px-3.5 py-3 text-[12.5px] leading-normal ${sessionCheckStatus() === 'rate_limited' ? 'border-warn/35 bg-warn/10 text-warn' : 'border-accent/20 bg-accent-tint text-ink'}`} role={sessionCheckStatus() === 'rate_limited' ? 'alert' : 'status'}>
            <div class="min-w-0"><p class="opacity-90">{sessionCheckStatus() === 'checking'
              ? props.tr('Checking admin session…')
              : sessionCheckStatus() === 'rate_limited'
                ? props.tr('Session restoration is temporarily rate limited. You can still sign in. Try again in {seconds} seconds.', { seconds: sessionRetryAfterSeconds() })
                : props.tr('Could not restore a saved session. You can still sign in or retry the check.')}</p></div>
            <Show when={sessionCheckStatus() !== 'checking'}>
              <button class={`${smButton} shrink-0 text-ink`} type="button" disabled={sessionRetryAfterSeconds() > 0} onClick={retrySessionCheck}>{props.tr('Retry session check')}</button>
            </Show>
          </div>
        </Show>

        <div hidden={!mustChangePassword() || store.loginMode !== 'admin'}>
          <AdminPasswordChangeFormSolid tr={props.tr} forced initialCurrentPassword={currentPassword()} onComplete={props.actions.onPasswordChanged} onCancel={() => {}} />
        </div>

        <div hidden={mustChangePassword() || store.loginMode !== 'key'}>
          <form class="grid gap-3.5 pt-4.5" onSubmit={(event) => void store.signInWithKey(event)}>
            <label class={fieldLabel}><span>{props.tr('API key')}</span><input class={textInput} type="password" placeholder="exo_..." autocomplete="off" value={store.apiKeyDraft} onInput={(event) => { store.apiKeyDraft = event.currentTarget.value; }} disabled={store.saving} required /></label>
            <p class={formNote}>{props.tr('Sign in with your API key to view its usage and stats.')}</p>
            <Show when={store.errorMessage}><div class={formError} role="alert">{store.errorMessage}</div></Show>
            <button class={submitButtonClass} type="submit" disabled={store.saving}>
              {store.saving ? <LoaderCircle size={15} class={spinIcon} /> : <Check size={15} />}{props.tr('View stats')}
            </button>
          </form>
        </div>

        <div hidden={mustChangePassword() || store.loginMode !== 'admin'}>
          <form class="grid gap-3.5 pt-4.5" onSubmit={(event) => void store.signIn(event)}>
            <PasswordInputSolid label={props.tr('Admin password')} value={store.passwordDraft} onValueChange={(value) => { store.passwordDraft = value; }} visibilityToggleLabel={props.tr('Toggle password visibility')} input={{ required: true, disabled: store.saving || sessionCheckStatus() === 'checking', autocomplete: 'current-password' }} className="" ariaLabel="" errorText="" helperText="" />
            <Show when={store.errorMessage}><div class={formError} role="alert">{store.errorMessage}</div></Show>
            <button class={submitButtonClass} type="submit" disabled={store.saving || sessionCheckStatus() === 'checking'}>
              {store.saving ? <LoaderCircle size={15} class={spinIcon} /> : <Check size={15} />}{props.tr('Sign in')}
            </button>
          </form>
        </div>

        <div class="mt-5.5 flex items-center justify-between gap-2.5 border-t border-rule pt-4 text-xs text-muted [&_a]:text-ink [&_a]:underline-offset-[3px]"><a href={pagePaths.docs}>{props.tr('Documentation')}</a><span aria-hidden="true">·</span><a href={pagePaths.help}>{props.tr('Help Center')}</a><span class="grow"></span><span>v{DASHBOARD_VERSION}</span></div>
      </section>
    </main>
  );
}
