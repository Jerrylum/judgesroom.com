import { asc } from 'drizzle-orm';
import { EVENT_READ_SCOPE, TEAMS_READ_SCOPE } from '@judgesroom.com/protocol/src/api-scope';
import type { EventResponse, TeamsResponse } from '@judgesroom.com/protocol/src/room-api';
import { findApiKeyByKeyId, markApiKeyUsed } from './api-keys-store';
import { metadata, teams } from './db/schema';
import type { DatabaseOrTransaction } from './server-router';

/** Look up the key, require event:read, and return the public event identity. */
export async function readEvent(db: DatabaseOrTransaction, keyIdHex: string): Promise<EventResponse | null> {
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
export async function readTeams(db: DatabaseOrTransaction, keyIdHex: string): Promise<TeamsResponse | null> {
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
