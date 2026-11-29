<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { app, dialogs, subscriptions } from '#lib/index.svelte.ts';
	import JudgeAccessLinkDialog from './JudgeAccessLinkDialog.svelte';
	import RemoveJudgeConfirmDialog from './RemoveJudgeConfirmDialog.svelte';
	import RowOverflowMenu from './RowOverflowMenu.svelte';
	import { JudgeNameSchema } from '@judgesroom.com/protocol/src/judging';
	import { canUseClipboard, errorToString } from '#lib/utils.svelte.ts';

	interface Props {
		rowKey: string;
		selected: boolean;
		onSelect: (rowKey: string | null) => void;
		name: string;
		judgeId: string;
		groupId: string;
		authToken?: string | null;
		onAccessLinksChanged?: () => void;
	}

	let { rowKey, selected, onSelect, name, judgeId, groupId, authToken = null, onAccessLinksChanged }: Props = $props();

	const accessControlEnabled = $derived(app.isAccessControlEnabled());
	const devices = $derived(
		app.getDevices().filter((device) => {
			const auth = device.authenticated;
			return auth?.role === 'judge' && auth.judgeId === judgeId;
		})
	);
	const online = $derived(devices.filter((device) => device.isOnline).length);
	const clipboardAvailable = canUseClipboard();

	function handleRowClick() {
		onSelect(selected ? null : rowKey);
	}

	async function copyAccessLink() {
		if (!authToken) return;
		try {
			await navigator.clipboard.writeText(app.getJudgesRoomUrl(authToken));
			app.addSuccessNotice(m.copied());
		} catch (error) {
			console.error('Failed to copy access link:', error);
			app.addErrorNotice(errorToString(error));
		}
	}

	async function openAccessLinkDialog(accessUrl: string) {
		const result = await dialogs.showCustom(JudgeAccessLinkDialog, {
			props: {
				name,
				accessUrl,
				judgeId,
				onAccessLinksChanged
			},
			maxWidth: 'max-w-4xl'
		});
		// Rotate closes with the new URL. Confirmation unmounts this dialog, so reopen
		// instead of trying to patch the destroyed instance.
		if (typeof result === 'string') {
			await openAccessLinkDialog(result);
		}
	}

	async function rotateLink() {
		const confirmed = await dialogs.showConfirmation({
			title: m.rotate_access_link(),
			message: m.rotate_access_link_confirm(),
			confirmText: m.rotate_access_link(),
			confirmButtonClass: 'danger'
		});
		if (!confirmed) return;

		try {
			const { authToken: nextToken } = await app.wrpcClient.access.rotateJudgeAuth.mutation({ judgeId });
			onAccessLinksChanged?.();
			await openAccessLinkDialog(app.getJudgesRoomUrl(nextToken));
		} catch (error) {
			console.error('Failed to rotate access link:', error);
			app.addErrorNotice(errorToString(error));
		}
	}

	async function renameJudge() {
		const nextName = await dialogs.showPrompt({
			title: m.rename_judge(),
			message: m.rename_judge_prompt(),
			defaultValue: name,
			confirmText: m.rename_judge(),
			cancelText: m.cancel()
		});
		if (nextName === null) return;
		const parsed = JudgeNameSchema.safeParse(nextName.trim());
		if (!parsed.success) {
			app.addErrorNotice(parsed.error.issues[0]?.message ?? 'Invalid name');
			return;
		}
		try {
			await app.wrpcClient.judge.updateJudge.mutation({ id: judgeId, name: parsed.data, groupId });
		} catch (error) {
			console.error('Failed to rename judge:', error);
			app.addErrorNotice(errorToString(error));
		}
	}

	function getSubmissionCountsFromCache() {
		const caches = Object.values(subscriptions.allSubmissionCaches).filter((cache) => cache.judgeId === judgeId);
		return {
			notebookRubrics: caches.filter((cache) => Boolean(cache.enrId)).length,
			teamInterviewRubrics: caches.filter((cache) => Boolean(cache.tiId)).length
		};
	}

	async function removeJudge() {
		try {
			const counts = getSubmissionCountsFromCache();
			let confirmed = false;
			if (counts.notebookRubrics === 0 && counts.teamInterviewRubrics === 0) {
				confirmed = await dialogs.showConfirmation({
					title: m.remove_judge_confirm_title(),
					message: m.remove_judge_confirm_no_rubrics(),
					confirmText: m.remove_judge(),
					confirmButtonClass: 'danger'
				});
			} else {
				confirmed = Boolean(
					await dialogs.showCustom(RemoveJudgeConfirmDialog, {
						props: {
							judgeName: name,
							notebookCount: counts.notebookRubrics,
							interviewCount: counts.teamInterviewRubrics
						},
						maxWidth: 'max-w-md'
					})
				);
			}
			if (!confirmed) return;
			await app.wrpcClient.judge.removeJudge.mutation({ judgeId });
			onAccessLinksChanged?.();
		} catch (error) {
			console.error('Failed to remove judge:', error);
			app.addErrorNotice(errorToString(error));
		}
	}
</script>

<div
	class={[
		'group relative rounded-lg border bg-white transition-colors',
		selected ? 'border-slate-400 bg-slate-50 ring-1 ring-slate-300' : 'border-gray-200'
	]}
>
	<div
		role="button"
		tabindex="0"
		class="cursor-pointer px-3 py-2.5 pr-8"
		onpointerdown={handleRowClick}
		onkeydown={(event) => {
			if (event.key === 'Enter' || event.key === ' ') {
				event.preventDefault();
				handleRowClick();
			}
		}}
	>
		<div class="truncate text-sm font-medium text-gray-900">{name}</div>
		{#if accessControlEnabled}
			<div class="mt-1 flex items-center gap-1.5">
				<span class={['h-1.5 w-1.5 shrink-0 rounded-full', online > 0 ? 'bg-green-500' : 'bg-gray-300']}></span>
				<span class={['truncate text-xs', online > 0 ? 'font-medium text-green-700' : 'text-gray-400']}>
					{online > 0 ? m.online_device_count({ count: online }) : m.no_devices_online()}
				</span>
			</div>
		{/if}
	</div>
	<div class="absolute top-1 right-1" role="none" onpointerdown={(event) => event.stopPropagation()}>
		<RowOverflowMenu align="right">
			{#snippet children({ close })}
				<button
					type="button"
					role="menuitem"
					class="block text-gray-800"
					onclick={() => {
						close();
						void renameJudge();
					}}
				>
					{m.rename_judge()}
				</button>
				{#if accessControlEnabled && authToken}
					<button
						type="button"
						role="menuitem"
						class="block text-gray-800"
						onclick={() => {
							close();
							void openAccessLinkDialog(app.getJudgesRoomUrl(authToken));
						}}
					>
						{m.access_link()}
					</button>
					{#if clipboardAvailable}
						<button
							type="button"
							role="menuitem"
							class="block text-gray-800"
							onclick={() => {
								close();
								void copyAccessLink();
							}}
						>
							{m.copy_access_link()}
						</button>
					{/if}
					<button
						type="button"
						role="menuitem"
						class="block text-gray-800"
						onclick={() => {
							close();
							void rotateLink();
						}}
					>
						{m.rotate_access_link()}
					</button>
				{/if}
				<button
					type="button"
					role="menuitem"
					class="block text-red-600"
					onclick={() => {
						close();
						void removeJudge();
					}}
				>
					{m.remove_judge()}
				</button>
			{/snippet}
		</RowOverflowMenu>
	</div>
</div>
