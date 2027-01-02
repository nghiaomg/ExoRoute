import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, screen } from '@testing-library/dom';
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import DashboardRequestsPage from '../../../src/features/requests/DashboardRequestsPage';
import { overviewApi, providerApi, requestApi, statisticsApi } from '../../../src/lib/api';
import type { Translate } from '../../../src/lib/format';
import type { RequestLog } from '../../../src/lib/types';
import { statisticsFixture } from '../support/statistics';
import { cleanupSolid, renderSolidWithProps as render } from '../support/ui-test-utils';

const tr: Translate = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));

const row: RequestLog = {
  id: 'req-scroll',
  request_id: 'req-scroll',
  model: 'hy4-flash',
  api_key_name: 'nomg',
  status: 200,
  duration_ms: 9800,
  input_tokens: 120,
  output_tokens: 80,
  created_at: new Date().toISOString(),
};

beforeAll(() => {
  const styles = ['src/styles/components.css', 'src/styles/dialog.css', 'src/components/ui/request-detail-drawer.css']
    .map((file) => readFileSync(resolve(process.cwd(), file), 'utf8'))
    .map((css) => css.replace(/^@layer components \{\s*/, '').replace(/\s*\}\s*$/, ''))
    .join('\n');
  const style = document.createElement('style');
  style.textContent = styles;
  document.head.appendChild(style);
});

afterEach(() => { cleanupSolid(); vi.restoreAllMocks(); });

describe('request detail drawer scrolling', () => {
  test('a closed drawer is hidden by the page styles', () => {
    const dialog = document.createElement('dialog');
    dialog.className = 'modal modal--drawer request-detail-drawer';
    document.body.append(dialog);
    try {
      expect(getComputedStyle(dialog).display).toBe('none');
    } finally {
      dialog.remove();
    }
  });

  test('the drawer is the only scroll container', async () => {
    const showModal = vi.spyOn(HTMLDialogElement.prototype, 'showModal');
    vi.spyOn(overviewApi, 'streamRequestLive').mockImplementation(async () => {});
    vi.spyOn(requestApi, 'requests').mockResolvedValue({ requests: [row], next_cursor: null, page_size: 50 });
    vi.spyOn(providerApi, 'providers').mockResolvedValue([]);
    vi.spyOn(statisticsApi, 'statistics').mockResolvedValue(statisticsFixture());

    render(DashboardRequestsPage, { props: { tr, locale: 'en', onConnectionChange: () => {} } });
    await fireEvent.click((await screen.findByText('hy4-flash')).closest('tr') as HTMLElement);

    const dialog = await screen.findByRole('dialog');
    const body = dialog.querySelector('.modal-body') as HTMLElement;
    const json = dialog.querySelector('.json-block') as HTMLElement;

    expect(dialog.classList.contains('request-detail-drawer')).toBe(true);
    expect((dialog as HTMLDialogElement).open).toBe(true);
    expect(showModal).toHaveBeenCalled();
    expect(getComputedStyle(dialog).position).toBe('fixed');
    expect(getComputedStyle(dialog).overflowY).toBe('auto');
    expect(getComputedStyle(body).overflowY).not.toBe('auto');
    expect(getComputedStyle(body).overflowY).not.toBe('scroll');
    expect(getComputedStyle(body).maxHeight).toBe('none');
    expect(getComputedStyle(json).maxHeight).not.toMatch(/px|vh|%/);
    expect(getComputedStyle(json).overflowY).not.toBe('auto');
    expect(getComputedStyle(json).overflowY).not.toBe('scroll');

    expect(document.body.style.overflow).toBe('hidden');
    await fireEvent.click(dialog);
    await vi.waitFor(() => expect(document.querySelector('dialog.request-detail-drawer')).toBeNull());
    expect(document.body.style.overflow).not.toBe('hidden');
    await fireEvent.click((await screen.findByText('hy4-flash')).closest('tr') as HTMLElement);
    expect((await screen.findByRole('dialog') as HTMLDialogElement).open).toBe(true);

    const drawerCss = readFileSync(resolve(process.cwd(), 'src/components/ui/request-detail-drawer.css'), 'utf8');
    expect(drawerCss).toMatch(/dialog\.modal--drawer\.request-detail-drawer\[open\]\s*\{[^}]*position:\s*fixed[^}]*width:\s*min\(480px,\s*calc\(100vw - 24px\)\)[^}]*\}/s);
    expect(drawerCss).toMatch(/request-detail-drawer::backdrop\s*\{[^}]*background:[^}]*\}/s);
  });
});
