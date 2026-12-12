<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { PUBLIC_TURNSTILE_SITE_KEY } from '$app/env/public';
	import { dialogs } from '#lib/index.svelte.ts';
	import RemoveAwardsDialog from './RemoveAwardsDialog.svelte';
	import TurnstileWidget from './TurnstileWidget.svelte';

	interface Props {
		onPrev: () => void;
		onComplete: (turnstileToken?: string) => Promise<boolean>;
		onSave?: () => Promise<boolean>;
		onJumpToStep: (step: number) => void;
		removedAwardNames?: string[];
		blockers?: { step: number; label: string }[];
		isJudgesRoomJoined: boolean;
		accessControlEnabled?: boolean;
		onAccessControlEnabledChange?: (value: boolean) => void;
	}

	let {
		onPrev,
		onComplete,
		onSave,
		onJumpToStep,
		removedAwardNames = [],
		blockers = [],
		isJudgesRoomJoined,
		accessControlEnabled = $bindable(false),
		onAccessControlEnabledChange
	}: Props = $props();

	let isLoading = $state(false);
	let turnstileToken = $state<string | null>(null);
	let turnstileReset = $state(0);
	let turnstileFailure = $state<string | null>(null);
	const turnstileSiteKey = $derived((PUBLIC_TURNSTILE_SITE_KEY ?? '').trim());
	const turnstileRequired = $derived(!isJudgesRoomJoined && turnstileSiteKey.length > 0);
	const turnstileError = $derived(turnstileToken ? null : turnstileFailure);

	async function handleAccessControlChange(input: HTMLInputElement) {
		const checked = input.checked;

		if (checked) {
			const confirmed = await dialogs.showConfirmation({
				title: m.enable_access_control_confirm_title(),
				message: isJudgesRoomJoined ? m.enable_access_control_confirm_message() : m.enable_access_control_confirm_message_new_room(),
				confirmText: m.enable_access_control_confirm_title(),
				cancelText: m.cancel(),
				confirmButtonClass: 'danger'
			});
			if (!confirmed) {
				// Browser already toggled the input; restore controlled state.
				input.checked = accessControlEnabled;
				return;
			}
		} else if (isJudgesRoomJoined) {
			const confirmed = await dialogs.showConfirmation({
				title: m.disable_access_control_confirm_title(),
				message: m.disable_access_control_confirm_message(),
				confirmText: m.disable_access_control_confirm_title(),
				cancelText: m.cancel(),
				confirmButtonClass: 'danger'
			});
			if (!confirmed) {
				input.checked = accessControlEnabled;
				return;
			}
		}

		accessControlEnabled = checked;
		onAccessControlEnabledChange?.(checked);
	}

	async function handleSave() {
		if (!onSave || isLoading) return;
		isLoading = true;
		try {
			await onSave();
		} finally {
			isLoading = false;
		}
	}

	async function handleComplete() {
		if (removedAwardNames.length > 0) {
			const confirmed = await dialogs.showCustom(RemoveAwardsDialog, {
				props: {
					title: m.remove_saved_awards_title(),
					message: m.remove_saved_awards_message(),
					awardNames: removedAwardNames,
					detail: m.removed_awards_consequence(),
					confirmText: m.remove_awards_and_complete()
				}
			});
			if (confirmed !== true) return;
		}

		isLoading = true;
		try {
			const ok = await onComplete(turnstileRequired ? (turnstileToken ?? undefined) : undefined);
			if (!ok && turnstileRequired) {
				turnstileToken = null;
				turnstileFailure = m.turnstile_verification_failed();
				turnstileReset += 1;
			}
		} finally {
			isLoading = false;
		}
	}
</script>

<div class="space-y-6">
	<h2 class="text-xl font-semibold text-gray-900">{m.review()}</h2>

	<label class="flex cursor-pointer items-start space-x-3">
		<input
			type="checkbox"
			checked={accessControlEnabled}
			onchange={(event) => {
				void handleAccessControlChange(event.currentTarget as HTMLInputElement);
			}}
			class="mt-1"
			disabled={isLoading}
		/>
		<div class="flex-1">
			<div class="font-medium text-gray-900">{m.enable_access_control()}</div>
			<p class="mt-1 text-sm text-gray-600">{m.enable_access_control_description()}</p>
		</div>
	</label>

	<div class="space-y-4 text-sm text-gray-700">
		<div class="space-y-2">
			<p>
				{m.review_license_description1()}
				<a href="https://discord.gg/BpSDTgq7Zm" target="_blank" class="text-slate-600 underline hover:text-slate-800"
					>{m.discord_support()}</a
				>
				{m.review_license_description2()}
				<a href="https://github.com/Jerrylum/judgesroom.com" target="_blank" class="text-slate-600 underline hover:text-slate-800"
					>{m.github_repository()}</a
				>
				{m.review_license_description3()}
			</p>
		</div>
	</div>

	{#if blockers.length > 0 && !onSave}
		<div class="rounded border border-yellow-400 bg-yellow-100 px-4 py-3 text-yellow-800">
			<p>{m.complete_setup_needs_steps()}</p>
			<div class="mt-2 flex flex-wrap gap-2">
				{#each blockers as blocker (blocker.step)}
					<button type="button" class="font-medium underline" onclick={() => onJumpToStep(blocker.step)}>
						{m.go_to_step({ step: blocker.step, name: blocker.label })}
					</button>
				{/each}
			</div>
		</div>
	{/if}

	{#if turnstileRequired && !onSave}
		<div class="pt-4">
			{#key turnstileReset}
				<TurnstileWidget siteKey={turnstileSiteKey} bind:token={turnstileToken} />
			{/key}
			{#if turnstileError}
				<p class="mt-2 text-sm text-red-700">{turnstileError}</p>
			{/if}
		</div>
	{/if}

	<div class="flex justify-between pt-4">
		{#if !isLoading}
			<div class="flex space-x-3">
				<button type="button" onclick={onPrev} class="secondary">{m.back()}</button>
			</div>
			{#if onSave}
				<button type="button" onclick={() => void handleSave()} class="primary">{m.save_section()}</button>
			{:else}
				<button
					type="button"
					onclick={handleComplete}
					class={['success', (blockers.length > 0 || (turnstileRequired && !turnstileToken)) && 'cursor-not-allowed opacity-50']}
					disabled={blockers.length > 0 || (turnstileRequired && !turnstileToken)}>{m.complete_setup()}</button
				>
			{/if}
		{:else}
			<div></div>
			<button disabled class="success cursor-not-allowed opacity-75">
				<svg class="mr-2 inline h-4 w-4 animate-spin" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
					<circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle>
					<path
						class="opacity-75"
						fill="currentColor"
						d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
					></path>
				</svg>
				{m.saving()}
			</button>
		{/if}
	</div>
</div>
