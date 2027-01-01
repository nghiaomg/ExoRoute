import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

const scope = readFileSync(resolve(process.cwd(), 'src/features/api-keys/ApiKeyScopeFields.tsx'), 'utf8');
const page = readFileSync(resolve(process.cwd(), 'src/features/api-keys/ApiKeyFormDialog.tsx'), 'utf8');

describe('API key modal layout', () => {
  test('dialog uses the shared drawer shell with a scrollable form body', () => {
    expect(page).toContain('modal modal--drawer modal--drawer-overlay');
    expect(page).toContain('modal-card drawer-card');
    expect(page).toContain('drawer-body');
  });

  test('drawer header alignment and spacing', () => {
    expect(page).toContain('modal-heading drawer-header flex items-start justify-between gap-4');
  });

  test('footer uses the shared modal actions row', () => {
    expect(page).toContain('modal-actions px-5 pb-4');
  });

  test('budget cap placeholder and tabular nums', () => {
    expect(scope).toContain('tabular-nums');
    expect(scope).toContain('placeholder={props.tr(\'No limit\')}');
  });

  test('budget and expiry use the shared 2-column field grid', () => {
    expect(scope).toContain('min-[640px]:grid-cols-2');
  });

  test('checkbox guard preserved', () => {
    expect(page).toContain('size-4 accent-accent');
  });

  test('form controls use shared semantic tokens and responsive widths', () => {
    expect(page).toContain('h-[var(--control-height)] w-full min-w-0');
    expect(page).toContain('grid-cols-1 gap-3 min-[640px]:grid-cols-2');
  });

  test('edit dialog uses the native drawer shell and does not overflow the card', () => {
    expect(page).toContain('class="modal modal--drawer');
    expect(page).not.toContain('overflow-visible!');
  });
});
