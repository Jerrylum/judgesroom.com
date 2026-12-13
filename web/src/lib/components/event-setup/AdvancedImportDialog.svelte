<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { dialogs } from '#lib/index.svelte.ts';
	import Dialog from '#lib/components/dialog/Dialog.svelte';
	import { untrack } from 'svelte';

	interface Props {
		token: string;
		remove: boolean;
		configured: boolean;
	}

	let { token, remove, configured }: Props = $props();

	let draftToken = $state(untrack(() => token));
	let draftRemove = $state(untrack(() => remove));

	function apply() {
		dialogs.closeDialog({ token: draftToken, remove: draftRemove });
	}

	function cancel() {
		dialogs.closeDialog(null);
	}
</script>

<Dialog open={true} onClose={cancel} innerContainerClass="max-w-xl">
	<h3 id="dialog-title" class="mb-2 text-lg font-semibold text-gray-900">{m.advanced_import_options()}</h3>
	<p class="mb-4 text-sm text-gray-600">{m.advanced_import_options_description()}</p>
	<div class="space-y-3">
		<div class="font-medium text-gray-900">{m.use_own_vex_events_api_token()}</div>
		<p class="text-sm text-gray-600">{m.vex_events_api_token_description()}</p>
		{#if configured}
			<p class="text-sm text-gray-600">{m.vex_events_api_token_saved()}</p>
			<label class="flex items-center gap-2 text-sm text-gray-700">
				<input type="checkbox" bind:checked={draftRemove} />
				{m.remove_vex_events_api_token()}
			</label>
		{/if}
		<input
			type="text"
			autocomplete="off"
			spellcheck="false"
			maxlength="2048"
			class="classic block w-full"
			disabled={draftRemove}
			bind:value={draftToken}
		/>
	</div>
	<div class="mt-6 flex justify-end gap-3">
		<button type="button" class="secondary" onclick={cancel}>{m.cancel()}</button>
		<button type="button" class="primary" onclick={apply}>{m.apply()}</button>
	</div>
</Dialog>
