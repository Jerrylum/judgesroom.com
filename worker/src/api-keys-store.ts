import { eq } from 'drizzle-orm';
import { hashApiKeyIdHex } from './api-token';
import { apiKeys } from './db/schema';
import type { DatabaseOrTransaction } from './server-router';

type ApiKeyRow = typeof apiKeys.$inferSelect;

/** Find a key by the key id from a bearer token. The row id is SHA-256 of that key id. */
export async function findApiKeyByKeyId(db: DatabaseOrTransaction, keyIdHex: string): Promise<ApiKeyRow | null> {
	const id = await hashApiKeyIdHex(keyIdHex);
	if (!id) {
		return null;
	}
	const [key] = await db.select().from(apiKeys).where(eq(apiKeys.id, id)).limit(1);
	return key ?? null;
}

export async function markApiKeyUsed(db: DatabaseOrTransaction, id: string): Promise<void> {
	await db.update(apiKeys).set({ lastUsedAt: new Date() }).where(eq(apiKeys.id, id));
}
