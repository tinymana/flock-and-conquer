// Copies the static website (site/) into dist/, alongside the game in dist/play/.
//   npm run build   (runs vite build first, then this)
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

if (!existsSync('dist/play/index.html')) throw new Error('Build the game first (vite build -> dist/play).');
JSON.parse(readFileSync('site/devnotes.json', 'utf8')); // fail the build on a broken dev notes file
cpSync('site', 'dist', { recursive: true });
writeFileSync('dist/.nojekyll', '');
console.log('site assembled: dist/ (website) + dist/play/ (game)');
