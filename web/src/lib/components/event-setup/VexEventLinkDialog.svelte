<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { dialogs } from '#lib/index.svelte.ts';
	import Dialog from '#lib/components/dialog/Dialog.svelte';
	import RefreshIcon from '#lib/icon/RefreshIcon.svelte';
	import { Client } from 'events.vex';
	import { getEventDivisionRankings } from '@judgesroom.com/robotevents/src/download';
	import { getRobotEventsClient, importFromRobotEvents, type RobotEventsImportedData } from '#lib/robotevents-source.ts';
	import type { TeamInfoAndData } from '#lib/team.svelte.ts';
	import { RobotEventsSkuSchema } from '@judgesroom.com/protocol/src/event';
	import type { JudgeGuideVersion } from '@judgesroom.com/protocol/src/judge-guide';
	import { isRobotEventsRateLimit, settingsImportToken } from '#lib/event-setup.ts';
	import { untrack } from 'svelte';

	export type VexEventLinkResult =
		| { kind: 'disconnect' }
		| { kind: 'full' | 'teams'; data: RobotEventsImportedData; divisionId: number; divisionName: string; teams: TeamInfoAndData[] };

	interface Props {
		mode: string;
		sku: string | null;
		divisionId: number | null;
		token: string;
		judgeGuideVersion: JudgeGuideVersion;
	}

	let { mode, sku, divisionId, token, judgeGuideVersion }: Props = $props();

	let view = $state<'choices' | 'form' | 'division'>(untrack(() => (mode === 'manage' ? 'choices' : 'form')));
	let inputSku = $state(untrack(() => sku ?? ''));
	let importing = $state(false);
	let errorMessage = $state('');
	let rateLimited = $state(false);
	let importToken = $state(untrack(() => token));
	let imported = $state<RobotEventsImportedData | null>(null);
	let selectedDivisionId = $state<number | null>(untrack(() => divisionId));

	const importSku = $derived(mode === 'connect' ? inputSku : (sku ?? ''));
	const skuValid = $derived(RobotEventsSkuSchema.safeParse(importSku).success);

	function close(result: VexEventLinkResult | null) {
		dialogs.closeDialog(result);
	}

	function client() {
		const ownToken = settingsImportToken(importToken);
		if (ownToken) return Client({ authorization: { token: ownToken } });
		return getRobotEventsClient();
	}

	async function teamsForDivision(data: RobotEventsImportedData, division: number): Promise<TeamInfoAndData[]> {
		if (data.divisionInfos.length <= 1) return data.teamInfos;
		const rankings = await getEventDivisionRankings(client(), data.robotEventsEventId, division);
		return data.teamInfos.filter((team) => rankings.some((ranking) => ranking.teamNumber === team.number));
	}

	function finish(kind: 'full' | 'teams', data: RobotEventsImportedData, division: number, teams: TeamInfoAndData[]) {
		const divisionName = data.divisionInfos.find((item) => item.id === division)?.name ?? String(division);
		close({ kind, data, divisionId: division, divisionName, teams });
	}

	async function runImport(kind: 'full' | 'teams') {
		if (importing || !skuValid) return;
		importing = true;
		errorMessage = '';
		rateLimited = false;
		try {
			const data = await importFromRobotEvents(client(), importSku.trim(), judgeGuideVersion);
			imported = data;
			if (data.divisionInfos.length === 1) {
				finish(kind, data, data.divisionInfos[0].id, data.teamInfos);
				return;
			}
			const known = data.divisionInfos.some((division) => division.id === selectedDivisionId);
			if (kind === 'teams' && known && selectedDivisionId != null) {
				const teams = await teamsForDivision(data, selectedDivisionId);
				finish(kind, data, selectedDivisionId, teams);
				return;
			}
			if (!known) selectedDivisionId = null;
			view = 'division';
		} catch (error) {
			console.error('Error importing from VEX Events:', error);
			errorMessage = error instanceof Error ? error.message : 'Unknown error';
			rateLimited = isRobotEventsRateLimit(error);
		} finally {
			importing = false;
		}
	}

	async function confirmDivision(kind: 'full' | 'teams') {
		const data = imported;
		if (!data || selectedDivisionId == null || importing) return;
		importing = true;
		errorMessage = '';
		rateLimited = false;
		try {
			const teams = await teamsForDivision(data, selectedDivisionId);
			finish(kind, data, selectedDivisionId, teams);
		} catch (error) {
			console.error('Error getting event teams in division:', error);
			errorMessage = error instanceof Error ? error.message : 'Unknown error';
			rateLimited = isRobotEventsRateLimit(error);
		} finally {
			importing = false;
		}
	}
</script>

<Dialog open={true} onClose={() => close(null)} innerContainerClass="max-w-xl">
	{#snippet rateLimitRecovery()}
		{#if rateLimited}
			<p class="mb-2 text-sm text-gray-600">{m.vex_events_rate_limit_enter_token()}</p>
			<label for="import-api-token" class="mb-2 block text-sm font-medium text-gray-700">{m.vex_events_api_token()}</label>
			<input
				id="import-api-token"
				type="text"
				autocomplete="off"
				spellcheck="false"
				maxlength="2048"
				class="classic mb-4 block w-full"
				disabled={importing}
				bind:value={importToken}
			/>
		{/if}
	{/snippet}
	{#if view === 'choices'}
		<h3 id="dialog-title" class="mb-2 text-lg font-semibold text-gray-900">{m.manage_vex_events()}</h3>
		<p class="mb-6 text-sm text-gray-600">{m.import_event_choices_description()}</p>
		<div class="mb-6 space-y-4">
			<button type="button" onclick={() => (view = 'form')} class="w-full rounded-lg border border-gray-300 p-4 text-left hover:bg-gray-50">
				<div class="mb-2 font-medium text-gray-900">{m.import_full_setup()}</div>
				<div class="text-sm text-gray-600">{m.import_full_setup_replaces_event()}</div>
				<div class="mt-2 text-sm text-gray-600">{m.import_full_setup_description()}</div>
			</button>
			<button
				type="button"
				onclick={() => close({ kind: 'disconnect' })}
				class="w-full rounded-lg border border-gray-300 p-4 text-left hover:bg-gray-50"
			>
				<div class="mb-2 font-medium text-gray-900">{m.disconnect_from_vex_events()}</div>
				<div class="text-sm text-gray-600">{m.disconnect_from_vex_events_description()}</div>
			</button>
		</div>
	{:else if view === 'division' && imported}
		<h3 id="dialog-title" class="mb-2 text-lg font-semibold text-gray-900">{m.division()}</h3>
		<p class="mb-4 text-sm text-gray-600">{m.multiple_divisions_help()}</p>
		<select
			class="classic mb-4 block w-full"
			value={selectedDivisionId ?? ''}
			onchange={(event) => {
				const value = event.currentTarget.value;
				selectedDivisionId = value === '' ? null : Number(value);
			}}
		>
			<option value="">{m.select_division()}</option>
			{#each imported.divisionInfos as division (division.id)}
				<option value={division.id}>{division.id}: {division.name}</option>
			{/each}
		</select>
		{#if errorMessage}
			<p class="mb-4 text-sm text-red-700">{errorMessage}</p>
		{/if}
		{@render rateLimitRecovery()}
		<div class="flex justify-end gap-2">
			<button type="button" class="secondary" onclick={() => close(null)}>{m.cancel()}</button>
			<button
				type="button"
				class="primary"
				disabled={selectedDivisionId == null || importing}
				onclick={() => void confirmDivision(mode === 'teams' ? 'teams' : 'full')}
			>
				{importing ? m.importing() : m.import_event()}
			</button>
		</div>
	{:else}
		<h3 id="dialog-title" class="mb-2 text-lg font-semibold text-gray-900">
			{mode === 'teams' ? m.import_teams() : mode === 'connect' ? m.connect_vex_events() : m.import_full_setup()}
		</h3>
		{#if mode === 'teams'}
			<p class="mb-4 text-sm text-gray-600">{m.import_teams_description()}</p>
		{:else if mode === 'connect'}
			<p class="mb-4 text-sm text-gray-600">{m.connect_vex_events_consequences()}</p>
		{:else}
			<p class="mb-2 text-sm text-gray-600">{m.import_full_setup_replaces_event()}</p>
			<p class="mb-4 text-sm text-gray-600">{m.import_full_setup_description()}</p>
		{/if}
		{#if mode === 'connect'}
			<label for="vex-event-code" class="mb-2 block text-sm font-medium text-gray-700">{m.event_code()}</label>
			<input
				id="vex-event-code"
				type="text"
				class="classic mb-4 block w-full max-w-sm"
				bind:value={inputSku}
				disabled={importing}
				placeholder="e.g., VE-V5-26-67890"
			/>
		{/if}
		{#if errorMessage}
			<p class="mb-4 text-sm text-red-700">{errorMessage}</p>
		{/if}
		{@render rateLimitRecovery()}
		<div class="flex justify-end gap-2">
			<button type="button" class="secondary" onclick={() => (mode === 'manage' ? (view = 'choices') : close(null))}>
				{mode === 'manage' ? m.back() : m.cancel()}
			</button>
			<button
				type="button"
				class="primary flex items-center gap-2"
				disabled={importing || !skuValid}
				onclick={() => void runImport(mode === 'teams' ? 'teams' : 'full')}
			>
				{#if importing}
					<RefreshIcon class="h-4 w-4 animate-spin" />
					{m.importing()}
				{:else}
					{mode === 'teams' ? m.import_teams() : m.import_event()}
				{/if}
			</button>
		</div>
	{/if}
</Dialog>
