import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import axios from 'axios';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function isBlockedPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '::1' ||
    host === '[::1]' ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [, a, b] = ipv4Match.map(Number);
    if (
      a === 127 ||
      a === 10 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      return true;
    }
  }
  return false;
}

function getContextualReferer(parsedUrl: URL): string {
  const host = parsedUrl.hostname.toLowerCase();
  if (host.includes('hazcams.com')) return 'https://hazcams.com/';
  if (host.includes('divas.cloud')) return 'https://fl511.com/';
  if (host.includes('weatherwise.app')) return 'https://web.weatherwise.app/';
  if (host.includes('radaromega.com')) return 'https://www.radaromega.com/';
  return `${parsedUrl.origin}/`;
}

async function startServer() {
  const app = express();
  const isProd = process.env.NODE_ENV === 'production';

  // Stream proxy with contextual referer injection and SSRF guard
  app.get('/api/proxy-stream', async (req, res) => {
    const targetUrl = req.query.url as string;
    if (!targetUrl) {
      res.status(400).send('Invalid url parameter');
      return;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(targetUrl);
    } catch {
      res.status(400).send('Malformed url parameter');
      return;
    }

    if (
      (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') ||
      isBlockedPrivateHost(parsedUrl.hostname)
    ) {
      res.status(403).send('Disallowed target host');
      return;
    }

    try {
      const pathLower = parsedUrl.pathname.toLowerCase();
      const likelyPlaylist = pathLower.endsWith('.m3u8') || pathLower.endsWith('.m3u');
      const response = await axios({
        method: 'get',
        url: targetUrl,
        headers: {
          'Referer': getContextualReferer(parsedUrl),
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept': '*/*',
        },
        responseType: likelyPlaylist ? 'text' : 'stream',
        timeout: 12000,
        validateStatus: () => true,
      });

      res.set('Access-Control-Allow-Origin', '*');
      res.set('Access-Control-Allow-Headers', '*');

      if (response.status >= 400) {
        res.status(response.status).send(typeof response.data === 'string' ? response.data : 'Media not found');
        return;
      }

      const upstreamContentType =
        typeof response.headers['content-type'] === 'string'
          ? response.headers['content-type'].toLowerCase()
          : '';
      const isPlaylist = likelyPlaylist || upstreamContentType.includes('mpegurl');

      res.set('Cache-Control', isPlaylist ? 'no-cache, no-store, must-revalidate' : 'public, max-age=30');

      if (isPlaylist) {
        res.set('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
        let content = '';
        if (typeof response.data === 'string') {
          content = response.data;
        } else if (response.data && typeof response.data.on === 'function') {
          const chunks: Buffer[] = [];
          for await (const chunk of response.data) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          }
          content = Buffer.concat(chunks).toString('utf8');
        }

        const lines = content.split('\n');
        const rewritten = lines
          .map((line) => {
            const trimmed = line.trim();
            if (!trimmed) return line;
            if (trimmed.startsWith('#')) {
              if (trimmed.includes('URI="')) {
                return line.replace(/URI="([^"]+)"/g, (_match, uriValue: string) => {
                  try {
                    const resolved = new URL(uriValue, targetUrl).toString();
                    return `URI="/api/proxy-stream?url=${encodeURIComponent(resolved)}"`;
                  } catch {
                    return `URI="${uriValue}"`;
                  }
                });
              }
              return line;
            }
            try {
              const resolved = new URL(trimmed, targetUrl).toString();
              return `/api/proxy-stream?url=${encodeURIComponent(resolved)}`;
            } catch {
              return line;
            }
          })
          .join('\n');
        res.send(rewritten);
      } else {
        const contentType = upstreamContentType || 'video/mp2t';
        res.set('Content-Type', contentType);
        if (response.data && typeof response.data.pipe === 'function') {
          response.data.pipe(res);
        } else {
          res.send(response.data);
        }
      }
    } catch {
      res.status(502).send('Stream temporarily unreachable');
    }
  });

  if (isProd) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(3000, () => console.log('Server running on port 3000'));
}

startServer();
