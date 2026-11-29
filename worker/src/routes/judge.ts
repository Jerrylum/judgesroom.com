import type { Judge } from '@judgesroom.com/protocol/src/judging';
import { JudgeSchema, MAX_JUDGES_PER_ROOM, RemoveJudgeInputSchema, TOO_MANY_JUDGES } from '@judgesroom.com/protocol/src/judging';
import { WRPCError, type WRPCRootObject } from '@jerrylum/wrpc/server';
import type { DatabaseOrTransaction, ServerContext } from '../server-router';
import { judges } from '../db/schema';
import { eq } from 'drizzle-orm';
import z from 'zod';
import type { ClientRouter } from '../client-router';
import { transaction } from '../utils';
import { assertAuthenticatedJudgeAdvisor, generateAuthToken } from '../access/tokens';
import { broadcastDeviceListUpdate } from './device';

export async function getJudges(db: DatabaseOrTransaction): Promise<Judge[]> {
	return db.select({ id: judges.id, name: judges.name, groupId: judges.groupId }).from(judges);
}

/** Reject a new judge that would make the roster larger than MAX_JUDGES_PER_ROOM. An existing id may be updated. */
export async function assertJudgeCanBeSaved(db: DatabaseOrTransaction, judge: Judge): Promise<void> {
	const roster = await getJudges(db);
	if (!roster.some((existing) => existing.id === judge.id)) {
		assertJudgeRosterSize(roster.length + 1);
	}
}

export async function upsertJudge(db: DatabaseOrTransaction, judge: Judge): Promise<void> {
	await db
		.insert(judges)
		.values({
			id: judge.id,
			name: judge.name,
			groupId: judge.groupId,
			authToken: generateAuthToken()
		})
		.onConflictDoUpdate({
			target: [judges.id],
			set: {
				name: judge.name,
				groupId: judge.groupId
			}
		});
}

export function assertJudgeRosterSize(size: number): void {
	if (size > MAX_JUDGES_PER_ROOM) {
		throw new WRPCError(`A Judges' Room can have at most ${MAX_JUDGES_PER_ROOM} judges`, TOO_MANY_JUDGES);
	}
}

export async function removeJudge(db: DatabaseOrTransaction, judgeId: string): Promise<void> {
	await db.delete(judges).where(eq(judges.id, judgeId));
}

/** Replace the roster. Returns the ids that were deleted. */
export async function replaceJudges(db: DatabaseOrTransaction, input: Judge[]): Promise<string[]> {
	assertJudgeRosterSize(input.length);
	return transaction(db, async (tx) => {
		const allJudges = await tx.select().from(judges);
		const removed = new Set<string>();

		for (const existing of allJudges) {
			if (!input.some((judge) => judge.id === existing.id)) {
				removed.add(existing.id);
				await tx.delete(judges).where(eq(judges.id, existing.id));
			}
		}

		for (const judge of input) {
			await upsertJudge(tx, judge);
		}

		return Array.from(removed);
	});
}

export function buildJudgeRoute(w: WRPCRootObject<object, ServerContext, Record<string, never>>) {
	return {
		getJudges: w.procedure.output(z.array(JudgeSchema)).query(async ({ ctx }) => {
			await ctx.limits.consumeReadBudget(1);
			return getJudges(ctx.db);
		}),
		updateJudge: w.procedure.input(JudgeSchema).mutation(async ({ ctx, input, session }) => {
			if (ctx.auth.isAuthenticated()) {
				assertAuthenticatedJudgeAdvisor(ctx.auth);
			}

			await assertJudgeCanBeSaved(ctx.db, input);
			await ctx.limits.consumeWriteBudget(1);
			await upsertJudge(ctx.db, input);

			// Do not wait for the broadcast to complete
			getJudges(ctx.db).then((judgesList) => {
				session.broadcast<ClientRouter>().onAllJudgesUpdate.notify(judgesList);
			});
		}),
		removeJudge: w.procedure.input(RemoveJudgeInputSchema).mutation(async ({ ctx, input, session }) => {
			if (ctx.auth.isAuthenticated()) {
				assertAuthenticatedJudgeAdvisor(ctx.auth);
			}

			await ctx.limits.consumeWriteBudget(2);
			await removeJudge(ctx.db, input.judgeId);
			await ctx.network.kickJudge(input.judgeId);

			getJudges(ctx.db).then((judgesList) => {
				session.broadcast<ClientRouter>().onAllJudgesUpdate.notify(judgesList);
			});

			// Always broadcast: already-offline kicks do not get a webSocketClose update.
			broadcastDeviceListUpdate(ctx, session);
		}),
		updateAllJudges: w.procedure.input(z.array(JudgeSchema)).mutation(async ({ ctx, input, session }) => {
			if (ctx.auth.isAuthenticated()) {
				assertAuthenticatedJudgeAdvisor(ctx.auth);
			}

			assertJudgeRosterSize(input.length);
			await ctx.limits.consumeWriteBudget(Math.max(1, input.length)); // Ignore removed judges.
			const removedJudges = await replaceJudges(ctx.db, input);

			// Do not wait for the broadcast to complete
			getJudges(ctx.db).then((judgesList) => {
				session.broadcast<ClientRouter>().onAllJudgesUpdate.notify(judgesList);
			});

			await Promise.all(removedJudges.map((judgeId) => ctx.network.kickJudge(judgeId)));

			// Always broadcast: already-offline kicks do not get a webSocketClose update.
			broadcastDeviceListUpdate(ctx, session);
		})
	};
}
