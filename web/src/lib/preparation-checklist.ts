import type { JudgingMethod, JudgingStep } from '@judgesroom.com/protocol/src/judging';
import type { NotebookSubmissionMethod } from '@judgesroom.com/protocol/src/team';

export type PreparationDestination = 'event_settings_event' | 'event_settings_awards' | 'judges' | 'notebook_sorting';

export type PreparationItemId = 'teams' | 'awards' | 'judges' | 'assignments' | 'notebooks';

export interface PreparationItem {
	id: PreparationItemId;
	complete: boolean;
	destination: PreparationDestination;
	/** Team, award, or judge count shown on a completed item. */
	count: number;
	/** Teams still unassigned, groups still missing judges, or teams still missing a notebook link. */
	detailCount: number;
}

export type PreparationChecklist = { status: 'hidden' } | { status: 'incomplete'; items: PreparationItem[] };

export function preparationChecklist(input: {
	judgingStep: JudgingStep;
	hasRubric: boolean;
	connected: boolean;
	teamCount: number;
	teamsWithNotebookLink: number;
	awardCount: number;
	judgeCount: number;
	groupsWithTeamsMissingJudges: number;
	unassignedTeamCount: number;
	judgingMethod: JudgingMethod;
	notebookSubmissionMethod: NotebookSubmissionMethod;
}): PreparationChecklist {
	if (input.hasRubric || input.judgingStep !== 'beginning') return { status: 'hidden' };

	const items: PreparationItem[] = [
		{
			id: 'teams',
			complete: input.teamCount > 0,
			destination: 'event_settings_event',
			count: input.teamCount,
			detailCount: 0
		},
		{
			id: 'awards',
			complete: input.awardCount > 0,
			destination: 'event_settings_awards',
			count: input.awardCount,
			detailCount: 0
		},
		{
			id: 'judges',
			complete: input.judgeCount > 0 && input.groupsWithTeamsMissingJudges === 0,
			destination: 'judges',
			count: input.judgeCount,
			detailCount: input.groupsWithTeamsMissingJudges
		}
	];

	if (input.judgingMethod === 'assigned') {
		items.push({
			id: 'assignments',
			complete: input.teamCount > 0 && input.unassignedTeamCount === 0,
			destination: 'judges',
			count: input.teamCount,
			detailCount: input.unassignedTeamCount
		});
	}

	if (input.notebookSubmissionMethod === 'digital') {
		const missingNotebookLinks = Math.max(0, input.teamCount - input.teamsWithNotebookLink);
		items.push({
			id: 'notebooks',
			complete: input.teamsWithNotebookLink > 0,
			destination: 'notebook_sorting',
			count: input.teamsWithNotebookLink,
			detailCount: missingNotebookLinks
		});
	}

	if (items.every((item) => item.complete)) return { status: 'hidden' };
	return {
		status: 'incomplete',
		items: items.filter((item) => {
			if (item.id === 'teams' && item.complete && input.connected) return false;
			if (item.id === 'awards' && item.complete) return false;
			return true;
		})
	};
}
