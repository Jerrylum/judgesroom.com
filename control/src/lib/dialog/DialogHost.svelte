<script lang="ts">
	import { dialogs } from '#lib/dialog.svelte.ts';
	import AlertDialog from './AlertDialog.svelte';
	import ConfirmationDialog from './ConfirmationDialog.svelte';
	import PromptDialog from './PromptDialog.svelte';

	const currentDialog = $derived(dialogs.currentDialog);
</script>

{#if currentDialog}
	{#if currentDialog.type === 'alert'}
		<AlertDialog dialog={currentDialog} />
	{:else if currentDialog.type === 'confirmation'}
		<ConfirmationDialog dialog={currentDialog} />
	{:else if currentDialog.type === 'prompt'}
		<PromptDialog dialog={currentDialog} />
	{:else if currentDialog.type === 'custom'}
		{@const Component = currentDialog.component}
		<Component {...currentDialog.props} />
	{/if}
{/if}
