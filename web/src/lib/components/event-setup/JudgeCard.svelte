<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import TrashBinIcon from '#lib/icon/TrashBinIcon.svelte';
	import EditIcon from '#lib/icon/EditIcon.svelte';
	import { app } from '#lib/index.svelte.ts';
	import { JudgeNameSchema, type Judge } from '@judgesroom.com/protocol/src/judging';
	import { untrack } from 'svelte';

	interface Props {
		judge: Judge;
		onRemoveJudge: (judgeId: string) => void;
		onRenameJudge: (judgeId: string, name: string) => void;
	}

	let { judge, onRemoveJudge, onRenameJudge }: Props = $props();

	let isEditingName = $state(false);
	let editingName = $state(untrack(() => judge.name));

	function startEditingName() {
		isEditingName = true;
		editingName = judge.name;
	}

	function saveJudgeName() {
		const parsed = JudgeNameSchema.safeParse(editingName.trim());
		if (!parsed.success) {
			app.addErrorNotice(parsed.error.issues[0]?.message ?? 'Invalid name');
			editingName = judge.name;
			isEditingName = false;
			return;
		}
		if (parsed.data !== judge.name) {
			onRenameJudge(judge.id, parsed.data);
		}
		isEditingName = false;
	}

	function cancelEditingName() {
		isEditingName = false;
		editingName = judge.name;
	}

	function handleKeydown(event: KeyboardEvent) {
		if (event.key === 'Enter') {
			event.preventDefault();
			saveJudgeName();
		} else if (event.key === 'Escape') {
			event.preventDefault();
			cancelEditingName();
		}
	}
</script>

<div class="flex items-center justify-between rounded border border-gray-200 bg-gray-50 px-3 py-2">
	{#if isEditingName}
		<input
			type="text"
			bind:value={editingName}
			onblur={saveJudgeName}
			onkeydown={handleKeydown}
			maxlength="100"
			class="mr-2 h-7 min-w-0 flex-1 rounded border border-gray-300 px-2 py-1 text-sm focus:border-blue-500 focus:ring-blue-500"
		/>
	{:else}
		<button
			type="button"
			onclick={startEditingName}
			class="flex min-w-0 flex-1 items-center gap-1 rounded px-1 py-0.5 text-left text-sm font-medium text-gray-900 hover:bg-gray-100"
			title={m.rename_judge()}
		>
			<span class="truncate">{judge.name}</span>
			<EditIcon class="h-3 w-3 shrink-0 text-gray-400" />
		</button>
	{/if}
	<button
		type="button"
		onclick={() => onRemoveJudge(judge.id)}
		class="rounded p-1 text-gray-400 hover:bg-red-50 hover:text-red-600"
		title={m.remove_judge()}
	>
		<TrashBinIcon class="h-3 w-3" />
	</button>
</div>
