<script lang="ts">
	import EventSettings from './EventSettings.svelte';
	import AlertDialog from '#lib/components/dialog/AlertDialog.svelte';
	import ConfirmationDialog from '#lib/components/dialog/ConfirmationDialog.svelte';
	import PromptDialog from '#lib/components/dialog/PromptDialog.svelte';
	import { dialogs } from '#lib/index.svelte.ts';

	const currentDialog = $derived(dialogs.currentDialog);
</script>

<EventSettings />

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
