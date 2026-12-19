<script lang="ts">
	import { untrack } from 'svelte';
	import { dialogs } from '#lib/dialog.svelte.ts';
	import Dialog from '#lib/dialog/Dialog.svelte';

	let {
		eventName,
		suspended,
		deleting
	}: {
		eventName: string;
		suspended: boolean;
		deleting: boolean;
	} = $props();

	let typedName = $state('');
	let reason = $state(untrack(() => (deleting ? 'Retry room deletion' : 'Destroyed from the Control Room')));
	const nameMatches = $derived(typedName.trim() === eventName);

	function close() {
		dialogs.closeDialog(null);
	}

	function confirm() {
		if (!reason.trim()) return;
		if (!deleting && !nameMatches) return;
		dialogs.closeDialog({ reason, eventName: deleting ? eventName : typedName.trim() });
	}
</script>

<Dialog open={true} onClose={close}>
	<h3 id="dialog-title" class="mb-2 text-lg font-semibold text-gray-900">{deleting ? 'Try again' : 'Destroy room'}</h3>
	{#if !deleting && !suspended}
		<p class="mb-6 text-sm text-gray-600">Suspend the room before destroying it.</p>
		<div class="flex justify-end">
			<button class="cancel" type="button" onclick={close}>Close</button>
		</div>
	{:else}
		<p class="mb-4 text-sm text-gray-600">
			{#if deleting}
				Deletion has not finished. Try again to remove the remaining data.
			{:else}
				This permanently deletes {eventName} and records your reason in the audit log. Type the event name to confirm.
			{/if}
		</p>
		{#if !deleting}
			<label class="block text-sm text-gray-900">
				Event name
				<input class="classic mt-1 w-full" type="text" required bind:value={typedName} autocomplete="off" />
			</label>
		{/if}
		<label class="mt-3 block text-sm text-gray-900">
			Reason
			<input class="classic mt-1 w-full" type="text" required bind:value={reason} />
		</label>
		<div class="mt-6 flex justify-end gap-2">
			<button class="cancel" type="button" onclick={close}>Cancel</button>
			<button class="danger" type="button" disabled={!deleting && !nameMatches} onclick={confirm}>
				{deleting ? 'Try again' : 'Destroy'}
			</button>
		</div>
	{/if}
</Dialog>
