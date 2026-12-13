import type { Award, Program } from '@judgesroom.com/protocol/src/award';
import type { EssentialData, EventGradeLevel } from '@judgesroom.com/protocol/src/event';
import type { JudgingMethod } from '@judgesroom.com/protocol/src/judging';
import {
	initialNotebookDevelopmentStatus,
	type NotebookSubmissionMethod,
	type TeamData,
	type TeamInfo
} from '@judgesroom.com/protocol/src/team';
import { isCompetitionSetupReady } from './event.svelte';

export type RosterStatus = 'idle' | 'loading' | 'ready' | 'failed';
export type SetupSection = 'event' | 'judging' | 'awards' | 'review';

export function isEventStepReady(input: {
	importMethod: 'robotevents' | 'manual';
	eventName: string;
	rosterStatus: RosterStatus;
	teamCount: number;
}): boolean {
	if (!isCompetitionSetupReady(input.eventName, null, 1)) return false;
	if (input.importMethod === 'manual') return input.teamCount > 0;
	return input.rosterStatus === 'ready' && input.teamCount > 0;
}

export function isRobotEventsRateLimit(error: unknown): boolean {
	if (typeof error === 'object' && error !== null && 'status' in error && (error as { status: unknown }).status === 429) return true;
	const message = error instanceof Error ? error.message : String(error);
	return /\b429\b|rate limit|too many requests/i.test(message);
}

function awardKey(award: Award): string {
	return [
		award.name,
		award.type,
		award.winnersCount,
		award.requireNotebook,
		award.requireTeamInterview,
		[...award.acceptedGrades].sort().join(',')
	].join('|');
}

export function awardsSelectionChanged(current: readonly Award[], saved: readonly Award[]): boolean {
	if (current.length !== saved.length) return true;
	return current.some((award, index) => awardKey(award) !== awardKey(saved[index]));
}

/** Imported awards are written even when the program and grade did not change. */
export function shouldWriteEventAwards(programChanged: boolean, current: readonly Award[], saved: readonly Award[]): boolean {
	return programChanged || awardsSelectionChanged(current, saved);
}

export function teamDataForEventSave(
	teamIds: readonly string[],
	liveTeamData: Readonly<Record<string, TeamData>>,
	notebookSubmissionMethod: NotebookSubmissionMethod
): TeamData[] {
	return teamIds.map((id) => {
		const live = liveTeamData[id];
		if (live) {
			return {
				id,
				notebookLink: live.notebookLink,
				hasInnovateAwardSubmissionForm: live.hasInnovateAwardSubmissionForm,
				notebookDevelopmentStatus: live.notebookDevelopmentStatus,
				absent: live.absent
			};
		}
		return {
			id,
			notebookLink: '',
			hasInnovateAwardSubmissionForm: false,
			notebookDevelopmentStatus: initialNotebookDevelopmentStatus(notebookSubmissionMethod, ''),
			absent: false
		};
	});
}

export function sectionEssentialData(input: {
	section: SetupSection;
	live: EssentialData;
	event: {
		robotEventsSku: string | null;
		robotEventsEventId: number | null;
		divisionId: number | null;
		eventName: string;
		program: Program;
		eventGradeLevel: EventGradeLevel;
	};
	judging: {
		judgingMethod: JudgingMethod;
		notebookSubmissionMethod: NotebookSubmissionMethod;
		notebookRubricScoreStep: number;
		interviewRubricScoreStep: number;
	};
	accessControlEnabled: boolean;
	eventTeamInfos: TeamInfo[];
	awardTeamInfos: TeamInfo[];
	awards: Award[];
	writeEventAwards: boolean;
	judgeGroups: EssentialData['judgeGroups'];
}): EssentialData {
	const { section, live } = input;
	return {
		robotEventsSku: section === 'event' ? input.event.robotEventsSku : live.robotEventsSku,
		robotEventsEventId: section === 'event' ? input.event.robotEventsEventId : live.robotEventsEventId,
		divisionId: section === 'event' ? input.event.divisionId : live.divisionId,
		eventName: section === 'event' ? input.event.eventName : live.eventName,
		program: section === 'event' ? input.event.program : live.program,
		eventGradeLevel: section === 'event' ? input.event.eventGradeLevel : live.eventGradeLevel,
		judgingMethod: section === 'judging' ? input.judging.judgingMethod : live.judgingMethod,
		judgingStep: live.judgingStep,
		accessControlEnabled: section === 'review' ? input.accessControlEnabled : live.accessControlEnabled,
		judgeGuideVersion: live.judgeGuideVersion,
		notebookRubricScoreStep: section === 'judging' ? input.judging.notebookRubricScoreStep : live.notebookRubricScoreStep,
		interviewRubricScoreStep: section === 'judging' ? input.judging.interviewRubricScoreStep : live.interviewRubricScoreStep,
		notebookSubmissionMethod: section === 'judging' ? input.judging.notebookSubmissionMethod : live.notebookSubmissionMethod,
		teamInfos: section === 'event' ? input.eventTeamInfos : section === 'awards' ? input.awardTeamInfos : live.teamInfos,
		judgeGroups: input.judgeGroups,
		awards: section === 'awards' || (section === 'event' && input.writeEventAwards) ? input.awards : live.awards
	};
}
