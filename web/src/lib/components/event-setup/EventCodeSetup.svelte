<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { AppUI, dialogs, gtag } from '#lib/index.svelte.ts';
	import { type AwardOptions } from '#lib/award.svelte.ts';
	import RefreshIcon from '#lib/icon/RefreshIcon.svelte';
	import { Client } from 'events.vex';
	import { getEventDivisionRankings } from '@judgesroom.com/robotevents/src/download';
	import { getRobotEventsClient, importFromRobotEvents, type RobotEventsImportedData } from '#lib/robotevents-source.ts';
	import { mergeImportedTeams, rosterFromTournamentManagerCsv, type TeamInfoAndData } from '#lib/team.svelte.ts';
	import { type Program, ProgramSchema } from '@judgesroom.com/protocol/src/award';
	import { RobotEventsSkuSchema, type EventGradeLevel } from '@judgesroom.com/protocol/src/event';
	import { getEventGradeLevelOptions } from '#lib/event.svelte.ts';
	import {
		isEventStepReady,
		isRobotEventsRateLimit,
		recoverFailedEventImport,
		rosterImportIsCurrent,
		startRosterImport,
		vexEventCodeMatches,
		type RosterFailure,
		type RosterStatus
	} from '#lib/event-setup.ts';
	import { type NotebookSubmissionMethod } from '@judgesroom.com/protocol/src/team';
	import type { JudgeGuideVersion } from '@judgesroom.com/protocol/src/judge-guide';
	import { untrack } from 'svelte';
	import AdvancedImportDialog from './AdvancedImportDialog.svelte';
	import RobotEventsImportDialog, { type ImportChoice } from './RobotEventsImportDialog.svelte';

	gtag('event', 'event_code_setup_loaded');

	interface Props {
		isEditingEventSetup: boolean;
		robotEventsSku: string | null;
		robotEventsEventId: number | null;
		divisionId: number | null;
		eventName: string;
		selectedProgram: Program;
		selectedEventGradeLevel: EventGradeLevel;
		teams: TeamInfoAndData[];
		awardOptions: AwardOptions[];
		notebookSubmissionMethod: NotebookSubmissionMethod;
		judgeGuideVersion: JudgeGuideVersion;
		robotEventsApiToken: string;
		removeRobotEventsApiToken: boolean;
		robotEventsApiTokenConfigured: boolean;
		allowIncompleteNext?: boolean;
		importMethod: 'robotevents' | 'manual';
		rosterStatus: RosterStatus;
		divisionLabel: string | null;
		importedData?: RobotEventsImportedData | null;
		onManualProgramGradeChange?: () => void;
		onNext: () => void;
		onSave?: () => Promise<boolean>;
		saveDisabled?: boolean;
	}

	let {
		isEditingEventSetup,
		robotEventsSku = $bindable(),
		robotEventsEventId = $bindable(),
		divisionId = $bindable(),
		eventName = $bindable(),
		selectedProgram = $bindable(),
		selectedEventGradeLevel = $bindable(),
		teams = $bindable(),
		awardOptions = $bindable(),
		notebookSubmissionMethod,
		judgeGuideVersion,
		robotEventsApiToken = $bindable(),
		removeRobotEventsApiToken = $bindable(),
		robotEventsApiTokenConfigured,
		allowIncompleteNext = false,
		importMethod = $bindable('robotevents'),
		rosterStatus = $bindable('idle'),
		divisionLabel = $bindable(null),
		importedData = $bindable(null),
		onManualProgramGradeChange,
		onNext,
		onSave,
		saveDisabled = false
	}: Props = $props();

	let skipAwardReset = false;
	importMethod = untrack(() =>
		isEditingEventSetup ? (robotEventsSku && robotEventsEventId && divisionId ? 'robotevents' : 'manual') : importMethod
	);
	if (
		rosterStatus === 'idle' &&
		untrack(
			() => isEditingEventSetup && teams.length > 0 && (importMethod === 'manual' || (robotEventsEventId !== null && divisionId !== null))
		)
	) {
		rosterStatus = 'ready';
	}
	if (divisionLabel === null && divisionId !== null) divisionLabel = String(divisionId);
	let inputRobotEventsSku = $state(robotEventsSku);
	let inputDivisionId = $state(divisionId);
	let isImporting = $state(false);
	let importChoice = $state<ImportChoice>(null);

	const gradeOptions = $derived(getEventGradeLevelOptions(selectedProgram));
	const isEventNameValid = $derived(eventName.trim().length > 0);
	const hasLeadingTrailingWhitespace = $derived(eventName.length > 0 && eventName !== eventName.trim());
	const isEventNameTooLong = $derived(eventName.length > 200);
	const selectedGradeLabel = $derived(
		gradeOptions.find((option) => option.value === selectedEventGradeLevel)?.label ?? selectedEventGradeLevel
	);
	const showOfficialEventInfo = $derived(importMethod === 'robotevents' && robotEventsEventId !== null);
	const codeMatchesLoadedEvent = $derived(importMethod !== 'robotevents' || vexEventCodeMatches(inputRobotEventsSku, robotEventsSku));
	const canProceed = $derived(
		codeMatchesLoadedEvent &&
			isEventStepReady({
				importMethod,
				eventName,
				rosterStatus,
				teamCount: teams.length
			})
	);
	const nextDisabled = $derived(!canProceed && !allowIncompleteNext);
	const selectedAwardCount = $derived(awardOptions.filter((award) => award.isSelected).length);
	let rosterFailure = $state<RosterFailure>(null);
	let rosterRequest = 0;

	function takeRosterRequest(): number {
		const next = startRosterImport(rosterRequest);
		rosterRequest = next.current;
		return next.request;
	}

	let csvContent = $state('');
	let isDragOver = $state(false);
	let uploadError = $state('');
	let uploadSuccess = $state('');
	let fileInput: HTMLInputElement | undefined = $state();
	let saving = $state(false);

	function vexEventsClient() {
		const token = robotEventsApiToken.trim();
		if (token) return Client({ authorization: { token } });
		return getRobotEventsClient();
	}

	async function handleRobotEventsImport() {
		gtag('event', 'import_event_from_robotevents', { isEditingEventSetup });

		if (isEditingEventSetup) {
			importChoice = (await dialogs.showCustom(RobotEventsImportDialog, {
				props: {}
			})) as ImportChoice;

			if (!importChoice) {
				return;
			}
		}

		const searching = RobotEventsSkuSchema.parse(inputRobotEventsSku);
		const previousImport = {
			sku: robotEventsSku,
			typedSku: inputRobotEventsSku,
			rosterStatus,
			rosterFailure
		};
		const request = takeRosterRequest();

		isImporting = true;
		rosterStatus = 'loading';
		rosterFailure = null;

		try {
			const client = vexEventsClient();
			const data = await importFromRobotEvents(client, searching.trim(), judgeGuideVersion);
			if (!rosterImportIsCurrent(request, rosterRequest)) return;

			if (data.divisionInfos.length < 1) {
				gtag('event', 'no_divisions_found_in_robotevents', { isEditingEventSetup });
				applyFailedImportRecovery('empty', previousImport);
				dialogs.showConfirmation({
					title: m.no_divisions_found_in_robotevents(),
					message: m.no_divisions_found_in_robotevents_message(),
					confirmText: 'OK',
					cancelButtonClass: 'hidden'
				});
				return;
			}
			robotEventsSku = data.robotEventsSku;
			robotEventsEventId = data.robotEventsEventId;

			// A program change from the import must not replace the imported award list.
			skipAwardReset = true;
			eventName = data.eventName;
			selectedProgram = data.program;
			selectedEventGradeLevel = data.eventGradeLevel;

			if (!isEditingEventSetup || importChoice === 'full') {
				awardOptions = data.awardOptions;
			}

			inputRobotEventsSku = data.robotEventsSku;
			inputDivisionId = data.divisionInfos.length === 1 ? data.divisionInfos[0].id : null;
			divisionId = null;
			divisionLabel = null;
			importedData = data;
			applyImportedRoster(data);

			gtag('event', 'successfully_imported_event', {
				isEditingEventSetup,
				awardCount: data.awardOptions.length,
				teamCount: data.teamInfos.length
			});
		} catch (error) {
			if (!rosterImportIsCurrent(request, rosterRequest)) return;
			console.error('Error importing from RobotEvents:', error);
			gtag('event', 'error_importing_from_robotevents', { isEditingEventSetup });
			applyFailedImportRecovery('error', previousImport);

			await dialogs.showConfirmation({
				title: m.error_importing_from_robotevents(),
				message: `${error instanceof Error ? error.message : 'Unknown error'}`,
				confirmText: 'OK',
				cancelButtonClass: 'hidden'
			});
			if (isRobotEventsRateLimit(error)) await openAdvancedImport();
		} finally {
			if (rosterImportIsCurrent(request, rosterRequest)) isImporting = false;
		}
	}

	function handleUpdateTeams(newTeams: TeamInfoAndData[]) {
		teams = mergeImportedTeams(teams, newTeams, notebookSubmissionMethod);
	}

	function syncImportRoster(method: 'robotevents' | 'manual') {
		takeRosterRequest();
		isImporting = false;
		importMethod = method;
		if (method === 'manual') {
			robotEventsSku = null;
			robotEventsEventId = null;
			divisionId = null;
			divisionLabel = null;
			importedData = null;
			rosterStatus = teams.length > 0 ? 'ready' : 'idle';
			return;
		}
		if (importedData) return;
		if (robotEventsEventId !== null && divisionId !== null && teams.length > 0) rosterStatus = 'ready';
		else rosterStatus = 'idle';
	}

	function handleBackToBegin() {
		AppUI.appPhase = 'begin';
	}

	function handleNext() {
		if (nextDisabled) return;
		onNext();
	}

	async function handleSave() {
		if (!onSave || !canProceed || saving || saveDisabled) return;
		saving = true;
		try {
			await onSave();
		} finally {
			saving = false;
		}
	}

	async function openAdvancedImport() {
		const result = (await dialogs.showCustom(AdvancedImportDialog, {
			props: {
				token: robotEventsApiToken,
				remove: removeRobotEventsApiToken,
				configured: robotEventsApiTokenConfigured
			},
			maxWidth: 'max-w-xl'
		})) as { token: string; remove: boolean } | null;
		if (!result) return;
		robotEventsApiToken = result.token;
		removeRobotEventsApiToken = result.remove;
	}

	function applyFailedImportRecovery(
		failure: Exclude<RosterFailure, null>,
		previous: { sku: string | null; typedSku: string | null; rosterStatus: RosterStatus; rosterFailure: RosterFailure }
	) {
		const recovery = recoverFailedEventImport({
			previousSku: previous.sku,
			typedSku: previous.typedSku,
			previousRosterStatus: previous.rosterStatus,
			previousRosterFailure: previous.rosterFailure,
			failure
		});
		inputRobotEventsSku = recovery.inputSku;
		if (!recovery.keepPreviousImport) {
			importedData = null;
			inputDivisionId = null;
			divisionId = null;
			divisionLabel = null;
		}
		rosterStatus = recovery.rosterStatus;
		rosterFailure = recovery.rosterFailure;
	}

	function finishRoster(nextTeams: TeamInfoAndData[], nextDivisionId: number, label: string) {
		divisionId = nextDivisionId;
		divisionLabel = label;
		if (nextTeams.length === 0) {
			teams = [];
			rosterStatus = 'failed';
			rosterFailure = 'empty';
			return;
		}
		handleUpdateTeams(nextTeams);
		rosterStatus = 'ready';
		rosterFailure = null;
	}

	function applyImportedRoster(data: RobotEventsImportedData) {
		if (data.divisionInfos.length <= 1) {
			const only = data.divisionInfos[0];
			if (!only) {
				teams = [];
				rosterStatus = 'failed';
				rosterFailure = 'empty';
				return;
			}
			finishRoster(data.teamInfos, only.id, only.name);
			return;
		}
		teams = [];
		divisionId = null;
		divisionLabel = null;
		rosterStatus = 'idle';
		rosterFailure = null;
	}

	async function loadSelectedDivision(division: number) {
		const data = importedData;
		if (!data) return;
		const request = takeRosterRequest();
		isImporting = false;
		rosterStatus = 'loading';
		rosterFailure = null;
		try {
			const divisionRanking = await getEventDivisionRankings(vexEventsClient(), data.robotEventsEventId, division);
			if (!rosterImportIsCurrent(request, rosterRequest)) return;
			if (!vexEventCodeMatches(inputRobotEventsSku, data.robotEventsSku)) {
				rosterStatus = teams.length > 0 && divisionId !== null ? 'ready' : 'idle';
				rosterFailure = null;
				return;
			}
			const label = data.divisionInfos.find((item) => item.id === division)?.name ?? String(division);
			finishRoster(
				data.teamInfos.filter((team) => divisionRanking.some((ranking) => ranking.teamNumber === team.number)),
				division,
				label
			);
		} catch (error) {
			if (!rosterImportIsCurrent(request, rosterRequest)) return;
			console.error('Error getting event division rankings:', error);
			rosterStatus = 'failed';
			rosterFailure = 'error';
			await dialogs.showConfirmation({
				title: m.error_getting_event_teams_in_division(),
				message: `${error instanceof Error ? error.message : 'Unknown error'}`,
				confirmText: 'OK',
				cancelButtonClass: 'hidden'
			});
			if (isRobotEventsRateLimit(error)) await openAdvancedImport();
		}
	}

	function handleFileSelect(event: Event) {
		const target = event.target as HTMLInputElement;
		const file = target.files?.[0];
		if (file) readFile(file);
	}

	function handleFileDrop(event: DragEvent) {
		event.preventDefault();
		isDragOver = false;
		const file = event.dataTransfer?.files?.[0];
		if (file) readFile(file);
	}

	function readFile(file: File) {
		if (!file.name.endsWith('.csv')) {
			uploadSuccess = '';
			uploadError = m.upload_csv_again();
			return;
		}

		const request = takeRosterRequest();
		const reader = new FileReader();
		reader.onload = (event) => {
			if (!rosterImportIsCurrent(request, rosterRequest) || importMethod !== 'manual') return;
			csvContent = event.target?.result as string;
			uploadError = '';
			processManualTeamData();
		};
		reader.onerror = () => {
			if (!rosterImportIsCurrent(request, rosterRequest)) return;
			uploadError = m.error_reading_file();
		};
		reader.readAsText(file);
	}

	function processManualTeamData() {
		if (!csvContent.trim()) {
			uploadSuccess = '';
			uploadError = m.upload_csv_first();
			return;
		}

		try {
			const newTeams = rosterFromTournamentManagerCsv(csvContent, teams, notebookSubmissionMethod);
			if (newTeams.length === 0) {
				uploadSuccess = '';
				uploadError = teams.length > 0 ? m.import_kept_current_teams() : m.import_found_no_teams();
				rosterFailure = 'empty';
				return;
			}
			teams = newTeams;
			rosterStatus = newTeams.length > 0 ? 'ready' : 'idle';
			rosterFailure = newTeams.length > 0 ? null : 'empty';
			uploadSuccess = m.successfully_imported_teams({ count: newTeams.length });
			uploadError = '';
		} catch (error) {
			uploadError = m.error_processing_data({ error: (error as Error).message });
			uploadSuccess = '';
		}
	}

	$effect(() => {
		const options = gradeOptions;
		const current = selectedEventGradeLevel;
		if (options.length === 0) return;
		if (options.some((option) => option.value === current)) {
			skipAwardReset = false;
			return;
		}
		selectedEventGradeLevel = options[options.length - 1].value;
		if (skipAwardReset) {
			skipAwardReset = false;
			return;
		}
		onManualProgramGradeChange?.();
	});
</script>

<div class="space-y-6">
	<h2 class="text-xl font-semibold text-gray-900">{m.event_and_teams()}</h2>
	<div class="space-y-4">
		<div class="space-y-3">
			<label class="flex cursor-pointer items-stretch space-x-3">
				<input
					type="radio"
					name="importMethod"
					value="robotevents"
					checked={importMethod === 'robotevents'}
					class="mt-0.5"
					bind:group={importMethod}
					onchange={() => syncImportRoster('robotevents')}
				/>
				<div>
					<div class="font-medium">{m.import_from_vex_events()}</div>
					<div class="text-sm text-gray-600">{m.import_from_vex_events_description()}</div>
				</div>
			</label>

			<label class="flex cursor-pointer items-stretch space-x-3">
				<input
					type="radio"
					name="importMethod"
					value="manual"
					checked={importMethod === 'manual'}
					bind:group={importMethod}
					onchange={() => syncImportRoster('manual')}
					class="mt-0.5"
				/>
				<div>
					<div class="font-medium">{m.set_up_manually()}</div>
					<div class="text-sm text-gray-600">{m.set_up_manually_description()}</div>
				</div>
			</label>
		</div>
	</div>

	<div class="space-y-4 border-t pt-6">
		{#if importMethod === 'robotevents'}
			{@const isRobotEventsSkuValid = RobotEventsSkuSchema.safeParse(inputRobotEventsSku).success}
			<div class="flex items-end gap-2">
				<div>
					<label for="robotevents-sku" class="mb-2 block text-sm font-medium text-gray-700">{m.event_code()}</label>
					<input
						type="text"
						id="robotevents-sku"
						bind:value={inputRobotEventsSku}
						disabled={isImporting}
						class="classic block max-w-60"
						placeholder="e.g., VE-V5-26-67890"
					/>
				</div>

				<button
					onclick={handleRobotEventsImport}
					disabled={isImporting || !isRobotEventsSkuValid}
					class="primary flex h-10 items-center gap-2"
				>
					{#if isImporting}
						<RefreshIcon class="h-4 w-4 animate-spin" />
						{m.importing()}
					{:else}
						{m.import_event()}
					{/if}
				</button>
			</div>
			<button type="button" class="text-sm text-slate-600 underline" onclick={() => void openAdvancedImport()}>
				{m.advanced_import_options()}
			</button>
			<p class="text-sm text-gray-600">{m.event_code_setup_description_2()}</p>
			<details class="text-sm text-gray-600">
				<summary class="cursor-pointer">{m.multiple_divisions_help()}</summary>
				<div class="mt-2 space-y-2">
					<p>{m.event_code_setup_description_3()}</p>
					<ul class="list-disc pl-5">
						<li>{m.event_code_setup_description_4()}</li>
						<li>{m.event_code_setup_description_5()}</li>
						<li>{m.event_code_setup_description_6()}</li>
					</ul>
				</div>
			</details>
			{#if importedData && importedData.divisionInfos.length > 1 && vexEventCodeMatches(inputRobotEventsSku, importedData.robotEventsSku)}
				<div class="max-w-xl space-y-3">
					<label for="division" class="block text-sm font-medium text-gray-700">{m.division()}</label>
					<select
						id="division"
						class="classic block w-80"
						disabled={rosterStatus === 'loading'}
						value={inputDivisionId ?? ''}
						onchange={(event) => {
							const value = event.currentTarget.value;
							inputDivisionId = value === '' ? null : Number(value);
							if (inputDivisionId == null) {
								teams = [];
								divisionId = null;
								divisionLabel = null;
								rosterStatus = 'idle';
								rosterFailure = null;
								takeRosterRequest();
								return;
							}
							void loadSelectedDivision(inputDivisionId);
						}}
					>
						<option value="">{m.select_division()}</option>
						{#each importedData.divisionInfos as division (division.id)}
							<option value={division.id}>{division.id}: {division.name}</option>
						{/each}
					</select>
					{#if rosterStatus === 'loading'}
						<p class="text-sm text-gray-600">{m.loading_division_teams()}</p>
					{/if}
				</div>
			{:else if divisionLabel && !importedData}
				<div>
					<p class="mb-2 text-sm text-gray-600">{m.division()}</p>
					<p>{divisionLabel}</p>
				</div>
			{/if}
			{#if rosterFailure === 'empty'}
				<p class="text-sm text-red-600">{m.no_teams_found_in_division()}</p>
			{/if}

			{#if showOfficialEventInfo}
				<div class="space-y-4">
					<h3 class="text-lg font-medium text-gray-800">{m.event_information()}</h3>
					<div>
						<p class="text-sm font-medium text-gray-700">{m.event_name()}</p>
						<p class="mt-1 text-gray-900">{eventName}</p>
					</div>
					<div>
						<p class="text-sm font-medium text-gray-700">{m.program()}</p>
						<p class="mt-1 text-gray-900">{selectedProgram}</p>
					</div>
					<div>
						<p class="text-sm font-medium text-gray-700">{m.grade_level()}</p>
						<p class="mt-1 text-gray-900">{selectedGradeLabel}</p>
					</div>
					<div>
						<p class="text-sm font-medium text-gray-700">{m.total_teams()}</p>
						<p class="mt-1 text-gray-900">{teams.length}</p>
					</div>
					<div>
						<p class="text-sm font-medium text-gray-700">{m.awards_setup()}</p>
						<p class="mt-1 text-gray-900">{m.selected_award_count({ count: selectedAwardCount })}</p>
					</div>
				</div>
			{/if}
		{:else}
			<div class="space-y-4">
				<h3 class="text-lg font-medium text-gray-800">{m.event_information()}</h3>

				<div>
					<label for="event-name" class="mb-2 block text-sm font-medium text-gray-700">{m.event_name()}</label>
					<input
						type="text"
						id="event-name"
						bind:value={eventName}
						maxlength="200"
						class={[
							'classic block w-full',
							(!isEventNameValid || hasLeadingTrailingWhitespace || isEventNameTooLong) && 'border-red-500 focus:ring-red-500'
						]}
						placeholder={m.enter_event_name()}
					/>
					{#if !isEventNameValid}
						<p class="mt-1 text-sm text-red-600">{m.event_name_is_required()}</p>
					{:else if hasLeadingTrailingWhitespace}
						<p class="mt-1 text-sm text-red-600">{m.event_name_whitespace_error_message()}</p>
					{:else if isEventNameTooLong}
						<p class="mt-1 text-sm text-red-600">{m.event_name_too_long_error_message()}</p>
					{/if}
				</div>

				<div>
					<label for="competition-type" class="mb-2 block text-sm font-medium text-gray-700">{m.program()}</label>
					<select
						id="competition-type"
						bind:value={selectedProgram}
						class="classic block w-full"
						onchange={() => onManualProgramGradeChange?.()}
					>
						{#each ProgramSchema.options as type (type)}
							<option value={type}>{type}</option>
						{/each}
					</select>
				</div>

				<div>
					<label for="grade-level" class="mb-2 block text-sm font-medium text-gray-700">{m.grade_level()}</label>
					<select
						id="grade-level"
						bind:value={selectedEventGradeLevel}
						class="classic block w-full"
						onchange={() => onManualProgramGradeChange?.()}
					>
						{#each gradeOptions as option (option.value)}
							<option value={option.value}>{option.label}</option>
						{/each}
					</select>
				</div>
			</div>
		{/if}
	</div>

	{#if importMethod === 'manual'}
		<div class="space-y-4">
			<h3 class="text-lg font-medium text-gray-800">{m.team_import()}</h3>
			<details class="text-sm text-gray-600">
				<summary class="cursor-pointer text-slate-600 underline">{m.how_to_get_team_list()}</summary>
				<div class="mt-2 space-y-2">
					<p>{m.team_import_description()}</p>
					<p>{m.download_csv_from_robotevents()}</p>
					<p>{m.download_csv_from_tournament_manager()}</p>
				</div>
			</details>

			<div
				role="none"
				tabindex="-1"
				ondragover={(event) => {
					event.preventDefault();
					isDragOver = true;
				}}
				ondragleave={(event) => {
					event.preventDefault();
					isDragOver = false;
				}}
				ondrop={handleFileDrop}
				class={[
					'flex h-32 flex-col justify-center rounded-lg border-2 border-dashed p-4 text-center transition-colors',
					isDragOver ? 'border-blue-400 bg-blue-50' : 'border-gray-300'
				]}
			>
				<div>
					<button type="button" onclick={() => fileInput?.click()} class="cursor-pointer font-medium text-blue-600 hover:text-blue-500">
						{m.upload_csv()}
					</button>
					<p class="text-xs text-gray-500">{m.or_drag_and_drop()}</p>
				</div>
			</div>

			<input bind:this={fileInput} type="file" accept=".csv" onchange={handleFileSelect} class="hidden" />

			{#if uploadError}
				<div class="rounded border border-red-400 bg-red-100 px-4 py-3 text-red-700">{uploadError}</div>
			{/if}
			{#if uploadSuccess}
				<div class="rounded border border-green-400 bg-green-100 px-4 py-3 text-green-700">{uploadSuccess}</div>
			{/if}
		</div>
	{/if}

	{#if importMethod === 'manual' && teams.length > 0}
		<div class="rounded-lg bg-slate-50 p-4">
			<h4 class="mb-2 font-medium text-slate-900">{m.team_summary()}</h4>
			<p class="text-sm text-slate-800">{m.total_teams_count({ count: teams.length })}</p>
		</div>
	{/if}

	<div class="flex justify-between pt-4">
		<div class="flex space-x-3">
			{#if !isEditingEventSetup}
				<button
					type="button"
					onclick={handleBackToBegin}
					class="rounded-md border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
				>
					{m.back_to_begin()}
				</button>
			{/if}
		</div>
		{#if onSave}
			<button
				type="button"
				onclick={() => void handleSave()}
				class={['primary', (!canProceed || saving || saveDisabled) && 'cursor-not-allowed opacity-50']}
				disabled={!canProceed || saving || saveDisabled}
			>
				{saving ? m.saving() : m.save_section()}
			</button>
		{:else}
			<button onclick={handleNext} class={['primary', nextDisabled && 'cursor-not-allowed opacity-50']} disabled={nextDisabled}>
				{m.next_judging_settings()}
			</button>
		{/if}
	</div>
</div>
