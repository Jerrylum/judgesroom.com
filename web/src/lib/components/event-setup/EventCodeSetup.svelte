<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { AppUI, dialogs, gtag } from '#lib/index.svelte.ts';
	import { getOfficialAwardOptionsList, type AwardOptions } from '#lib/award.svelte.ts';
	import RefreshIcon from '#lib/icon/RefreshIcon.svelte';
	import { Client } from 'events.vex';
	import { getEventDivisionRankings } from '@judgesroom.com/robotevents/src/download';
	import { getRobotEventsClient, importFromRobotEvents, type RobotEventsImportedData } from '#lib/robotevents-source.ts';
	import { parseTournamentManagerCSV, type TeamInfoAndData } from '#lib/team.svelte.ts';
	import { type Program, ProgramSchema } from '@judgesroom.com/protocol/src/award';
	import { RobotEventsSkuSchema, type EventGradeLevel } from '@judgesroom.com/protocol/src/event';
	import { getEventGradeLevelOptions, isCompetitionSetupReady } from '#lib/event.svelte.ts';
	import { initialNotebookDevelopmentStatus, type NotebookSubmissionMethod } from '@judgesroom.com/protocol/src/team';
	import { onDestroy, untrack } from 'svelte';
	import { v4 as uuidv4 } from 'uuid';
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
		robotEventsApiToken: string;
		removeRobotEventsApiToken: boolean;
		robotEventsApiTokenConfigured: boolean;
		allowIncompleteNext?: boolean;
		onNext: () => void;
		onSave?: () => Promise<boolean>;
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
		robotEventsApiToken = $bindable(),
		removeRobotEventsApiToken = $bindable(),
		robotEventsApiTokenConfigured,
		allowIncompleteNext = false,
		onNext,
		onSave
	}: Props = $props();

	const originalSelectedProgram = selectedProgram;
	const originalSelectedEventGradeLevel = selectedEventGradeLevel;
	let tokenOpen = $state(untrack(() => robotEventsApiTokenConfigured));

	let importMethod = $state<'robotevents' | 'manual'>(
		untrack(() => (isEditingEventSetup ? (robotEventsSku && robotEventsEventId && divisionId ? 'robotevents' : 'manual') : 'robotevents'))
	);
	let inputRobotEventsSku = $state(robotEventsSku);
	let inputDivisionId = $state(divisionId);
	let isImporting = $state(false);
	let importedData = $state<RobotEventsImportedData | null>(null);
	let importChoice = $state<ImportChoice>(null);

	const gradeOptions = $derived(getEventGradeLevelOptions(selectedProgram));
	const isEventNameValid = $derived(eventName.trim().length > 0);
	const hasLeadingTrailingWhitespace = $derived(eventName.length > 0 && eventName !== eventName.trim());
	const isEventNameTooLong = $derived(eventName.length > 200);
	const selectedGradeLabel = $derived(
		gradeOptions.find((option) => option.value === selectedEventGradeLevel)?.label ?? selectedEventGradeLevel
	);
	const showOfficialEventInfo = $derived(importMethod === 'robotevents' && robotEventsEventId !== null);
	const eventSourceReady = $derived(
		importMethod === 'manual' || importedData !== null || Boolean(robotEventsSku && robotEventsEventId && divisionId)
	);
	const competitionReady = $derived(isCompetitionSetupReady(eventName, robotEventsEventId, teams.length));
	const canProceed = $derived(eventSourceReady && competitionReady);
	const nextDisabled = $derived(!canProceed && !allowIncompleteNext);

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

		isImporting = true;

		try {
			const client = vexEventsClient();
			const data = await importFromRobotEvents(client, searching.trim());

			// Select first division by default
			if (data.divisionInfos.length < 1) {
				gtag('event', 'no_divisions_found_in_robotevents', { isEditingEventSetup });

				importedData = null;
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

			// Update event info
			eventName = data.eventName;
			selectedProgram = data.program;
			selectedEventGradeLevel = data.eventGradeLevel;

			// Only update award options if user chose full setup, or if not editing
			if (!isEditingEventSetup || importChoice === 'full') {
				awardOptions = data.awardOptions;
			}

			inputRobotEventsSku = data.robotEventsSku;
			inputDivisionId = data.divisionInfos[0].id;
			importedData = data;

			gtag('event', 'successfully_imported_event', {
				isEditingEventSetup,
				awardCount: data.awardOptions.length,
				teamCount: data.teamInfos.length
			});

			dialogs.showConfirmation({
				title: m.successfully_imported_event(),
				message: m.successfully_imported_event_message({ eventName: data.eventName }),
				confirmText: 'OK',
				cancelButtonClass: 'hidden'
			});
		} catch (error) {
			console.error('Error importing from RobotEvents:', error);
			gtag('event', 'error_importing_from_robotevents', { isEditingEventSetup });

			dialogs.showConfirmation({
				title: m.error_importing_from_robotevents(),
				message: `${error instanceof Error ? error.message : 'Unknown error'}`,
				confirmText: 'OK',
				cancelButtonClass: 'hidden'
			});
		} finally {
			isImporting = false;
		}
	}

	async function handleUpdateTeams(newTeams: TeamInfoAndData[]) {
		// Reuse the id of the existing team if it exists, otherwise generate a new one
		teams = newTeams.map((team) => {
			const existingTeam = teams.find((t) => t.number === team.number);

			return {
				...team,
				id: existingTeam?.id ?? uuidv4(),
				group: existingTeam?.group ?? team.group,
				notebookLink: existingTeam?.notebookLink ?? team.notebookLink,
				hasInnovateAwardSubmissionForm: existingTeam?.hasInnovateAwardSubmissionForm ?? team.hasInnovateAwardSubmissionForm,
				notebookDevelopmentStatus:
					existingTeam?.notebookDevelopmentStatus ?? initialNotebookDevelopmentStatus(notebookSubmissionMethod, team.notebookLink),
				absent: existingTeam?.absent ?? team.absent
			};
		});
	}

	function handleBackToBegin() {
		AppUI.appPhase = 'begin';
	}

	function handleNext() {
		if (nextDisabled) return;
		onNext();
	}

	async function handleSave() {
		if (!onSave || !canProceed || saving) return;
		saving = true;
		try {
			await onSave();
		} finally {
			saving = false;
		}
	}

	function commitProgramChange() {
		if (originalSelectedEventGradeLevel === selectedEventGradeLevel && originalSelectedProgram === selectedProgram) return;
		const possibleGrades = gradeOptions.find((option) => option.value === selectedEventGradeLevel)?.grades ?? [];
		awardOptions = getOfficialAwardOptionsList(selectedProgram, possibleGrades);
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

		const reader = new FileReader();
		reader.onload = (event) => {
			csvContent = event.target?.result as string;
			uploadError = '';
			processManualTeamData();
		};
		reader.onerror = () => {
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
			const csvTeams = parseTournamentManagerCSV(csvContent);
			const newTeams = csvTeams.map((team) => {
				const teamNumber = team.number!;
				const existingTeam = teams.find((existing) => existing.number === teamNumber);
				return {
					id: existingTeam?.id ?? uuidv4(),
					number: teamNumber,
					name: team.name || '',
					city: team.city || '',
					state: team.state || '',
					country: team.country || '',
					shortName: team.shortName || '',
					school: team.school || '',
					grade: team.grade || 'College',
					group: existingTeam?.group ?? team.group ?? '',
					notebookLink: existingTeam?.notebookLink ?? '',
					hasInnovateAwardSubmissionForm: existingTeam?.hasInnovateAwardSubmissionForm ?? false,
					notebookDevelopmentStatus:
						existingTeam?.notebookDevelopmentStatus ?? initialNotebookDevelopmentStatus(notebookSubmissionMethod, ''),
					absent: existingTeam?.absent ?? false
				} satisfies TeamInfoAndData;
			});
			teams = newTeams;
			uploadSuccess = m.successfully_imported_teams({ count: newTeams.length });
			uploadError = '';
		} catch (error) {
			uploadError = m.error_processing_data({ error: (error as Error).message });
			uploadSuccess = '';
		}
	}

	onDestroy(commitProgramChange);

	$effect(() => {
		if (importedData && inputDivisionId) {
			if (importedData.divisionInfos.length > 1) {
				const client = vexEventsClient();

				isImporting = true;
				getEventDivisionRankings(client, importedData.robotEventsEventId, inputDivisionId)
					.then((divisionRanking) => {
						isImporting = false;

						if (!importedData) return;

						divisionId = inputDivisionId;
						handleUpdateTeams(
							importedData.teamInfos.filter((team) => divisionRanking.some((ranking) => ranking.teamNumber === team.number))
						);
					})
					.catch((error) => {
						isImporting = false;
						console.error('Error getting event division rankings:', error);
						dialogs.showConfirmation({
							title: m.error_getting_event_teams_in_division(),
							message: `${error instanceof Error ? error.message : 'Unknown error'}`,
							confirmText: 'OK',
							cancelButtonClass: 'hidden'
						});
					});
			} else {
				untrack(() => {
					divisionId = inputDivisionId;
					handleUpdateTeams(importedData?.teamInfos ?? []);
				});
			}
		}
	});

	$effect(() => {
		if (!gradeOptions.some((option) => option.value === selectedEventGradeLevel)) {
			selectedEventGradeLevel = gradeOptions[gradeOptions.length - 1].value;
		}
	});

	$effect(() => {
		if (importMethod === 'manual') {
			robotEventsSku = null;
			robotEventsEventId = null;
			divisionId = null;
			importedData = null;
		}
	});
</script>

<div class="space-y-6">
	<h2 class="text-xl font-semibold text-gray-900">{m.event_and_teams()}</h2>
	<div class="space-y-2">
		<p class="text-sm text-gray-600">
			{m.event_code_setup_description()}
		</p>
		<p class="text-sm text-gray-600">
			{m.event_code_setup_description_2()}
		</p>
		<p class="text-sm text-gray-600">{m.event_code_setup_description_3()}</p>
		<ul class="list-disc pl-5 text-sm text-gray-600">
			<li>
				{m.event_code_setup_description_4()}
			</li>
			<li>
				{m.event_code_setup_description_5()}
			</li>
			<li>
				{m.event_code_setup_description_6()}
			</li>
		</ul>
	</div>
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
				/>
				<div>
					<div class="font-medium">{m.official_event()}</div>
					<div class="text-sm text-gray-600">{m.official_event_description()}</div>
				</div>
			</label>

			<label class="flex cursor-pointer items-stretch space-x-3">
				<input
					type="radio"
					name="importMethod"
					value="manual"
					checked={importMethod === 'manual'}
					bind:group={importMethod}
					class="mt-0.5"
				/>
				<div>
					<div class="font-medium">{m.unofficial_event()}</div>
					<div class="text-sm text-gray-600">{m.unofficial_event_description()}</div>
				</div>
			</label>
		</div>
	</div>

	<div class="space-y-4 border-t pt-6">
		{#if importMethod === 'robotevents'}
			{@const isRobotEventsSkuValid = RobotEventsSkuSchema.safeParse(inputRobotEventsSku).success}
			<details class="max-w-xl rounded-lg border border-gray-200 p-4" bind:open={tokenOpen}>
				<summary class="cursor-pointer text-sm font-medium text-gray-900">{m.vex_events_api_token()}</summary>
				{#if tokenOpen}
					<div class="mt-3 space-y-2">
						<p class="text-sm text-gray-600">{m.vex_events_api_token_description()}</p>
						{#if robotEventsApiTokenConfigured}
							<p class="text-sm text-gray-600">{m.vex_events_api_token_saved()}</p>
							<label class="flex items-center gap-2 text-sm text-gray-700">
								<input type="checkbox" bind:checked={removeRobotEventsApiToken} />
								{m.remove_vex_events_api_token()}
							</label>
						{/if}
						<input
							id="vex-events-api-token"
							type="text"
							autocomplete="off"
							spellcheck="false"
							maxlength="2048"
							class="classic block w-full"
							disabled={removeRobotEventsApiToken}
							bind:value={robotEventsApiToken}
						/>
					</div>
				{/if}
			</details>

			<div class="flex items-end gap-2">
				<div>
					<!-- For public, it is called "Event Code" -->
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
			{#if importedData}
				<div class="flex items-end gap-2">
					<div>
						<label for="division" class="mb-2 block text-sm font-medium text-gray-700">{m.division()}</label>
						<select id="division" bind:value={inputDivisionId} class="classic block w-80" disabled={isImporting}>
							{#each importedData.divisionInfos as division (division.id)}
								<option value={division.id}>{division.id}: {division.name}</option>
							{/each}
						</select>
					</div>
					<div class="flex h-10 items-center">
						<p>{teams.length} {m.teams()}</p>
					</div>
				</div>
			{:else if robotEventsSku && robotEventsEventId && divisionId}
				<div>
					<p class="mb-2 text-sm text-gray-600">{m.division()}</p>
					<p>{m.division()} {divisionId}</p>
				</div>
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
					<select id="competition-type" bind:value={selectedProgram} class="classic block w-full">
						{#each ProgramSchema.options as type (type)}
							<option value={type}>{type}</option>
						{/each}
					</select>
				</div>

				<div>
					<label for="grade-level" class="mb-2 block text-sm font-medium text-gray-700">{m.grade_level()}</label>
					<select id="grade-level" bind:value={selectedEventGradeLevel} class="classic block w-full">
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
			<div class="space-y-2">
				<p class="text-sm text-gray-600">{m.team_import_description()}</p>
				<p class="text-sm text-gray-600">{m.download_csv_from_robotevents()}</p>
				<p class="text-sm text-gray-600">{m.download_csv_from_tournament_manager()}</p>
			</div>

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

	{#if teams.length > 0}
		{#if importMethod === 'robotevents'}
			<div>
				<p class="text-sm font-medium text-gray-700">{m.total_teams()}</p>
				<p class="mt-1 text-gray-900">{teams.length}</p>
			</div>
		{:else}
			<div class="rounded-lg bg-slate-50 p-4">
				<h4 class="mb-2 font-medium text-slate-900">{m.team_summary()}</h4>
				<p class="text-sm text-slate-800">{m.total_teams_count({ count: teams.length })}</p>
			</div>
		{/if}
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
				class={['primary', (!canProceed || saving) && 'cursor-not-allowed opacity-50']}
				disabled={!canProceed || saving}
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
