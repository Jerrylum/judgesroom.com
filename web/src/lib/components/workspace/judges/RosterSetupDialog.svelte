<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { app, dialogs } from '#lib/index.svelte.ts';
	import CloseIcon from '#lib/icon/CloseIcon.svelte';
	import CopyIcon from '#lib/icon/CopyIcon.svelte';
	import Dialog from '#lib/components/dialog/Dialog.svelte';
	import { canUseClipboard } from '#lib/utils.svelte.ts';

	let promptCopyLabel = $state<string>(m.copy_setup_prompt());
	const clipboardAvailable = canUseClipboard();
	const accessControlEnabled = $derived(app.isAccessControlEnabled());
	const setupPrompt = `Follow ${app.getWorkerOrigin()}/api/skills/initialize-judges-room.md and set up my Judges' Room from the roster I will give you.\n\n${app.getJudgesRoomUrl()}`;

	async function copyPrompt() {
		try {
			await navigator.clipboard.writeText(setupPrompt);
			promptCopyLabel = m.copied();
		} catch (error) {
			console.error('Failed to copy roster setup prompt:', error);
			promptCopyLabel = m.failed();
		}
	}

	function handleClose() {
		dialogs.closeDialog();
	}
</script>

<Dialog open={true} onClose={handleClose} innerContainerClass="max-w-xl p-4! sm:p-6!">
	<div class="flex flex-col gap-5 overflow-auto">
		<header class="flex items-start justify-between gap-4 border-b border-gray-100 pb-4">
			<div class="min-w-0">
				<h3 id="dialog-title" class="text-xl font-semibold text-gray-900">{m.roster_setup_title()}</h3>
				<p class="mt-1 text-sm leading-6 text-gray-600">{m.roster_setup_instructions()}</p>
			</div>
			<button
				type="button"
				onclick={handleClose}
				class="shrink-0 rounded-full p-1.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-600"
				aria-label={m.close_dialog()}
			>
				<CloseIcon size={24} />
			</button>
		</header>

		<div class="rounded-lg bg-slate-50 p-4 text-sm text-slate-700">
			<h4 class="mb-2 font-medium text-slate-900">{m.roster_setup_how_it_works()}</h4>
			<ol class="list-decimal space-y-1.5 pl-5 leading-5">
				<li>{m.roster_setup_step_1()}</li>
				<li>{m.roster_setup_step_2()}</li>
				<li>{m.roster_setup_step_3()}</li>
			</ol>
		</div>

		<section class="space-y-2">
			<label for="roster-setup-prompt" class="block text-sm font-medium text-gray-700">{m.roster_setup_prompt_label()}</label>
			<textarea id="roster-setup-prompt" readonly rows="5" class="classic block w-full border border-gray-300 bg-gray-50 text-sm"
				>{setupPrompt}</textarea
			>
			{#if accessControlEnabled}
				<p class="text-sm leading-6 text-amber-800">{m.roster_setup_join_link_warning()}</p>
			{/if}
			{#if clipboardAvailable}
				<button type="button" onclick={() => void copyPrompt()} class="primary tiny flex items-center gap-2">
					<CopyIcon size={14} />
					{promptCopyLabel}
				</button>
			{/if}
		</section>
	</div>
</Dialog>
