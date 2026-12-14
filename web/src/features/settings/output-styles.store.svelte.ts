import { ApiError, settingsApi } from '../../lib/api';
import { localizedError } from '../../lib/errors';
import type { Translate } from '../../lib/format';
import type { OutputStyleId, OutputStyleLevel, OutputStyleSelection, OutputStylesSnapshot } from '../../lib/types';

export function createOutputStylesStore(getTr: () => Translate) {
  const translate: Translate = (key, vars) => getTr()(key, vars);
  const tr: Translate = translate;
    const catalog: Array<{ id: OutputStyleId; label: string; description: string }> = [
      {
        id: 'terse-prose',
        label: 'Terse prose',
        description: 'Drop filler, articles, and hedging while keeping technical substance exact.',
      },
      {
        id: 'less-code',
        label: 'Less code',
        description: 'YAGNI ladder: smallest working change, no unrequested abstractions.',
      },
      {
        id: 'ponytail',
        label: 'Ponytail (lazy senior dev)',
        description: 'Lazy senior-dev discipline: climb the YAGNI ladder, fix root cause, smallest working diff.',
      },
    ];

    const emptyDraft: Record<OutputStyleId, OutputStyleLevel | null> = {
      'terse-prose': null,
      'less-code': null,
      ponytail: null,
    };

    const styleLevels: OutputStyleLevel[] = ['lite', 'full', 'ultra'];

    function isOutputStyleLevel(value: string): value is OutputStyleLevel {
      return (styleLevels as string[]).includes(value);
    }

    // The shared select speaks strings; a level the catalog does not define is
    // dropped rather than written into the draft as an unsupported value.
    function selectLevel(id: OutputStyleId, level: string): void {
      if (isOutputStyleLevel(level)) setLevel(id, level);
    }

    let snapshot = $state<OutputStylesSnapshot | null>(null);
    let draft = $state<Record<OutputStyleId, OutputStyleLevel | null>>({ ...emptyDraft });
    let busy = $state<'' | 'loading' | 'saving' | 'resetting'>('loading');
    let errorMessage = $state('');
    let successMessage = $state('');
    let reloadConflict = $state(false);
    let active = true;
    let requestGeneration = 0;
    let observedRefreshToken = 0;

    const selectedStyles = $derived(catalog.flatMap((item) => { const level = draft[item.id]; return level ? [{ id: item.id, level }] : []; }));
    const styleLevelItems = $derived(styleLevels.map((level) => ({ label: translate(level[0].toUpperCase() + level.slice(1)), value: level })));
    const hasChanges = $derived(snapshot !== null && !sameSelections(selectedStyles, snapshot.styles));

    // Refresh is driven by setRefreshToken() from the panel mount/effect.

    function sameSelections(left: OutputStyleSelection[], right: OutputStyleSelection[]): boolean {
      return left.length === right.length
        && left.every((selection, index) => selection.id === right[index]?.id && selection.level === right[index]?.level);
    }

    function applySnapshot(result: OutputStylesSnapshot): void {
      snapshot = result;
      draft = { ...emptyDraft };
      for (const selection of result.styles) draft[selection.id] = selection.level;
    }

    function toggleStyle(id: OutputStyleId, enabled: boolean): void {
      draft = { ...draft, [id]: enabled ? (draft[id] ?? 'full') : null };
      errorMessage = '';
      successMessage = '';
    }

    function setLevel(id: OutputStyleId, level: OutputStyleLevel): void {
      draft = { ...draft, [id]: level };
      errorMessage = '';
      successMessage = '';
    }

    async function load(): Promise<void> {
      const currentRequest = ++requestGeneration;
      busy = 'loading';
      errorMessage = '';
      successMessage = '';
      reloadConflict = false;
      try {
        const result = await settingsApi.outputStyles();
        if (!active || currentRequest !== requestGeneration) return;
        applySnapshot(result);
      } catch (error) {
        if (!active || currentRequest !== requestGeneration) return;
        errorMessage = localizedError(error, 'Could not load output styles.', tr);
      } finally {
        if (active && currentRequest === requestGeneration) busy = '';
      }
    }

    async function reloadLatest(): Promise<void> {
      busy = 'loading';
      errorMessage = '';
      try {
        const result = await settingsApi.outputStyles();
        if (!active) return;
        applySnapshot(result);
        reloadConflict = false;
        successMessage = translate('Latest output styles loaded.');
      } catch (error) {
        if (active) errorMessage = localizedError(error, 'Could not load output styles.', tr);
      } finally {
        if (active) busy = '';
      }
    }

    async function save(event: SubmitEvent): Promise<void> {
      event.preventDefault();
      if (busy || !snapshot || !hasChanges) return;
      const requestedStyles = selectedStyles.map((selection) => ({ ...selection }));
      const expectedRevision = snapshot.revision;
      busy = 'saving';
      errorMessage = '';
      successMessage = '';
      reloadConflict = false;
      try {
        const result = await settingsApi.updateOutputStyles(requestedStyles, expectedRevision);
        if (!active) return;
        applySnapshot(result);
        successMessage = translate('Output styles saved and applied immediately.');
      } catch (error) {
        if (!active) return;
        if (error instanceof ApiError && error.status === 0) {
          try {
            const latest = await settingsApi.outputStyles();
            if (!active) return;
            snapshot = latest;
            if (sameSelections(latest.styles, requestedStyles)) {
              applySnapshot(latest);
              successMessage = translate('Output styles were saved; the response was interrupted.');
            } else {
              reloadConflict = latest.revision !== expectedRevision;
              errorMessage = localizedError(error, 'Could not save output styles.', tr);
            }
          } catch {
            errorMessage = localizedError(error, 'Could not save output styles.', tr);
          }
        } else {
          errorMessage = localizedError(error, 'Could not save output styles.', tr);
          reloadConflict = error instanceof ApiError && error.status === 409;
          if (reloadConflict) {
            try {
              snapshot = await settingsApi.outputStyles();
            } catch {
              // Keep the draft and conflict state so the user can retry loading.
            }
          }
        }
      } finally {
        if (active) busy = '';
      }
    }

    async function resetToDefault(): Promise<void> {
      if (busy || !snapshot || !snapshot.overridden) return;
      const expectedRevision = snapshot.revision;
      busy = 'resetting';
      errorMessage = '';
      successMessage = '';
      reloadConflict = false;
      try {
        const result = await settingsApi.resetOutputStyles(expectedRevision);
        if (!active) return;
        applySnapshot(result);
        successMessage = translate('Output styles reset and disabled immediately.');
      } catch (error) {
        if (!active) return;
        if (error instanceof ApiError && error.status === 0) {
          try {
            const latest = await settingsApi.outputStyles();
            if (!active) return;
            if (latest.revision > expectedRevision && !latest.overridden && latest.styles.length === 0) {
              applySnapshot(latest);
              successMessage = translate('Output styles reset successfully; the response was interrupted.');
            } else {
              snapshot = latest;
              reloadConflict = latest.revision !== expectedRevision;
              errorMessage = localizedError(error, 'Could not reset output styles.', tr);
            }
          } catch {
            errorMessage = localizedError(error, 'Could not reset output styles.', tr);
          }
        } else {
          errorMessage = localizedError(error, 'Could not reset output styles.', tr);
          reloadConflict = error instanceof ApiError && error.status === 409;
        }
      } finally {
        if (active) busy = '';
      }
    }
  function mount() { void load(); return () => dispose(); }
  function dispose() { active = false; requestGeneration += 1; }
  function setRefreshToken(token: number) { if (token > observedRefreshToken) { observedRefreshToken = token; void load(); } }
  return { mount, dispose, setRefreshToken, load, reloadLatest, save, resetToDefault, resetStyles: resetToDefault, toggleStyle, setLevel, selectLevel, get snapshot() { return snapshot; }, set snapshot(value: typeof snapshot) { snapshot = value; }, get draft() { return draft; }, set draft(value: typeof draft) { draft = value; }, get busy() { return busy; }, set busy(value: typeof busy) { busy = value; }, get errorMessage() { return errorMessage; }, set errorMessage(value: typeof errorMessage) { errorMessage = value; }, get successMessage() { return successMessage; }, set successMessage(value: typeof successMessage) { successMessage = value; }, get reloadConflict() { return reloadConflict; }, set reloadConflict(value: typeof reloadConflict) { reloadConflict = value; }, catalog, emptyDraft, styleLevels, get selectedStyles() { return selectedStyles; }, get styleLevelItems() { return styleLevelItems; }, get hasChanges() { return hasChanges; } };
}

export type OutputStylesStore = ReturnType<typeof createOutputStylesStore>;
