import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { readFileSync } from 'node:fs';
import { flag } from '../src/lib/flags';

// The admin sits behind a password, so read the built page rather than fetching it.
test('the store admin wears the Shopify look exactly when its flag is on', async () => {
  const html = readFileSync(new URL('../dist/admin/catalog.html', import.meta.url), 'utf8');
  expect(html.includes('data-admin-look="shopify"')).toBe(flag('admin-shopify-look'));
});

test('the store admin offers Patterns & colours exactly when its flag is on', async () => {
  const html = readFileSync(new URL('../dist/admin/catalog.html', import.meta.url), 'utf8');
  expect(/<html[^>]* data-pattern-variants[\s>=]/.test(html)).toBe(flag('pattern-variants'));
});
