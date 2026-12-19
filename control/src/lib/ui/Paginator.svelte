<script lang="ts">
	let {
		page,
		pageCount,
		onpage
	}: {
		page: number;
		pageCount: number;
		onpage: (page: number) => void;
	} = $props();
</script>

{#if pageCount > 1}
	<nav class="mt-4 flex flex-wrap items-center gap-3 text-sm" aria-label="Pagination">
		<button class="cancel" type="button" disabled={page <= 1} onclick={() => onpage(page - 1)}>Previous</button>
		<p class="text-slate-600">Page {page} of {pageCount}</p>
		<button class="cancel" type="button" disabled={page >= pageCount} onclick={() => onpage(page + 1)}>Next</button>
	</nav>
{/if}
