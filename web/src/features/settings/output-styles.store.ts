import { createMutable } from 'solid-js/store';
import { ApiError, settingsApi } from '../../lib/api';
import { localizedError } from '../../lib/errors';
import type { Translate } from '../../lib/format';
import type { OutputStyleId, OutputStyleLevel, OutputStyleSelection, OutputStylesSnapshot } from '../../lib/types';

export function createOutputStylesStore(getTr: () => Translate) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const catalog: Array<{ id: OutputStyleId; label: string; description: string }> = [
    { id: 'terse-prose', label: 'Terse prose', description: 'Drop filler, articles, and hedging while keeping technical substance exact.' },
    { id: 'less-code', label: 'Less code', description: 'YAGNI ladder: smallest working change, no unrequested abstractions.' },
    { id: 'ponytail', label: 'Ponytail (lazy senior dev)', description: 'Lazy senior-dev discipline: climb the YAGNI ladder, fix root cause, smallest working diff.' },
  ];
  const emptyDraft: Record<OutputStyleId, OutputStyleLevel | null> = { 'terse-prose': null, 'less-code': null, ponytail: null };
  const styleLevels: OutputStyleLevel[] = ['lite', 'full', 'ultra'];
  const state = createMutable({
    snapshot: null as OutputStylesSnapshot | null,
    draft: { ...emptyDraft } as Record<OutputStyleId, OutputStyleLevel | null>,
    busy: 'loading' as '' | 'loading' | 'saving' | 'resetting',
    errorMessage: '',
    successMessage: '',
    reloadConflict: false,
  });
  let active = true;
  let requestGeneration = 0;
  let observedRefreshToken = 0;
  const selectedStyles = () => catalog.flatMap((item) => {
    const level = state.draft[item.id];
    return level ? [{ id: item.id, level }] : [];
  });
  const styleLevelItems = () => styleLevels.map((level) => ({ label: translate(level[0].toUpperCase() + level.slice(1)), value: level }));
  const hasChanges = () => state.snapshot !== null && !sameSelections(selectedStyles(), state.snapshot.styles);

  function sameSelections(left: OutputStyleSelection[], right: OutputStyleSelection[]): boolean {
    return left.length === right.length && left.every((selection, index) => selection.id === right[index]?.id && selection.level === right[index]?.level);
  }
  function isOutputStyleLevel(value: string): value is OutputStyleLevel { return (styleLevels as string[]).includes(value); }
  function applySnapshot(result: OutputStylesSnapshot): void {
    state.snapshot = result;
    state.draft = { ...emptyDraft };
    for (const selection of result.styles) state.draft[selection.id] = selection.level;
  }
  function toggleStyle(id: OutputStyleId, enabled: boolean): void {
    state.draft = { ...state.draft, [id]: enabled ? (state.draft[id] ?? 'full') : null };
    state.errorMessage = '';
    state.successMessage = '';
  }
  function setLevel(id: OutputStyleId, level: OutputStyleLevel): void {
    state.draft = { ...state.draft, [id]: level };
    state.errorMessage = '';
    state.successMessage = '';
  }
  function selectLevel(id: OutputStyleId, level: string): void { if (isOutputStyleLevel(level)) setLevel(id, level); }

  async function load(): Promise<void> {
    const currentRequest = ++requestGeneration;
    state.busy = 'loading';
    state.errorMessage = '';
    state.successMessage = '';
    state.reloadConflict = false;
    try {
      const result = await settingsApi.outputStyles();
      if (!active || currentRequest !== requestGeneration) return;
      applySnapshot(result);
    } catch (error) {
      if (!active || currentRequest !== requestGeneration) return;
      state.errorMessage = localizedError(error, 'Could not load output styles.', translate);
    } finally {
      if (active && currentRequest === requestGeneration) state.busy = '';
    }
  }

  async function reloadLatest(): Promise<void> {
    state.busy = 'loading';
    state.errorMessage = '';
    try {
      const result = await settingsApi.outputStyles();
      if (!active) return;
      applySnapshot(result);
      state.reloadConflict = false;
      state.successMessage = translate('Latest output styles loaded.');
    } catch (error) {
      if (active) state.errorMessage = localizedError(error, 'Could not load output styles.', translate);
    } finally { if (active) state.busy = ''; }
  }

  async function save(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (state.busy || !state.snapshot || !hasChanges()) return;
    const requestedStyles = selectedStyles().map((selection) => ({ ...selection }));
    const expectedRevision = state.snapshot.revision;
    state.busy = 'saving';
    state.errorMessage = '';
    state.successMessage = '';
    state.reloadConflict = false;
    try {
      const result = await settingsApi.updateOutputStyles(requestedStyles, expectedRevision);
      if (!active) return;
      applySnapshot(result);
      state.successMessage = translate('Output styles saved and applied immediately.');
    } catch (error) {
      if (!active) return;
      if (error instanceof ApiError && error.status === 0) {
        try {
          const latest = await settingsApi.outputStyles();
          if (!active) return;
          state.snapshot = latest;
          if (sameSelections(latest.styles, requestedStyles)) {
            applySnapshot(latest);
            state.successMessage = translate('Output styles were saved; the response was interrupted.');
          } else {
            state.reloadConflict = latest.revision !== expectedRevision;
            state.errorMessage = localizedError(error, 'Could not save output styles.', translate);
          }
        } catch { state.errorMessage = localizedError(error, 'Could not save output styles.', translate); }
      } else {
        state.errorMessage = localizedError(error, 'Could not save output styles.', translate);
        state.reloadConflict = error instanceof ApiError && error.status === 409;
        if (state.reloadConflict) {
          try { state.snapshot = await settingsApi.outputStyles(); } catch { /* keep the conflict message */ }
        }
      }
    } finally { if (active) state.busy = ''; }
  }

  async function resetToDefault(): Promise<void> {
    if (state.busy || !state.snapshot || !state.snapshot.overridden) return;
    const expectedRevision = state.snapshot.revision;
    state.busy = 'resetting';
    state.errorMessage = '';
    state.successMessage = '';
    state.reloadConflict = false;
    try {
      const result = await settingsApi.resetOutputStyles(expectedRevision);
      if (!active) return;
      applySnapshot(result);
      state.successMessage = translate('Output styles reset and disabled immediately.');
    } catch (error) {
      if (!active) return;
      if (error instanceof ApiError && error.status === 0) {
        try {
          const latest = await settingsApi.outputStyles();
          if (!active) return;
          if (latest.revision > expectedRevision && !latest.overridden && latest.styles.length === 0) {
            applySnapshot(latest);
            state.successMessage = translate('Output styles reset successfully; the response was interrupted.');
          } else {
            state.snapshot = latest;
            state.reloadConflict = latest.revision !== expectedRevision;
            state.errorMessage = localizedError(error, 'Could not reset output styles.', translate);
          }
        } catch { state.errorMessage = localizedError(error, 'Could not reset output styles.', translate); }
      } else {
        state.errorMessage = localizedError(error, 'Could not reset output styles.', translate);
        state.reloadConflict = error instanceof ApiError && error.status === 409;
      }
    } finally { if (active) state.busy = ''; }
  }

  function mount(): () => void { void load(); return () => dispose(); }
  function dispose(): void { active = false; requestGeneration += 1; }
  function setRefreshToken(token: number): void { if (token > observedRefreshToken) { observedRefreshToken = token; void load(); } }
  return {
    mount, dispose, setRefreshToken, load, reloadLatest, save, resetToDefault, resetStyles: resetToDefault, toggleStyle, setLevel, selectLevel,
    get snapshot() { return state.snapshot; }, set snapshot(value: OutputStylesSnapshot | null) { state.snapshot = value; },
    get draft() { return state.draft; }, set draft(value: Record<OutputStyleId, OutputStyleLevel | null>) { state.draft = value; },
    get busy() { return state.busy; }, set busy(value: typeof state.busy) { state.busy = value; },
    get errorMessage() { return state.errorMessage; }, set errorMessage(value: string) { state.errorMessage = value; },
    get successMessage() { return state.successMessage; }, set successMessage(value: string) { state.successMessage = value; },
    get reloadConflict() { return state.reloadConflict; }, set reloadConflict(value: boolean) { state.reloadConflict = value; },
    catalog, emptyDraft, styleLevels, get selectedStyles() { return selectedStyles(); }, get styleLevelItems() { return styleLevelItems(); }, get hasChanges() { return hasChanges(); },
  };
}

export type OutputStylesStore = ReturnType<typeof createOutputStylesStore>;
