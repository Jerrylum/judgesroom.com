import { eq, and, inArray, isNull } from 'drizzle-orm';
import { judgeGroups, subscriptions } from '../db/schema';
import type { DatabaseOrTransaction } from '../server-router';
import type { Network, RouterProxy } from '@jerrylum/wrpc/server';
import type { ClientRouter } from '../client-router';
import { transaction } from '../utils';

export type ClientSource = { getClient: (clientId: string) => RouterProxy<ClientRouter> };

/** Adapt a room network into a ClientSource so callers without a wrpc session can notify topic subscribers. */
export function notificationClientSource(network: Pick<Network, 'sendNotification'>): ClientSource {
	return {
		getClient(clientId) {
			return new Proxy({} as RouterProxy<ClientRouter>, {
				get(_target, prop) {
					if (typeof prop !== 'string') {
						return undefined;
					}
					return {
						notify(input: unknown) {
							network.sendNotification(clientId, { kind: 'notification', path: prop, input });
						}
					};
				}
			});
		}
	};
}

/** One row per client and topic. A null judge group does not conflict, so the old row is removed first. */
export async function subscribeTopic(db: DatabaseOrTransaction, clientId: string, topic: string) {
	await db
		.delete(subscriptions)
		.where(and(eq(subscriptions.id, clientId), eq(subscriptions.topic, topic), isNull(subscriptions.judgeGroupId)));
	await db.insert(subscriptions).values({ id: clientId, topic }).onConflictDoNothing();
}

/**
 * Subscribe a client to one topic for the given judge groups.
 * Ids that are no longer in the room are skipped. An open session can resubscribe
 * with a group that was just deleted, and inserting that id fails the foreign key.
 * Returns the ids that were subscribed, in request order.
 */
export async function subscribeJudgeGroupTopic(
	db: DatabaseOrTransaction,
	clientId: string,
	judgeGroupIds: string[],
	topic: string,
	exclusive: boolean
): Promise<string[]> {
	return transaction(db, async (tx) => {
		const existing =
			judgeGroupIds.length === 0
				? []
				: await tx.select({ id: judgeGroups.id }).from(judgeGroups).where(inArray(judgeGroups.id, judgeGroupIds));
		const existingIds = new Set(existing.map((group) => group.id));
		const presentIds = judgeGroupIds.filter((judgeGroupId) => existingIds.has(judgeGroupId));

		if (exclusive) {
			await unsubscribeTopic(tx, clientId, topic);
		}
		for (const judgeGroupId of presentIds) {
			await tx.insert(subscriptions).values({ id: clientId, judgeGroupId, topic }).onConflictDoNothing();
		}
		return presentIds;
	});
}

export async function unsubscribeTopic(db: DatabaseOrTransaction, clientId: string, topic: string) {
	await db.delete(subscriptions).where(and(eq(subscriptions.id, clientId), eq(subscriptions.topic, topic)));
}

export async function unsubscribeTopics(db: DatabaseOrTransaction, clientId: string) {
	await db.delete(subscriptions).where(eq(subscriptions.id, clientId));
}

/**
 * Topic rows are keyed by clientId, which wrpc reuses across reconnect.
 * Skip delete when another socket still holds that tag, or a late close of the
 * old socket would wipe subscriptions the new socket just recreated.
 */
export function shouldClearTopicsOnSocketClose(socketsTaggedWithClientId: readonly WebSocket[], closing: WebSocket): boolean {
	return !socketsTaggedWithClientId.some((socket) => socket !== closing);
}

export async function broadcastJudgeGroupTopic(
	db: DatabaseOrTransaction,
	judgeGroupId: string,
	topic: string,
	source: ClientSource,
	callback: (client: RouterProxy<ClientRouter>) => void
): Promise<void> {
	const subscribers = await db
		.select()
		.from(subscriptions)
		.where(and(eq(subscriptions.judgeGroupId, judgeGroupId), eq(subscriptions.topic, topic)));

	for (const subscriber of subscribers) {
		callback(source.getClient(subscriber.id));
	}
}

export async function broadcastTopic(
	db: DatabaseOrTransaction,
	topic: string,
	source: ClientSource,
	callback: (client: RouterProxy<ClientRouter>) => void
): Promise<void> {
	const subscribers = await db.select().from(subscriptions).where(eq(subscriptions.topic, topic));

	for (const subscriber of subscribers) {
		callback(source.getClient(subscriber.id));
	}
}
