import { render, screen } from '../support/ui-testing-library';
import { describe, expect, test } from 'vitest';
import StatsCard from '../../../src/components/ui/StatsCard';

describe('shared StatsCard', () => {
  test('renders the eyebrow, badge, value and title', () => {
    const { container } = render(StatsCard, {
      props: {
        eyebrow: 'Network',
        badge: { text: 'Live', tone: 'pill' },
        value: '42',
        unit: 'ms',
        title: 'Providers',
      },
    });

    expect(screen.getByText('Network')).toBeTruthy();
    expect(screen.getByText('Live')).toBeTruthy();
    expect(screen.getByText('ms')).toBeTruthy();
    expect(container.querySelector('section')?.textContent).toContain('42');
    expect(container.querySelector('section')?.textContent).toContain('ms');
    expect(screen.getByText('Providers')).toBeTruthy();
    expect(container.querySelector('section')?.textContent).toContain('Providers');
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
      },
    });

    const placeholder = container.firstElementChild as HTMLElement;
    expect(placeholder.getAttribute('aria-hidden')).toBe('true');
    expect(placeholder.style.minHeight).toBe('180px');
    expect(screen.queryByText('Network')).toBeNull();
    expect(screen.queryByText('42')).toBeNull();
    expect(screen.queryByText('Providers')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
