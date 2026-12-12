import { normalizeRubricScoreStep, type EssentialData } from '@judgesroom.com/protocol/src/event';
import { EssentialDataSchema } from '@judgesroom.com/protocol/src/event';
import { resolveJudgeGuideVersion } from '@judgesroom.com/protocol/src/judge-guide';
import { awards, judgeGroups, judgeGroupsAssignedTeams, judgeGroupsSubmissionsCache, metadata, teams } from '../db/schema';
import type { DatabaseOrTransaction, ServerContext, Transaction } from '../server-router';
import type { Award, AwardType } from '@judgesroom.com/protocol/src/award';
import { and, desc, eq, getTableColumns, ne, sql, SQL } from 'drizzle-orm';
import type { TeamInfo } from '@judgesroom.com/protocol/src/team';
import type { JudgeGroup } from '@judgesroom.com/protocol/src/judging';
import {
	MAX_JUDGE_GROUPS_PER_ROOM,
	ReassignTeamInputSchema,
	RenameJudgeGroupInputSchema,
	TOO_MANY_JUDGE_GROUPS
} from '@judgesroom.com/protocol/src/judging';
import type { SubmissionCache } from '@judgesroom.com/protocol/src/rubric';
import type { SQLiteInsertValue, SQLiteTable } from 'drizzle-orm/sqlite-core';
import type { ClientRouter } from '../client-router';
import { WRPCError, type WRPCRootObject } from '@jerrylum/wrpc/server';
import { transaction } from '../utils';
import { getAwardNoWinners, getFinalAwardNominations } from './judging';
import { getTeamData, reconcileNotebookStatusesForMethodChange } from './team';
import { getJudges } from './judge';
import { generateAuthToken, uncontrolledAuthentication } from '@judgesroom.com/protocol/src/access';
import { assertAuthenticatedJudgeAdvisor, upsertJudgeAdvisorAuthToken } from '../access/tokens';
import type { RoomState } from './handshake';
import { broadcastDeviceListUpdate } from './device';
import { broadcastTopic, type ClientSource } from './subscriptions';

/**
 * Result of moving a team between judge groups.
 * Reviewed teams, award rankings, and final nomination judgeGroupId are intentionally
 * left on the old group — the team may still appear on that group's reviewed∪ranking boards.
 */
export type ReassignTeamResult = {
	movedCaches: SubmissionCache[];
	didReassign: boolean;
};

/** Procedure session: room broadcast + ClientSource for topic fanout. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type ReassignBroadcastSession = ClientSource & { broadcast: any };

const emptyReassignResult: ReassignTeamResult = {
	movedCaches: [],
	didReassign: false
};

export async function getAwards(db: DatabaseOrTransaction, type?: AwardType): Promise<Award[]> {
	// JERRY: explicit type definition is needed to cast acceptedGrades from unknown to AwardType[]
	if (type) {
		return db.select().from(awards).where(eq(awards.type, type)).orderBy(awards.position) as Promise<Award[]>;
	}
	return db.select().from(awards).orderBy(awards.position) as Promise<Award[]>;
}

export async function getTeamInfos(db: DatabaseOrTransaction, group?: string): Promise<TeamInfo[]> {
	const neededColumns = {
		id: teams.id,
		number: teams.number,
		name: teams.name,
		city: teams.city,
		state: teams.state,
		country: teams.country,
		shortName: teams.shortName,
		school: teams.school,
		grade: teams.grade,
		group: teams.group
	};
	if (group) {
		return db.select(neededColumns).from(teams).where(eq(teams.group, group));
	} else {
		return db.select(neededColumns).from(teams);
	}
}

export async function getJudgeGroups(db: DatabaseOrTransaction): Promise<JudgeGroup[]> {
	const rows = await db
		.select({ id: judgeGroups.id, name: judgeGroups.name, teamId: teams.id, order: judgeGroupsAssignedTeams.order })
		.from(judgeGroups)
		.leftJoin(judgeGroupsAssignedTeams, eq(judgeGroupsAssignedTeams.judgeGroupId, judgeGroups.id))
		.leftJoin(teams, eq(teams.id, judgeGroupsAssignedTeams.teamId))
		.orderBy(judgeGroupsAssignedTeams.order);

	const groupsMap = new Map<string, JudgeGroup>();
	for (const row of rows) {
		let group = groupsMap.get(row.id);
		if (!group) {
			group = { id: row.id, name: row.name, assignedTeams: [] };
			groupsMap.set(row.id, group);
		}
		if (row.teamId) {
			group.assignedTeams.push(row.teamId);
		}
	}
	return Array.from(groupsMap.values());
}

export async function hasEssentialData(db: DatabaseOrTransaction): Promise<boolean> {
	const metadataRows = await db.select().from(metadata).limit(1);
	return metadataRows.length > 0;
}

async function readEssentialData(tx: DatabaseOrTransaction): Promise<EssentialData> {
	const metadataRows = await tx.select().from(metadata).limit(1);
	if (metadataRows.length === 0) {
		throw new Error('No metadata found');
	}

	return {
		robotEventsSku: metadataRows[0].robotEventsSku,
		robotEventsEventId: metadataRows[0].robotEventsEventId,
		divisionId: metadataRows[0].divisionId,
		eventName: metadataRows[0].eventName,
		program: metadataRows[0].program,
		eventGradeLevel: metadataRows[0].eventGradeLevel,
		judgingMethod: metadataRows[0].judgingMethod,
		judgingStep: metadataRows[0].judgingStep,
		accessControlEnabled: metadataRows[0].accessControlEnabled,
		judgeGuideVersion: resolveJudgeGuideVersion(metadataRows[0].judgeGuideVersion),
		notebookRubricScoreStep: normalizeRubricScoreStep(metadataRows[0].notebookRubricScoreStep),
		interviewRubricScoreStep: normalizeRubricScoreStep(metadataRows[0].interviewRubricScoreStep),
		notebookSubmissionMethod: metadataRows[0].notebookSubmissionMethod,
		awards: await getAwards(tx),
		teamInfos: await getTeamInfos(tx),
		judgeGroups: await getJudgeGroups(tx)
	};
}

export async function getEssentialData(db: DatabaseOrTransaction): Promise<EssentialData> {
	return transaction(db, (tx) => readEssentialData(tx));
}

/** One consistent room snapshot. Call this on an open transaction; it does not start another. */
export async function readRoomState(tx: DatabaseOrTransaction): Promise<RoomState> {
	return {
		essentialData: await readEssentialData(tx),
		teamData: await getTeamData(tx),
		judges: await getJudges(tx),
		finalAwardNominations: await getFinalAwardNominations(tx),
		awardsWithNoWinner: await getAwardNoWinners(tx)
	};
}

export async function getRoomState(db: DatabaseOrTransaction): Promise<RoomState> {
	return transaction(db, (tx) => readRoomState(tx));
}

export async function reassignTeamInTx(tx: Transaction, teamId: string, toJudgeGroupId: string): Promise<ReassignTeamResult> {
	const [maxOrderRow] = await tx
		.select({ order: judgeGroupsAssignedTeams.order })
		.from(judgeGroupsAssignedTeams)
		.orderBy(desc(judgeGroupsAssignedTeams.order))
		.limit(1);
	const nextOrder = (maxOrderRow?.order ?? -1) + 1;

	// Upsert assignment. setWhere skips the update when already in the target group
	// (RETURNING empty ⇒ no-op). Invalid team/group ids fail via FK.
	const upserted = await tx
		.insert(judgeGroupsAssignedTeams)
		.values({
			teamId,
			judgeGroupId: toJudgeGroupId,
			order: nextOrder
		})
		.onConflictDoUpdate({
			target: [judgeGroupsAssignedTeams.teamId],
			set: {
				judgeGroupId: toJudgeGroupId,
				order: nextOrder
			},
			setWhere: ne(judgeGroupsAssignedTeams.judgeGroupId, toJudgeGroupId)
		})
		.returning({ teamId: judgeGroupsAssignedTeams.teamId });

	if (upserted.length === 0) {
		return emptyReassignResult;
	}

	const movedCaches = (await tx
		.update(judgeGroupsSubmissionsCache)
		.set({ judgeGroupId: toJudgeGroupId })
		.where(eq(judgeGroupsSubmissionsCache.teamId, teamId))
		.returning()) satisfies SubmissionCache[];

	return {
		movedCaches,
		didReassign: true
	};
}

export async function reassignTeam(db: DatabaseOrTransaction, teamId: string, toJudgeGroupId: string): Promise<ReassignTeamResult> {
	return transaction(db, async (tx) => reassignTeamInTx(tx, teamId, toJudgeGroupId));
}

/**
 * Reject a new judge group that would exceed MAX_JUDGE_GROUPS_PER_ROOM.
 * Returns the current name when the id already exists. A new id returns null.
 */
export async function assertJudgeGroupCanBeSaved(db: DatabaseOrTransaction, id: string): Promise<string | null> {
	const groups = await db.select({ id: judgeGroups.id, name: judgeGroups.name }).from(judgeGroups);
	const existing = groups.find((group) => group.id === id);
	if (!existing) {
		assertJudgeGroupCount(groups.length + 1);
		return null;
	}
	return existing.name;
}

/** Insert a judge group, or set the name when the id already exists. Other tables stay untouched. */
export async function upsertJudgeGroup(db: DatabaseOrTransaction, id: string, name: string): Promise<void> {
	await db
		.insert(judgeGroups)
		.values({ id, name })
		.onConflictDoUpdate({
			target: [judgeGroups.id],
			set: { name }
		});
}

/** Rename one judge group. Does not create a group. */
export async function renameJudgeGroup(db: DatabaseOrTransaction, id: string, name: string): Promise<'updated' | 'unchanged' | 'missing'> {
	const updated = await db
		.update(judgeGroups)
		.set({ name })
		.where(and(eq(judgeGroups.id, id), ne(judgeGroups.name, name)))
		.returning({ id: judgeGroups.id });
	if (updated.length > 0) {
		return 'updated';
	}

	const [existing] = await db.select({ id: judgeGroups.id }).from(judgeGroups).where(eq(judgeGroups.id, id)).limit(1);
	return existing ? 'unchanged' : 'missing';
}

export function broadcastReassignUpdate(db: DatabaseOrTransaction, session: ReassignBroadcastSession, result: ReassignTeamResult): void {
	if (!result.didReassign) return;

	void getJudgeGroups(db).then((groups) => {
		const assignments = Object.fromEntries(groups.map((group) => [group.id, group.assignedTeams]));
		session.broadcast().onReassignTeams.notify(assignments);
	});

	if (result.movedCaches.length > 0) {
		void broadcastTopic(db, 'submissions', session, async (client) => client.onSubmissionCacheUpdate.notify(result.movedCaches));
	}
}

/** Reject a judge-group list larger than MAX_JUDGE_GROUPS_PER_ROOM. */
export function assertJudgeGroupCount(size: number): void {
	if (size > MAX_JUDGE_GROUPS_PER_ROOM) {
		throw new WRPCError(`A Judges' Room can have at most ${MAX_JUDGE_GROUPS_PER_ROOM} judge groups`, TOO_MANY_JUDGE_GROUPS);
	}
}

export async function updateEssentialData(db: DatabaseOrTransaction, essentialData: EssentialData): Promise<SubmissionCache[]> {
	assertJudgeGroupCount(essentialData.judgeGroups.length);
	const buildConflictUpdateColumns = <T extends SQLiteTable, Q extends keyof T['_']['columns']>(table: T, columns: Q[]) => {
		const cls = getTableColumns(table);
		return columns.reduce(
			(acc, column) => {
				const colName = cls[column].name;
				acc[column] = sql.raw(`excluded.${colName}`);
				return acc;
			},
			{} as Record<Q, SQL>
		);
	};

	async function updateInsertAndDeleteAwards(tx: DatabaseOrTransaction, values: Award[]) {
		type AwardInDB = SQLiteInsertValue<typeof awards>;

		const valuesInDB = values.map((v, i) => ({ ...v, position: i }));

		// Use for loop instead of bulk insert/delete to avoid SQLite error
		// See: https://github.com/drizzle-team/drizzle-orm/issues/2479
		const allAwards = await tx.select().from(awards);
		for (const v of allAwards) {
			if (!valuesInDB.some((v2) => v2.name === v.name)) {
				await tx.delete(awards).where(eq(awards.name, v.name));
			}
		}

		for (const v of valuesInDB) {
			await tx
				.insert(awards)
				.values(v)
				.onConflictDoUpdate({
					target: [awards.name],
					set: buildConflictUpdateColumns(awards, Object.keys(v) as (keyof AwardInDB)[])
				});
		}
	}

	async function updateInsertAndDeleteTeams(tx: DatabaseOrTransaction, values: TeamInfo[]) {
		// Use for loop instead of bulk insert/delete to avoid SQLite error
		// See: https://github.com/drizzle-team/drizzle-orm/issues/2479
		const allTeams = await tx.select().from(teams);
		for (const v of allTeams) {
			if (!values.some((v2) => v2.id === v.id)) {
				await tx.delete(teams).where(eq(teams.id, v.id));
			}
		}

		for (const v of values) {
			await tx
				.insert(teams)
				.values(v)
				.onConflictDoUpdate({
					target: [teams.id],
					set: buildConflictUpdateColumns(teams, Object.keys(v) as (keyof TeamInfo)[])
				});
		}
	}

	async function updateInsertAndDeleteJudgeGroups(tx: DatabaseOrTransaction, values: JudgeGroup[]): Promise<SubmissionCache[]> {
		// Upsert destinations before moving caches. Deleting a group cascades its cache rows.
		for (const v of values) {
			await tx
				.insert(judgeGroups)
				.values(v)
				.onConflictDoUpdate({
					target: [judgeGroups.id],
					set: buildConflictUpdateColumns(judgeGroups, ['id', 'name'])
				});
		}

		const assignedGroupByTeam = new Map<string, string>();
		for (const group of values) {
			for (const teamId of group.assignedTeams) {
				assignedGroupByTeam.set(teamId, group.id);
			}
		}

		const movedCaches: SubmissionCache[] = [];
		for (const [teamId, judgeGroupId] of assignedGroupByTeam) {
			const rows = (await tx
				.update(judgeGroupsSubmissionsCache)
				.set({ judgeGroupId })
				.where(and(eq(judgeGroupsSubmissionsCache.teamId, teamId), ne(judgeGroupsSubmissionsCache.judgeGroupId, judgeGroupId)))
				.returning()) satisfies SubmissionCache[];
			movedCaches.push(...rows);
		}

		// Use for loop instead of bulk insert/delete to avoid SQLite error
		// See: https://github.com/drizzle-team/drizzle-orm/issues/2479
		const allJudgeGroups = await tx.select().from(judgeGroups);
		for (const v of allJudgeGroups) {
			if (!values.some((v2) => v2.id === v.id)) {
				await tx.delete(judgeGroups).where(eq(judgeGroups.id, v.id));
			}
		}

		const assignedTeams = values.flatMap((v) => v.assignedTeams.map((t) => ({ judgeGroupId: v.id, teamId: t })));

		await tx.delete(judgeGroupsAssignedTeams);

		for (let i = 0; i < assignedTeams.length; i++) {
			await tx.insert(judgeGroupsAssignedTeams).values({ ...assignedTeams[i], order: i });
		}

		return movedCaches;
	}

	return transaction(db, async (tx) => {
		const [previous] = await tx.delete(metadata).returning({ notebookSubmissionMethod: metadata.notebookSubmissionMethod });
		await tx.insert(metadata).values({ ...essentialData, updatedAt: new Date() });
		await updateInsertAndDeleteAwards(tx, essentialData.awards);
		await updateInsertAndDeleteTeams(tx, essentialData.teamInfos);
		const movedCaches = await updateInsertAndDeleteJudgeGroups(tx, essentialData.judgeGroups);
		if (previous) {
			await reconcileNotebookStatusesForMethodChange(tx, previous.notebookSubmissionMethod, essentialData.notebookSubmissionMethod);
		}
		return movedCaches;
	});
}

export function buildEssentialRoute(w: WRPCRootObject<object, ServerContext, Record<string, never>>) {
	return {
		reassignTeam: w.procedure.input(ReassignTeamInputSchema).mutation(async ({ ctx, input, session }) => {
			if (ctx.auth.isAuthenticated()) {
				assertAuthenticatedJudgeAdvisor(ctx.auth);
			}

			await ctx.limits.consumeWriteBudget(2);
			const result = await reassignTeam(ctx.db, input.teamId, input.toJudgeGroupId);
			broadcastReassignUpdate(ctx.db, session, result);
		}),
		renameJudgeGroup: w.procedure.input(RenameJudgeGroupInputSchema).mutation(async ({ ctx, input, session }) => {
			if (ctx.auth.isAuthenticated()) {
				assertAuthenticatedJudgeAdvisor(ctx.auth);
			}

			await ctx.limits.consumeWriteBudget(1);
			const result = await renameJudgeGroup(ctx.db, input.id, input.name);
			if (result === 'missing') {
				throw new WRPCError('Judge group not found');
			}
			if (result !== 'updated') {
				return;
			}

			getRoomState(ctx.db).then((message) => {
				session.broadcast<ClientRouter>().onEventSetupUpdate.notify(message);
			});
		}),
		createJudgeGroup: w.procedure.input(RenameJudgeGroupInputSchema).mutation(async ({ ctx, input, session }) => {
			if (ctx.auth.isAuthenticated()) {
				assertAuthenticatedJudgeAdvisor(ctx.auth);
			}

			await ctx.limits.consumeWriteBudget(2);
			await assertJudgeGroupCanBeSaved(ctx.db, input.id);
			await upsertJudgeGroup(ctx.db, input.id, input.name);

			getRoomState(ctx.db).then((message) => {
				session.broadcast<ClientRouter>().onEventSetupUpdate.notify(message);
			});
		}),
		updateEssentialData: w.procedure.input(EssentialDataSchema).mutation(async ({ ctx, input, session }) => {
			const wasAccessControlEnabled = await ctx.network.isAccessControlEnabled();
			if (wasAccessControlEnabled) {
				assertAuthenticatedJudgeAdvisor(ctx.auth);
			}

			const accessControlToggled = wasAccessControlEnabled !== input.accessControlEnabled;
			const turningOnAuthentication =
				accessControlToggled && input.accessControlEnabled
					? {
							isAccessControlled: true as const,
							authToken: generateAuthToken(),
							role: 'judge_advisor' as const
						}
					: undefined;

			// Charge before the client stores a new token. A rejection leaves the saved permit unchanged.
			await ctx.limits.consumeWriteBudget(Math.max(1, 2 + input.awards.length + input.teamInfos.length + input.judgeGroups.length));

			if (turningOnAuthentication) {
				// If this ACK fails, leave the AC flag and attachment unchanged.
				await session
					.getClient<ClientRouter>(session.currentClient.clientId)
					.onClientAuthenticationChange.mutation(turningOnAuthentication);
			} else if (accessControlToggled) {
				// If this ACK fails, leave the AC flag and attachment unchanged.
				await session
					.getClient<ClientRouter>(session.currentClient.clientId)
					.onClientAuthenticationChange.mutation(uncontrolledAuthentication);
			}

			if (accessControlToggled) {
				if (turningOnAuthentication) {
					await upsertJudgeAdvisorAuthToken(ctx.db, turningOnAuthentication.authToken);
					ctx.auth.setAuthentication(turningOnAuthentication);
				} else {
					ctx.auth.setAuthentication(uncontrolledAuthentication);
				}

				// SAFETY: Must kick every other client when AC toggles.
				// With AC on, authorizeConnect only accepts controlled attachments, and DO
				// single-concurrency means no reconnect can slip in before the flag is written
				// below. Mutations then trust that uncontrolled sockets cannot exist while AC
				// is on (no per-mutation requireAuthenticated). Do not remove or narrow this kick.
				await ctx.network.kickOtherClients(session.currentClient.clientId);
				// Always broadcast: already-offline kicks do not get a webSocketClose update.
				broadcastDeviceListUpdate(ctx, session);
			}

			const movedCaches = await updateEssentialData(ctx.db, input);
			if (movedCaches.length > 0) {
				void broadcastTopic(ctx.db, 'submissions', session, async (client) => client.onSubmissionCacheUpdate.notify(movedCaches));
			}

			// Do not wait for the broadcast to complete
			getRoomState(ctx.db).then((message) => {
				session.broadcast<ClientRouter>().onEventSetupUpdate.notify(message);
			});
		})
	};
}
