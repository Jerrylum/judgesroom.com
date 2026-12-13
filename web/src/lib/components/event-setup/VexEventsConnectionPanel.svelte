<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { initialVexEventsConnectionMode, selectVexEventsConnectionMode, type VexEventsConnectionMode } from '#lib/event-setup.ts';
	import { untrack } from 'svelte';

	interface Props {
		configured: boolean;
		token: string;
		remove: boolean;
		onSave?: () => Promise<boolean>;
		saveDisabled?: boolean;
	}

	let { configured, token = $bindable(), remove = $bindable(), onSave, saveDisabled = false }: Props = $props();

	let mode = $state<VexEventsConnectionMode>(untrack(() => initialVexEventsConnectionMode(configured, remove, token)));
	let saving = $state(false);

	function selectMode(next: VexEventsConnectionMode) {
		if (saving) return;
		const updated = selectVexEventsConnectionMode(next, configured, token);
		mode = updated.mode;
		token = updated.token;
		remove = updated.remove;
	}

	async function handleSave() {
		if (!onSave || saving || saveDisabled) return;
		saving = true;
		try {
			await onSave();
		} finally {
			saving = false;
		}
	}
</script>

<div class="space-y-6">
	<div>
		<h2 class="text-xl font-semibold text-gray-900">{m.vex_events_connection()}</h2>
		<p class="mt-1 text-sm text-gray-600">{m.advanced_import_options_description()}</p>
	</div>

	<fieldset class="space-y-4" disabled={saving}>
		<legend class="sr-only">{m.vex_events_connection()}</legend>

		<label class={['flex items-start space-x-3', saving ? 'cursor-not-allowed' : 'cursor-pointer']}>
			<input
				type="radio"
				name="vexEventsConnectionMode"
				value="shared"
				class="mt-1"
				checked={mode === 'shared'}
				disabled={saving}
				onchange={() => selectMode('shared')}
			/>
			<div>
				<div class="font-medium text-gray-900">{m.use_shared_vex_events_connection()}</div>
				<p class="mt-0.5 text-sm text-gray-600">{m.use_shared_vex_events_connection_description()}</p>
				{#if configured && mode === 'shared'}
					<p class="mt-2 text-sm text-amber-700">{m.remove_vex_events_api_token_description()}</p>
				{/if}
			</div>
		</label>

		<div class="space-y-3">
			<label class={['flex items-start space-x-3', saving ? 'cursor-not-allowed' : 'cursor-pointer']}>
				<input
					type="radio"
					name="vexEventsConnectionMode"
					value="own"
					class="mt-1"
					checked={mode === 'own'}
					disabled={saving}
					onchange={() => selectMode('own')}
				/>
				<div>
					<div class="font-medium text-gray-900">{m.use_own_vex_events_api_token()}</div>
					<p class="mt-0.5 text-sm text-gray-600">{m.use_own_vex_events_api_token_description()}</p>
				</div>
			</label>

			{#if mode === 'own'}
				<div class="ml-7 space-y-2">
					{#if configured}
						<p class="text-sm text-gray-600">{m.vex_events_api_token_saved_replace()}</p>
					{/if}
					<label for="vex-events-api-token" class="block text-sm font-medium text-gray-700">{m.vex_events_api_token()}</label>
					<input
						id="vex-events-api-token"
						type="text"
						autocomplete="off"
						spellcheck="false"
						maxlength="2048"
						class="classic block w-full max-w-xl"
						disabled={saving}
						bind:value={token}
					/>
				</div>
			{/if}
		</div>
	</fieldset>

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
