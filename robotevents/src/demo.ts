import { GradeSchema } from '@judgesroom.com/protocol/src/award';
import type {
	RobotEventsCachePayload,
	RobotEventsMatch,
	RobotEventsRanking,
	RobotEventsResource,
	RobotEventsSkills
} from '@judgesroom.com/protocol/src/robotevents-cache';
import matches from './demo/roboteventsFetchMatches.json';
import rankings from './demo/roboteventsFetchRanking.json';
import skills from './demo/roboteventsFetchSkills.json';
import teams from './demo/roboteventsFetchTeams.json';

/** The injected demo room downloads this VEX Events event. */
export const DEMO_ROBOT_EVENTS_EVENT_ID = 59999;

interface RankingRow {
	rank?: number | null;
	team?: { id?: number | null; name?: string | null } | null;
}

interface SkillRow {
	rank?: number | null;
	score?: number | null;
	type?: string | null;
	team?: { id?: number | null; name?: string | null } | null;
}

interface MatchRow {
	id?: number | null;
	name?: string | null;
	scheduled?: string | null;
	started?: string | null;
	field?: string | null;
	alliances?: {
		color?: string | null;
		teams?: { sitting?: boolean | null; team?: { name?: string | null } | null }[] | null;
	}[] | null;
}

export function rankingsFromRows(rows: readonly RankingRow[], divisionId: number): RobotEventsRanking[] {
	const rankings: RobotEventsRanking[] = [];
	for (const ranking of rows) {
		const teamId = ranking.team?.id;
		const teamName = ranking.team?.name;
		const rank = ranking.rank;
		if (!teamId || !teamName || !rank) continue;
		rankings.push({ teamNumber: teamName, divisionId, rank });
	}
	return rankings.sort((a, b) => a.rank - b.rank);
}

export function skillsFromRows(rows: readonly SkillRow[]): RobotEventsSkills[] {
	const validSkills = rows
		.map((skill) => {
			const teamId = skill.team?.id;
			const teamNumber = skill.team?.name;
			const rank = skill.rank;
			const score = skill.score;
			const type = skill.type;
			if (
				teamId === undefined ||
				teamId === null ||
				teamNumber === undefined ||
				teamNumber === null ||
				rank === undefined ||
				rank === null ||
				score === undefined ||
				score === null ||
				(type !== 'programming' && type !== 'driver')
			)
				return null;
			return { teamId, teamNumber, rank, score, type };
		})
		.filter((skill) => skill !== null);

	return Object.entries(Object.groupBy(validSkills, (skill) => skill.teamId))
		.map(([_, group]) => {
			if (!group || group.length !== 2) return null;
			const driverScore = group.filter((skill) => skill.type === 'driver').reduce((acc, skill) => acc + skill.score, 0);
			const programmingScore = group.filter((skill) => skill.type === 'programming').reduce((acc, skill) => acc + skill.score, 0);
			return {
				teamNumber: group[0].teamNumber,
				rank: group[0].rank,
				driverScore,
				programmingScore,
				overallScore: driverScore + programmingScore
			};
		})
		.filter((skill) => skill !== null)
		.sort((a, b) => a.rank - b.rank);
}

function clip(value: string, max: number): string {
	return value.length <= max ? value : value.slice(0, max);
}

export function matchesFromRows(rows: readonly MatchRow[]): RobotEventsMatch[] {
	const matches: RobotEventsMatch[] = [];
	for (const match of rows) {
		const scheduled = match.scheduled?.trim();
		if (!scheduled || match.id == null || !match.name) continue;
		const teamNumbers = (match.alliances ?? []).flatMap((alliance) =>
			(alliance.teams ?? []).flatMap((entry) => {
				const color = alliance.color;
				const name = entry.team?.name?.trim();
				if (entry.sitting || !name || (color !== 'red' && color !== 'blue')) return [];
				const side = color === 'red' ? ('red' as const) : ('blue' as const);
				return [{ number: clip(name, 10), color: side }];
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

/** Bundled lists for the demo event. Other events still use the VEX Events client. */
export function demoRobotEventsResources(
	divisionId: number,
	resources: readonly RobotEventsResource[]
): Partial<RobotEventsCachePayload> {
	const wanted = new Set(resources);
	const payload: Partial<RobotEventsCachePayload> = {};
	if (wanted.has('teams')) {
		payload.teams = teams.data.flatMap((team) => {
			if (!team.number) return [];
			const grade = GradeSchema.safeParse(team.grade);
			return [{ number: team.number, grade: grade.success ? grade.data : null }];
		});
	}
	if (wanted.has('rankings')) payload.rankings = rankingsFromRows(rankings.data, divisionId);
	if (wanted.has('skills')) payload.skills = skillsFromRows(skills.data);
	if (wanted.has('matches')) payload.matches = matchesFromRows(matches.data);
	return payload;
}
