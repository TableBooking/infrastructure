import { X509Certificate } from 'node:crypto';
import { getCACertificates } from 'node:tls';

export const maxBuildSecretBytes = 500 * 1024;

function certificatesByFingerprint(certificates) {
  return new Map(certificates.map(pem => {
    const certificate = new X509Certificate(pem);
    return [certificate.fingerprint256, certificate.toString().trim()];
  }));
}

const encodeBundle = certificates => certificates.size ? `${[...certificates.values()].join('\n')}\n` : '';

export function createCaBundles({
  bundled = getCACertificates('bundled'),
  defaults = getCACertificates('default'),
  system = getCACertificates('system'),
  extra = getCACertificates('extra'),
} = {}, secretLimit = maxBuildSecretBytes) {
  const bundledCertificates = certificatesByFingerprint(bundled);
  const databaseCertificates = certificatesByFingerprint([...defaults, ...system, ...extra]);
  // Node in the build image already trusts its bundled roots. Keep all system
  // and explicit extra roots, including any that overlap the host's bundle.
  const npmCertificates = certificatesByFingerprint([...system, ...extra]);
  for (const [fingerprint, pem] of databaseCertificates) {
    if (!bundledCertificates.has(fingerprint)) npmCertificates.set(fingerprint, pem);
  }
  const npmCa = encodeBundle(npmCertificates);
  const bytes = Buffer.byteLength(npmCa);
  if (bytes > secretLimit) {
    throw new Error(`npm CA bundle is ${bytes} bytes; Docker BuildKit allows ${secretLimit} bytes per secret. Review the host CA store for unnecessary certificates; no certificates were truncated.`);
  }
  return { databaseCa: encodeBundle(databaseCertificates), npmCa };
}
