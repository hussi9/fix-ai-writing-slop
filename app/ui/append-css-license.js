import {appendFileSync, readFileSync} from 'node:fs';

// Vite's dependency report covers JavaScript modules, while Tailwind emits CSS.
const license = readFileSync(new URL('./node_modules/tailwindcss/LICENSE', import.meta.url), 'utf8');
appendFileSync(new URL('./dist/third-party-licenses.md', import.meta.url), '\n## Tailwind CSS (MIT)\n\n' + license + '\n');
