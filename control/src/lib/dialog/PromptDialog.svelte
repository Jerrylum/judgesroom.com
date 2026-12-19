<script lang="ts">
	import { untrack } from 'svelte';
	import type { PromptDialog } from '#lib/dialog.svelte.ts';
	import { dialogs } from '#lib/dialog.svelte.ts';
	import Dialog from './Dialog.svelte';

	interface Props {
		dialog: PromptDialog;
	}

	let { dialog }: Props = $props();
	let inputValue = $state(untrack(() => dialog.defaultValue || ''));
	let inputElement: HTMLInputElement;

	$effect(() => {
		if (inputElement) {
			setTimeout(() => {
				inputElement.focus();
				inputElement.select();
			}, 0);
		}
	});

	function handleConfirm() {
		dialogs.closeDialog(inputValue);
	}

	function handleCancel() {
		dialogs.closeDialog(null);
	}

	function handleInputKeydown(event: KeyboardEvent) {
		if (event.key === 'Enter' && !event.shiftKey) {
			event.preventDefault();
			handleConfirm();
		}
	}
</script>

<Dialog open={true} onClose={handleCancel} innerContainerClass="max-w-md">
	<h3 id="dialog-title" class="mb-4 text-lg font-semibold text-gray-900">{dialog.title}</h3>
	{#if dialog.message}
		<p id="dialog-message" class="mb-4 text-sm text-gray-600">{dialog.message}</p>
	{/if}
	<div class="mb-6">
		<input
			bind:this={inputElement}
			bind:value={inputValue}
			type={dialog.inputType || 'text'}
			placeholder={dialog.placeholder || ''}
			class="classic block w-full"
			aria-describedby={dialog.message ? 'dialog-message' : undefined}
			onkeydown={handleInputKeydown}
		/>
	</div>
	<div class="flex justify-end space-x-3">
		<button onclick={handleCancel} class="cancel">{dialog.cancelText || 'Cancel'}</button>
		<button onclick={handleConfirm} class="primary">{dialog.confirmText || 'OK'}</button>
	</div>
</Dialog>
