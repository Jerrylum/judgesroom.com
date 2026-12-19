<script lang="ts">
	import { formatTimestamp } from '#lib/room-fields.ts';
	import Paginator from '#lib/ui/Paginator.svelte';
	import { pageCount, pageSlice } from '#lib/ui/format.ts';

	let { data } = $props();
	const audits = $derived(data.audits ?? []);
	let auditPage = $state(1);
	const auditPageCount = $derived(pageCount(audits.length));
	const currentAuditPage = $derived(Math.min(auditPage, auditPageCount));
	const pagedAudits = $derived(pageSlice(audits, currentAuditPage));

	function operationLabel(operation: string): string {
		if (operation === 'global-policy') {
			return 'Global switches';
		}
		if (operation === 'budget') {
			return 'Credit limits';
		}
		if (operation === 'reset') {
			return 'Restore credit limits';
		}
		return operation.slice(0, 1).toUpperCase() + operation.slice(1);
	}
</script>

<main class="mx-auto max-w-5xl px-6 py-8">
	<h1 class="text-xl font-semibold text-slate-950">Audit log</h1>
	<p class="mt-2 text-sm text-slate-600">History of operator changes to rooms and global switches.</p>
	{#if audits.length === 0}
		<p class="mt-8 text-sm text-slate-800">No audit records yet.</p>
	{:else}
		<p class="mt-4 text-xs text-slate-500">Latest {audits.length} records.</p>
		<div class="mt-3 overflow-x-auto rounded-lg border border-slate-200 bg-white">
			<table class="w-full text-left text-sm">
				<thead class="text-xs text-slate-500">
					<tr>
						<th class="px-3 py-2 font-medium">When</th>
						<th class="px-3 py-2 font-medium">Action</th>
						<th class="px-3 py-2 font-medium">Operator</th>
						<th class="px-3 py-2 font-medium">Reason</th>
						<th class="px-3 py-2 font-medium">Result</th>
					</tr>
				</thead>
				<tbody>
					{#each pagedAudits as audit (audit.id)}
						<tr class="hover:bg-slate-50">
							<td class="px-3 py-3 whitespace-nowrap">{formatTimestamp(audit.at)}</td>
							<td class="px-3 py-3">
								<div>{operationLabel(audit.operation)}</div>
								{#if audit.durableObjectId}
									<a class="font-mono text-xs underline" href="/rooms/{audit.durableObjectId}">Room</a>
								{/if}
							</td>
							<td class="px-3 py-3">{audit.operator}</td>
							<td class="px-3 py-3">{audit.reason}</td>
							<td class="px-3 py-3 text-slate-600">
								{audit.acknowledged ? 'Accepted' : 'Not accepted'}
								{#if audit.previous}
									<div class="mt-1 font-mono text-xs">Before {audit.previous}</div>
								{/if}
								{#if audit.next}
									<div class="font-mono text-xs">After {audit.next}</div>
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
		<Paginator page={currentAuditPage} pageCount={auditPageCount} onpage={(page) => (auditPage = page)} />
	{/if}
</main>
