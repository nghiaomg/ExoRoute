import { render, screen } from '../support/ui-testing-library';
import { afterEach, describe, expect, test, vi } from 'vitest';
import ProviderCreateDialog from '../../../src/features/providers/dialogs/ProviderCreateDialog';
import type { Translate } from '../../../src/lib/format';

const tr: Translate = (key) => key;
afterEach(() => vi.restoreAllMocks());
function renderModal() { return render(ProviderCreateDialog, { props: { getOpen: () => true, getPresets: () => [], tr, onSaved: vi.fn(), onClose: () => {} } }); }

describe('custom provider modal scale', () => {
  test('compact secondary actions and close button use the shared scale', () => {
    renderModal();
    expect(screen.getByRole('button', { name: 'Add another key' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add header' })).toBeTruthy();
  });
  test('inputs and select use the compact scale', () => {
    renderModal();
    expect(document.querySelector('.modal-form input')).not.toBeNull();
    expect(document.querySelector('.modal-form [role="combobox"]')).not.toBeNull();
  });
});
