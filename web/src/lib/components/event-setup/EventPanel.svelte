<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { dialogs } from '#lib/index.svelte.ts';
	import { type AwardOptions } from '#lib/award.svelte.ts';
	import { mergeImportedTeams, type TeamInfoAndData } from '#lib/team.svelte.ts';
	import { type Program, ProgramSchema } from '@judgesroom.com/protocol/src/award';
	import { type EventGradeLevel } from '@judgesroom.com/protocol/src/event';
	import { getEventGradeLevelOptions } from '#lib/event.svelte.ts';
	import type { NotebookSubmissionMethod } from '@judgesroom.com/protocol/src/team';
	import { resolveJudgeGuideVersion, type JudgeGuideVersion } from '@judgesroom.com/protocol/src/judge-guide';
	import type { RosterStatus } from '#lib/event-setup.ts';
	import VexEventLinkDialog, { type VexEventLinkResult } from './VexEventLinkDialog.svelte';

	interface Props {
		robotEventsSku: string | null;
		robotEventsEventId: number | null;
		divisionId: number | null;
		divisionLabel: string | null;
		eventName: string;
		selectedProgram: Program;
		selectedEventGradeLevel: EventGradeLevel;
		teams: TeamInfoAndData[];
		awardOptions: AwardOptions[];
		notebookSubmissionMethod: NotebookSubmissionMethod;
		judgeGuideVersion: JudgeGuideVersion;
		robotEventsApiToken: string;
		importMethod: 'robotevents' | 'manual';
		rosterStatus: RosterStatus;
		onAwardsReset: () => void;
		onSave: () => Promise<boolean>;
		saveDisabled: boolean;
	}

	let {
		robotEventsSku = $bindable(),
		robotEventsEventId = $bindable(),
		divisionId = $bindable(),
		divisionLabel = $bindable(),
		eventName = $bindable(),
		selectedProgram = $bindable(),
		selectedEventGradeLevel = $bindable(),
		teams = $bindable(),
		awardOptions = $bindable(),
		notebookSubmissionMethod,
		judgeGuideVersion,
		robotEventsApiToken,
		importMethod = $bindable(),
		rosterStatus = $bindable(),
		onAwardsReset,
		onSave,
		saveDisabled
	}: Props = $props();

	let saving = $state(false);
	const connected = $derived(robotEventsSku != null && robotEventsEventId != null && divisionId != null);
	const gradeOptions = $derived(getEventGradeLevelOptions(selectedProgram));
	const gradeLabel = $derived(gradeOptions.find((option) => option.value === selectedEventGradeLevel)?.label ?? selectedEventGradeLevel);

	function applyProgram(nextProgram: Program) {
		selectedProgram = nextProgram;
		const options = getEventGradeLevelOptions(nextProgram);
		if (!options.some((option) => option.value === selectedEventGradeLevel) && options.length > 0) {
			selectedEventGradeLevel = options[options.length - 1].value;
		}
		onAwardsReset();
	}

	async function openLinkDialog() {
		const mode: 'manage' | 'connect' = connected ? 'manage' : 'connect';
		const result = (await dialogs.showCustom(VexEventLinkDialog, {
			props: {
				mode,
				sku: robotEventsSku,
				divisionId,
				token: robotEventsApiToken,
				judgeGuideVersion
			},
			maxWidth: 'max-w-xl'
		})) as VexEventLinkResult | null;
		if (!result) return;
		if (result.kind !== 'disconnect' && result.teams.length === 0) {
			await dialogs.showConfirmation({
				title: m.import_event(),
				message: teams.length > 0 ? m.import_kept_current_teams() : m.import_found_no_teams(),
				confirmText: 'OK',
				cancelButtonClass: 'hidden'
			});
			return;
		}
		if (result.kind === 'disconnect') {
			robotEventsSku = null;
			robotEventsEventId = null;
			divisionId = null;
			divisionLabel = null;
			importMethod = 'manual';
			rosterStatus = teams.length > 0 ? 'ready' : 'idle';
			return;
		}
		robotEventsSku = result.data.robotEventsSku;
		robotEventsEventId = result.data.robotEventsEventId;
		divisionId = result.divisionId;
		divisionLabel = result.divisionName;
		eventName = result.data.eventName;
		selectedProgram = result.data.program;
		selectedEventGradeLevel = result.data.eventGradeLevel;
		awardOptions = result.data.awardOptions;
		teams = mergeImportedTeams(teams, result.teams, notebookSubmissionMethod);
		importMethod = 'robotevents';
		rosterStatus = teams.length > 0 ? 'ready' : 'failed';
	}

	async function handleSave() {
		if (saving || saveDisabled) return;
		saving = true;
		try {
			await onSave();
		} finally {
			saving = false;
		}
	}
</script>

<div class="space-y-6">
	<div class="flex items-start justify-between gap-4">
		<div>
			<h2 class="text-xl font-semibold text-gray-900">{m.event_and_teams()}</h2>
			<p class="mt-1 text-sm text-gray-600">{connected ? m.connected_to_vex_events() : m.not_connected_to_vex_events()}</p>
		</div>
		<button type="button" class="secondary shrink-0" onclick={() => void openLinkDialog()}>
			{connected ? m.manage_vex_events() : m.connect_vex_events()}
		</button>
	</div>

	{#if connected}
		<dl class="grid gap-4 sm:grid-cols-2">
			<div>
				<dt class="text-sm font-medium text-gray-700">{m.event_code()}</dt>
				<dd class="mt-1 text-gray-900">{robotEventsSku}</dd>
			</div>
			<div>
				<dt class="text-sm font-medium text-gray-700">{m.division()}</dt>
				<dd class="mt-1 text-gray-900">{divisionLabel ?? divisionId}</dd>
			</div>
			<div>
				<dt class="text-sm font-medium text-gray-700">{m.program()}</dt>
				<dd class="mt-1 text-gray-900">{selectedProgram}</dd>
			</div>
			<div>
				<dt class="text-sm font-medium text-gray-700">{m.grade_level()}</dt>
				<dd class="mt-1 text-gray-900">{gradeLabel}</dd>
			</div>
		</dl>
	{/if}

	<div>
		<p class="text-sm font-medium text-gray-700">{m.competition_judge_guide_version()}</p>
		<p class="mt-1 text-gray-900">{resolveJudgeGuideVersion(judgeGuideVersion)}</p>
	</div>

	<div>
		<label for="settings-event-name" class="mb-2 block text-sm font-medium text-gray-700">{m.event_name()}</label>
		<input id="settings-event-name" type="text" bind:value={eventName} maxlength="200" class="classic block w-full" />
	</div>

	{#if !connected}
		<div>
			<label for="settings-program" class="mb-2 block text-sm font-medium text-gray-700">{m.program()}</label>
			<select
				id="settings-program"
				class="classic block w-full"
				value={selectedProgram}
				onchange={(event) => applyProgram(event.currentTarget.value as Program)}
			>
				{#each ProgramSchema.options as type (type)}
					<option value={type}>{type}</option>
				{/each}
			</select>
		</div>
		<div>
			<label for="settings-grade" class="mb-2 block text-sm font-medium text-gray-700">{m.grade_level()}</label>
			<select
				id="settings-grade"
				class="classic block w-full"
				value={selectedEventGradeLevel}
				onchange={(event) => {
					selectedEventGradeLevel = event.currentTarget.value as EventGradeLevel;
					onAwardsReset();
				}}
			>
				{#each gradeOptions as option (option.value)}
					<option value={option.value}>{option.label}</option>
				{/each}
			</select>
			<p class="mt-2 text-sm text-gray-600">{m.program_grade_resets_awards()}</p>
		</div>
	{/if}

	<div class="flex justify-end pt-4">
		<button
			type="button"
			onclick={() => void handleSave()}
			class={['primary', (saving || saveDisabled) && 'cursor-not-allowed opacity-50']}
			disabled={saving || saveDisabled}
		>
			{saving ? m.saving() : m.save_section()}
		</button>
	</div>
</div>
