import { asc } from 'drizzle-orm';
import { TEAMS_READ_SCOPE } from '@judgesroom.com/protocol/src/api-scope';
import type { TeamsResponse } from '@judgesroom.com/protocol/src/room-api';
import { findApiKeyByKeyId, markApiKeyUsed } from '../api-keys-store';
import { teams } from '../db/schema';
import type { DatabaseOrTransaction } from '../server-router';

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
