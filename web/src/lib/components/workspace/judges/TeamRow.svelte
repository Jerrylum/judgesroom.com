<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { dialogs } from '#lib/index.svelte.ts';
	import NotebookIcon from '#lib/icon/NotebookIcon.svelte';
	import ChatIcon from '#lib/icon/ChatIcon.svelte';
	import ReassignTeamDialog from './ReassignTeamDialog.svelte';
	import RowOverflowMenu from './RowOverflowMenu.svelte';
	import type { NotebookDevelopmentStatus } from '@judgesroom.com/protocol/src/team';
	import { notebookDevelopmentStatusClass, notebookDevelopmentStatusLabel } from '#lib/notebook-status.ts';

	interface Props {
		teamId: string;
		teamNumber: string;
		teamName: string;
		groupId?: string;
		notebookDone: boolean;
		interviewDone: boolean;
		notebookDevelopmentStatus: NotebookDevelopmentStatus;
		absent?: boolean;
		canReassign: boolean;
		canAssign?: boolean;
	}

	let {
		teamId,
		teamNumber,
		teamName,
		groupId,
		notebookDone,
		interviewDone,
		notebookDevelopmentStatus,
		absent = false,
		canReassign,
		canAssign = false
	}: Props = $props();

	const notebookStatus = $derived({
		text: notebookDevelopmentStatusLabel(notebookDevelopmentStatus),
		class: notebookDevelopmentStatusClass(notebookDevelopmentStatus)
	});

	const teamLabel = $derived(`${teamNumber} · ${teamName}`);

	const showAssignmentMenu = $derived(canReassign || canAssign);

	async function openAssignmentDialog() {
		await dialogs.showCustom(ReassignTeamDialog, {
			props: canAssign || !groupId ? { teamId, teamLabel } : { teamId, teamLabel, currentGroupId: groupId },
			maxWidth: 'max-w-md'
		});
	}
</script>

<div class="team-info relative min-h-19 rounded border border-gray-200 bg-white p-3 shadow-sm transition-all hover:shadow-md">
	<div class={showAssignmentMenu ? 'pr-8' : ''}>
		<div class="flex items-center gap-2">
			<div class="text-sm font-medium text-gray-900">{teamNumber}</div>
			{#if absent}
				<span class="text-xs text-red-600">{m.absent()}</span>
			{/if}
		</div>
		<div class="truncate text-xs text-gray-600">{teamName}</div>
		<div class="mt-2 flex items-center gap-2">
			<span
				class={['inline-flex', notebookDone ? 'text-green-600' : 'text-gray-300']}
				title={notebookDone ? m.notebook_done() : m.not_done()}
			>
				<NotebookIcon size={14} />
			</span>
			<span
				class={['inline-flex', interviewDone ? 'text-green-600' : 'text-gray-300']}
				title={interviewDone ? m.interview_done() : m.not_done()}
			>
				<ChatIcon size={14} />
			</span>
		</div>
		<div class={['mt-1 truncate text-xs', notebookStatus.class]} title={notebookStatus.text}>
			{notebookStatus.text}
		</div>
	</div>
	{#if showAssignmentMenu}
		<div class="absolute top-1 right-1">
			<RowOverflowMenu>
				{#snippet children({ close })}
					<button
						type="button"
						role="menuitem"
						class="block text-gray-800"
						onclick={() => {
							close();
							void openAssignmentDialog();
						}}
					>
						{canAssign ? m.assign_team() : m.reassign_team()}
					</button>
				{/snippet}
			</RowOverflowMenu>
		</div>
	{/if}
</div>
