import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

// The login screen is styled by Tailwind utilities in the markup. A class that
// survived the conversion would style it from plain CSS again, so the test pins
// both the removed hooks and the utilities that now own the layout.
const convertedHooks = ['auth-screen', 'auth-card', 'auth-top', 'auth-brand', 'auth-tools', 'auth-heading', 'auth-tabs', 'auth-form', 'auth-foot', 'auth-mode', 'auth-note', 'pw-wrap', 'pw-toggle'];

describe('login page Tailwind conversion', () => {
  test('no login layout class survives in the markup or the global stylesheet', () => {
    const page = read('src/features/auth/LoginPage.svelte');
    const globalStyles = read('src/styles/v2.css');
    for (const hook of convertedHooks) {
      expect(page, hook).not.toMatch(new RegExp(`\\b${hook}\\b`));
      expect(globalStyles, hook).not.toMatch(new RegExp(`\\.${hook}\\b`));
    }
    expect(existsSync(resolve(process.cwd(), 'src/features/auth/auth-v2.css'))).toBe(false);
  });

  test('the login screen, card and controls are Tailwind utilities', () => {
    const page = read('src/features/auth/LoginPage.svelte');
    expect(page).toContain('min-h-screen place-items-center bg-paper');
    expect(page).toContain('w-[min(440px,100%)] rounded-[16px] border border-[var(--rule)] bg-surface p-[26px]');
    expect(page).toContain('role="group"');
    expect(page).toContain('hidden={mustChangePassword}');
  });
});
