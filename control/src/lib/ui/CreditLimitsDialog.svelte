<script lang="ts">
	import { untrack } from 'svelte';
	import { dialogs } from '#lib/dialog.svelte.ts';
	import Dialog from '#lib/dialog/Dialog.svelte';

	const DEFAULT_CAP = 1_800_000;

	let {
		eventName,
		cap = DEFAULT_CAP
	}: {
		eventName: string;
		cap?: number;
	} = $props();

	let capValue = $state(untrack(() => String(cap)));
	let reason = $state('Credit limits changed from the Control Room');

	function close() {
		dialogs.closeDialog(null);
	}

	function submitBudget() {
		const nextCap = Number(capValue);
		if (!Number.isInteger(nextCap) || nextCap < 1) {
			return;
		}
		if (!reason.trim()) return;
		dialogs.closeDialog({ action: 'budget', cap: nextCap, reason });
	}

	function submitReset() {
		if (!reason.trim()) return;
		dialogs.closeDialog({ action: 'reset', reason });
	}
</script>

<Dialog open={true} onClose={close}>
	<h3 id="dialog-title" class="mb-2 text-lg font-semibold text-gray-900">Credit limits</h3>
	<p class="mb-4 text-sm text-gray-600">
		Set the credit cap for {eventName}. The 10-second refill is set automatically to one-sixth of the cap. Default cap is {DEFAULT_CAP.toLocaleString('en-US')}.
	</p>
	<label class="block text-sm text-gray-900">
		Cap
		<input class="classic mt-1 w-full" type="number" min="1000" step="1000" required bind:value={capValue} />
	</label>
	<label class="mt-3 block text-sm text-gray-900">
		Reason
		<input class="classic mt-1 w-full" type="text" required bind:value={reason} />
	</label>
	<div class="mt-6 flex flex-wrap justify-end gap-2">
		<button class="cancel" type="button" onclick={close}>Cancel</button>
		<button class="lightweight" type="button" onclick={submitReset}>Restore default credit limits</button>
		<button class="primary" type="button" onclick={submitBudget}>Set credits</button>
	</div>
</Dialog>
