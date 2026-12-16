import type { Config } from 'drizzle-kit';

export default {
	schema: './directory/schema.ts',
	out: './directory/migrations',
	dialect: 'sqlite'
} satisfies Config;
