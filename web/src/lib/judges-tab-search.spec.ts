import { describe, expect, it } from 'vitest';
import {
	computeJudgesSearchPanelCounts,
	firstJudgesSearchPanelWithMatches,
	matchesJudgesSearchField,
	panelSearchMatchCount
} from './judges-tab-search';

describe('judges-tab-search', () => {
	it('counts group judges, teams, and name matches', () => {
		const counts = computeJudgesSearchPanelCounts({
			normalizedQuery: 'alpha',
			showUnassigned: true,
			judgeGroups: [{ id: 'g1', name: 'Alpha Group' }],
			judgesByGroup: { g1: [{ name: 'Alpha One' }, { name: 'Alex Alpha' }] },
			teamsByGroupId: { g1: [{ teamNumber: '101', teamName: 'Robots' }] },
			unassignedTeams: [{ teamNumber: '202', teamName: 'Alpha Bots' }]
		});
		expect(counts.byGroupId.g1).toBe(2);
		expect(counts.unassigned).toBe(1);
		expect(panelSearchMatchCount({ kind: 'group', groupId: 'g1' }, counts)).toBe(2);
		expect(firstJudgesSearchPanelWithMatches(counts, [{ id: 'g1' }], true)?.kind).toBe('unassigned');
	});

	it('treats a group name match as one match when no rows match', () => {
		const counts = computeJudgesSearchPanelCounts({
			normalizedQuery: 'bravo',
			showUnassigned: false,
			judgeGroups: [{ id: 'g2', name: 'Bravo' }],
			judgesByGroup: { g2: [{ name: 'Sam' }] },
			teamsByGroupId: { g2: [] },
			unassignedTeams: []
		});
		expect(counts.byGroupId.g2).toBe(1);
	});

	it('matches case-insensitively', () => {
		expect(matchesJudgesSearchField('Team 12A', '12a')).toBe(true);
	});
});