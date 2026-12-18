import { ApiError, settingsApi } from '../../lib/api';
import { localizedError } from '../../lib/errors';
import type { Translate } from '../../lib/format';
import type { GatewayResourceLimitValues, GatewayResourceLimits } from '../../lib/types';

export function createResourceLimitsStore(getTr: () => Translate) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const tr: Translate = translate;
    let limits = $state<GatewayResourceLimits | null>(null);
    let stepUpOpen = $state(false);
    let pendingStepUp: { values: GatewayResourceLimitValues; expectedSaved: GatewayResourceLimitValues; confirm: boolean } | null = null;
    let draft = $state<GatewayResourceLimitValues>({
      gateway_body_limit_mib: 16,
      gateway_body_processing_concurrency: 4,
      sse_frame_limit_kib: 1024,
      sse_buffer_limit_kib: 2048,
      provider_max_concurrency: 32,
      stream_continuity_enabled: false,
      stream_continuity_max_concurrency: 16,
    });
    let busy = $state<'' | 'loading' | 'saving'>('loading');
    let errorMessage = $state('');
    let successMessage = $state('');
    let reloadConflict = $state(false);
    let unlimitedWarningOpen = $state(false);
    let unlimitedProviderWarningOpen = $state(false);
    let continuityHelpOpen = $state(false);
    let pendingUnlimitedBodyWarning = $state(false);
    let pendingUnlimitedProviderWarning = false;
    let confirmedUnlimitedProviderConcurrency = false;
    let active = true;
    let requestGeneration = 0;
    let observedRefreshToken = 0;
    const bodyProcessingChoices = [1, 2, 3, 4, 5, 6, 7, 8];

    // The shared select speaks strings; the draft keeps the numbers the API reads.
    const bodyProcessingItems = $derived([
      { label: translate('Unlimited'), value: '0' },
      ...bodyProcessingChoices.map((concurrency) => ({
        label: `${concurrency} ${translate('requests')}`,
        value: `${concurrency}`,
      })),
    ]);

    const draftIsValid = $derived( Number.isSafeInteger(draft.gateway_body_limit_mib)
      && draft.gateway_body_limit_mib >= 1
      && draft.gateway_body_limit_mib <= 16
      && Number.isSafeInteger(draft.gateway_body_processing_concurrency)
      && (draft.gateway_body_processing_concurrency === 0
        || (draft.gateway_body_processing_concurrency >= 1
          && draft.gateway_body_processing_concurrency <= 8))
      && Number.isSafeInteger(draft.sse_frame_limit_kib)
      && (draft.sse_frame_limit_kib === 0 || (draft.sse_frame_limit_kib >= 64 && draft.sse_frame_limit_kib <= 16_384))
      && Number.isSafeInteger(draft.sse_buffer_limit_kib)
      && (draft.sse_buffer_limit_kib === 0
        || (draft.sse_buffer_limit_kib <= 65_536
          && (draft.sse_frame_limit_kib === 0
            || draft.sse_buffer_limit_kib >= draft.sse_frame_limit_kib)))
      && Number.isSafeInteger(draft.provider_max_concurrency)
      && draft.provider_max_concurrency >= 0
      && draft.provider_max_concurrency <= 32
      && Number.isSafeInteger(draft.stream_continuity_max_concurrency)
      && draft.stream_continuity_max_concurrency >= 1
      && draft.stream_continuity_max_concurrency <= 64)
    const hasChanges = $derived(limits !== null && (
      draft.gateway_body_limit_mib !== limits.saved.gateway_body_limit_mib
      || draft.gateway_body_processing_concurrency !== limits.saved.gateway_body_processing_concurrency
      || draft.sse_frame_limit_kib !== limits.saved.sse_frame_limit_kib
      || draft.sse_buffer_limit_kib !== limits.saved.sse_buffer_limit_kib
      || draft.provider_max_concurrency !== limits.saved.provider_max_concurrency
      || draft.stream_continuity_enabled !== limits.saved.stream_continuity_enabled
      || draft.stream_continuity_max_concurrency !== limits.saved.stream_continuity_max_concurrency
    ));
    // Refresh is driven by setRefreshToken() from the panel mount/effect.

    function sameLimitValues(left: GatewayResourceLimitValues, right: GatewayResourceLimitValues): boolean {
      return left.gateway_body_limit_mib === right.gateway_body_limit_mib
        && left.gateway_body_processing_concurrency === right.gateway_body_processing_concurrency
        && left.sse_frame_limit_kib === right.sse_frame_limit_kib
        && left.sse_buffer_limit_kib === right.sse_buffer_limit_kib
        && left.provider_max_concurrency === right.provider_max_concurrency
        && left.stream_continuity_enabled === right.stream_continuity_enabled
        && left.stream_continuity_max_concurrency === right.stream_continuity_max_concurrency;
    }

    async function load(): Promise<void> {
      const currentRequest = ++requestGeneration;
      busy = 'loading';
      errorMessage = '';
      successMessage = '';
      reloadConflict = false;
      unlimitedWarningOpen = false;
      unlimitedProviderWarningOpen = false;
      pendingUnlimitedBodyWarning = false;
      pendingUnlimitedProviderWarning = false;
      confirmedUnlimitedProviderConcurrency = false;
      try {
        const result = await settingsApi.gatewayResourceLimits();
        if (!active || currentRequest !== requestGeneration) return;
        limits = result;
        draft = { ...result.saved };
      } catch (error) {
        if (!active || currentRequest !== requestGeneration) return;
        errorMessage = localizedError(error, 'Could not load gateway resource limits.', tr);
      } finally {
        if (active && currentRequest === requestGeneration) busy = '';
      }
    }

    function introducesUnlimited(next: GatewayResourceLimitValues, saved: GatewayResourceLimitValues): boolean {
      return (next.provider_max_concurrency === 0 && saved.provider_max_concurrency !== 0)
        || (next.gateway_body_processing_concurrency === 0 && saved.gateway_body_processing_concurrency !== 0)
        || (next.sse_frame_limit_kib === 0 && saved.sse_frame_limit_kib !== 0)
        || (next.sse_buffer_limit_kib === 0 && saved.sse_buffer_limit_kib !== 0);
    }

    function isReauthError(error: unknown): boolean {
      return error instanceof ApiError && (error.code === 'admin_reauth_required' || error.status === 403);
    }

    async function submitDraft(requestedValues: GatewayResourceLimitValues, expectedSaved: GatewayResourceLimitValues, confirmUnlimitedProviderConcurrency: boolean, stepUpToken?: string): Promise<void> {
      busy = 'saving'; errorMessage = ''; successMessage = ''; reloadConflict = false;
      try {
        const result = await settingsApi.updateGatewayResourceLimits(
          requestedValues,
          expectedSaved,
          confirmUnlimitedProviderConcurrency
            || (requestedValues.provider_max_concurrency === 0
              && expectedSaved.provider_max_concurrency === 0),
          stepUpToken,
        );
        if (!active) return;
        limits = result;
        draft = { ...result.saved };
        successMessage = translate('Gateway settings saved and applied immediately.');
      } catch (error) {
        if (!active) return;
        if (isReauthError(error) && !stepUpToken) {
          pendingStepUp = { values: requestedValues, expectedSaved, confirm: confirmUnlimitedProviderConcurrency };
          stepUpOpen = true;
          return;
        }
        if (error instanceof ApiError && error.status === 0) {
          try {
            const latest = await settingsApi.gatewayResourceLimits();
            if (!active) return;
            limits = latest;
            if (sameLimitValues(latest.saved, requestedValues)
              && sameLimitValues(latest.active, requestedValues)) {
              draft = { ...latest.saved };
              successMessage = translate('Gateway settings were saved; the response was interrupted.');
            } else {
              reloadConflict = !sameLimitValues(latest.saved, expectedSaved);
              errorMessage = localizedError(error, 'Could not save gateway resource limits.', tr);
            }
          } catch {
            errorMessage = localizedError(error, 'Could not save gateway resource limits.', tr);
          }
        } else {
          errorMessage = localizedError(error, 'Could not save gateway resource limits.', tr);
          reloadConflict = error instanceof ApiError && error.status === 409;
        }
      } finally {
        if (active) busy = '';
      }
    }

    async function applyDraft(confirmUnlimitedProviderConcurrency: boolean): Promise<void> {
      if (busy || !draftIsValid || !hasChanges || !limits) return;
      const requestedValues = { ...draft };
      const expectedSaved = { ...limits.saved };
      if (introducesUnlimited(requestedValues, expectedSaved)) {
        pendingStepUp = { values: requestedValues, expectedSaved, confirm: confirmUnlimitedProviderConcurrency };
        stepUpOpen = true;
        return;
      }
      await submitDraft(requestedValues, expectedSaved, confirmUnlimitedProviderConcurrency);
    }

    async function runStepUpAuthorized(_operation: string, proof: string): Promise<void> {
      const pending = pendingStepUp;
      pendingStepUp = null;
      stepUpOpen = false;
      if (!pending) return;
      await submitDraft(pending.values, pending.expectedSaved, pending.confirm, proof);
    }

    function cancelStepUp(): void { pendingStepUp = null; stepUpOpen = false; }

    function save(event: SubmitEvent): void {
      event.preventDefault();
      if (busy || !draftIsValid || !hasChanges) return;
      pendingUnlimitedBodyWarning = draft.gateway_body_processing_concurrency === 0
        && limits?.saved.gateway_body_processing_concurrency !== 0;
      pendingUnlimitedProviderWarning = draft.provider_max_concurrency === 0
        && limits?.saved.provider_max_concurrency !== 0;
      confirmedUnlimitedProviderConcurrency = false;
      openNextUnlimitedWarning();
    }

    async function confirmUnlimitedProcessing(): Promise<void> {
      unlimitedWarningOpen = false;
      pendingUnlimitedBodyWarning = false;
      await continueAfterUnlimitedWarning();
    }

    async function confirmUnlimitedProviderConcurrency(): Promise<void> {
      unlimitedProviderWarningOpen = false;
      pendingUnlimitedProviderWarning = false;
      confirmedUnlimitedProviderConcurrency = true;
      await continueAfterUnlimitedWarning();
    }

    function openNextUnlimitedWarning(): void {
      if (pendingUnlimitedProviderWarning) {
        unlimitedProviderWarningOpen = true;
        return;
      }
      if (pendingUnlimitedBodyWarning) {
        unlimitedWarningOpen = true;
        return;
      }
      const confirmedProviderLimit = confirmedUnlimitedProviderConcurrency;
      confirmedUnlimitedProviderConcurrency = false;
      void applyDraft(confirmedProviderLimit);
    }

    async function continueAfterUnlimitedWarning(): Promise<void> {
      if (pendingUnlimitedProviderWarning || pendingUnlimitedBodyWarning) {
        openNextUnlimitedWarning();
        return;
      }
      const confirmedProviderLimit = confirmedUnlimitedProviderConcurrency;
      confirmedUnlimitedProviderConcurrency = false;
      await applyDraft(confirmedProviderLimit);
    }

    function cancelUnlimitedWarnings(): void {
      unlimitedWarningOpen = false;
      unlimitedProviderWarningOpen = false;
      pendingUnlimitedBodyWarning = false;
      pendingUnlimitedProviderWarning = false;
      confirmedUnlimitedProviderConcurrency = false;
    }
  function mount() { void load(); return () => dispose(); }
  function dispose() { active = false; requestGeneration += 1; }
  function setRefreshToken(token: number) { if (token > observedRefreshToken) { observedRefreshToken = token; void load(); } }
  return { mount, dispose, setRefreshToken, load, save, confirmUnlimitedProcessing, confirmUnlimitedProviderConcurrency, cancelUnlimitedWarnings, runStepUpAuthorized, cancelStepUp, sameLimitValues, get stepUpOpen() { return stepUpOpen; }, set stepUpOpen(value: typeof stepUpOpen) { stepUpOpen = value; }, get limits() { return limits; }, set limits(value: typeof limits) { limits = value; }, get draft() { return draft; }, set draft(value: typeof draft) { draft = value; }, get busy() { return busy; }, set busy(value: typeof busy) { busy = value; }, get errorMessage() { return errorMessage; }, set errorMessage(value: typeof errorMessage) { errorMessage = value; }, get successMessage() { return successMessage; }, set successMessage(value: typeof successMessage) { successMessage = value; }, get reloadConflict() { return reloadConflict; }, set reloadConflict(value: typeof reloadConflict) { reloadConflict = value; }, get unlimitedWarningOpen() { return unlimitedWarningOpen; }, set unlimitedWarningOpen(value: typeof unlimitedWarningOpen) { unlimitedWarningOpen = value; }, get unlimitedProviderWarningOpen() { return unlimitedProviderWarningOpen; }, set unlimitedProviderWarningOpen(value: typeof unlimitedProviderWarningOpen) { unlimitedProviderWarningOpen = value; }, get continuityHelpOpen() { return continuityHelpOpen; }, set continuityHelpOpen(value: typeof continuityHelpOpen) { continuityHelpOpen = value; }, get pendingUnlimitedBodyWarning() { return pendingUnlimitedBodyWarning; }, set pendingUnlimitedBodyWarning(value: typeof pendingUnlimitedBodyWarning) { pendingUnlimitedBodyWarning = value; }, get bodyProcessingItems() { return bodyProcessingItems; }, get draftIsValid() { return draftIsValid; }, get hasChanges() { return hasChanges; } };
}

export type ResourceLimitsStore = ReturnType<typeof createResourceLimitsStore>;
