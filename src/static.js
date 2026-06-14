import fs from 'node:fs';
import path from 'node:path';

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

export function createStaticHandler(publicDir) {
  const root = path.resolve(publicDir);

  return function serveStatic(req, res, pathname) {
    if (!['GET', 'HEAD'].includes(req.method)) return false;
    const requested = pathname === '/' ? '/index.html' : pathname;
    let decoded;
    try {
      decoded = decodeURIComponent(requested);
    } catch {
      return false;
    }

    const filePath = path.resolve(root, `.${decoded}`);
    if (filePath !== root && !filePath.startsWith(`${root}${path.sep}`)) return false;
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) return false;

    const extension = path.extname(filePath).toLowerCase();
    const isHtml = extension === '.html';
    const body = req.method === 'HEAD' ? null : fs.readFileSync(filePath);
    res.writeHead(200, {
      'content-type': contentTypes[extension] || 'application/octet-stream',
      'cache-control': isHtml ? 'no-cache' : 'public, max-age=3600',
      'content-security-policy': "default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'same-origin'
    });
    res.end(body);
    return true;
  };
}
