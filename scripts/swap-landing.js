// Post-build: swap landing.html <-> index.html so that / serves the landing
// and /app serves the React SPA via rewrite.
//
// Before:  build/index.html = CRA app shell; build/landing.html = landing
// After:   build/index.html = landing;       build/app.html     = CRA app shell

const fs = require('fs');
const path = require('path');

const build = path.join(__dirname, '..', 'build');
const appHtml = path.join(build, 'index.html');      // CRA shell
const landingHtml = path.join(build, 'landing.html'); // landing
const appDest = path.join(build, 'app.html');

if (!fs.existsSync(appHtml)) {
  console.error('[swap-landing] build/index.html no existe (CRA no buildeó).');
  process.exit(1);
}
if (!fs.existsSync(landingHtml)) {
  console.error('[swap-landing] build/landing.html no existe (¿copiaste public/landing.html?).');
  process.exit(1);
}

// 1. Mover CRA app shell a build/app.html
fs.renameSync(appHtml, appDest);
// 2. Copiar landing.html al lugar de index.html
fs.copyFileSync(landingHtml, appHtml);

console.log('[swap-landing] OK: / → landing, /app → React SPA (app.html)');
