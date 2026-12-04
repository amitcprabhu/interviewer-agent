const fs = require('node:fs');
const path = require('node:path');

const projectRoot = path.resolve(__dirname, '..', '..');
const publicDirectory = path.join(projectRoot, 'public');
const spaRoutes = new Set([
  '/',
  '/candidate',
  '/admin/login',
  '/admin/questions',
  '/interview/setup',
  '/interview/session',
  '/interview/results',
]);
const vendorAssets = {
  '/vendor/bootstrap/css/bootstrap.min.css': path.join(projectRoot, 'node_modules', 'bootstrap', 'dist', 'css', 'bootstrap.min.css'),
  '/vendor/bootstrap/js/bootstrap.bundle.min.js': path.join(projectRoot, 'node_modules', 'bootstrap', 'dist', 'js', 'bootstrap.bundle.min.js'),
};
const contentTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

function respondWithFile(request, response, filePath) {
  fs.readFile(filePath, (error, content) => {
    if (error) {
      response.writeHead(error.code === 'ENOENT' ? 404 : 500, {
        'X-Content-Type-Options': 'nosniff',
      });
      response.end(error.code === 'ENOENT' ? 'Not found' : 'Unable to read file');
      return;
    }

    response.writeHead(200, {
      'Content-Type': contentTypes[path.extname(filePath)] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
    });
    response.end(request.method === 'HEAD' ? undefined : content);
  });
}

function serveWebRequest(request, response, pathname) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' });
    response.end('Method not allowed');
    return;
  }

  if (spaRoutes.has(pathname)) {
    respondWithFile(request, response, path.join(publicDirectory, 'index.html'));
    return;
  }

  if (Object.prototype.hasOwnProperty.call(vendorAssets, pathname)) {
    respondWithFile(request, response, vendorAssets[pathname]);
    return;
  }

  const filePath = path.resolve(publicDirectory, `.${pathname}`);
  const relativePath = path.relative(publicDirectory, filePath);
  if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
    response.writeHead(404);
    response.end('Not found');
    return;
  }
  respondWithFile(request, response, filePath);
}

module.exports = {
  serveWebRequest,
};
