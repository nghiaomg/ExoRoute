import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';

const authDir = resolve(process.cwd(), 'src/features/auth');
const login = readFileSync(resolve(authDir, 'LoginPage.svelte'), 'utf8');
const styles = resolve(process.cwd(), 'src/styles');
const stylesheets = readdirSync(styles)
  .filter((name) => name.endsWith('.css'))
  .map((name) => readFileSync(resolve(styles, name), 'utf8'))
  .join('\n');

// The login screen is styled by Tailwind utilities in the markup. A converted
// class left in the markup or in a stylesheet would silently style it from
// plain CSS again, so the conversion is only complete while both stay absent.
const convertedHooks = ['auth-screen', 'auth-card', 'auth-top', 'auth-brand', 'auth-heading', 'auth-tabs', 'auth-form', 'auth-foot', 'auth-mode', 'auth-note'];

describe('login page Tailwind conversion', () => {
  test('no login layout class survives in the markup or the stylesheets', () => {
    for (const hook of convertedHooks) {
      expect(login).not.toContain(hook);
      expect(stylesheets).not.toContain('.' + hook);
    }
    expect(existsSync(resolve(authDir, 'auth-v2.css'))).toBe(false);
  });

  test('the login screen uses Tailwind utilities for its layout', () => {
    expect(login).toContain('min-h-screen');
    expect(login).toContain('w-[min(440px,100%)]');
    expect(login).toContain('rounded-2xl border border-[var(--rule)] bg-surface');
  });
});
