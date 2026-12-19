<script lang="ts">
	let { status }: { status: 'Open' | 'Suspended' | 'Deleting' } = $props();

	const tone = $derived(
		status === 'Deleting'
			? 'bg-red-50 text-red-700'
			: status === 'Suspended'
				? 'bg-amber-50 text-amber-800'
				: 'bg-slate-100 text-slate-700'
	);
</script>

<span class="inline-flex rounded-full px-2 py-0.5 text-xs font-medium {tone}">{status}</span>
