import { eq } from 'drizzle-orm';
import { secretVault } from './db/schema';
import type { DatabaseOrTransaction } from './server-router';

export const ROBOT_EVENTS_API_TOKEN = 'robot_events_api_token';

/** Empty when this room has no VEX Events API Token. */
export async function readRobotEventsApiToken(db: DatabaseOrTransaction): Promise<string> {
	const [row] = await db
		.select({ content: secretVault.content })
		.from(secretVault)
		.where(eq(secretVault.type, ROBOT_EVENTS_API_TOKEN))
		.limit(1);
	return row?.content ?? '';
}

/** An empty token removes the row. The room then uses the server VEX Events API Token. */
export async function writeRobotEventsApiToken(db: DatabaseOrTransaction, content: string): Promise<void> {
	if (content === '') {
		await db.delete(secretVault).where(eq(secretVault.type, ROBOT_EVENTS_API_TOKEN));
		return;
	}
	await db.insert(secretVault).values({ type: ROBOT_EVENTS_API_TOKEN, content }).onConflictDoUpdate({
		target: secretVault.type,
		set: { content }
	});
}
