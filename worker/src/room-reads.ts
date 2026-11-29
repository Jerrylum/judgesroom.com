import { asc } from 'drizzle-orm';
import type { Grade, Program } from '@judgesroom.com/protocol/src/award';
import type { JudgingStep } from '@judgesroom.com/protocol/src/judging';
import { EVENT_READ_SCOPE, TEAMS_READ_SCOPE } from '@judgesroom.com/protocol/src/api-scope';
import { findApiKeyByKeyId, markApiKeyUsed } from './api-keys-store';
import { metadata, teams } from './db/schema';
import type { DatabaseOrTransaction } from './server-router';

export type EventBody = {
	eventName: string;
	program: Program;
	division: number | null;
	eventGradeLevel: 'ES Only' | 'MS Only' | 'HS Only' | 'Blended' | 'College Only';
	judgingMethod: 'assigned' | 'walk_in';
	judgingStep: JudgingStep;
	robotEventsSku: string | null;
	robotEventsEventId: number | null;
};

export type TeamBody = {
	number: string;
	name: string;
	shortName: string;
	school: string;
	city: string;
	state: string;
	country: string;
	grade: Grade;
	group: string;
	absent: boolean;
};

export type TeamsBody = {
	teams: TeamBody[];
};

/** Look up the key, require event:read, and return the public event identity. */
export async function readEvent(db: DatabaseOrTransaction, keyIdHex: string): Promise<EventBody | null> {
	const key = await findApiKeyByKeyId(db, keyIdHex);
	if (!key || !key.scopes.includes(EVENT_READ_SCOPE)) {
		return null;
	}

	const [event] = await db
		.select({
			eventName: metadata.eventName,
			program: metadata.program,
			division: metadata.divisionId,
			eventGradeLevel: metadata.eventGradeLevel,
			judgingMethod: metadata.judgingMethod,
			judgingStep: metadata.judgingStep,
			robotEventsSku: metadata.robotEventsSku,
			robotEventsEventId: metadata.robotEventsEventId
		})
		.from(metadata)
		.limit(1);
	if (!event) {
		return null;
	}

	await markApiKeyUsed(db, key.id);
	return event;
}

/** Look up the key, require teams:read, and return the public team directory. */
export async function readTeams(db: DatabaseOrTransaction, keyIdHex: string): Promise<TeamsBody | null> {
	const key = await findApiKeyByKeyId(db, keyIdHex);
	if (!key || !key.scopes.includes(TEAMS_READ_SCOPE)) {
		return null;
	}

	const rows = await db
		.select({
			number: teams.number,
			name: teams.name,
			shortName: teams.shortName,
			school: teams.school,
			city: teams.city,
			state: teams.state,
			country: teams.country,
			grade: teams.grade,
			group: teams.group,
			absent: teams.absent
		})
		.from(teams)
		.orderBy(asc(teams.number));

	await markApiKeyUsed(db, key.id);
	return { teams: rows };
}
