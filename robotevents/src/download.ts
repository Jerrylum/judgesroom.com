import type { TeamData, VexEventsClient } from 'events.vex';
import { GradeSchema } from '@judgesroom.com/protocol/src/award';
import type { RobotEventsCachePayload, RobotEventsResource } from '@judgesroom.com/protocol/src/robotevents-cache';
import { DEMO_ROBOT_EVENTS_EVENT_ID, demoRobotEventsResources } from './demo';

export interface TeamQualRanking {
	teamNumber: string;
	divisionId: number;
	rank: number;
}

export interface TeamSkillsRecord {
	teamNumber: string;
	rank: number;
	driverScore: number;
	programmingScore: number;
	overallScore: number;
}

export interface DivisionMatch {
	id: number;
	name: string;
	scheduled: string;
	field: string;
	started: string;
	teamNumbers: { number: string; color: 'red' | 'blue' }[];
}

/**
 * Get the joined teams at the event
 *
 * Joined teams are teams that are in the team list on the event page on RobotEvents.
 * Sometimes, people call them "registered teams".
 *
 * In our implementation, we don't filter out teams using "registered" because this
 * "registered" is used to filter teams that paid registration fee on RobotEvents
 * this season. If this function is used for an event in a previous season with
 * teams that are not registered in the current season, the results will be
 * incorrect.
 *
 * @param client The RobotEvents client
 * @param evtId
 * @returns The joined teams at the event
 */
export async function getEventJoinedTeams(client: VexEventsClient, evtId: number): Promise<TeamData[]> {
	const result = await client.api.PaginatedGET('/events/{id}/teams', {
		params: {
			path: {
				id: evtId
			}
		}
	});
	if (result.error) throw robotEventsRequestError(result, 'Failed to get event joined teams from RobotEvents');
	return result.data ?? [];
}

/**
 * Get the rankings of all teams in the division
 *
 * @param client The RobotEvents client
 * @param evtId The event ID
 * @param divisionId The division ID
 * @returns The rankings of all teams in the division, ordered by rank, from the first place to the last place
 */
export async function getEventDivisionRankings(client: VexEventsClient, evtId: number, divisionId: number): Promise<TeamQualRanking[]> {
	const result = await client.api.PaginatedGET('/events/{id}/divisions/{div}/rankings', {
		params: {
			path: {
				id: evtId,
				div: divisionId
			}
		}
	});

	if (result.error) throw robotEventsRequestError(result, 'Failed to get event division rankings from RobotEvents');

	const rtn = [] as TeamQualRanking[];
	for (const ranking of result.data) {
		const teamId = ranking.team?.id;
		const teamName = ranking.team?.name;
		const rank = ranking.rank;
		if (!teamId || !teamName || !rank) continue;
		rtn.push({ teamNumber: teamName, divisionId, rank });
	}
	return rtn.sort((a, b) => a.rank - b.rank);
}

/** Keeps the HTTP status so callers can recognize a rate limit behind a fallback message. */
export function robotEventsRequestError(source: { response?: { status?: number } } | undefined, fallback: string): Error {
	const error = new Error(fallback);
	const status = source?.response?.status;
	if (typeof status === 'number') Object.assign(error, { status });
	return error;
}

function clip(value: string, max: number): string {
	return value.length <= max ? value : value.slice(0, max);
}

/** Scheduled matches in one division, trimmed to the fields the schedule tab shows. */
export async function getEventDivisionMatches(client: VexEventsClient, evtId: number, divisionId: number): Promise<DivisionMatch[]> {
	const result = await client.api.PaginatedGET('/events/{id}/divisions/{div}/matches', {
		params: {
			path: {
				id: evtId,
				div: divisionId
			}
		}
	});

	if (result.error) throw robotEventsRequestError(result, 'Failed to get event division matches from RobotEvents');

	const matches: DivisionMatch[] = [];
	for (const match of result.data) {
		const scheduled = match.scheduled?.trim();
		if (!scheduled || match.id == null || !match.name) continue;
		const teamNumbers = match.alliances.flatMap((alliance) =>
			alliance.teams.flatMap((entry) => {
				if (entry.sitting) return [];
				const name = entry.team?.name?.trim();
				return name ? [{ number: clip(name, 10), color: alliance.color }] : [];
			})
		);
		matches.push({
			id: match.id,
			name: clip(match.name, 80),
			scheduled: clip(scheduled, 40),
			field: clip(match.field?.trim() ?? '', 40),
			started: clip(match.started?.trim() ?? '', 40),
			teamNumbers: teamNumbers.slice(0, 16)
		});
	}
	return matches;
}

/**
 * Get the skills records of all teams at the event, in all divisions
 *
 * @param client The RobotEvents client
 * @param evtId The event ID
 * @returns The skills records of all teams at the event, ordered by rank, from the first place to the last place
 */
export async function getEventSkills(client: VexEventsClient, evtId: number): Promise<TeamSkillsRecord[]> {
	const resultSkills = await client.api.PaginatedGET('/events/{id}/skills', {
		params: {
			path: {
				id: evtId
			}
		}
	});

	if (resultSkills.error) throw robotEventsRequestError(resultSkills, 'Failed to get event skills from RobotEvents');

	const validSkills = resultSkills.data
		.map((skill) => {
			const teamId = skill.team?.id;
			const teamNumber = skill.team?.name;
			const rank = skill.rank;
			const score = skill.score;
			const type = skill.type;
			if (
				teamId === undefined ||
				teamNumber === undefined ||
				rank === undefined ||
				score === undefined ||
				(type !== 'programming' && type !== 'driver')
			)
				return null;
			return { teamId, teamNumber, rank, score, type };
		})
		.filter((skill) => skill !== null);

	return Object.entries(Object.groupBy(validSkills, (skill) => skill.teamId))
		.map(([_, skills]) => {
			if (!skills || skills.length !== 2) return null;
			const driverScore = skills.filter((skill) => skill.type === 'driver').reduce((acc, skill) => acc + skill.score, 0);
			const programmingScore = skills.filter((skill) => skill.type === 'programming').reduce((acc, skill) => acc + skill.score, 0);
			const overallScore = driverScore + programmingScore;
			return {
				teamId: skills[0].teamId,
				teamNumber: skills[0].teamNumber,
				rank: skills[0].rank,
				driverScore,
				programmingScore,
				overallScore
			};
		})
		.filter((skill) => skill !== null)
		.sort((a, b) => a.rank - b.rank);
}

/** Download the requested VEX resources for one division, in a fixed order, without calling the room. */
export async function downloadRobotEventsResources(
	client: VexEventsClient,
	evtId: number,
	divisionId: number,
	resources: readonly RobotEventsResource[]
): Promise<Partial<RobotEventsCachePayload>> {
	if (evtId === DEMO_ROBOT_EVENTS_EVENT_ID) return demoRobotEventsResources(divisionId, resources);

	const wanted = new Set(resources);
	const payload: Partial<RobotEventsCachePayload> = {};

	if (wanted.has('teams')) {
		const joined = await getEventJoinedTeams(client, evtId);
		payload.teams = joined.flatMap((team) => {
			if (!team.number) return [];
			const grade = GradeSchema.safeParse(team.grade);
			return [{ number: team.number, grade: grade.success ? grade.data : null }];
		});
	}
	if (wanted.has('rankings')) payload.rankings = await getEventDivisionRankings(client, evtId, divisionId);
	if (wanted.has('skills')) payload.skills = await getEventSkills(client, evtId);
	if (wanted.has('matches')) payload.matches = await getEventDivisionMatches(client, evtId, divisionId);

	return payload;
}
