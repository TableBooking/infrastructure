import { createServer } from 'node:http';

const path = '/api/payments/webhooks/sepay';
createServer(async (req, res) => {
  res.setHeader('cache-control', 'no-store');
  if (req.url !== path) return res.writeHead(404).end();
  if (req.method !== 'POST') return res.writeHead(405, { allow: 'POST' }).end();
  try {
    let bytes = 0;
    const chunks = [];
    for await (const chunk of req) {
      bytes += chunk.length;
      if (bytes > 262144) return res.writeHead(413).end();
      chunks.push(chunk);
    }
    const headers = { 'content-type': req.headers['content-type'] || 'application/json' };
    for (const name of ['x-sepay-timestamp', 'x-sepay-signature']) {
      if (typeof req.headers[name] === 'string') headers[name] = req.headers[name];
    }
    // Preserve the exact signed bytes. No client-controlled target or redirects.
    const response = await fetch('http://gateway:8080' + path, {
      method: 'POST', headers, body: Buffer.concat(chunks),
      redirect: 'error', signal: AbortSignal.timeout(15000),
    });
    const body = Buffer.from(await response.arrayBuffer());
    res.writeHead(response.status, { 'content-type': 'application/json' });
    res.end(body);
  } catch {
    res.writeHead(502).end();
  }
}).listen(18090, '0.0.0.0');
