import { asc } from 'drizzle-orm';
import type { AwardType, Grade } from '@judgesroom.com/protocol/src/award';
import type { JudgingStep } from '@judgesroom.com/protocol/src/judging';
import { AWARD_WINNERS_READ_SCOPE } from '@judgesroom.com/protocol/src/api-scope';
import { findApiKeyByKeyId, markApiKeyUsed } from './api-keys-store';
import { awardNoWinners, awards, finalAwardNominations, metadata, teams } from './db/schema';
import type { DatabaseOrTransaction } from './server-router';
import { handleRoomApiRequest, type RoomApiNamespace } from './room-api';

export { AWARD_WINNERS_READ_SCOPE };

export type AwardWinnerTeam = {
	number: string;
	name: string;
	school: string;
	city: string;
	grade: Grade;
};

export type AwardWinnersAward = {
	name: string;
	type: AwardType;
	winners: AwardWinnerTeam[];
};

export type AwardWinnersBody = {
	eventName: string;
	division: number | null;
	judgingStep: JudgingStep;
	awards: AwardWinnersAward[];
};

type AwardRow = {
	name: string;
	type: AwardType;
	winnersCount: number;
};

type Nomination = { awardName: string; teamId: string };

/**
 * Same rules as the web app: judged awards keep one judged award per team,
 * other awards take nominations up to winnersCount, and an award with no winner is empty.
 * Award order is the room's position order. Nominations are in ranking order.
 */
export function selectAwardWinnerTeamIds(
	awardRows: readonly AwardRow[],
	nominations: readonly Nomination[],
	awardsWithNoWinner: ReadonlySet<string>
): Map<string, string[]> {
	const nominationsByAward = new Map<string, string[]>();
	for (const nomination of nominations) {
		const list = nominationsByAward.get(nomination.awardName);
		if (list) {
			list.push(nomination.teamId);
		} else {
			nominationsByAward.set(nomination.awardName, [nomination.teamId]);
		}
	}

	const winnersByAward = new Map<string, string[]>();
	const judgedWinners: string[] = [];
	for (const award of awardRows) {
		if (award.type !== 'judged') {
			continue;
		}
		if (awardsWithNoWinner.has(award.name)) {
			winnersByAward.set(award.name, []);
			continue;
		}
		const winners: string[] = [];
		for (const teamId of nominationsByAward.get(award.name) ?? []) {
			if (judgedWinners.includes(teamId)) {
				continue;
			}
			judgedWinners.push(teamId);
			winners.push(teamId);
			if (winners.length >= award.winnersCount) {
				break;
			}
		}
		winnersByAward.set(award.name, winners);
	}

	for (const award of awardRows) {
		if (award.type === 'judged') {
			continue;
		}
		if (awardsWithNoWinner.has(award.name)) {
			winnersByAward.set(award.name, []);
			continue;
		}
		const winners: string[] = [];
		for (const teamId of nominationsByAward.get(award.name) ?? []) {
			winners.push(teamId);
			if (winners.length >= award.winnersCount) {
				break;
			}
		}
		winnersByAward.set(award.name, winners);
	}

	return winnersByAward;
}

/** Look up the key, require award_winners:read, and return the current winners. */
export async function readAwardWinners(db: DatabaseOrTransaction, keyIdHex: string): Promise<AwardWinnersBody | null> {
	const key = await findApiKeyByKeyId(db, keyIdHex);
	if (!key || !key.scopes.includes(AWARD_WINNERS_READ_SCOPE)) {
		return null;
	}

	const [event] = await db
		.select({
			eventName: metadata.eventName,
			division: metadata.divisionId,
			judgingStep: metadata.judgingStep
		})
		.from(metadata)
		.limit(1);
	if (!event) {
		return null;
	}

	await markApiKeyUsed(db, key.id);

	if (event.judgingStep !== 'winners_released') {
		return {
			eventName: event.eventName,
			division: event.division,
			judgingStep: event.judgingStep,
			awards: []
		};
	}

	const awardRows = await db
		.select({ name: awards.name, type: awards.type, winnersCount: awards.winnersCount, position: awards.position })
		.from(awards)
		.orderBy(asc(awards.position));
	const nominationRows = await db
		.select({ awardName: finalAwardNominations.awardName, teamId: finalAwardNominations.teamId })
		.from(finalAwardNominations)
		.orderBy(asc(finalAwardNominations.awardName), asc(finalAwardNominations.ranking));
	const noWinnerRows = await db.select({ awardName: awardNoWinners.awardName }).from(awardNoWinners);
	const teamRows = await db
		.select({
			id: teams.id,
			number: teams.number,
			name: teams.name,
			school: teams.school,
			city: teams.city,
			grade: teams.grade
		})
		.from(teams);

	const teamsById = new Map(teamRows.map((team) => [team.id, team]));
	const winnersByAward = selectAwardWinnerTeamIds(awardRows, nominationRows, new Set(noWinnerRows.map((row) => row.awardName)));

	return {
		eventName: event.eventName,
		division: event.division,
		judgingStep: event.judgingStep,
		awards: awardRows.map((award) => ({
			name: award.name,
			type: award.type,
			winners: (winnersByAward.get(award.name) ?? []).flatMap((teamId) => {
				const team = teamsById.get(teamId);
				if (!team) {
					return [];
				}
				return [{ number: team.number, name: team.name, school: team.school, city: team.city, grade: team.grade }];
			})
		}))
	};
}

export type AwardWinnersObjectId = {
	readonly name?: string;
};

export type AwardWinnersNamespace = RoomApiNamespace<{
	getAwardWinnersForApi(keyIdHex: string): Promise<Response>;
}>;

/**
 * GET /api/v1/award-winners. A bad token or an object id `idFromString` rejects
 * returns 401 without calling `get`.
 */
export function handleAwardWinnersRequest(request: Request, namespace: AwardWinnersNamespace): Promise<Response> {
	return handleRoomApiRequest(request, namespace, (stub, keyIdHex) => stub.getAwardWinnersForApi(keyIdHex));
}
