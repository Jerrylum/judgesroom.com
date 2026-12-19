<script lang="ts">
	import type { Snippet } from 'svelte';

	let { title, children }: { title: string; children: Snippet } = $props();
</script>

<details class="rounded-lg border border-slate-200 bg-white">
	<summary class="cursor-pointer list-none px-4 py-3 text-sm font-medium text-slate-950 [&::-webkit-details-marker]:hidden">
		{title}
	</summary>
	<div class="border-t border-slate-100 px-4 py-4">
		{@render children()}
	</div>
</details>
