import assert from 'node:assert/strict';
import { X509Certificate } from 'node:crypto';
import { rootCertificates } from 'node:tls';
import { test } from 'node:test';
import { createCaBundles } from '../scripts/ca-bundles.mjs';

const [bundled, system, extra] = rootCertificates;
const fingerprints = bundle => (bundle.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g) ?? [])
  .map(pem => new X509Certificate(pem).fingerprint256);
const fingerprint = pem => new X509Certificate(pem).fingerprint256;

test('CA bundles deduplicate certificates despite different PEM line endings', () => {
  const sources = {
    bundled: [bundled], defaults: [bundled, system],
    system: [system, system.replace(/\r?\n/g, '\r\n')], extra: [extra],
  };
  const result = createCaBundles(sources);
  assert.deepEqual(fingerprints(result.databaseCa), [bundled, system, extra].map(fingerprint));
  assert.deepEqual(fingerprints(result.npmCa), [system, extra].map(fingerprint));
});

test('npm retains system roots even when they overlap the host Node bundle', () => {
  const result = createCaBundles({ bundled: [bundled], defaults: [bundled], system: [bundled], extra: [] });
  assert.deepEqual(fingerprints(result.npmCa), [fingerprint(bundled)]);
});

test('npm uses Node built-in roots when there are no additional certificates', () => {
  const result = createCaBundles({ bundled: [bundled], defaults: [bundled], system: [], extra: [] });
  assert.equal(result.npmCa, '');
  assert.deepEqual(fingerprints(result.databaseCa), [fingerprint(bundled)]);
});

test('custom default roots are preserved and oversized secrets fail without truncation', () => {
  const sources = { bundled: [bundled], defaults: [bundled, extra], system: [], extra: [] };
  const result = createCaBundles(sources);
  assert.deepEqual(fingerprints(result.npmCa), [fingerprint(extra)]);
  const bytes = Buffer.byteLength(result.npmCa);
  assert.doesNotThrow(() => createCaBundles(sources, bytes));
  assert.throws(() => createCaBundles(sources, bytes - 1), /no certificates were truncated/);
});
