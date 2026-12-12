<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import AwardSelectionStep from './AwardSelectionStep.svelte';
	import JudgingSettingsStep from './JudgingSettingsStep.svelte';
	import ReviewStep from './ReviewStep.svelte';
	import { onMount, tick } from 'svelte';
	import { app, AppUI, dialogs, gtag } from '#lib/index.svelte.ts';
	import { AwardOptions, getOfficialAwardOptionsList, restoreAwardOptions } from '#lib/award.svelte.ts';
	import { EditingJudgeGroup } from '#lib/judging.svelte.ts';
	import { type TeamInfoAndData } from '#lib/team.svelte.ts';
	import type { Program } from '@judgesroom.com/protocol/src/award';
	import type { EssentialData, EventGradeLevel } from '@judgesroom.com/protocol/src/event';
	import type { Award } from '@judgesroom.com/protocol/src/award';
	import {
		initialNotebookDevelopmentStatus,
		notebookDevelopmentStatusForSetupSave,
		type NotebookSubmissionMethod
	} from '@judgesroom.com/protocol/src/team';
	import { LATEST_JUDGE_GUIDE_VERSION, type JudgeGuideVersion } from '@judgesroom.com/protocol/src/judge-guide';
	import {
		MAX_JUDGE_GROUPS_PER_ROOM,
		MAX_JUDGES_PER_ROOM,
		type JudgingMethod,
		type Judge,
		type JudgingStep
	} from '@judgesroom.com/protocol/src/judging';
	import { getEventGradeLevelOptions, isCompetitionSetupReady } from '#lib/event.svelte.ts';
	import { DEFAULT_RUBRIC_SCORE_STEP } from '@judgesroom.com/protocol/src/event';
	import EventCodeSetup from './EventCodeSetup.svelte';
	import RemoveAwardsDialog from './RemoveAwardsDialog.svelte';
	import AccessLinkVerifyDialog from '#lib/components/access/AccessLinkVerifyDialog.svelte';
	import { translateConnectionCloseReason } from '#lib/app.svelte.ts';
	import { errorToString } from '#lib/utils.svelte.ts';

	// Step management
	let currentStep = $state(0);
	const totalSteps = 4;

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
	let savingSection = false;
	let savedSetup: EssentialData | null = null;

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
			const officialAwardOptions = getOfficialAwardOptionsList(selectedProgram, possibleGrades);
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

	const canJumpSteps = $derived(isEditingEventSetup && app.isJudgesRoomJoined());
	const competitionReady = $derived(isCompetitionSetupReady(eventName, robotEventsEventId, teams.length));
	const setupBlockers = $derived.by(() => {
		if (!canJumpSteps) return [];
		const blockers: { step: number; label: string }[] = [];
		if (!competitionReady) blockers.push({ step: 1, label: m.event_and_teams() });
		return blockers;
	});

	function stepLabel(step: number): string {
		switch (step) {
			case 1:
				return m.event_and_teams();
			case 2:
				return m.judging_settings();
			case 3:
				return m.awards_setup();
			default:
				return m.review();
		}
	}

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

	function savedRoom(): EssentialData | null {
		return savedSetup ?? app.getEssentialData();
	}

	function teamInfoOf(team: TeamInfoAndData, group: string) {
		return {
			id: team.id,
			number: team.number,
			name: team.name,
			city: team.city,
			state: team.state,
			country: team.country,
			shortName: team.shortName,
			school: team.school,
			grade: team.grade,
			group
		};
	}

	function teamsFromEssential(saved: EssentialData): TeamInfoAndData[] {
		const allTeamData = app.getAllTeamData();
		return saved.teamInfos.map((teamInfo) => {
			const teamData = allTeamData[teamInfo.id] || {
				id: teamInfo.id,
				notebookLink: '',
				hasInnovateAwardSubmissionForm: false,
				notebookDevelopmentStatus: initialNotebookDevelopmentStatus(saved.notebookSubmissionMethod, ''),
				absent: false
			};
			return { ...teamInfo, ...teamData } satisfies TeamInfoAndData;
		});
	}

	function restoreAwards(saved: EssentialData) {
		const gradeOptions = getEventGradeLevelOptions(saved.program);
		const possibleGrades = gradeOptions.find((grade) => grade.value === saved.eventGradeLevel)?.grades ?? [];
		awardOptions = restoreAwardOptions(saved.awards, getOfficialAwardOptionsList(saved.program, possibleGrades), saved.program);
	}

	function restoreSection(step: number) {
		const saved = savedRoom();
		if (!saved) return;
		if (step === 1) {
			robotEventsSku = saved.robotEventsSku;
			robotEventsEventId = saved.robotEventsEventId;
			divisionId = saved.divisionId;
			eventName = saved.eventName;
			selectedProgram = saved.program;
			selectedEventGradeLevel = saved.eventGradeLevel;
			teams = teamsFromEssential(saved);
			robotEventsApiToken = '';
			removeRobotEventsApiToken = false;
			restoreAwards(saved);
			return;
		}
		if (step === 2) {
			judgingMethod = saved.judgingMethod;
			notebookSubmissionMethod = saved.notebookSubmissionMethod;
			notebookRubricScoreStep = saved.notebookRubricScoreStep;
			interviewRubricScoreStep = saved.interviewRubricScoreStep;
			return;
		}
		if (step === 3) {
			const groupById = new Map(saved.teamInfos.map((team) => [team.id, team.group]));
			teams = teams.map((team) => (groupById.has(team.id) ? { ...team, group: groupById.get(team.id)! } : team));
			restoreAwards(saved);
			return;
		}
		accessControlEnabled = saved.accessControlEnabled;
	}

	function judgeGroupsForSave(teamIds: Set<string>, saved: EssentialData) {
		const live = app.getAllJudgeGroups();
		const source = live.length > 0 ? live : saved.judgeGroups;
		return source.map((group) => ({
			id: group.id,
			name: group.name,
			assignedTeams: group.assignedTeams.filter((teamId) => teamIds.has(teamId))
		}));
	}

	async function confirmRemovedAwards(nextAwards: { name: string }[], saved: EssentialData): Promise<boolean> {
		const kept = new Set(nextAwards.map((award) => award.name));
		const removed = saved.awards.map((award) => award.name).filter((name) => !kept.has(name));
		if (removed.length === 0) return true;
		const confirmed = await dialogs.showCustom(RemoveAwardsDialog, {
			props: {
				title: m.remove_saved_awards_title(),
				message: m.remove_saved_awards_on_save_message(),
				awardNames: removed,
				detail: m.removed_awards_consequence(),
				confirmText: m.remove_awards_and_save()
			}
		});
		return confirmed === true;
	}

	async function saveRobotEventsApiToken() {
		if (removeRobotEventsApiToken) {
			await app.wrpcClient.robotevents.setRobotEventsApiToken.mutation({ token: '' });
			robotEventsApiTokenConfigured = false;
			removeRobotEventsApiToken = false;
			robotEventsApiToken = '';
			return;
		}
		const token = robotEventsApiToken.trim();
		if (!token) return;
		await app.wrpcClient.robotevents.setRobotEventsApiToken.mutation({ token });
		robotEventsApiTokenConfigured = true;
		robotEventsApiToken = '';
	}

	async function saveSection(section: 'event' | 'judging' | 'awards' | 'review'): Promise<boolean> {
		if (savingSection) return false;
		const saved = savedRoom();
		if (!saved || !app.isJudgesRoomJoined()) return false;
		if (section === 'event' && !isCompetitionSetupReady(eventName, robotEventsEventId, teams.length)) return false;

		savingSection = true;
		try {
			const programChanged = selectedProgram !== saved.program || selectedEventGradeLevel !== saved.eventGradeLevel;
			let nextAwards: Award[] = saved.awards;
			let teamInfos = saved.teamInfos;
			let replacementAwards: AwardOptions[] | null = null;

			if (section === 'event') {
				const savedGroupById = new Map(saved.teamInfos.map((team) => [team.id, team.group]));
				teamInfos = teams.map((team) => teamInfoOf(team, savedGroupById.get(team.id) ?? team.group));
				if (programChanged) {
					const possibleGrades =
						getEventGradeLevelOptions(selectedProgram).find((grade) => grade.value === selectedEventGradeLevel)?.grades ?? [];
					replacementAwards = getOfficialAwardOptionsList(selectedProgram, possibleGrades);
					nextAwards = replacementAwards.filter((award) => award.isSelected).map((award) => award.generateAward());
				}
			} else if (section === 'awards') {
				const groupById = new Map(teams.map((team) => [team.id, team.group]));
				teamInfos = saved.teamInfos.map((team) => ({ ...team, group: groupById.get(team.id) ?? team.group }));
				nextAwards = awardOptions.filter((award) => award.isSelected).map((award) => award.generateAward());
			}

			if ((section === 'event' && programChanged) || section === 'awards') {
				const confirmed = await confirmRemovedAwards(nextAwards, saved);
				if (!confirmed) return false;
				if (replacementAwards) awardOptions = replacementAwards;
			}

			const teamIds = new Set(teamInfos.map((team) => team.id));
			const essentialData = {
				robotEventsSku: section === 'event' ? robotEventsSku : saved.robotEventsSku,
				robotEventsEventId: section === 'event' ? robotEventsEventId : saved.robotEventsEventId,
				divisionId: section === 'event' ? divisionId : saved.divisionId,
				eventName: section === 'event' ? eventName : saved.eventName,
				program: section === 'event' ? selectedProgram : saved.program,
				eventGradeLevel: section === 'event' ? selectedEventGradeLevel : saved.eventGradeLevel,
				judgingMethod: section === 'judging' ? judgingMethod : saved.judgingMethod,
				judgingStep: saved.judgingStep,
				accessControlEnabled: section === 'review' ? accessControlEnabled : saved.accessControlEnabled,
				judgeGuideVersion: saved.judgeGuideVersion,
				notebookRubricScoreStep: section === 'judging' ? notebookRubricScoreStep : saved.notebookRubricScoreStep,
				interviewRubricScoreStep: section === 'judging' ? interviewRubricScoreStep : saved.interviewRubricScoreStep,
				notebookSubmissionMethod: section === 'judging' ? notebookSubmissionMethod : saved.notebookSubmissionMethod,
				teamInfos,
				judgeGroups: judgeGroupsForSave(teamIds, saved),
				awards: nextAwards
			} satisfies EssentialData;

			await app.wrpcClient.essential.updateEssentialData.mutation(essentialData);

			if (section === 'event') {
				const teamData = teams.map((team) => ({
					id: team.id,
					notebookLink: team.notebookLink,
					hasInnovateAwardSubmissionForm: team.hasInnovateAwardSubmissionForm,
					notebookDevelopmentStatus: notebookDevelopmentStatusForSetupSave({
						isNewRoom: false,
						previousMethod: saved.notebookSubmissionMethod,
						nextMethod: saved.notebookSubmissionMethod,
						notebookLink: team.notebookLink,
						status: team.notebookDevelopmentStatus
					}),
					absent: team.absent
				}));
				await app.wrpcClient.team.updateAllTeamData.mutation(teamData);
				await saveRobotEventsApiToken();
			}

			savedSetup = essentialData;
			if (section === 'review' && accessControlEnabled && !wasAccessControlEnabled) {
				wasAccessControlEnabled = true;
				const accessLink = app.getJudgesRoomUrl();
				await dialogs.showCustom(AccessLinkVerifyDialog, {
					props: { accessLink },
					maxWidth: 'max-w-xl'
				});
			} else if (section === 'review') {
				wasAccessControlEnabled = accessControlEnabled;
			}

			app.addSuccessNotice(m.section_saved());
			return true;
		} catch (error) {
			console.error('Failed to save setup section:', error);
			const message = translateConnectionCloseReason(errorToString(error));
			if (message) app.addErrorNotice(message);
			return false;
		} finally {
			savingSection = false;
		}
	}

	async function goToStep(step: number) {
		if (!canJumpSteps || step < 1 || step > totalSteps || step === currentStep) return;
		const leaving = currentStep;
		currentStep = step;
		await tick();
		restoreSection(leaving);
	}

	async function requestExit() {
		const confirmed = await dialogs.showConfirmation({
			title: m.discard_event_setup_changes_title(),
			message: m.discard_event_setup_changes_message(),
			confirmText: m.back_to_judges_room(),
			cancelText: m.cancel(),
			confirmButtonClass: 'danger'
		});
		if (confirmed) cancelSetup();
	}

	function nextStep() {
		if (currentStep < totalSteps) {
			currentStep++;
		}
	}

	async function prevStep() {
		if (currentStep <= 1) return;
		if (!canJumpSteps) {
			currentStep--;
			return;
		}
		const leaving = currentStep;
		currentStep--;
		await tick();
		restoreSection(leaving);
	}

	function cancelSetup() {
		// Only allow cancel if user is in Judges' Room
		if (app.isJudgesRoomJoined()) {
			AppUI.appPhase = 'workspace';
		}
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

			async function saveRobotEventsApiToken() {
				if (removeRobotEventsApiToken) {
					await app.wrpcClient.robotevents.setRobotEventsApiToken.mutation({ token: '' });
					return;
				}
				const token = robotEventsApiToken.trim();
				if (token) await app.wrpcClient.robotevents.setRobotEventsApiToken.mutation({ token });
			}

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

			// Redirect based on whether user is judging ready
			if (app.isJudgesRoomJoined()) {
				await app.wrpcClient.essential.updateEssentialData.mutation(essentialData);
				await app.wrpcClient.team.updateAllTeamData.mutation(teamData);
				await app.wrpcClient.judge.updateAllJudges.mutation(roster.judges);
				await saveRobotEventsApiToken();

				AppUI.appPhase = 'workspace';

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
				await saveRobotEventsApiToken();
				if (accessControlEnabled) {
					app.setCurrentUserLocally({ role: 'judge_advisor' });
				} else {
					await app.selectUser({ role: 'judge_advisor' });
				}

				AppUI.appPhase = 'workspace';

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

	// Initialize component
	onMount(async () => {
		// Load current data from app
		loadCurrentData();
		if (app.isJudgesRoomJoined()) {
			try {
				const status = await app.wrpcClient.robotevents.getRobotEventsApiTokenStatus.query();
				robotEventsApiTokenConfigured = status.configured;
			} catch (error) {
				console.error('Error loading VEX Events API Token status:', error);
			}
		}
		loaded = true;

		currentStep = 1; // IMPORTANT: set to 1 after loading current data
	});
</script>

<svelte:head>
	<title>{m.event_setup()} | Judges' Room</title>
</svelte:head>

<div class="h-full overflow-auto bg-slate-100 p-2 md:p-6">
	<div class="mx-auto max-w-5xl space-y-2 md:space-y-6">
		<!-- Step Indicator -->
		<div class="mb-4 md:mb-8">
			<!-- Mobile -->
			<div class="space-y-3 md:hidden">
				<div class="flex items-center justify-between gap-3">
					<h1 class="text-xl font-bold text-gray-900">{m.event_setup()}</h1>
					{#if !canJumpSteps}
						<div class="text-sm font-medium text-gray-600">
							{m.step_of({ current: currentStep, total: totalSteps })}
						</div>
					{/if}
				</div>
				{#if canJumpSteps}
					<button type="button" onclick={requestExit} class="text-sm font-medium text-slate-600 underline hover:text-slate-900">
						{m.back_to_judges_room()}
					</button>
					{@render setupSteps(true)}
				{/if}
			</div>

			<!-- Desktop -->
			<div class="hidden items-center justify-between gap-6 md:flex">
				<div class="space-y-2">
					<h1 class="text-3xl font-bold text-gray-900">{m.event_setup()}</h1>
					{#if canJumpSteps}
						<button type="button" onclick={requestExit} class="text-sm font-medium text-slate-600 underline hover:text-slate-900">
							{m.back_to_judges_room()}
						</button>
					{/if}
				</div>
				{@render setupSteps(false)}
			</div>
		</div>

		<!-- Step Content -->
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
					bind:robotEventsApiToken
					bind:removeRobotEventsApiToken
					{robotEventsApiTokenConfigured}
					allowIncompleteNext={canJumpSteps}
					onNext={nextStep}
					onSave={canJumpSteps ? () => saveSection('event') : undefined}
				/>
			{:else if currentStep === 2}
				<JudgingSettingsStep
					bind:judgingMethod
					bind:notebookSubmissionMethod
					bind:notebookRubricScoreStep
					bind:interviewRubricScoreStep
					onNext={nextStep}
					onPrev={prevStep}
					onSave={canJumpSteps ? () => saveSection('judging') : undefined}
				/>
			{:else if currentStep === 3}
				<AwardSelectionStep
					{selectedProgram}
					{selectedEventGradeLevel}
					bind:allAwardOptions={awardOptions}
					bind:teams
					onNext={nextStep}
					onPrev={prevStep}
					onSave={canJumpSteps ? () => saveSection('awards') : undefined}
				/>
			{:else if currentStep === 4}
				<ReviewStep
					onPrev={prevStep}
					onComplete={completeSetup}
					onSave={canJumpSteps ? () => saveSection('review') : undefined}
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

{#snippet setupSteps(compact: boolean)}
	<div class={['flex items-center', compact && 'overflow-x-auto p-1.5']}>
		{#each Array(totalSteps) as _, i (i)}
			{@const step = i + 1}
			{@const reached = step <= currentStep}
			{@const incomplete = setupBlockers.some((blocker) => blocker.step === step)}
			<div class="flex items-center">
				{#if canJumpSteps}
					<button
						type="button"
						aria-current={step === currentStep ? 'step' : undefined}
						aria-label={m.go_to_step({ step, name: stepLabel(step) })}
						onclick={() => goToStep(step)}
						class={[
							'flex items-center justify-center rounded-full font-medium transition-colors',
							compact ? 'h-7 w-7 text-xs' : 'h-8 w-8 text-sm',
							incomplete ? 'bg-amber-500 text-white' : 'bg-slate-900 text-white',
							step === currentStep && 'ring-2 ring-slate-900 ring-offset-2'
						]}
					>
						{step}
					</button>
				{:else}
					<div
						class={[
							'flex items-center justify-center rounded-full font-medium',
							compact ? 'h-7 w-7 text-xs' : 'h-8 w-8 text-sm',
							reached ? 'bg-slate-900 text-white' : 'bg-gray-200 text-gray-500'
						]}
					>
						{step}
					</div>
				{/if}
				{#if step < totalSteps}
					<div class={['mx-2 h-0.5', compact ? 'w-3' : 'w-12', !canJumpSteps && step < currentStep ? 'bg-slate-900' : 'bg-gray-200']}></div>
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
