import type { Award, Program } from '@judgesroom.com/protocol/src/award';
import type { EssentialData, EventGradeLevel } from '@judgesroom.com/protocol/src/event';
import type { Judge, JudgeGroup, JudgingMethod } from '@judgesroom.com/protocol/src/judging';
import {
	initialNotebookDevelopmentStatus,
	type NotebookSubmissionMethod,
	type TeamData,
	type TeamInfo
} from '@judgesroom.com/protocol/src/team';
import { isCompetitionSetupReady } from './event.svelte';

export type RosterStatus = 'idle' | 'loading' | 'ready' | 'failed';
export type RosterFailure = 'empty' | 'error' | null;
export type SetupSection = 'event' | 'judging' | 'teams' | 'judges' | 'awards' | 'review';
export type VexEventsConnectionMode = 'shared' | 'own';

export type VexEventsTokenStatus = 'ready' | 'failed';

/** The connection form is shown only after the token status loads. A failed load is not the shared pool. */
export function showVexEventsConnectionForm(status: VexEventsTokenStatus): boolean {
	return status === 'ready';
}

export function initialVexEventsConnectionMode(configured: boolean, remove: boolean, token: string): VexEventsConnectionMode {
	return (configured && !remove) || token.trim().length > 0 ? 'own' : 'shared';
}

export function selectVexEventsConnectionMode(
	next: VexEventsConnectionMode,
	configured: boolean,
	token: string
): { mode: VexEventsConnectionMode; token: string; remove: boolean } {
	if (next === 'shared') return { mode: 'shared', token: '', remove: configured };
	return { mode: 'own', token, remove: false };
}

export function isVexEventsConnectionDirty(remove: boolean, token: string): boolean {
	return remove || token.trim().length > 0;
}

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

/** A token typed for this import. A blank field uses the shared pool. A saved room token is not available here. */
export function settingsImportToken(typedToken: string): string | null {
	const token = typedToken.trim();
	return token.length > 0 ? token : null;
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

const TEAM_FIELDS = ['id', 'number', 'name', 'city', 'state', 'country', 'shortName', 'school', 'grade', 'group'] as const;

function sameTeam(a: TeamInfo, b: TeamInfo): boolean {
	return TEAM_FIELDS.every((field) => a[field] === b[field]);
}

function sameTeams(current: readonly TeamInfo[], saved: readonly TeamInfo[]): boolean {
	return current.length === saved.length && current.every((team, index) => sameTeam(team, saved[index]));
}

function sameAssignedTeams(current: readonly string[], saved: readonly string[]): boolean {
	return current.length === saved.length && current.every((teamId, index) => teamId === saved[index]);
}

function sameJudgeGroup(current: JudgeGroup, saved: JudgeGroup): boolean {
	return current.id === saved.id && current.name === saved.name && sameAssignedTeams(current.assignedTeams, saved.assignedTeams);
}

/** Judge group ids, names, and team assignments, in room order. */
export function sameJudgeGroups(current: readonly JudgeGroup[], saved: readonly JudgeGroup[]): boolean {
	return current.length === saved.length && current.every((group, index) => sameJudgeGroup(group, saved[index]));
}

function sameJudge(current: Judge, saved: Judge): boolean {
	return current.id === saved.id && current.name === saved.name && current.groupId === saved.groupId;
}

/** Judge ids, names, and groups. Order is ignored so a rename still counts as a change. */
export function sameJudges(current: readonly Judge[], saved: readonly Judge[]): boolean {
	if (current.length !== saved.length) return false;
	const savedById = new Map(saved.map((judge) => [judge.id, judge]));
	return current.every((judge) => {
		const match = savedById.get(judge.id);
		return match !== undefined && sameJudge(judge, match);
	});
}

export function judgesSectionIsDirty(input: {
	savedGroups: readonly JudgeGroup[];
	savedJudges: readonly Judge[];
	groups: readonly JudgeGroup[];
	judges: readonly Judge[];
}): boolean {
	return !sameJudgeGroups(input.groups, input.savedGroups) || !sameJudges(input.judges, input.savedJudges);
}

/** Event save keeps the saved group for a team that already exists. */
function eventTeams(teams: readonly TeamInfo[], saved: EssentialData): TeamInfo[] {
	const savedGroupById = new Map(saved.teamInfos.map((team) => [team.id, team.group]));
	return teams.map((team) => ({
		id: team.id,
		number: team.number,
		name: team.name,
		city: team.city,
		state: team.state,
		country: team.country,
		shortName: team.shortName,
		school: team.school,
		grade: team.grade,
		group: savedGroupById.get(team.id) ?? team.group
	}));
}

/**
 * An event save writes the roster or awards only when this draft changed them.
 * Otherwise the live room keeps a newer roster or award list.
 */
export function eventSaveSelection(input: {
	baseline: EssentialData;
	live: EssentialData;
	event: {
		program: Program;
		eventGradeLevel: EventGradeLevel;
	};
	teams: readonly TeamInfo[];
	awards: readonly Award[];
}): { teamInfos: TeamInfo[]; writeEventAwards: boolean } {
	const rosterChanged = !sameTeams(eventTeams(input.teams, input.baseline), input.baseline.teamInfos);
	const programChanged = input.event.program !== input.baseline.program || input.event.eventGradeLevel !== input.baseline.eventGradeLevel;
	return {
		teamInfos: rosterChanged ? eventTeams(input.teams, input.live) : input.live.teamInfos,
		writeEventAwards: shouldWriteEventAwards(programChanged, input.awards, input.baseline.awards)
	};
}

export function removedTeams<T extends { id: string }>(next: readonly { id: string }[], previous: readonly T[]): T[] {
	const kept = new Set(next.map((team) => team.id));
	return previous.filter((team) => !kept.has(team.id));
}

/** The baseline is the room captured when settings loaded. A later live update is not a local edit. */
export function resolveEventSettingsBaseline(captured: EssentialData | null): EssentialData | null {
	return captured;
}

/** Each import gets a new id. An older import stops being current. */
export function startRosterImport(current: number): { request: number; current: number } {
	const request = current + 1;
	return { request, current: request };
}

export function rosterImportIsCurrent(request: number, current: number): boolean {
	return request === current;
}

/** The event code field belongs to the loaded event. A different code is not that event's roster. */
export function vexEventCodeMatches(typedSku: string | null, loadedSku: string | null): boolean {
	if (!loadedSku) return true;
	return (typedSku ?? '').trim() === loadedSku;
}

/**
 * A failed reimport keeps the previous event, including its divisions and roster.
 * The typed code must not stay beside that event. A first import that fails has nothing to keep.
 */
export function recoverFailedEventImport(input: {
	previousSku: string | null;
	typedSku: string | null;
	previousRosterStatus: RosterStatus;
	previousRosterFailure: RosterFailure;
	failure: Exclude<RosterFailure, null>;
}): {
	inputSku: string | null;
	keepPreviousImport: boolean;
	rosterStatus: RosterStatus;
	rosterFailure: RosterFailure;
} {
	if (input.previousSku) {
		const rosterStatus = input.previousRosterStatus === 'loading' ? 'idle' : input.previousRosterStatus;
		return {
			inputSku: input.previousSku,
			keepPreviousImport: true,
			rosterStatus,
			rosterFailure: rosterStatus === 'ready' ? null : input.previousRosterFailure
		};
	}
	return {
		inputSku: input.typedSku,
		keepPreviousImport: false,
		rosterStatus: 'failed',
		rosterFailure: input.failure
	};
}

/** An empty import keeps the current roster and must not be reported as a success. */
export function importedRosterOutcome(importedCount: number, existingCount: number): 'applied' | 'kept' | 'empty' {
	if (importedCount > 0) return 'applied';
	return existingCount > 0 ? 'kept' : 'empty';
}

/** Restore a discarded draft before the next page can render it. */
export function changeSettingsPage(input: { dirty: boolean; restore: () => void; show: () => void }): void {
	if (input.dirty) input.restore();
	input.show();
}

export function sectionIsDirty(input: {
	section: SetupSection;
	saved: EssentialData;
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
	teams: readonly TeamInfo[];
	awards: readonly Award[];
}): boolean {
	const { section, saved } = input;
	if (section === 'judging') {
		return (
			input.judging.judgingMethod !== saved.judgingMethod ||
			input.judging.notebookSubmissionMethod !== saved.notebookSubmissionMethod ||
			input.judging.notebookRubricScoreStep !== saved.notebookRubricScoreStep ||
			input.judging.interviewRubricScoreStep !== saved.interviewRubricScoreStep
		);
	}
	if (section === 'teams') return !sameTeams(input.teams, saved.teamInfos);
	if (section === 'awards') return awardsSelectionChanged(input.awards, saved.awards);
	if (section === 'review') return input.accessControlEnabled !== saved.accessControlEnabled;
	const { event } = input;
	return (
		event.robotEventsSku !== saved.robotEventsSku ||
		event.robotEventsEventId !== saved.robotEventsEventId ||
		event.divisionId !== saved.divisionId ||
		event.eventName !== saved.eventName ||
		event.program !== saved.program ||
		event.eventGradeLevel !== saved.eventGradeLevel ||
		!sameTeams(eventTeams(input.teams, saved), saved.teamInfos) ||
		awardsSelectionChanged(input.awards, saved.awards)
	);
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
	groupTeamInfos: TeamInfo[];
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
		teamInfos: section === 'event' ? input.eventTeamInfos : section === 'teams' ? input.groupTeamInfos : live.teamInfos,
		judgeGroups: input.judgeGroups,
		awards: section === 'awards' || (section === 'event' && input.writeEventAwards) ? input.awards : live.awards
	};
}

export type EventSettingsEntryPage = 'event' | 'awards';

let requestedEventSettingsPage: EventSettingsEntryPage = 'event';

/** The next Event Settings visit opens on this page, then returns to Event. */
export function openEventSettings(page: EventSettingsEntryPage): void {
	requestedEventSettingsPage = page;
}

export function takeEventSettingsPage(): EventSettingsEntryPage {
	const page = requestedEventSettingsPage;
	requestedEventSettingsPage = 'event';
	return page;
}
