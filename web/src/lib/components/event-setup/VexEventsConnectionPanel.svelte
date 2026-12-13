<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';

	interface Props {
		configured: boolean;
		token: string;
		remove: boolean;
		onSave?: () => Promise<boolean>;
		saveDisabled?: boolean;
	}

	let { configured, token = $bindable(), remove = $bindable(), onSave, saveDisabled = false }: Props = $props();

	let saving = $state(false);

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
	<h2 class="text-xl font-semibold text-gray-900">{m.vex_events_connection()}</h2>
	<p class="text-sm text-gray-600">{m.advanced_import_options_description()}</p>
	<p class="text-sm text-gray-600">
		{configured ? m.using_own_vex_events_api_token() : m.using_shared_vex_events_connection()}
	</p>
	<div class="space-y-3">
		<div class="font-medium text-gray-900">{m.use_own_vex_events_api_token()}</div>
		<p class="text-sm text-gray-600">{m.vex_events_api_token_description()}</p>
		{#if configured}
			<p class="text-sm text-gray-600">{m.vex_events_api_token_saved()}</p>
			<label class="flex items-center gap-2 text-sm text-gray-700">
				<input type="checkbox" bind:checked={remove} />
				{m.remove_vex_events_api_token()}
			</label>
		{/if}
		<input
			type="text"
			autocomplete="off"
			spellcheck="false"
			maxlength="2048"
			class="classic block w-full max-w-xl"
			disabled={remove}
			bind:value={token}
		/>
	</div>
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
