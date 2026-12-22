import { eq } from 'drizzle-orm';
import { AWARDS_READ_SCOPE, AWARDS_WRITE_SCOPE } from '@judgesroom.com/protocol/src/api-scope';
import type { Award, AwardType, Grade, Program } from '@judgesroom.com/protocol/src/award';
import { getEventGrades, type EventGradeLevel } from '@judgesroom.com/protocol/src/event';
import { resolveJudgeGuideVersion, type JudgeGuideVersion } from '@judgesroom.com/protocol/src/judge-guide';
import {
	categorizeAwards,
	collapseAwardsForApi,
	expandExcellenceOrDesignAward,
	findOfficialAwardTemplate,
	isGradeSpecificExcellenceOrDesign,
	isOfficialAwardName,
	officialAwardFromTemplate
} from '@judgesroom.com/protocol/src/official-awards';
import {
	AwardsResponseSchema,
	CustomAwardWriteSchema,
	OfficialAwardWriteSchema,
	ReplaceAwardsRequestSchema,
	type AwardApiError,
	type AwardsResponse,
	type AwardWrite,
	type CustomAwardWrite,
	type OfficialAwardWrite
} from '@judgesroom.com/protocol/src/room-api';
import { findApiKeyByKeyId, markApiKeyUsed } from '../api-keys-store';
import { awards, metadata } from '../db/schema';
import { getAwards, getRoomState } from '../routes/essential';
import type { DatabaseOrTransaction, ServerContext } from '../server-router';
import { transaction } from '../utils';

function unauthorized(): Response {
	return new Response('Unauthorized', { status: 401 });
}

function invalid(error: AwardApiError['error']): Response {
	return Response.json({ error } satisfies AwardApiError, { status: 400 });
}

type RoomAwardContext = {
	program: Program;
	eventGradeLevel: EventGradeLevel;
	grades: Grade[];
	judgeGuideVersion: JudgeGuideVersion;
};

async function loadRoomAwardContext(db: DatabaseOrTransaction): Promise<RoomAwardContext | null> {
	const [event] = await db
		.select({
			program: metadata.program,
			eventGradeLevel: metadata.eventGradeLevel,
			judgeGuideVersion: metadata.judgeGuideVersion
		})
		.from(metadata)
		.limit(1);
	if (!event) {
		return null;
	}
	return {
		program: event.program,
		eventGradeLevel: event.eventGradeLevel,
		grades: getEventGrades(event.program, event.eventGradeLevel),
		judgeGuideVersion: resolveJudgeGuideVersion(event.judgeGuideVersion)
	};
}

async function loadAwardsResponse(db: DatabaseOrTransaction): Promise<AwardsResponse | null> {
	const room = await loadRoomAwardContext(db);
	if (!room) {
		return null;
	}
	const stored = await getAwards(db);
	return AwardsResponseSchema.parse(
		categorizeAwards(collapseAwardsForApi(stored, room.program, room.eventGradeLevel, room.judgeGuideVersion))
	);
}

async function broadcastRoomState(ctx: ServerContext): Promise<void> {
	const message = await getRoomState(ctx.db);
	ctx.network.broadcastNotification({ kind: 'notification', path: 'onEventSetupUpdate', input: message });
}

function isOfficialWrite(value: AwardWrite): value is OfficialAwardWrite {
	return OfficialAwardWriteSchema.safeParse(value).success;
}

function isCustomWrite(value: AwardWrite): value is CustomAwardWrite {
	return CustomAwardWriteSchema.safeParse(value).success;
}

function excellenceOrDesignWinnersCountAllowed(winnersCount: number, grades: Grade[]): boolean {
	if (grades.length > 1) {
		return winnersCount === 1 || winnersCount === 2;
	}
	return winnersCount === 1;
}

function gradesAreEventSubset(acceptedGrades: Grade[], eventGrades: Grade[]): boolean {
	return acceptedGrades.length > 0 && acceptedGrades.every((grade) => eventGrades.includes(grade));
}

function awardsEqual(left: readonly Award[], right: readonly Award[]): boolean {
	return JSON.stringify(left) === JSON.stringify(right);
}

async function replaceStoredAwards(db: DatabaseOrTransaction, values: Award[]): Promise<void> {
	const valuesInDB = values.map((value, position) => ({ ...value, position }));
	await transaction(db, async (tx) => {
		const current = await tx.select().from(awards);
		for (const row of current) {
			if (!valuesInDB.some((value) => value.name === row.name)) {
				await tx.delete(awards).where(eq(awards.name, row.name));
			}
		}
		for (const value of valuesInDB) {
			await tx
				.insert(awards)
				.values(value)
				.onConflictDoUpdate({
					target: [awards.name],
					set: {
						type: value.type,
						acceptedGrades: value.acceptedGrades,
						winnersCount: value.winnersCount,
						requireNotebook: value.requireNotebook,
						requireTeamInterview: value.requireTeamInterview,
						position: value.position
					}
				});
		}
	});
}

type ResolvedWrite =
	| { ok: true; awards: Award[] }
	| { ok: false; error: AwardApiError['error'] };

function resolveCategory(
	entries: AwardWrite[],
	type: AwardType,
	room: RoomAwardContext,
	existingByName: Map<string, Award>
): ResolvedWrite {
	const resolved: Award[] = [];

	for (const entry of entries) {
		if (isGradeSpecificExcellenceOrDesign(entry.name)) {
			return { ok: false, error: 'invalid_request' };
		}

		const existing = existingByName.get(entry.name);
		if (existing && existing.type !== type) {
			return { ok: false, error: 'award_type_locked' };
		}

		if (isOfficialAwardName(room.program, room.grades, entry.name)) {
			if (!isOfficialWrite(entry)) {
				return { ok: false, error: 'invalid_request' };
			}
			if (entry.name === 'Excellence Award' || entry.name === 'Design Award') {
				if (!excellenceOrDesignWinnersCountAllowed(entry.winnersCount, room.grades)) {
					return { ok: false, error: 'invalid_request' };
				}
				const expanded = expandExcellenceOrDesignAward(
					entry.name === 'Excellence Award' ? 'excellence' : 'design',
					entry.winnersCount,
					room.program,
					room.eventGradeLevel,
					room.judgeGuideVersion
				);
				if (expanded.length === 0) {
					return { ok: false, error: 'award_not_available' };
				}
				resolved.push(...expanded);
				continue;
			}

			const template = findOfficialAwardTemplate(room.program, room.grades, entry.name, room.judgeGuideVersion);
			if (!template) {
				return { ok: false, error: 'award_not_available' };
			}
			if (template.type !== type) {
				return { ok: false, error: 'award_type_locked' };
			}
			resolved.push(officialAwardFromTemplate(template, entry.winnersCount));
			continue;
		}

		if (!isCustomWrite(entry)) {
			return { ok: false, error: 'invalid_request' };
		}
		if (!gradesAreEventSubset(entry.acceptedGrades, room.grades)) {
			return { ok: false, error: 'invalid_request' };
		}
		resolved.push({
			name: entry.name,
			type,
			acceptedGrades: entry.acceptedGrades,
			winnersCount: entry.winnersCount,
			requireNotebook: entry.requireNotebook,
			requireTeamInterview: entry.requireTeamInterview
		});
	}

	return { ok: true, awards: resolved };
}

function validateReplaceRequest(
	body: unknown,
	room: RoomAwardContext,
	existing: Award[]
): ResolvedWrite {
	const parsed = ReplaceAwardsRequestSchema.safeParse(body);
	if (!parsed.success) {
		return { ok: false, error: 'invalid_request' };
	}

	const judged = parsed.data.judged_awards;
	if (judged[0]?.name !== 'Excellence Award' || judged[1]?.name !== 'Design Award') {
		return { ok: false, error: 'required_award' };
	}

	const names = [
		...parsed.data.performance_awards,
		...parsed.data.judged_awards,
		...parsed.data.volunteer_nominated_awards
	].map((award) => award.name);
	if (new Set(names).size !== names.length) {
		return { ok: false, error: 'invalid_request' };
	}

	const existingByName = new Map(existing.map((award) => [award.name, award]));
	const collapsedExisting = collapseAwardsForApi(existing, room.program, room.eventGradeLevel, room.judgeGuideVersion);
	for (const award of collapsedExisting) {
		existingByName.set(award.name, award);
	}

	const performance = resolveCategory(parsed.data.performance_awards, 'performance', room, existingByName);
	if (!performance.ok) {
		return performance;
	}
	const judgedResolved = resolveCategory(parsed.data.judged_awards, 'judged', room, existingByName);
	if (!judgedResolved.ok) {
		return judgedResolved;
	}
	const volunteer = resolveCategory(parsed.data.volunteer_nominated_awards, 'volunteer_nominated', room, existingByName);
	if (!volunteer.ok) {
		return volunteer;
	}

	return { ok: true, awards: [...performance.awards, ...judgedResolved.awards, ...volunteer.awards] };
}

/** Look up the key, require awards:read, and return the categorized award list. */
export async function readAwards(db: DatabaseOrTransaction, keyIdHex: string): Promise<AwardsResponse | null> {
	const key = await findApiKeyByKeyId(db, keyIdHex);
	if (!key || !key.scopes.includes(AWARDS_READ_SCOPE)) {
		return null;
	}

	const body = await loadAwardsResponse(db);
	if (!body) {
		return null;
	}

	await markApiKeyUsed(db, key.id);
	return body;
}

/** Replace the room award list. Official awards keep catalog fields. Custom awards may update grades and requirements. */
export async function replaceAwardsForApi(ctx: ServerContext, keyIdHex: string, body: unknown): Promise<Response> {
	const key = await findApiKeyByKeyId(ctx.db, keyIdHex);
	if (!key || !key.scopes.includes(AWARDS_WRITE_SCOPE)) {
		return unauthorized();
	}

	const room = await loadRoomAwardContext(ctx.db);
	if (!room) {
		return unauthorized();
	}

	const existing = await getAwards(ctx.db);
	const resolved = validateReplaceRequest(body, room, existing);
	if (!resolved.ok) {
		return invalid(resolved.error);
	}

	if (!awardsEqual(existing, resolved.awards)) {
		await replaceStoredAwards(ctx.db, resolved.awards);
		await broadcastRoomState(ctx);
	}

	await markApiKeyUsed(ctx.db, key.id);
	const response = await loadAwardsResponse(ctx.db);
	if (!response) {
		return unauthorized();
	}
	return Response.json(response);
}
