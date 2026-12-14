import { render, screen } from '@testing-library/svelte';
import { describe, expect, test } from 'vitest';
import StatsCard from '../../src/components/ui/StatsCard.svelte';

describe('shared StatsCard', () => {
  test('renders the eyebrow, badge, value, title and trend', () => {
    const { container } = render(StatsCard, {
      props: {
        eyebrow: 'Network',
        badge: { text: 'Live', tone: 'pill' },
        value: '42',
        unit: 'ms',
        title: 'Providers',
        trend: 'Configured',
      },
    });

    expect(screen.getByText('Network')).toBeTruthy();
    expect(screen.getByText('Live')).toBeTruthy();
    const kpi = screen.getByText('42');
    expect(screen.getByText('ms')).toBeTruthy();
    expect(kpi.textContent).toContain('ms');
    expect(screen.getByText('Providers')).toBeTruthy();
    expect(screen.getByText('Configured')).toBeTruthy();
    expect(container.querySelector('.stat-title')?.textContent).toBe('Providers');
    // The details-link action and icon were removed by design; no button remains.
    expect(screen.queryByRole('button')).toBeNull();
  });

  test('renders a status-dot badge as a titled dot with no badge text', () => {
    render(StatsCard, { props: { eyebrow: 'Health', badge: { text: 'Healthy', tone: 'dot' } } });
    expect(screen.getByTitle('Healthy')).toBeTruthy();
    expect(screen.queryByText('Healthy')).toBeNull();
  });

  test('loading placeholder hides all content and keeps its requested height', () => {
    const { container } = render(StatsCard, {
      props: {
        skeleton: { height: 180 },
        eyebrow: 'Network',
        badge: { text: 'Live' },
        value: '42',
        title: 'Providers',
        trend: 'Configured',
      },
    });

    const placeholder = container.firstElementChild as HTMLElement;
    expect(placeholder.getAttribute('aria-hidden')).toBe('true');
    expect(placeholder.style.minHeight).toBe('180px');
    expect(screen.queryByText('Network')).toBeNull();
    expect(screen.queryByText('42')).toBeNull();
    expect(screen.queryByText('Providers')).toBeNull();
    expect(screen.queryByText('Configured')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
