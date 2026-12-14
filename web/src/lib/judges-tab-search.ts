export type JudgesPanelSelection = { kind: 'unassigned' } | { kind: 'group'; groupId: string };

export function normalizeJudgesSearchQuery(query: string): string {
	return query.trim().toLowerCase();
}

export function matchesJudgesSearchField(value: string, normalizedQuery: string): boolean {
	if (!normalizedQuery) return true;
	return value.toLowerCase().includes(normalizedQuery);
}

export type JudgesSearchPanelCounts = {
	unassigned: number;
	byGroupId: Record<string, number>;
};

export function computeJudgesSearchPanelCounts(input: {
	normalizedQuery: string;
	showUnassigned: boolean;
	judgeGroups: readonly { id: string; name: string }[];
	judgesByGroup: Readonly<Record<string, readonly { name: string }[]>>;
	teamsByGroupId: Readonly<Record<string, readonly { teamNumber: string; teamName: string }[]>>;
	unassignedTeams: readonly { teamNumber: string; teamName: string }[];
}): JudgesSearchPanelCounts {
	const { normalizedQuery } = input;
	if (!normalizedQuery) {
		return { unassigned: 0, byGroupId: {} };
	}

	const byGroupId: Record<string, number> = {};
	for (const group of input.judgeGroups) {
		const judges = input.judgesByGroup[group.id] ?? [];
		const teams = input.teamsByGroupId[group.id] ?? [];
		const judgeMatches = judges.filter((judge) => matchesJudgesSearchField(judge.name, normalizedQuery)).length;
		const teamMatches = teams.filter(
			(team) =>
				matchesJudgesSearchField(team.teamNumber, normalizedQuery) || matchesJudgesSearchField(team.teamName, normalizedQuery)
		).length;
		const nameMatch = matchesJudgesSearchField(group.name, normalizedQuery) ? 1 : 0;
		const total = judgeMatches + teamMatches > 0 ? judgeMatches + teamMatches : nameMatch;
		if (total > 0) byGroupId[group.id] = total;
	}

	let unassigned = 0;
	if (input.showUnassigned) {
		unassigned = input.unassignedTeams.filter(
			(team) =>
				matchesJudgesSearchField(team.teamNumber, normalizedQuery) || matchesJudgesSearchField(team.teamName, normalizedQuery)
		).length;
	}

	return { unassigned, byGroupId };
}

export function panelSearchMatchCount(
	panel: JudgesPanelSelection | null,
	counts: JudgesSearchPanelCounts
): number {
	if (!panel) return 0;
	if (panel.kind === 'unassigned') return counts.unassigned;
	return counts.byGroupId[panel.groupId] ?? 0;
}

export function firstJudgesSearchPanelWithMatches(
	counts: JudgesSearchPanelCounts,
	judgeGroups: readonly { id: string }[],
	showUnassigned: boolean
): JudgesPanelSelection | null {
	if (showUnassigned && counts.unassigned > 0) return { kind: 'unassigned' };
	for (const group of judgeGroups) {
		if ((counts.byGroupId[group.id] ?? 0) > 0) return { kind: 'group', groupId: group.id };
	}
	return null;
}

export function totalJudgesSearchMatches(counts: JudgesSearchPanelCounts): number {
	return counts.unassigned + Object.values(counts.byGroupId).reduce((sum, count) => sum + count, 0);
}