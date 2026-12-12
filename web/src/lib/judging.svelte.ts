import { v4 as uuidv4 } from 'uuid';
import { SvelteSet } from 'svelte/reactivity';
import { type TeamInfoAndData } from './team.svelte';
import { type Judge, type JudgeGroup, type JudgingMethod } from '@judgesroom.com/protocol/src/judging';
import type { SubmissionCache } from '@judgesroom.com/protocol/src/rubric';

export class EditingJudgeGroup {
	public readonly id: string;
	public name: string = $state('');
	public assignedTeams: TeamInfoAndData[] = $state([]);

	constructor(name: string) {
		this.id = uuidv4();
		this.name = name;
	}

	assignTeam(team: TeamInfoAndData) {
		if (!this.assignedTeams.find((t) => t.id === team.id)) {
			this.assignedTeams.push(team);
		}
	}

	unassignTeam(teamId: string) {
		const index = this.assignedTeams.findIndex((t) => t.id === teamId);
		if (index > -1) {
			this.assignedTeams.splice(index, 1);
		}
	}
}

/**
 * A room can leave judge setup once it has a judge group.
 * Active teams may stay unassigned and be placed later from the Judges tab.
 * One assignment still covers notebooks and interviews.
 */
export function isJudgeSetupReady(
	_judgingMethod: JudgingMethod,
	judgeGroups: { assignedTeams: { id: string }[] }[],
	_teams: { id: string; absent: boolean }[]
): boolean {
	return judgeGroups.length > 0;
}

export function getJudgeGroupTeamIds(
	judgingMethod: JudgingMethod,
	group: Readonly<JudgeGroup>,
	submissionCaches: readonly SubmissionCache[]
): string[] {
	if (judgingMethod === 'assigned') return [...group.assignedTeams];

	return [
		...new SvelteSet(
			submissionCaches
				.filter((cache) => cache.judgeGroupId === group.id && (cache.enrId !== null || cache.tiId !== null))
				.map((cache) => cache.teamId)
		)
	];
}

export function createJudge(id: string, name: string, groupId: string): Judge {
	return { id, name, groupId };
}

export function createJudgeFromString(name: string, groupId: string): Judge {
	return createJudge(uuidv4(), name.trim().slice(0, 100), groupId);
}

export function parseJudgeNamesFromInput(input: string): string[] {
	return input
		.split(/[,\n]/)
		.map((name) => name.trim())
		.filter((name) => name.length > 0);
}

/** Even deal of the given teams across the given groups, as assignment rows to persist. */
export function dealTeamsAcrossGroups(
	teams: TeamInfoAndData[],
	groups: { id: string; name: string }[]
): { teamId: string; toJudgeGroupId: string }[] {
	const editingGroups = groups.map((group) => {
		const editingGroup = new EditingJudgeGroup(group.name);
		Object.assign(editingGroup, { id: group.id });
		return editingGroup;
	});
	randomlyAssignTeamsToGroups(teams, editingGroups);
	return editingGroups.flatMap((group) => group.assignedTeams.map((team) => ({ teamId: team.id, toJudgeGroupId: group.id })));
}

export function randomlyAssignTeamsToGroups(teams: TeamInfoAndData[], judgeGroups: EditingJudgeGroup[]): void {
	if (judgeGroups.length === 0) return;

	// Clear existing assignments
	judgeGroups.forEach((group) => {
		group.assignedTeams = [];
	});

	// Shuffle teams
	const shuffledTeams = [...teams].sort(() => Math.random() - 0.5);

	// Distribute teams evenly across groups
	shuffledTeams.forEach((team, index) => {
		const groupIndex = index % judgeGroups.length;
		judgeGroups[groupIndex].assignTeam(team);
	});
}

export function getJudgesInGroup(judges: Judge[], groupId: string): Judge[] {
	return judges.filter((judge) => judge.groupId === groupId);
}
