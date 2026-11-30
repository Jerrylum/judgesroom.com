import type { DatabaseOrTransaction, ServerContext } from '../server-router';
import z from 'zod';
import {
	AwardNominationSchema,
	AwardRankingsFullUpdateSchema,
	EngineeringNotebookRubricSchema,
	SubmissionCacheSchema,
	TeamInterviewRubricSchema,
	sumInterviewRubric,
	sumNotebookRubric
} from '@judgesroom.com/protocol/src/rubric';
import type {
	AwardNomination,
	AwardRankingsFullUpdate,
	EngineeringNotebookRubric,
	SubmissionCache,
	TeamInterviewRubric
} from '@judgesroom.com/protocol/src/rubric';
import { eq, desc, and, asc } from 'drizzle-orm';
import {
	awardNoWinners,
	awardRankings,
	engineeringNotebookRubrics,
	finalAwardNominations,
	judgeGroupsReviewedTeams,
	judgeGroupsSubmissionsCache,
	teamInterviewRubrics,
	metadata
} from '../db/schema';
import { assertAuthorship } from '../access/tokens';
import { WRPCError, type RouterBroadcastProxy, type WRPCRootObject } from '@jerrylum/wrpc/server';
import { AwardNameSchema, isExcellenceAward } from '@judgesroom.com/protocol/src/award';
import { type JudgingStep } from '@judgesroom.com/protocol/src/judging';
import { RankSchema } from '@judgesroom.com/protocol/src/rubric';
import { broadcastJudgeGroupTopic, subscribeJudgeGroupTopic, unsubscribeTopic } from './subscriptions';
import { transaction } from '../utils';
import { getAwards } from './essential';
import type { ClientRouter } from '../client-router';

/** Conflict update skipped (setWhere false) → not the same author. */
function requireAuthoredUpsert<T>(row: T | undefined): T {
	if (!row) {
		throw new WRPCError('You can only edit rubrics you authored');
	}
	return row;
}

export async function getAwardRankings(db: DatabaseOrTransaction, judgeGroupId: string): Promise<AwardRankingsFullUpdate> {
	const { judgedAwards, rankingsData } = await transaction(db, async (tx) => {
		const judgedAwards = (await getAwards(tx, 'judged')).map((award) => award.name).filter((award) => !isExcellenceAward(award));
		const rankingsData = await tx.select().from(awardRankings).where(eq(awardRankings.judgeGroupId, judgeGroupId));
		return { judgedAwards, rankingsData };
	});

	const allTeams = rankingsData.map((ranking) => ranking.teamId);

	const rankings = allTeams.reduce(
		(acc, teamId) => {
			acc[teamId] = new Array(judgedAwards.length).fill(0);
			return acc;
		},
		{} as Record<string, number[]>
	);

	for (const ranking of rankingsData) {
		rankings[ranking.teamId][judgedAwards.indexOf(ranking.awardName)] = ranking.ranking;
	}

	const rtn: AwardRankingsFullUpdate = {
		judgeGroupId,
		judgedAwards,
		rankings
	};
	return rtn;
}

export async function getReviewedTeams(db: DatabaseOrTransaction, judgeGroupId: string): Promise<string[]> {
	const result = await db.select().from(judgeGroupsReviewedTeams).where(eq(judgeGroupsReviewedTeams.judgeGroupId, judgeGroupId));
	return result.map((row) => row.teamId);
}

export async function addReviewedTeam(db: DatabaseOrTransaction, judgeGroupId: string, teamId: string): Promise<boolean> {
	const result = await db.insert(judgeGroupsReviewedTeams).values({ judgeGroupId, teamId }).onConflictDoNothing().returning();
	return result.length > 0;
}

export async function getSubmissionCaches(db: DatabaseOrTransaction, judgeGroupId: string): Promise<SubmissionCache[]> {
	const result = await db.select().from(judgeGroupsSubmissionsCache).where(eq(judgeGroupsSubmissionsCache.judgeGroupId, judgeGroupId));
	return result;
}

export async function getFinalAwardNominations(tx: DatabaseOrTransaction): Promise<Record<string, AwardNomination[]>> {
	const result = await tx.select().from(finalAwardNominations);
	const rtn = {} as Record<string, AwardNomination[]>;
	for (const row of result) {
		if (!rtn[row.awardName]) {
			rtn[row.awardName] = [];
		}
		rtn[row.awardName].push({ teamId: row.teamId, judgeGroupId: row.judgeGroupId });
	}
	return rtn;
}

export async function getFinalAwardNominationsForAward(tx: DatabaseOrTransaction, awardName: string): Promise<AwardNomination[]> {
	const result = await tx
		.select({ teamId: finalAwardNominations.teamId, judgeGroupId: finalAwardNominations.judgeGroupId })
		.from(finalAwardNominations)
		.where(eq(finalAwardNominations.awardName, awardName))
		.orderBy(asc(finalAwardNominations.ranking));
	return result;
}

export async function getAwardNoWinners(tx: DatabaseOrTransaction): Promise<string[]> {
	const rows = await tx.select({ awardName: awardNoWinners.awardName }).from(awardNoWinners).orderBy(asc(awardNoWinners.awardName));
	return rows.map((row) => row.awardName);
}

export function broadcastFinalAwardNominationsUpdate(
	tx: DatabaseOrTransaction,
	awardName: string,
	broadcast: RouterBroadcastProxy<ClientRouter>
) {
	getFinalAwardNominationsForAward(tx, awardName).then((nominations) => {
		broadcast.onFinalAwardNominationsUpdate.notify({ awardName, nominations });
	});
}

const FinalAwardRankingUpdateSchema = z.object({
	awardName: AwardNameSchema,
	nominations: z.array(AwardNominationSchema)
});

async function replaceFinalAwardNominations(tx: DatabaseOrTransaction, awardName: string, nominations: AwardNomination[]) {
	await tx.delete(finalAwardNominations).where(eq(finalAwardNominations.awardName, awardName));
	for (let i = 0; i < nominations.length; i++) {
		await tx.insert(finalAwardNominations).values({
			awardName,
			ranking: i,
			teamId: nominations[i].teamId,
			judgeGroupId: nominations[i].judgeGroupId
		});
	}
}

async function setJudgingStep(ctx: ServerContext, broadcast: RouterBroadcastProxy<ClientRouter>, step: JudgingStep): Promise<void> {
	await ctx.limits.consumeWriteBudget(1);
	await ctx.db.update(metadata).set({ judgingStep: step });
	broadcast.onJudgingStepUpdate.notify(step);
}

export function buildJudgingRoute(w: WRPCRootObject<object, ServerContext, Record<string, never>>) {
	return {
		completeEngineeringNotebookRubric: w.procedure
			.input(
				z.object({
					judgeGroupId: z.uuidv4(),
					submission: EngineeringNotebookRubricSchema
				})
			)
			.mutation(async ({ ctx, input, session }) => {
				assertAuthorship(ctx.auth, input.submission.judgeId);

				await ctx.limits.consumeWriteBudget(3);
				// insert or update (setWhere keeps judgeId sticky / blocks foreign overwrite)
				const { submissionCache, isReviewedNewTeam } = await transaction(ctx.db, async (tx) => {
					requireAuthoredUpsert(
						(
							await tx
								.insert(engineeringNotebookRubrics)
								.values(input.submission)
								.onConflictDoUpdate({
									target: [engineeringNotebookRubrics.id],
									setWhere: eq(engineeringNotebookRubrics.judgeId, input.submission.judgeId),
									set: input.submission
								})
								.returning()
						)[0]
					);

					const submissionCache = (
						await tx
							.insert(judgeGroupsSubmissionsCache)
							.values({
								judgeGroupId: input.judgeGroupId,
								teamId: input.submission.teamId,
								judgeId: input.submission.judgeId,
								timestamp: input.submission.timestamp,
								enrId: input.submission.id,
								tiId: null,
								tnId: null,
								score: sumNotebookRubric(input.submission.rubric)
							})
							.onConflictDoUpdate({
								target: [judgeGroupsSubmissionsCache.enrId, judgeGroupsSubmissionsCache.tiId, judgeGroupsSubmissionsCache.tnId],
								set: {
									judgeGroupId: input.judgeGroupId,
									teamId: input.submission.teamId,
									judgeId: input.submission.judgeId,
									timestamp: input.submission.timestamp,
									score: sumNotebookRubric(input.submission.rubric)
								}
							})
							.returning()
					)[0];

					const isReviewedNewTeam = await addReviewedTeam(tx, input.judgeGroupId, input.submission.teamId);
					return { submissionCache, isReviewedNewTeam };
				});
				// Do not wait for the broadcast to complete
				broadcastJudgeGroupTopic(ctx.db, input.judgeGroupId, 'submissions', session, async (client) =>
					client.onSubmissionCacheUpdate.notify([submissionCache])
				);
				if (isReviewedNewTeam) {
					// Do not wait for the broadcast to complete
					broadcastJudgeGroupTopic(ctx.db, input.judgeGroupId, 'reviewedTeams', session, async (client) =>
						client.onReviewedTeamsUpdate.notify({ judgeGroupId: input.judgeGroupId, teamId: input.submission.teamId })
					);
				}
			}),

		getEngineeringNotebookRubrics: w.procedure
			.input(z.object({ id: z.uuidv4() }))
			.output(EngineeringNotebookRubricSchema)
			.query(async ({ ctx, input }) => {
				await ctx.limits.consumeReadBudget(1);
				const result = await ctx.db.select().from(engineeringNotebookRubrics).where(eq(engineeringNotebookRubrics.id, input.id));
				return result[0] as EngineeringNotebookRubric;
			}),

		completeTeamInterviewRubric: w.procedure
			.input(
				z.object({
					judgeGroupId: z.uuidv4(),
					submission: TeamInterviewRubricSchema
				})
			)
			.mutation(async ({ ctx, input, session }) => {
				assertAuthorship(ctx.auth, input.submission.judgeId);

				await ctx.limits.consumeWriteBudget(3);
				const { submissionCache, isReviewedNewTeam } = await transaction(ctx.db, async (tx) => {
					requireAuthoredUpsert(
						(
							await tx
								.insert(teamInterviewRubrics)
								.values(input.submission)
								.onConflictDoUpdate({
									target: [teamInterviewRubrics.id],
									setWhere: eq(teamInterviewRubrics.judgeId, input.submission.judgeId),
									set: input.submission
								})
								.returning()
						)[0]
					);
					const submissionCache = (
						await tx
							.insert(judgeGroupsSubmissionsCache)
							.values({
								judgeGroupId: input.judgeGroupId,
								teamId: input.submission.teamId,
								judgeId: input.submission.judgeId,
								timestamp: input.submission.timestamp,
								enrId: null,
								tiId: input.submission.id,
								tnId: null,
								score: sumInterviewRubric(input.submission.rubric)
							})
							.onConflictDoUpdate({
								target: [judgeGroupsSubmissionsCache.enrId, judgeGroupsSubmissionsCache.tiId, judgeGroupsSubmissionsCache.tnId],
								set: {
									judgeGroupId: input.judgeGroupId,
									teamId: input.submission.teamId,
									judgeId: input.submission.judgeId,
									timestamp: input.submission.timestamp,
									score: sumInterviewRubric(input.submission.rubric)
								}
							})
							.returning()
					)[0];
					const isReviewedNewTeam = await addReviewedTeam(tx, input.judgeGroupId, input.submission.teamId);
					return { submissionCache, isReviewedNewTeam };
				});
				// Do not wait for the broadcast to complete
				broadcastJudgeGroupTopic(ctx.db, input.judgeGroupId, 'submissions', session, async (client) =>
					client.onSubmissionCacheUpdate.notify([submissionCache])
				);
				if (isReviewedNewTeam) {
					// Do not wait for the broadcast to complete
					broadcastJudgeGroupTopic(ctx.db, input.judgeGroupId, 'reviewedTeams', session, async (client) =>
						client.onReviewedTeamsUpdate.notify({ judgeGroupId: input.judgeGroupId, teamId: input.submission.teamId })
					);
				}
			}),

		getTeamInterviewRubrics: w.procedure
			.input(z.object({ id: z.uuidv4() }))
			.output(TeamInterviewRubricSchema)
			.query(async ({ ctx, input }) => {
				await ctx.limits.consumeReadBudget(1);
				const result = await ctx.db.select().from(teamInterviewRubrics).where(eq(teamInterviewRubrics.id, input.id));
				return result[0] as TeamInterviewRubric;
			}),

		subscribeReviewedTeams: w.procedure
			.input(z.object({ judgeGroupIds: z.array(z.uuidv4()), exclusive: z.boolean() }))
			.output(z.array(z.object({ judgeGroupId: z.uuidv4(), teamIds: z.array(z.uuidv4()) })))
			.mutation(async ({ ctx, input, session }) => {
				await ctx.limits.consumeWriteBudget(1 + input.judgeGroupIds.length);
				return transaction(ctx.db, async (tx) => {
					const judgeGroupIds = await subscribeJudgeGroupTopic(
						tx,
						session.currentClient.clientId,
						input.judgeGroupIds,
						'reviewedTeams',
						input.exclusive
					);
					return Promise.all(
						judgeGroupIds.map(async (judgeGroupId) => ({
							judgeGroupId,
							teamIds: await getReviewedTeams(tx, judgeGroupId)
						}))
					);
				});
			}),

		unsubscribeReviewedTeams: w.procedure.notify(async ({ ctx, session }) => {
			await unsubscribeTopic(ctx.db, session.currentClient.clientId, 'reviewedTeams');
		}),

		updateAwardRanking: w.procedure
			.input(z.object({ judgeGroupId: z.uuidv4(), teamId: z.uuidv4(), awardName: AwardNameSchema, ranking: RankSchema }))
			.mutation(async ({ ctx, input, session }) => {
				await ctx.limits.consumeWriteBudget(1);
				// insert or update
				await ctx.db
					.insert(awardRankings)
					.values(input)
					.onConflictDoUpdate({
						target: [awardRankings.judgeGroupId, awardRankings.awardName, awardRankings.teamId],
						set: input
					});

				broadcastJudgeGroupTopic(ctx.db, input.judgeGroupId, 'awardRankings', session, async (client) =>
					client.onAwardRankingsUpdate.notify(input)
				);
			}),

		subscribeAwardRankings: w.procedure
			.input(z.object({ judgeGroupIds: z.array(z.uuidv4()), exclusive: z.boolean() }))
			.output(z.array(AwardRankingsFullUpdateSchema))
			.mutation(async ({ ctx, input, session }) => {
				await ctx.limits.consumeWriteBudget(1 + input.judgeGroupIds.length);
				return transaction(ctx.db, async (tx) => {
					const judgeGroupIds = await subscribeJudgeGroupTopic(
						tx,
						session.currentClient.clientId,
						input.judgeGroupIds,
						'awardRankings',
						input.exclusive
					);
					return Promise.all(judgeGroupIds.map((judgeGroupId) => getAwardRankings(tx, judgeGroupId)));
				});
			}),

		unsubscribeAwardRankings: w.procedure.notify(async ({ ctx, session }) => {
			await unsubscribeTopic(ctx.db, session.currentClient.clientId, 'awardRankings');
		}),

		subscribeSubmissionCaches: w.procedure
			.input(z.object({ judgeGroupIds: z.array(z.uuidv4()), exclusive: z.boolean() }))
			.output(z.array(SubmissionCacheSchema))
			.mutation(async ({ ctx, input, session }) => {
				await ctx.limits.consumeWriteBudget(1 + input.judgeGroupIds.length);
				return transaction(ctx.db, async (tx) => {
					const judgeGroupIds = await subscribeJudgeGroupTopic(
						tx,
						session.currentClient.clientId,
						input.judgeGroupIds,
						'submissions',
						input.exclusive
					);
					return Promise.all(judgeGroupIds.map((judgeGroupId) => getSubmissionCaches(tx, judgeGroupId))).then((submissionCaches) => {
						return submissionCaches.flat();
					});
				});
			}),

		unsubscribeSubmissionCaches: w.procedure.notify(async ({ ctx, session }) => {
			await unsubscribeTopic(ctx.db, session.currentClient.clientId, 'submissions');
		}),

		nominateFinalAward: w.procedure
			.input(z.object({ awardName: AwardNameSchema, teamId: z.uuidv4(), judgeGroupId: z.uuidv4().nullable() }))
			.mutation(async ({ ctx, input, session }) => {
				await ctx.limits.consumeWriteBudget(1);
				await transaction(ctx.db, async (tx) => {
					const lastRanking =
						(
							await tx
								.select({ ranking: finalAwardNominations.ranking })
								.from(finalAwardNominations)
								.where(eq(finalAwardNominations.awardName, input.awardName))
								.orderBy(desc(finalAwardNominations.ranking))
								.limit(1)
						)[0]?.ranking ?? -1;
					await tx
						.insert(finalAwardNominations)
						.values({ ...input, ranking: lastRanking + 1 })
						.onConflictDoNothing();
				});

				// Do not wait for the broadcast to complete
				broadcastFinalAwardNominationsUpdate(ctx.db, input.awardName, session.broadcast<ClientRouter>());
			}),

		removeFromFinalAwardNominations: w.procedure
			.input(z.object({ awardName: AwardNameSchema, teamId: z.uuidv4() }))
			.mutation(async ({ ctx, input, session }) => {
				await ctx.limits.consumeWriteBudget(1);
				await transaction(ctx.db, async (tx) => {
					await tx
						.delete(finalAwardNominations)
						.where(and(eq(finalAwardNominations.awardName, input.awardName), eq(finalAwardNominations.teamId, input.teamId)));
				});

				// Do not wait for the broadcast to complete
				broadcastFinalAwardNominationsUpdate(ctx.db, input.awardName, session.broadcast<ClientRouter>());
			}),

		updateFinalRankings: w.procedure.input(FinalAwardRankingUpdateSchema).mutation(async ({ ctx, input, session }) => {
			await ctx.limits.consumeWriteBudget(1 + input.nominations.length);
			await transaction(ctx.db, async (tx) => {
				await replaceFinalAwardNominations(tx, input.awardName, input.nominations);
			});

			// Do not wait for the broadcast to complete
			broadcastFinalAwardNominationsUpdate(ctx.db, input.awardName, session.broadcast<ClientRouter>());
		}),

		// One transaction so a move cannot remain on the target award after the source update fails.
		// The higher limit also covers filling every configured performance award at once.
		updateFinalRankingsBatch: w.procedure
			.input(z.object({ rankings: z.array(FinalAwardRankingUpdateSchema).min(1).max(32) }))
			.mutation(async ({ ctx, input, session }) => {
				const awardNames = input.rankings.map((ranking) => ranking.awardName);
				if (new Set(awardNames).size !== awardNames.length) {
					throw new WRPCError('Each award can only be updated once');
				}

				const weight = input.rankings.reduce((sum, ranking) => sum + 1 + ranking.nominations.length, 0);
				await ctx.limits.consumeWriteBudget(Math.max(1, weight));

				await transaction(ctx.db, async (tx) => {
					for (const ranking of input.rankings) {
						await replaceFinalAwardNominations(tx, ranking.awardName, ranking.nominations);
					}
				});

				for (const ranking of input.rankings) {
					broadcastFinalAwardNominationsUpdate(ctx.db, ranking.awardName, session.broadcast<ClientRouter>());
				}
			}),

		setAwardNoWinner: w.procedure
			.input(z.object({ awardName: AwardNameSchema, noWinner: z.boolean() }))
			.mutation(async ({ ctx, input, session }) => {
				await ctx.limits.consumeWriteBudget(1);
				await transaction(ctx.db, async (tx) => {
					if (input.noWinner) {
						await tx.insert(awardNoWinners).values({ awardName: input.awardName }).onConflictDoNothing();
					} else {
						await tx.delete(awardNoWinners).where(eq(awardNoWinners.awardName, input.awardName));
					}
				});

				session.broadcast<ClientRouter>().onAwardNoWinnerUpdate.notify({
					awardName: input.awardName,
					noWinner: input.noWinner
				});
			}),

		startAwardDeliberation: w.procedure.mutation(async ({ ctx, session }) => {
			await ctx.limits.consumeWriteBudget(1);
			await ctx.db.update(metadata).set({ judgingStep: 'award_deliberations' });

			session.broadcast<ClientRouter>().onAwardDeliberationStarted.notify();
		}),

		releaseWinners: w.procedure.mutation(async ({ ctx, session }) => {
			const [event] = await ctx.db.select({ judgingStep: metadata.judgingStep }).from(metadata).limit(1);
			if (event?.judgingStep !== 'award_deliberations') {
				throw new WRPCError('Award deliberation has not started');
			}
			await setJudgingStep(ctx, session.broadcast<ClientRouter>(), 'winners_released');
		}),

		recallWinners: w.procedure.mutation(async ({ ctx, session }) => {
			const [event] = await ctx.db.select({ judgingStep: metadata.judgingStep }).from(metadata).limit(1);
			if (event?.judgingStep !== 'winners_released') {
				throw new WRPCError('Winners are not released');
			}
			await setJudgingStep(ctx, session.broadcast<ClientRouter>(), 'award_deliberations');
		})
	};
}
