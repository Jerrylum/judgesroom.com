<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { app, dialogs } from '#lib/index.svelte.ts';
	import CloseIcon from '#lib/icon/CloseIcon.svelte';
	import CopyIcon from '#lib/icon/CopyIcon.svelte';
	import WarningIcon from '#lib/icon/WarningIcon.svelte';
	import Dialog from '#lib/components/dialog/Dialog.svelte';
	import { canUseClipboard, errorToString } from '#lib/utils.svelte.ts';
	import { API_SCOPES, type ApiScope } from '@judgesroom.com/protocol/src/api-scope';

	const scopeLabels: Record<ApiScope, () => string> = {
		'event:read': () => m.event_read_scope(),
		'event:write': () => m.event_write_scope(),
		'teams:read': () => m.teams_read_scope(),
		'teams:write': () => m.teams_write_scope(),
		'awards:read': () => m.awards_read_scope(),
		'awards:write': () => m.awards_write_scope(),
		'award_winners:read': () => m.award_winners_read_scope(),
		'access:read': () => m.access_read_scope(),
		'access:write': () => m.access_write_scope(),
		'judges:read': () => m.judges_read_scope(),
		'judges:write': () => m.judges_write_scope(),
		'judge_groups:read': () => m.judge_groups_read_scope(),
		'judge_groups:write': () => m.judge_groups_write_scope(),
		'robotevents:read': () => m.robotevents_read_scope(),
		'robotevents:write': () => m.robotevents_write_scope()
	};

	const scopeHelpText: Record<ApiScope, () => string> = {
		'event:read': () => m.event_read_scope_help(),
		'event:write': () => m.event_write_scope_help(),
		'teams:read': () => m.teams_read_scope_help(),
		'teams:write': () => m.teams_write_scope_help(),
		'awards:read': () => m.awards_read_scope_help(),
		'awards:write': () => m.awards_write_scope_help(),
		'award_winners:read': () => m.award_winners_read_scope_help(),
		'access:read': () => m.access_read_scope_help(),
		'access:write': () => m.access_write_scope_help(),
		'judges:read': () => m.judges_read_scope_help(),
		'judges:write': () => m.judges_write_scope_help(),
		'judge_groups:read': () => m.judge_groups_read_scope_help(),
		'judge_groups:write': () => m.judge_groups_write_scope_help(),
		'robotevents:read': () => m.robotevents_read_scope_help(),
		'robotevents:write': () => m.robotevents_write_scope_help()
	};

	const defaultScopes: ApiScope[] = ['event:read', 'award_winners:read'];

	let name = $state('');
	let selectedScopes = $state<ApiScope[]>([...defaultScopes]);
	let revealedToken = $state<string | null>(null);
	let copyLabel = $state(m.copy());
	let creating = $state(false);
	const clipboardAvailable = canUseClipboard();
	const canCreate = $derived(name.trim().length > 0 && selectedScopes.length > 0 && !creating);

	function toggleScope(scope: ApiScope) {
		if (selectedScopes.includes(scope)) {
			selectedScopes = selectedScopes.filter((item) => item !== scope);
		} else {
			selectedScopes = [...selectedScopes, scope];
		}
	}

	function scopeLabel(scope: ApiScope): string {
		return scopeLabels[scope]();
	}

	function scopeHelp(scope: ApiScope): string {
		return scopeHelpText[scope]();
	}

	async function handleCreate() {
		const trimmed = name.trim();
		if (!trimmed || selectedScopes.length === 0 || creating) {
			return;
		}
		creating = true;
		try {
			const created = await app.wrpcClient.apiKeys.createApiKey.mutation({ name: trimmed, scopes: selectedScopes });
			revealedToken = created.token;
			copyLabel = m.copy();
			name = '';
			selectedScopes = [...defaultScopes];
		} catch (error) {
			console.error('Failed to create API key:', error);
			app.addErrorNotice(m.failed_to_create_api_key({ error: errorToString(error) }));
		} finally {
			creating = false;
		}
	}

	async function handleCopy() {
		if (!revealedToken) {
			return;
		}
		try {
			await navigator.clipboard.writeText(revealedToken);
			copyLabel = m.copied();
		} catch (error) {
			console.error('Failed to copy API key:', error);
			copyLabel = m.failed();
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
				<h3 id="dialog-title" class="text-xl font-semibold text-gray-900">{m.create_new_api_key()}</h3>
				<p class="mt-1 text-sm leading-6 text-gray-600">{m.create_api_key_description()}</p>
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

		{#if revealedToken}
			<section
				class="rounded-xl border border-amber-300 bg-amber-50 p-4 shadow-sm sm:p-5"
				aria-labelledby="api-key-secret-title"
				aria-live="polite"
			>
				<div class="flex items-start gap-3">
					<div class="mt-0.5 shrink-0 rounded-full bg-amber-100 p-2" aria-hidden="true">
						<WarningIcon />
					</div>
					<div class="min-w-0 flex-1">
						<h4 id="api-key-secret-title" class="font-semibold text-amber-950">{m.api_key_secret_ready()}</h4>
						<p class="mt-1 text-sm leading-5 text-amber-900">{m.api_key_shown_once()}</p>
					</div>
				</div>
				<div class="mt-4 flex flex-col gap-2 sm:flex-row">
					<input
						type="text"
						readonly
						value={revealedToken}
						aria-label={m.api_key_secret_value()}
						class="classic min-w-0 flex-1 font-mono text-xs"
					/>
					<div class="flex gap-2">
						{#if clipboardAvailable}
							<button
								type="button"
								onclick={() => void handleCopy()}
								class="primary tiny flex flex-1 items-center justify-center gap-2 sm:flex-none"
							>
								<CopyIcon size={14} />
								{copyLabel}
							</button>
						{/if}
						<button type="button" onclick={handleClose} class="lightweight tiny flex-1 sm:flex-none">{m.dismiss_api_key()}</button>
					</div>
				</div>
			</section>
		{:else}
			<form
				class="flex flex-col gap-4"
				aria-busy={creating}
				onsubmit={(event) => {
					event.preventDefault();
					void handleCreate();
				}}
			>
				<label for="api-key-name">
					<span class="mb-1.5 block text-sm font-medium text-gray-700">{m.api_key_name()}</span>
					<input
						id="api-key-name"
						bind:value={name}
						type="text"
						maxlength="40"
						autocomplete="off"
						placeholder={m.api_key_name_placeholder()}
						disabled={creating}
						class="classic w-full disabled:cursor-not-allowed disabled:opacity-60"
					/>
				</label>
				<fieldset disabled={creating}>
					<legend class="text-sm font-medium text-gray-700">{m.api_key_scopes()}</legend>
					<p class="mt-1 text-xs leading-5 text-gray-500">{m.api_key_scopes_help()}</p>
					<div class="mt-2 grid gap-2">
						{#each API_SCOPES as scope (scope)}
							<label class="flex cursor-pointer items-start gap-3 rounded-lg border border-gray-200 bg-white p-3 text-sm text-gray-700">
								<input
									type="checkbox"
									class="mt-0.5 rounded border-gray-300"
									checked={selectedScopes.includes(scope)}
									onchange={() => toggleScope(scope)}
								/>
								<span class="min-w-0">
									<span class="block font-medium text-gray-900">{scopeLabel(scope)}</span>
									<span class="mt-0.5 block text-xs leading-5 text-gray-500">{scopeHelp(scope)}</span>
								</span>
							</label>
						{/each}
					</div>
				</fieldset>
				<div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
					<button type="button" class="secondary w-full sm:w-auto" onclick={handleClose} disabled={creating}>{m.cancel()}</button>
					<button type="submit" class="primary w-full sm:w-auto" disabled={!canCreate}>
						{creating ? m.creating_api_key() : m.create_api_key()}
					</button>
				</div>
			</form>
		{/if}
	</div>
</Dialog>
