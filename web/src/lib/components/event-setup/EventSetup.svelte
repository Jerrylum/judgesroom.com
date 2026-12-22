<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import AwardSelectionStep from './AwardSelectionStep.svelte';
	import JudgingSettingsStep from './JudgingSettingsStep.svelte';
	import MiscellaneousStep from './MiscellaneousStep.svelte';
	import { onMount } from 'svelte';
	import { app, AppUI, dialogs, gtag } from '#lib/index.svelte.ts';
	import { AwardOptions, getOfficialAwardOptionsList, restoreAwardOptions } from '#lib/award.svelte.ts';
	import { EditingJudgeGroup } from '#lib/judging.svelte.ts';
	import { type TeamInfoAndData } from '#lib/team.svelte.ts';
	import type { Program } from '@judgesroom.com/protocol/src/award';
	import {
		initialNotebookDevelopmentStatus,
		notebookDevelopmentStatusForSetupSave,
		type NotebookSubmissionMethod
	} from '@judgesroom.com/protocol/src/team';
	import { LATEST_JUDGE_GUIDE_VERSION, type JudgeGuideVersion } from '@judgesroom.com/protocol/src/judge-guide';
	import {
		dismissJudgeGuideNotice,
		judgeGuideNoticeEpoch,
		wasJudgeGuideNoticeDismissed
	} from '#lib/judge-guide-notice.ts';
	import {
		MAX_JUDGE_GROUPS_PER_ROOM,
		MAX_JUDGES_PER_ROOM,
		type JudgingMethod,
		type Judge,
		type JudgingStep
	} from '@judgesroom.com/protocol/src/judging';
	import { getEventGradeLevelOptions } from '#lib/event.svelte.ts';
	import { isEventStepReady, type RosterStatus } from '#lib/event-setup.ts';
	import type { RobotEventsImportedData } from '#lib/robotevents-source.ts';
	import { DEFAULT_RUBRIC_SCORE_STEP, type EssentialData, type EventGradeLevel } from '@judgesroom.com/protocol/src/event';
	import EventCodeSetup from './EventCodeSetup.svelte';
	import AccessLinkVerifyDialog from '#lib/components/access/AccessLinkVerifyDialog.svelte';
	import { translateConnectionCloseReason } from '#lib/app.svelte.ts';
	import { errorToString } from '#lib/utils.svelte.ts';

	// Step management
	let currentStep = $state(0);

	let isEditingEventSetup = $state(false);
	let loaded = $state(false);
	let accessControlEnabled = $state(false);
	let wasAccessControlEnabled = $state(false);
	let notebookRubricScoreStep = $state(DEFAULT_RUBRIC_SCORE_STEP);
	let interviewRubricScoreStep = $state(DEFAULT_RUBRIC_SCORE_STEP);
	let notebookSubmissionMethod: NotebookSubmissionMethod = $state('digital');
	let robotEventsApiToken = $state('');
	let removeRobotEventsApiToken = $state(false);
	let robotEventsApiTokenConfigured = $state(false);
	let importMethod = $state<'robotevents' | 'manual'>('robotevents');
	let rosterStatus = $state<RosterStatus>('idle');
	let divisionLabel = $state<string | null>(null);
	let importedData = $state<RobotEventsImportedData | null>(null);

	// RobotEvents import state
	let robotEventsSku: string | null = $state(null);
	let robotEventsEventId: number | null = $state(null);
	let divisionId: number | null = $state(null);

	// Event setup state
	let eventName: string = $state('My Event');
	let selectedProgram: Program = $state('V5RC');
	let selectedEventGradeLevel: EventGradeLevel = $state('Blended');

	// Teams
	let teams: TeamInfoAndData[] = $state([]);

	// Judging
	let judgingMethod: JudgingMethod = $state('assigned');
	let judgingStep: JudgingStep = $state('beginning');
	let judgeGuideVersion: JudgeGuideVersion = $state(LATEST_JUDGE_GUIDE_VERSION);
	let judgeGroups: EditingJudgeGroup[] = $state([]);

	// Award state - will be managed by the AwardSelectionStep
	let awardOptions: AwardOptions[] = $state([]);

	/**
	 * Load current data from app
	 */
	function loadCurrentData() {
		const eventSetup = app.getEssentialData();
		const allTeamData = app.getAllTeamData();

		if (eventSetup) {
			isEditingEventSetup = true;

			// Load RobotEvents import info
			robotEventsSku = eventSetup.robotEventsSku;
			robotEventsEventId = eventSetup.robotEventsEventId;
			divisionId = eventSetup.divisionId;

			// Load event info
			eventName = eventSetup.eventName;
			selectedProgram = eventSetup.program;
			selectedEventGradeLevel = eventSetup.eventGradeLevel;

			// Load awards
			const gradeOptions = getEventGradeLevelOptions(selectedProgram);
			const possibleGrades = gradeOptions.find((g) => g.value === selectedEventGradeLevel)?.grades ?? [];
			const officialAwardOptions = getOfficialAwardOptionsList(selectedProgram, possibleGrades, eventSetup.judgeGuideVersion);
			awardOptions = restoreAwardOptions(eventSetup.awards, officialAwardOptions, selectedProgram);

			// Load teams
			teams = eventSetup.teamInfos.map((teamInfo) => {
				const teamData = allTeamData[teamInfo.id] || {
					id: teamInfo.id,
					notebookLink: '',
					hasInnovateAwardSubmissionForm: false,
					notebookDevelopmentStatus: initialNotebookDevelopmentStatus(eventSetup.notebookSubmissionMethod, ''),
					absent: false
				};
				return { ...teamInfo, ...teamData } satisfies TeamInfoAndData;
			});

			// Load judging setup
			judgingMethod = eventSetup.judgingMethod;
			judgingStep = eventSetup.judgingStep;
			judgeGuideVersion = eventSetup.judgeGuideVersion;
			accessControlEnabled = eventSetup.accessControlEnabled;
			wasAccessControlEnabled = eventSetup.accessControlEnabled;
			notebookRubricScoreStep = eventSetup.notebookRubricScoreStep;
			interviewRubricScoreStep = eventSetup.interviewRubricScoreStep;
			notebookSubmissionMethod = eventSetup.notebookSubmissionMethod;
			judgeGroups = eventSetup.judgeGroups.map((group) => {
				const judgeGroup = new EditingJudgeGroup(group.name);
				// Copy the properties instead of setting id directly
				Object.assign(judgeGroup, { id: group.id });

				judgeGroup.assignedTeams = group.assignedTeams.map((id) => teams.find((t) => t.id === id) ?? null).filter((t) => t !== null);

				return judgeGroup;
			});
		}
	}

	const totalSteps = 4;
	const eventStepReady = $derived(isEventStepReady({ importMethod, eventName, rosterStatus, teamCount: teams.length }));
	const setupBlockers = $derived.by(() => {
		if (eventStepReady || currentStep !== totalSteps) return [];
		return [{ step: 1, label: m.event_and_teams() }];
	});

	function judgeRosterForSave(): {
		groups: { id: string; name: string; assignedTeams: string[] }[];
		judges: Judge[];
	} {
		const teamIds = new Set(teams.map((team) => team.id));
		if (app.isJudgesRoomJoined()) {
			const liveGroups = app.getAllJudgeGroups();
			const source =
				liveGroups.length > 0
					? liveGroups
					: judgeGroups.map((group) => ({
							id: group.id,
							name: group.name,
							assignedTeams: group.assignedTeams.map((team) => team.id)
						}));
			const groups = source.map((group) => ({
				id: group.id,
				name: group.name,
				assignedTeams: group.assignedTeams.filter((teamId) => teamIds.has(teamId))
			}));
			const groupIds = new Set(groups.map((group) => group.id));
			return {
				groups,
				judges: app.getAllJudges().filter((judge) => groupIds.has(judge.groupId))
			};
		}

		const source = judgeGroups.length > 0 ? judgeGroups : [new EditingJudgeGroup('Group 1')];
		return {
			groups: source.map((group) => ({
				id: group.id,
				name: group.name,
				assignedTeams: []
			})),
			judges: []
		};
	}

	function selectedAwardNames(options: { name: string; isSelected: boolean }[]): string[] {
		return options.filter((award) => award.isSelected).map((award) => award.name);
	}

	const removedSavedAwardNames = $derived.by(() => {
		if (!app.isJudgesRoomJoined()) return [];
		const saved = app.getEssentialData();
		if (!saved) return [];
		const kept = new Set(selectedAwardNames(awardOptions));
		return saved.awards.map((award) => award.name).filter((name) => !kept.has(name));
	});

	function nextStep() {
		if (currentStep < totalSteps) {
			currentStep++;
		}
	}

	function goToStep(step: number) {
		if (step < 1 || step > totalSteps || step === currentStep) return;
		currentStep = step;
	}

	function prevStep() {
		if (currentStep <= 1) return;
		currentStep--;
	}

	async function trySaveRobotEventsApiToken(): Promise<boolean> {
		try {
			if (removeRobotEventsApiToken) {
				await app.wrpcClient.robotevents.setRobotEventsApiToken.mutation({ token: '' });
				robotEventsApiTokenConfigured = false;
				removeRobotEventsApiToken = false;
				robotEventsApiToken = '';
				return true;
			}
			const token = robotEventsApiToken.trim();
			if (!token) return true;
			await app.wrpcClient.robotevents.setRobotEventsApiToken.mutation({ token });
			robotEventsApiTokenConfigured = true;
			robotEventsApiToken = '';
			return true;
		} catch (error) {
			console.error('Failed to save VEX Events API Token:', error);
			return false;
		}
	}

	function replaceAwardsForCurrentProgram() {
		const possibleGrades =
			getEventGradeLevelOptions(selectedProgram).find((grade) => grade.value === selectedEventGradeLevel)?.grades ?? [];
		awardOptions = getOfficialAwardOptionsList(selectedProgram, possibleGrades, judgeGuideVersion);
	}

	async function completeSetup(turnstileToken?: string): Promise<boolean> {
		const roster = judgeRosterForSave();
		if (roster.judges.length > MAX_JUDGES_PER_ROOM) {
			app.addErrorNotice(m.too_many_judges({ count: MAX_JUDGES_PER_ROOM }));
			return false;
		}
		if (roster.groups.length > MAX_JUDGE_GROUPS_PER_ROOM) {
			app.addErrorNotice(m.too_many_judge_groups({ count: MAX_JUDGE_GROUPS_PER_ROOM }));
			return false;
		}
		if (!app.isJudgesRoomJoined() && !eventStepReady) return false;

		try {
			// Create the event setup object
			const essentialData = {
				robotEventsSku,
				robotEventsEventId,
				divisionId,
				eventName,
				program: selectedProgram,
				eventGradeLevel: selectedEventGradeLevel,
				judgingMethod,
				judgingStep,
				accessControlEnabled,
				judgeGuideVersion: app.isJudgesRoomJoined() ? judgeGuideVersion : LATEST_JUDGE_GUIDE_VERSION,
				notebookRubricScoreStep,
				interviewRubricScoreStep,
				notebookSubmissionMethod,
				teamInfos: teams.map((team) => ({
					id: team.id,
					number: team.number,
					name: team.name,
					city: team.city,
					state: team.state,
					country: team.country,
					shortName: team.shortName,
					school: team.school,
					grade: team.grade,
					group: team.group
				})),
				judgeGroups: roster.groups,
				awards: awardOptions.filter((award) => award.isSelected).map((award) => award.generateAward())
			} satisfies EssentialData;

			const previousMethod = app.getEssentialData()?.notebookSubmissionMethod ?? notebookSubmissionMethod;
			const isNewRoom = !app.isJudgesRoomJoined();
			const teamData = teams.map((team) => ({
				id: team.id,
				notebookLink: team.notebookLink,
				hasInnovateAwardSubmissionForm: team.hasInnovateAwardSubmissionForm,
				notebookDevelopmentStatus: notebookDevelopmentStatusForSetupSave({
					isNewRoom,
					previousMethod,
					nextMethod: notebookSubmissionMethod,
					notebookLink: team.notebookLink,
					status: team.notebookDevelopmentStatus
				}),
				absent: team.absent
			}));

			if (app.isJudgesRoomJoined()) {
				await app.wrpcClient.essential.updateEssentialData.mutation(essentialData);
				await app.wrpcClient.team.updateAllTeamData.mutation(teamData);
				await app.wrpcClient.judge.updateAllJudges.mutation(roster.judges);
				app.handleEssentialDataUpdate(essentialData);
				AppUI.appPhase = 'workspace';
				const tokenSaved = await trySaveRobotEventsApiToken();
				if (!tokenSaved) app.addErrorNotice(m.event_saved_token_not_saved());

				if (accessControlEnabled && !wasAccessControlEnabled) {
					const accessLink = app.getJudgesRoomUrl();
					await dialogs.showCustom(AccessLinkVerifyDialog, {
						props: { accessLink },
						maxWidth: 'max-w-xl'
					});
				}
			} else {
				await app.createJudgesRoom({
					essentialData,
					teamData,
					judges: roster.judges,
					turnstileToken
				});
				if (accessControlEnabled) {
					app.setCurrentUserLocally({ role: 'judge_advisor' });
				} else {
					await app.selectUser({ role: 'judge_advisor' });
				}

				AppUI.appPhase = 'workspace';
				const tokenSaved = await trySaveRobotEventsApiToken();
				if (!tokenSaved) app.addErrorNotice(m.room_created_token_not_saved());

				if (accessControlEnabled) {
					const accessLink = app.getJudgesRoomUrl();
					await dialogs.showCustom(AccessLinkVerifyDialog, {
						props: { accessLink },
						maxWidth: 'max-w-xl'
					});
				}
			}

			gtag('event', 'event_setup_completed', {
				isEditingEventSetup,
				divisionId,
				awardCount: awardOptions.length,
				teamCount: teams.length,
				judgeGroupCount: roster.groups.length,
				judgingMethod,
				isImportingFromRobotEvents: robotEventsSku && robotEventsEventId && divisionId
			});
			return true;
		} catch (error) {
			console.error('Failed to complete setup:', error);

			const message = translateConnectionCloseReason(errorToString(error));
			if (message) {
				app.addErrorNotice(message);
			}

			// TODO: This will be a major issue, ask the user to report the issue to the developer
			return false;
		}
	}

	// A room always has at least one judge group, even while that step is closed.
	$effect(() => {
		if (!loaded) return;
		if (judgeGroups.length === 0) {
			judgeGroups.push(new EditingJudgeGroup('Group 1'));
		}
	});

	let judgeGuideNoticeStarted = false;
	$effect(() => {
		if (!loaded || currentStep !== 3 || isEditingEventSetup || app.isJudgesRoomJoined()) return;
		if (judgeGuideNoticeStarted || wasJudgeGuideNoticeDismissed('new')) return;

		judgeGuideNoticeStarted = true;
		const epoch = judgeGuideNoticeEpoch();
		void dialogs
			.showAlert({
				title: m.new_competition_judge_guide_title({ version: LATEST_JUDGE_GUIDE_VERSION }),
				message: m.new_competition_judge_guide_message({ version: LATEST_JUDGE_GUIDE_VERSION }),
				confirmText: 'OK',
				confirmButtonClass: 'primary'
			})
			.then(() => {
				dismissJudgeGuideNotice('new', epoch);
			});
	});

	// Initialize component
	onMount(async () => {
		// Load current data from app
		loadCurrentData();
		if (!app.getEssentialData()) replaceAwardsForCurrentProgram();
		currentStep = 1;
		if (app.isJudgesRoomJoined()) {
			try {
				const status = await app.wrpcClient.robotevents.getRobotEventsApiTokenStatus.query();
				robotEventsApiTokenConfigured = status.configured;
			} catch (error) {
				console.error('Error loading VEX Events API Token status:', error);
			}
		}
		loaded = true;
	});
</script>

<svelte:head>
	<title>{m.event_setup()} | Judges' Room</title>
</svelte:head>

<div class="h-full overflow-auto bg-slate-100 p-2 md:p-6">
	<div class="mx-auto max-w-5xl space-y-2 md:space-y-6">
		<div class="mb-4 md:mb-8">
			<div class="flex items-center justify-between gap-3 md:hidden">
				<h1 class="text-xl font-bold text-gray-900">{m.event_setup()}</h1>
				<div class="text-sm font-medium text-gray-600">
					{m.step_of({ current: currentStep, total: totalSteps })}
				</div>
			</div>
			<div class="hidden items-center justify-between gap-6 md:flex">
				<h1 class="text-3xl font-bold text-gray-900">{m.event_setup()}</h1>
				{@render setupSteps()}
			</div>
		</div>

		<div class="rounded-lg bg-white p-6 shadow-sm">
			{#if currentStep === 1}
				<EventCodeSetup
					{isEditingEventSetup}
					bind:robotEventsSku
					bind:robotEventsEventId
					bind:divisionId
					bind:eventName
					bind:selectedProgram
					bind:selectedEventGradeLevel
					bind:teams
					bind:awardOptions
					{notebookSubmissionMethod}
					{judgeGuideVersion}
					bind:robotEventsApiToken
					bind:removeRobotEventsApiToken
					{robotEventsApiTokenConfigured}
					bind:importMethod
					bind:rosterStatus
					bind:divisionLabel
					bind:importedData
					onManualProgramGradeChange={replaceAwardsForCurrentProgram}
					onNext={nextStep}
				/>
			{:else if currentStep === 2}
				<JudgingSettingsStep
					bind:judgingMethod
					bind:notebookSubmissionMethod
					bind:notebookRubricScoreStep
					bind:interviewRubricScoreStep
					onNext={nextStep}
					onPrev={prevStep}
				/>
			{:else if currentStep === 3}
				<AwardSelectionStep
					{selectedProgram}
					{selectedEventGradeLevel}
					{judgeGuideVersion}
					bind:allAwardOptions={awardOptions}
					onNext={nextStep}
					onPrev={prevStep}
				/>
			{:else if currentStep === 4}
				<MiscellaneousStep
					onPrev={prevStep}
					onComplete={completeSetup}
					onJumpToStep={goToStep}
					removedAwardNames={removedSavedAwardNames}
					blockers={setupBlockers}
					isJudgesRoomJoined={app.isJudgesRoomJoined()}
					bind:accessControlEnabled
				/>
			{/if}
		</div>
	</div>
</div>

{#snippet setupSteps()}
	<div class="flex items-center">
		{#each Array(totalSteps) as _, i (i)}
			{@const step = i + 1}
			{@const reached = step <= currentStep}
			<div class="flex items-center">
				<div
					class={[
						'flex h-8 w-8 items-center justify-center rounded-full text-sm font-medium',
						reached ? 'bg-slate-900 text-white' : 'bg-gray-200 text-gray-500'
					]}
				>
					{step}
				</div>
				{#if step < totalSteps}
					<div class={['mx-2 h-0.5 w-12', step < currentStep ? 'bg-slate-900' : 'bg-gray-200']}></div>
				{/if}
			</div>
		{/each}
	</div>
{/snippet}

<style lang="postcss">
	@reference 'tailwindcss';

	:global {
		body {
			@apply bg-slate-100;
		}
	}
</style>
