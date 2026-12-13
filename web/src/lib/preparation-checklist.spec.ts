import { describe, expect, it } from 'vitest';
import { preparationChecklist, type PreparationItem } from './preparation-checklist';

function item(checklist: ReturnType<typeof preparationChecklist>, id: PreparationItem['id']): PreparationItem {
	if (checklist.status !== 'incomplete') throw new Error(`expected an incomplete checklist, got ${checklist.status}`);
	const found = checklist.items.find((entry) => entry.id === id);
	if (!found) throw new Error(`missing ${id}`);
	return found;
}

const officialRoom = {
	judgingStep: 'beginning' as const,
	hasRubric: false,
	connected: true,
	teamCount: 48,
	teamsWithNotebookLink: 0,
	awardCount: 12,
	judgeCount: 0,
	groupsWithTeamsMissingJudges: 0,
	unassignedTeamCount: 48,
	judgingMethod: 'assigned' as const,
	notebookSubmissionMethod: 'digital' as const
};

describe('preparationChecklist', () => {
	it('lists the remaining work for a new official room', () => {
		const checklist = preparationChecklist(officialRoom);

		expect(checklist.status).toBe('incomplete');
		if (checklist.status !== 'incomplete') return;
		expect(checklist.items.map((entry) => entry.id)).toEqual(['judges', 'assignments', 'notebooks']);
		expect(item(checklist, 'judges')).toMatchObject({ complete: false, destination: 'judges' });
		expect(item(checklist, 'assignments')).toMatchObject({ complete: false, detailCount: 48, destination: 'judges' });
		expect(item(checklist, 'notebooks')).toMatchObject({ complete: false, detailCount: 48, destination: 'notebook_sorting' });
	});

	it('omits team assignment for walk-in judging', () => {
		const checklist = preparationChecklist({ ...officialRoom, judgingMethod: 'walk_in', unassignedTeamCount: 0 });
		expect(checklist.status).toBe('incomplete');
		if (checklist.status !== 'incomplete') return;
		expect(checklist.items.map((entry) => entry.id)).not.toContain('assignments');
	});

	it('omits notebook links for physical notebooks', () => {
		const checklist = preparationChecklist({ ...officialRoom, notebookSubmissionMethod: 'physical' });
		expect(checklist.status).toBe('incomplete');
		if (checklist.status !== 'incomplete') return;
		expect(checklist.items.map((entry) => entry.id)).not.toContain('notebooks');
	});

	it('keeps a manual roster on the list and hides configured awards', () => {
		const checklist = preparationChecklist({ ...officialRoom, connected: false, teamCount: 2, unassignedTeamCount: 2 });
		expect(item(checklist, 'teams')).toMatchObject({ complete: true, count: 2, destination: 'event_settings_event' });
		expect(checklist.status).toBe('incomplete');
		if (checklist.status !== 'incomplete') return;
		expect(checklist.items.map((entry) => entry.id)).not.toContain('awards');
	});

	it('keeps choose-awards while the room has none', () => {
		const checklist = preparationChecklist({ ...officialRoom, awardCount: 0 });
		expect(item(checklist, 'awards')).toMatchObject({ complete: false, destination: 'event_settings_awards' });
	});

	it('treats notebook links as done once one team has a link', () => {
		const checklist = preparationChecklist({ ...officialRoom, teamsWithNotebookLink: 1 });
		expect(item(checklist, 'notebooks')).toMatchObject({ complete: true, count: 1, detailCount: 47 });
	});

	it('keeps judges incomplete while a staffed group is missing judges', () => {
		const checklist = preparationChecklist({ ...officialRoom, judgeCount: 2, groupsWithTeamsMissingJudges: 1 });
		expect(item(checklist, 'judges')).toMatchObject({ complete: false, count: 2, detailCount: 1 });
	});

	it('hides the checklist once every applicable item is complete', () => {
		expect(
			preparationChecklist({
				...officialRoom,
				teamsWithNotebookLink: 1,
				judgeCount: 4,
				unassignedTeamCount: 0
			})
		).toEqual({ status: 'hidden' });
	});

	it('hides the checklist once a rubric exists', () => {
		expect(preparationChecklist({ ...officialRoom, hasRubric: true })).toEqual({ status: 'hidden' });
	});

	it('hides the checklist after deliberations start', () => {
		expect(preparationChecklist({ ...officialRoom, judgingStep: 'award_deliberations' })).toEqual({ status: 'hidden' });
		expect(preparationChecklist({ ...officialRoom, judgingStep: 'winners_released' })).toEqual({ status: 'hidden' });
	});
});
