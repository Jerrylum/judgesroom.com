<script lang="ts" module>
	type ApiKeySummary = {
		id: string;
		name: string;
		scopes: string[];
		createdAt: number;
		lastUsedAt: number | null;
	};

	let loadGeneration = 0;
	let keys = $state<ApiKeySummary[]>([]);
	let loading = $state(true);
	let revokingKeyId = $state<string | null>(null);
</script>

<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { app, dialogs } from '#lib/index.svelte.ts';
	import CloseIcon from '#lib/icon/CloseIcon.svelte';
	import Dialog from '#lib/components/dialog/Dialog.svelte';
	import { errorToString } from '#lib/utils.svelte.ts';
	import { API_SCOPES, type ApiScope } from '@judgesroom.com/protocol/src/api-scope';
	import { apiKeyLabel, MAX_API_KEYS_PER_ROOM } from '@judgesroom.com/protocol/src/api-key';
	import { onMount } from 'svelte';
	import CreateApiKeyDialog from './CreateApiKeyDialog.svelte';

	const scopeLabels: Record<ApiScope, () => string> = {
		'event:read': () => m.event_read_scope(),
		'teams:read': () => m.teams_read_scope(),
		'judges:read': () => m.judges_read_scope(),
		'judges:write': () => m.judges_write_scope(),
		'judge_groups:read': () => m.judge_groups_read_scope(),
		'judge_groups:write': () => m.judge_groups_write_scope(),
		'award_winners:read': () => m.award_winners_read_scope()
	};

	function scopeLabel(scope: string): string {
		if (scope in scopeLabels) {
			return scopeLabels[scope as ApiScope]();
		}
		return scope;
	}

	function formatLastUsed(value: number | null): string {
		if (value === null) {
			return m.api_key_never_used();
		}
		return formatDate(value);
	}

	function formatDate(value: number): string {
		return new Date(value).toLocaleString(getLocale());
	}

	function keyLabel(id: string): string {
		return apiKeyLabel(id);
	}

	async function loadKeys() {
		const generation = ++loadGeneration;
		loading = keys.length === 0;
		try {
			const rows = await app.wrpcClient.apiKeys.listApiKeys.query();
			if (generation !== loadGeneration) {
				return;
			}
			keys = rows;
		} catch (error) {
			console.error('Failed to load API keys:', error);
			if (generation === loadGeneration) {
				app.addErrorNotice(m.failed_to_load_api_keys({ error: errorToString(error) }));
			}
		} finally {
			if (generation === loadGeneration) {
				loading = false;
			}
		}
	}

	async function handleOpenCreate() {
		if (keys.length >= MAX_API_KEYS_PER_ROOM) {
			app.addErrorNotice(m.too_many_api_keys({ count: MAX_API_KEYS_PER_ROOM }));
			return;
		}
		await dialogs.showCustom(CreateApiKeyDialog, {
			props: {},
			maxWidth: 'max-w-xl'
		});
		await loadKeys();
	}

	async function handleRevoke(key: ApiKeySummary) {
		if (revokingKeyId !== null) {
			return;
		}
		revokingKeyId = key.id;
		try {
			const confirmed = await dialogs.showConfirmation({
				title: m.revoke_api_key(),
				message: m.revoke_api_key_confirm({ name: key.name }),
				confirmText: m.revoke_api_key(),
				confirmButtonClass: 'danger'
			});
			if (!confirmed) {
				return;
			}
			await app.wrpcClient.apiKeys.revokeApiKey.mutation({ id: key.id });
			loadGeneration += 1;
			keys = keys.filter((item) => item.id !== key.id);
		} catch (error) {
			console.error('Failed to revoke API key:', error);
			app.addErrorNotice(m.failed_to_revoke_api_key({ error: errorToString(error) }));
		} finally {
			revokingKeyId = null;
		}
	}

	function handleClose() {
		dialogs.closeDialog();
	}

	onMount(() => {
		void loadKeys();
	});
</script>

<Dialog open={true} onClose={handleClose} innerContainerClass="max-w-3xl p-4! sm:p-6!">
	<div class="flex flex-col gap-5 overflow-auto">
		<header class="flex items-start justify-between gap-4 border-b border-gray-100 pb-4">
			<div class="min-w-0">
				<h3 id="dialog-title" class="text-xl font-semibold text-gray-900">{m.api_keys()}</h3>
				<p class="mt-1 max-w-2xl text-sm leading-6 text-gray-600">{m.api_keys_description()}</p>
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

		<div class="flex justify-stretch sm:justify-end">
			<button type="button" class="primary tiny w-full sm:w-auto" onclick={() => void handleOpenCreate()}>
				{m.create_new_api_key()}
			</button>
		</div>

		<section aria-labelledby="current-api-keys-title">
			<div class="flex items-end justify-between gap-3">
				<div>
					<h4 id="current-api-keys-title" class="font-semibold text-gray-900">{m.current_api_keys()}</h4>
					<p class="mt-1 text-sm text-gray-600">{m.current_api_keys_description()}</p>
				</div>
				{#if !loading}
					<span class="shrink-0 rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-600">
						{m.api_key_count({ count: keys.length })}
					</span>
				{/if}
			</div>

			{#if loading}
				<div class="mt-3 rounded-xl border border-dashed border-gray-300 bg-gray-50 px-4 py-8 text-center" aria-live="polite">
					<p class="text-sm font-medium text-gray-700">{m.loading_api_keys()}</p>
					<p class="mt-1 text-xs text-gray-500">{m.loading_api_keys_description()}</p>
				</div>
			{:else if keys.length === 0}
				<div class="mt-3 rounded-xl border border-dashed border-gray-300 bg-gray-50 px-4 py-8 text-center">
					<p class="text-sm font-medium text-gray-800">{m.no_api_keys()}</p>
					<p class="mt-1 text-xs text-gray-500">{m.no_api_keys_description()}</p>
				</div>
			{:else}
				<ul class="mt-3 grid gap-3">
					{#each keys as key (key.id)}
						<li class="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
							<div class="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
								<div class="min-w-0 flex-1">
									<div class="flex flex-wrap items-center gap-2">
										<p class="min-w-0 truncate text-sm font-semibold text-gray-900">{key.name}</p>
										<span class="rounded-md bg-gray-100 px-2 py-0.5 font-mono text-xs text-gray-600">
											{m.api_key_id()}: {keyLabel(key.id)}
										</span>
									</div>
									<dl class="mt-3 grid gap-x-6 gap-y-2 text-xs sm:grid-cols-2">
										<div>
											<dt class="font-medium text-gray-500">{m.api_key_created()}</dt>
											<dd class="mt-0.5 text-gray-700">{formatDate(key.createdAt)}</dd>
										</div>
										<div>
											<dt class="font-medium text-gray-500">{m.api_key_last_used()}</dt>
											<dd class="mt-0.5 text-gray-700">{formatLastUsed(key.lastUsedAt)}</dd>
										</div>
									</dl>
									<div class="mt-3">
										<p class="text-xs font-medium text-gray-500">{m.api_key_scopes()}</p>
										<div class="mt-1.5 flex flex-wrap gap-1.5">
											{#each API_SCOPES.filter((scope) => key.scopes.includes(scope)) as scope (scope)}
												<span class="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
													{scopeLabel(scope)}
												</span>
											{/each}
										</div>
									</div>
								</div>
								<button
									type="button"
									onclick={() => void handleRevoke(key)}
									class="danger tiny w-full shrink-0 sm:w-auto"
									disabled={revokingKeyId !== null}
								>
									{revokingKeyId === key.id ? m.revoking_api_key() : m.revoke_api_key()}
								</button>
							</div>
						</li>
					{/each}
				</ul>
			{/if}
		</section>
	</div>
</Dialog>
