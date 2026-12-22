import { describe, expect, it } from 'vitest';
import { compileModule } from 'svelte/compiler';
// @ts-expect-error Svelte's client runtime ships without declarations for this test.
import * as runtime from 'svelte/internal/client';
import type { Award } from '@judgesroom.com/protocol/src/award';
import type { EssentialData } from '@judgesroom.com/protocol/src/event';
import type { TeamData, TeamInfo } from '@judgesroom.com/protocol/src/team';
import { robotEventsRequestError } from '@judgesroom.com/robotevents/src/download';
import {
	awardsSelectionChanged,
	eventSaveSelection,
	initialVexEventsConnectionMode,
	isEventStepReady,
	isRobotEventsRateLimit,
	settingsImportToken,
	isVexEventsConnectionDirty,
	showVexEventsConnectionForm,
	removedTeams,
	resolveEventSettingsBaseline,
	rosterImportIsCurrent,
	importedRosterOutcome,
	recoverFailedEventImport,
	sectionEssentialData,
	sectionIsDirty,
	judgesSectionIsDirty,
	changeSettingsPage,
	openEventSettings,
	takeEventSettingsPage,
	selectVexEventsConnectionMode,
	shouldWriteEventAwards,
	startRosterImport,
	teamDataForEventSave,
	vexEventCodeMatches
} from './event-setup';

const TEAM_ID = '11111111-1111-4111-8111-111111111111';
const GROUP_ID = '22222222-2222-4222-8222-222222222222';

function award(name: string): Award {
	return {
		name,
		type: 'judged',
		acceptedGrades: ['High School'],
		winnersCount: 1,
		requireNotebook: false,
		requireTeamInterview: true
	};
}

function team(id = TEAM_ID): TeamInfo {
	return {
		id,
		number: '123A',
		name: 'Team',
		city: 'City',
		state: '',
		country: 'Country',
		shortName: 'Team',
		school: 'School',
		grade: 'High School',
		group: '123'
	};
}

function liveRoom(awards: Award[]): EssentialData {
	return {
		robotEventsSku: null,
		robotEventsEventId: null,
		divisionId: null,
		eventName: 'My Event',
		program: 'V5RC',
		eventGradeLevel: 'Blended',
		judgingMethod: 'assigned',
		judgingStep: 'beginning',
		accessControlEnabled: false,
		judgeGuideVersion: '2026.12.16',
		notebookRubricScoreStep: 0.1,
		interviewRubricScoreStep: 0.1,
		notebookSubmissionMethod: 'digital',
		teamInfos: [team()],
		judgeGroups: [{ id: GROUP_ID, name: 'Group 1', assignedTeams: [TEAM_ID] }],
		awards
	};
}

describe('isEventStepReady', () => {
	it('accepts a manual room once it has a team', () => {
		expect(isEventStepReady({ importMethod: 'manual', eventName: 'My Event', rosterStatus: 'idle', teamCount: 2 })).toBe(true);
		expect(isEventStepReady({ importMethod: 'manual', eventName: 'My Event', rosterStatus: 'ready', teamCount: 0 })).toBe(false);
	});

	it('accepts an official room only after a roster with teams is ready', () => {
		const base = { importMethod: 'robotevents' as const, eventName: 'My Event', teamCount: 2 };
		expect(isEventStepReady({ ...base, rosterStatus: 'idle' })).toBe(false);
		expect(isEventStepReady({ ...base, rosterStatus: 'loading' })).toBe(false);
		expect(isEventStepReady({ ...base, rosterStatus: 'failed' })).toBe(false);
		expect(isEventStepReady({ ...base, rosterStatus: 'ready', teamCount: 0 })).toBe(false);
		expect(isEventStepReady({ ...base, rosterStatus: 'ready' })).toBe(true);
	});

	it('rejects an event name with surrounding spaces', () => {
		expect(isEventStepReady({ importMethod: 'manual', eventName: ' My Event', rosterStatus: 'ready', teamCount: 1 })).toBe(false);
	});
});

describe('isRobotEventsRateLimit', () => {
	it('recognizes a rate-limit failure', () => {
		expect(isRobotEventsRateLimit(new Error('429 Too Many Requests'))).toBe(true);
		expect(isRobotEventsRateLimit({ status: 429 })).toBe(true);
		expect(isRobotEventsRateLimit(new Error('Event not found'))).toBe(false);
		expect(isRobotEventsRateLimit(robotEventsRequestError({ response: { status: 429 } }, 'Event not found'))).toBe(true);
	});

	it('uses a token typed for this import and the shared pool when the field is blank', () => {
		expect(settingsImportToken('  own-token  ')).toBe('own-token');
		expect(settingsImportToken('')).toBeNull();
		expect(settingsImportToken('   ')).toBeNull();
	});
});

describe('VEX Events connection mode', () => {
	it('keeps the connection form hidden until the token status loads', () => {
		expect(showVexEventsConnectionForm('failed')).toBe(false);
		expect(showVexEventsConnectionForm('ready')).toBe(true);
	});

	it('starts on the shared API token pool when no room token is saved and requires a token before saving', () => {
		expect(initialVexEventsConnectionMode(false, false, '')).toBe('shared');
		const toOwn = selectVexEventsConnectionMode('own', false, '');
		expect(toOwn).toEqual({ mode: 'own', token: '', remove: false });
		expect(isVexEventsConnectionDirty(toOwn.remove, toOwn.token)).toBe(false);
		expect(isVexEventsConnectionDirty(toOwn.remove, 'tok_123')).toBe(true);

		const backToShared = selectVexEventsConnectionMode('shared', false, 'tok_123');
		expect(backToShared).toEqual({ mode: 'shared', token: '', remove: false });
		expect(isVexEventsConnectionDirty(backToShared.remove, backToShared.token)).toBe(false);
	});

	it('starts on own token when configured and marks removal when switching to the shared API token pool', () => {
		expect(initialVexEventsConnectionMode(true, false, '')).toBe('own');
		const toShared = selectVexEventsConnectionMode('shared', true, 'replacement');
		expect(toShared).toEqual({ mode: 'shared', token: '', remove: true });
		expect(isVexEventsConnectionDirty(toShared.remove, toShared.token)).toBe(true);

		const backToOwn = selectVexEventsConnectionMode('own', true, toShared.token);
		expect(backToOwn).toEqual({ mode: 'own', token: '', remove: false });
		expect(isVexEventsConnectionDirty(backToOwn.remove, backToOwn.token)).toBe(false);
	});
});

describe('eventSaveSelection', () => {
	it('keeps a newer live roster and award list when the event draft did not change them', () => {
		const baseline = liveRoom([award('Think Award')]);
		const live = liveRoom([award('Innovate Award')]);
		live.teamInfos = [{ ...team(), name: 'Updated live' }];
		const selection = eventSaveSelection({
			baseline,
			live,
			event: { program: baseline.program, eventGradeLevel: baseline.eventGradeLevel },
			teams: baseline.teamInfos,
			awards: baseline.awards
		});
		expect(selection.writeEventAwards).toBe(false);
		expect(selection.teamInfos).toEqual(live.teamInfos);
	});

	it('writes a renamed team and keeps the live group', () => {
		const baseline = liveRoom([award('Think Award')]);
		const live = liveRoom([award('Think Award')]);
		live.teamInfos = [{ ...team(), group: 'Live group' }];
		const selection = eventSaveSelection({
			baseline,
			live,
			event: { program: baseline.program, eventGradeLevel: baseline.eventGradeLevel },
			teams: [{ ...team(), name: 'Renamed', group: 'Draft group' }],
			awards: baseline.awards
		});
		expect(selection.teamInfos[0]?.name).toBe('Renamed');
		expect(selection.teamInfos[0]?.group).toBe('Live group');
		expect(selection.writeEventAwards).toBe(false);
	});

	it('writes awards when this draft changed the program or the award list', () => {
		const baseline = liveRoom([award('Think Award')]);
		const selection = eventSaveSelection({
			baseline,
			live: baseline,
			event: { program: 'VIQRC', eventGradeLevel: 'ES Only' },
			teams: baseline.teamInfos,
			awards: [award('Innovate Award')]
		});
		expect(selection.writeEventAwards).toBe(true);
	});
});

describe('removedTeams', () => {
	it('lists teams a roster save would delete and ignores teams that remain', () => {
		const current = team();
		const added = team('33333333-3333-4333-8333-333333333333');
		expect(removedTeams([], [current])).toEqual([current]);
		expect(removedTeams([current, added], [current])).toEqual([]);
	});
});

describe('settings baseline and page changes', () => {
	it('keeps a concurrent roster when the loaded draft did not change it', () => {
		const captured = liveRoom([award('Think Award')]);
		const live = liveRoom([award('Think Award')]);
		live.teamInfos = [{ ...team(), name: 'Concurrent update' }];
		const baseline = resolveEventSettingsBaseline(captured);
		expect(baseline).toBe(captured);
		expect(resolveEventSettingsBaseline(null)).toBeNull();
		const selection = eventSaveSelection({
			baseline: baseline!,
			live,
			event: { program: captured.program, eventGradeLevel: captured.eventGradeLevel },
			teams: captured.teamInfos,
			awards: captured.awards
		});
		expect(selection.teamInfos).toEqual(live.teamInfos);
		expect(selection.writeEventAwards).toBe(false);

		const saved = { ...live, teamInfos: selection.teamInfos };
		const again = eventSaveSelection({
			baseline: saved,
			live: saved,
			event: { program: saved.program, eventGradeLevel: saved.eventGradeLevel },
			teams: saved.teamInfos,
			awards: saved.awards
		});
		expect(again.teamInfos).toEqual(saved.teamInfos);
	});

	it('ignores an older roster import after a newer one starts', () => {
		const first = startRosterImport(0);
		const second = startRosterImport(first.current);
		expect(rosterImportIsCurrent(first.request, second.current)).toBe(false);
		expect(rosterImportIsCurrent(second.request, second.current)).toBe(true);
	});

	it('keeps the previous event when a reimport fails', () => {
		expect(
			recoverFailedEventImport({
				previousSku: 'VE-V5-26-11111',
				typedSku: 'VE-V5-26-22222',
				previousRosterStatus: 'ready',
				previousRosterFailure: null,
				failure: 'error'
			})
		).toEqual({
			inputSku: 'VE-V5-26-11111',
			keepPreviousImport: true,
			rosterStatus: 'ready',
			rosterFailure: null
		});
		expect(
			recoverFailedEventImport({
				previousSku: 'VE-V5-26-11111',
				typedSku: 'VE-V5-26-22222',
				previousRosterStatus: 'idle',
				previousRosterFailure: null,
				failure: 'empty'
			})
		).toEqual({
			inputSku: 'VE-V5-26-11111',
			keepPreviousImport: true,
			rosterStatus: 'idle',
			rosterFailure: null
		});
	});

	it('clears a first event import that fails', () => {
		expect(
			recoverFailedEventImport({
				previousSku: null,
				typedSku: 'VE-V5-26-22222',
				previousRosterStatus: 'idle',
				previousRosterFailure: null,
				failure: 'error'
			})
		).toEqual({
			inputSku: 'VE-V5-26-22222',
			keepPreviousImport: false,
			rosterStatus: 'failed',
			rosterFailure: 'error'
		});
		expect(vexEventCodeMatches('VE-V5-26-22222', 'VE-V5-26-11111')).toBe(false);
		expect(vexEventCodeMatches('VE-V5-26-11111', 'VE-V5-26-11111')).toBe(true);
		expect(vexEventCodeMatches('VE-V5-26-22222', null)).toBe(true);
	});

	it('reports an empty team import as kept or empty instead of a successful import', () => {
		expect(importedRosterOutcome(0, 2)).toBe('kept');
		expect(importedRosterOutcome(0, 0)).toBe('empty');
		expect(importedRosterOutcome(3, 2)).toBe('applied');
	});

	it('restores a discarded draft before the next settings page is shown', () => {
		const order: string[] = [];
		changeSettingsPage({
			dirty: true,
			restore: () => order.push('restore'),
			show: () => order.push('show')
		});
		expect(order).toEqual(['restore', 'show']);
		const clean: string[] = [];
		changeSettingsPage({
			dirty: false,
			restore: () => clean.push('restore'),
			show: () => clean.push('show')
		});
		expect(clean).toEqual(['show']);
	});
});

describe('settings save baseline', () => {
	it('clears the dirty flag after every successful save when the baseline is reactive', () => {
		const source = [
			'let live = $state({ name: "A" });',
			'let savedSetup = $state(null);',
			'let draft = $state("A");',
			'const dirty = $derived.by(() => (savedSetup ?? live).name !== draft);',
			'globalThis.__settingsDirtyProbe = {',
			'  save(name) {',
			'    draft = name;',
			'    const before = dirty;',
			'    live = { name };',
			'    savedSetup = { name };',
			'    return { before, after: dirty };',
			'  }',
			'};'
		].join('\n');
		const { js } = compileModule(source, { filename: 'settings-dirty.svelte.js', generate: 'client', dev: false });
		const body = js.code.replace(/import .*?;/g, '');
		new Function('$', body)(runtime);
		const probe = (globalThis as unknown as { __settingsDirtyProbe: { save: (name: string) => { before: boolean; after: boolean } } })
			.__settingsDirtyProbe;
		expect(probe.save('B')).toEqual({ before: true, after: false });
		expect(probe.save('C')).toEqual({ before: true, after: false });
	});
});

describe('shouldWriteEventAwards', () => {
	it('keeps an imported selection when the program did not change', () => {
		const imported = [award('Innovate Award')];
		const saved = [award('Think Award')];
		expect(awardsSelectionChanged(imported, saved)).toBe(true);
		expect(shouldWriteEventAwards(false, imported, saved)).toBe(true);
		expect(shouldWriteEventAwards(false, saved, saved)).toBe(false);
	});
});

describe('sectionIsDirty', () => {
	function form(saved: EssentialData) {
		return {
			saved,
			event: {
				robotEventsSku: saved.robotEventsSku,
				robotEventsEventId: saved.robotEventsEventId,
				divisionId: saved.divisionId,
				eventName: saved.eventName,
				program: saved.program,
				eventGradeLevel: saved.eventGradeLevel
			},
			judging: {
				judgingMethod: saved.judgingMethod,
				notebookSubmissionMethod: saved.notebookSubmissionMethod,
				notebookRubricScoreStep: saved.notebookRubricScoreStep,
				interviewRubricScoreStep: saved.interviewRubricScoreStep
			},
			accessControlEnabled: saved.accessControlEnabled,
			teams: saved.teamInfos,
			awards: saved.awards
		};
	}

	it('stays clean when the form matches the saved room', () => {
		const saved = liveRoom([award('Think Award')]);
		expect(sectionIsDirty({ ...form(saved), section: 'event' })).toBe(false);
		expect(sectionIsDirty({ ...form(saved), section: 'judging' })).toBe(false);
		expect(sectionIsDirty({ ...form(saved), section: 'teams' })).toBe(false);
		expect(sectionIsDirty({ ...form(saved), section: 'awards' })).toBe(false);
		expect(sectionIsDirty({ ...form(saved), section: 'review' })).toBe(false);
	});

	it('treats a reverted value as clean and a real edit as dirty', () => {
		const saved = liveRoom([award('Think Award')]);
		const edited = form(saved);
		edited.judging = { ...edited.judging, notebookRubricScoreStep: 0.5 };
		expect(sectionIsDirty({ ...edited, section: 'judging' })).toBe(true);
		expect(sectionIsDirty({ ...form(saved), section: 'judging' })).toBe(false);
		expect(sectionIsDirty({ ...edited, section: 'event' })).toBe(false);
	});

	it('marks the event section dirty for a team identity change', () => {
		const saved = liveRoom([award('Think Award')]);
		const renamed = form(saved);
		renamed.teams = [{ ...saved.teamInfos[0], name: 'Renamed' }];
		expect(sectionIsDirty({ ...renamed, section: 'event' })).toBe(true);
		expect(sectionIsDirty({ ...renamed, section: 'awards' })).toBe(false);
	});

	it('keeps a team group change on the teams section', () => {
		const saved = liveRoom([award('Think Award')]);
		const regrouped = form(saved);
		regrouped.teams = [{ ...saved.teamInfos[0], group: '456' }];
		expect(sectionIsDirty({ ...regrouped, section: 'event' })).toBe(false);
		expect(sectionIsDirty({ ...regrouped, section: 'awards' })).toBe(false);
		expect(sectionIsDirty({ ...regrouped, section: 'teams' })).toBe(true);
	});

	it('marks awards and access control independently', () => {
		const saved = liveRoom([award('Think Award')]);
		const nextAwards = form(saved);
		nextAwards.awards = [award('Innovate Award')];
		expect(sectionIsDirty({ ...nextAwards, section: 'awards' })).toBe(true);
		expect(sectionIsDirty({ ...nextAwards, section: 'review' })).toBe(false);
		expect(sectionIsDirty({ ...form(saved), section: 'review', accessControlEnabled: true })).toBe(true);
	});
});

describe('judgesSectionIsDirty', () => {
	const JUDGE_ID = '33333333-3333-4333-8333-333333333333';

	it('stays clean when groups and judges match the saved roster', () => {
		const saved = liveRoom([award('Think Award')]);
		const judges = [{ id: JUDGE_ID, name: 'Alex', groupId: GROUP_ID }];
		expect(
			judgesSectionIsDirty({
				savedGroups: saved.judgeGroups,
				savedJudges: judges,
				groups: saved.judgeGroups,
				judges
			})
		).toBe(false);
	});

	it('marks a group rename, assignment change, or judge rename as dirty', () => {
		const saved = liveRoom([award('Think Award')]);
		const judges = [{ id: JUDGE_ID, name: 'Alex', groupId: GROUP_ID }];
		expect(
			judgesSectionIsDirty({
				savedGroups: saved.judgeGroups,
				savedJudges: judges,
				groups: [{ ...saved.judgeGroups[0], name: 'Design' }],
				judges
			})
		).toBe(true);
		expect(
			judgesSectionIsDirty({
				savedGroups: saved.judgeGroups,
				savedJudges: judges,
				groups: [{ ...saved.judgeGroups[0], assignedTeams: [] }],
				judges
			})
		).toBe(true);
		expect(
			judgesSectionIsDirty({
				savedGroups: saved.judgeGroups,
				savedJudges: judges,
				groups: saved.judgeGroups,
				judges: [{ id: JUDGE_ID, name: 'Alex Chen', groupId: GROUP_ID }]
			})
		).toBe(true);
	});
});

describe('section saves', () => {
	it('keeps live notebook data for an existing team and initializes a new team', () => {
		const live: TeamData = {
			id: TEAM_ID,
			notebookLink: 'https://notes.example/123',
			hasInnovateAwardSubmissionForm: true,
			notebookDevelopmentStatus: 'fully_developed',
			absent: true
		};
		const saved = teamDataForEventSave([TEAM_ID, '33333333-3333-4333-8333-333333333333'], { [TEAM_ID]: live }, 'digital');
		expect(saved[0]).toEqual(live);
		expect(saved[1]).toMatchObject({
			notebookLink: '',
			hasInnovateAwardSubmissionForm: false,
			notebookDevelopmentStatus: 'not_submitted',
			absent: false
		});
	});

	it('changes judging settings without rewriting live awards or teams', () => {
		const live = liveRoom([award('Think Award')]);
		const next = sectionEssentialData({
			section: 'judging',
			live,
			event: {
				robotEventsSku: 'RE-V5-26-0001',
				robotEventsEventId: 10,
				divisionId: 2,
				eventName: 'Changed',
				program: 'VIQRC',
				eventGradeLevel: 'ES Only'
			},
			judging: {
				judgingMethod: 'walk_in',
				notebookSubmissionMethod: 'physical',
				notebookRubricScoreStep: 0.5,
				interviewRubricScoreStep: 1
			},
			accessControlEnabled: true,
			eventTeamInfos: [],
			groupTeamInfos: [],
			awards: [award('Innovate Award')],
			writeEventAwards: true,
			judgeGroups: live.judgeGroups
		});
		expect(next.judgingMethod).toBe('walk_in');
		expect(next.notebookSubmissionMethod).toBe('physical');
		expect(next.awards).toEqual(live.awards);
		expect(next.teamInfos).toEqual(live.teamInfos);
		expect(next.eventName).toBe(live.eventName);
		expect(next.accessControlEnabled).toBe(false);
		expect(next.judgeGuideVersion).toBe(live.judgeGuideVersion);
	});

	it('keeps a 2.0 judge guide pin when saving awards', () => {
		const live = { ...liveRoom([award('Think Award')]), judgeGuideVersion: '2.0' as const };
		const next = sectionEssentialData({
			section: 'awards',
			live,
			event: {
				robotEventsSku: live.robotEventsSku,
				robotEventsEventId: live.robotEventsEventId,
				divisionId: live.divisionId,
				eventName: live.eventName,
				program: live.program,
				eventGradeLevel: live.eventGradeLevel
			},
			judging: {
				judgingMethod: live.judgingMethod,
				notebookSubmissionMethod: live.notebookSubmissionMethod,
				notebookRubricScoreStep: live.notebookRubricScoreStep,
				interviewRubricScoreStep: live.interviewRubricScoreStep
			},
			accessControlEnabled: live.accessControlEnabled,
			eventTeamInfos: live.teamInfos,
			groupTeamInfos: live.teamInfos,
			awards: [{ ...award('Think Award'), requireNotebook: true }],
			writeEventAwards: true,
			judgeGroups: live.judgeGroups
		});
		expect(next.judgeGuideVersion).toBe('2.0');
		expect(next.awards[0]?.requireNotebook).toBe(true);
	});
});

describe('takeEventSettingsPage', () => {
	it('opens the requested page once, then returns to Event', () => {
		expect(takeEventSettingsPage()).toBe('event');
		openEventSettings('awards');
		expect(takeEventSettingsPage()).toBe('awards');
		expect(takeEventSettingsPage()).toBe('event');
	});
});
