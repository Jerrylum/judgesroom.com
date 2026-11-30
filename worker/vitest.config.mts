import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

/** Wrangler loads `*.md` as text. Vitest needs the same for the roster-setup skill. */
export default defineConfig({
	plugins: [
		{
			name: 'markdown-text',
			load(id) {
				const path = id.split('?')[0];
				if (!path?.endsWith('.md')) return null;
				return `export default ${JSON.stringify(readFileSync(path, 'utf8'))}`;
			}
		}
	]
});
