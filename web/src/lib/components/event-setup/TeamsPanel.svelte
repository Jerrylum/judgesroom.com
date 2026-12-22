<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { dialogs } from '#lib/index.svelte.ts';
	import { mergeImportedTeams, rosterFromTournamentManagerCsv, type TeamInfoAndData } from '#lib/team.svelte.ts';
	import type { NotebookSubmissionMethod } from '@judgesroom.com/protocol/src/team';
	import type { JudgeGuideVersion } from '@judgesroom.com/protocol/src/judge-guide';
	import { importedRosterOutcome, rosterImportIsCurrent, startRosterImport } from '#lib/event-setup.ts';
	import TeamGroups from './TeamGroups.svelte';
	import VexEventLinkDialog, { type VexEventLinkResult } from './VexEventLinkDialog.svelte';

	interface Props {
		teams: TeamInfoAndData[];
		notebookSubmissionMethod: NotebookSubmissionMethod;
		judgeGuideVersion: JudgeGuideVersion;
		robotEventsSku: string | null;
		robotEventsEventId: number | null;
		divisionId: number | null;
		robotEventsApiToken: string;
		onSave: () => Promise<boolean>;
		saveDisabled: boolean;
		externalRosterRevision?: number;
	}

	let {
		teams = $bindable(),
		notebookSubmissionMethod,
		judgeGuideVersion,
		robotEventsSku,
		robotEventsEventId,
		divisionId,
		robotEventsApiToken,
		onSave,
		saveDisabled,
		externalRosterRevision = 0
	}: Props = $props();

	let saving = $state(false);
	let localRosterRevision = $state(0);
	const rosterRevision = $derived(externalRosterRevision + localRosterRevision);
	let isDragOver = $state(false);
	let uploadError = $state('');
	let uploadSuccess = $state('');
	let fileInput = $state<HTMLInputElement>();
	let rosterRequest = 0;
	const connected = $derived(robotEventsSku != null && robotEventsEventId != null && divisionId != null);

	function takeRosterRequest(): number {
		const next = startRosterImport(rosterRequest);
		rosterRequest = next.current;
		return next.request;
	}

	function replaceTeams(nextTeams: TeamInfoAndData[]): boolean {
		const outcome = importedRosterOutcome(nextTeams.length, teams.length);
		if (outcome !== 'applied') {
			uploadSuccess = '';
			uploadError = outcome === 'kept' ? m.import_kept_current_teams() : m.import_found_no_teams();
			return false;
		}
		teams = nextTeams;
		localRosterRevision += 1;
		uploadError = '';
		uploadSuccess = m.successfully_imported_teams({ count: nextTeams.length });
		return true;
	}

	async function importTeams() {
		const request = takeRosterRequest();
		const result = (await dialogs.showCustom(VexEventLinkDialog, {
			props: {
				mode: 'teams',
				sku: robotEventsSku,
				divisionId,
				token: robotEventsApiToken,
				judgeGuideVersion
			},
			maxWidth: 'max-w-xl'
		})) as VexEventLinkResult | null;
		if (!rosterImportIsCurrent(request, rosterRequest) || !result || result.kind !== 'teams') return;
		replaceTeams(mergeImportedTeams(teams, result.teams, notebookSubmissionMethod));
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
			if (!rosterImportIsCurrent(request, rosterRequest)) return;
			try {
				const csv = String(event.target?.result ?? '');
				replaceTeams(rosterFromTournamentManagerCsv(csv, teams, notebookSubmissionMethod));
			} catch (error) {
				uploadError = m.error_processing_data({ error: (error as Error).message });
				uploadSuccess = '';
			}
		};
		reader.onerror = () => {
			if (!rosterImportIsCurrent(request, rosterRequest)) return;
			uploadError = m.error_reading_file();
		};
		reader.readAsText(file);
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
			<h2 class="text-xl font-semibold text-gray-900">{m.settings_teams()}</h2>
			<p class="mt-1 text-sm text-gray-600">{m.import_teams_to_organize()}</p>
		</div>
		{#if connected}
			<button type="button" class="secondary shrink-0" onclick={() => void importTeams()}>{m.import_teams()}</button>
		{/if}
	</div>

	{#if !connected}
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
			ondrop={(event) => {
				event.preventDefault();
				isDragOver = false;
				const file = event.dataTransfer?.files?.[0];
				if (file) readFile(file);
			}}
			class={[
				'flex h-32 flex-col justify-center rounded-lg border-2 border-dashed p-4 text-center transition-colors',
				isDragOver ? 'border-blue-400 bg-blue-50' : 'border-gray-300'
			]}
		>
			<button type="button" onclick={() => fileInput?.click()} class="cursor-pointer font-medium text-blue-600 hover:text-blue-500">
				{m.upload_csv()}
			</button>
			<p class="text-xs text-gray-500">{m.or_drag_and_drop()}</p>
		</div>
		<input
			bind:this={fileInput}
			type="file"
			accept=".csv"
			onchange={(event) => {
				const file = event.currentTarget.files?.[0];
				if (file) readFile(file);
			}}
			class="hidden"
		/>
	{/if}
	{#if uploadError}
		<div class="rounded border border-red-400 bg-red-100 px-4 py-3 text-red-700">{uploadError}</div>
	{/if}
	{#if uploadSuccess}
		<div class="rounded border border-green-400 bg-green-100 px-4 py-3 text-green-700">{uploadSuccess}</div>
	{/if}

	<TeamGroups bind:teams {rosterRevision} emptyMessage={m.import_teams_to_organize()} />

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
