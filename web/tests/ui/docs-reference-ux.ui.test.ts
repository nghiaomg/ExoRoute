import { fireEvent, screen, waitFor } from '@testing-library/dom';
import { readFile } from 'node:fs/promises';
import { afterEach, describe, expect, test, vi } from 'vitest';
import DocsCodeBlockSolid from '../../src/features/docs/DocsCodeBlock';
import DocsReferencePageSolid from '../../src/features/docs/DocsReferencePage';
import { cleanupSolid, renderSolid } from './ui-test-utils';

afterEach(() => { cleanupSolid(); vi.restoreAllMocks(); });

describe('docs reference UX', () => {
  test('renders numbered sections with shareable anchors', () => {
    renderSolid(DocsReferencePageSolid, { locale: 'en' });
    for (const id of ['endpoints', 'authentication', 'model-resolution', 'runtime-configuration', 'operational-boundaries']) {
      const section = document.querySelector('#' + id);
      expect(section).not.toBeNull();
      expect(section?.querySelector('.docs-section-number')).not.toBeNull();
      expect(section?.querySelector('a.docs-anchor')?.getAttribute('href')).toBe('#' + id);
    }
  });

  test('uses a scrollable table and styled warning alerts', () => {
    renderSolid(DocsReferencePageSolid, { locale: 'en' });
    expect(document.querySelectorAll('.docs-table-wrap .docs-table tbody tr').length).toBe(11);
    const warnings = document.querySelector('.docs-safety-list');
    expect(warnings?.getAttribute('aria-live')).toBe('polite');
    expect(warnings?.querySelectorAll('li .docs-warning-icon').length).toBe(5);
  });

  test('copy button exposes feedback and a contextual accessible name', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderSolid(DocsCodeBlockSolid, {
      sample: { label: 'Required request headers', language: 'http', code: 'Authorization: Bearer key' },
      copyLabel: 'Copy',
      copiedLabel: 'Copied',
      copyFailedLabel: 'Could not copy',
    });

    const button = screen.getByRole('button', { name: 'Copy: Required request headers' });
    await fireEvent.click(button);
    expect(writeText).toHaveBeenCalledWith('Authorization: Bearer key');
    await waitFor(() => {
      expect(button.className).toContain('copied');
      expect(button.textContent).toContain('Copied');
    });
  });

  test('code samples use pre/code and the feature stylesheet styles them', async () => {
    const container = renderSolid(DocsReferencePageSolid, { locale: 'en' });
    expect(container.querySelectorAll('.docs-code-block pre code').length).toBe(2);
    const codeBlock = await readFile('src/features/docs/DocsCodeBlock.tsx', 'utf8');
    expect(codeBlock).toContain('[font:12.5px/1.6_var(--mono)]');
    expect(codeBlock).toContain('overflow-x-auto');
    const reference = await readFile('src/features/docs/DocsReferencePage.tsx', 'utf8');
    expect(reference).toContain('even:bg-[color-mix(in_srgb,var(--surface-2)_55%,transparent)]');
    expect(reference).toContain('border-l-warn');
  });
});
