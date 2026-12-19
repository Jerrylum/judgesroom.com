<script lang="ts">
	import '../app.css';
	import DialogHost from '#lib/dialog/DialogHost.svelte';

	let { children } = $props();
</script>

<div class="min-h-screen">
	<header class="border-b border-slate-200 bg-white">
		<div class="mx-auto flex max-w-5xl items-center gap-6 px-6 py-4">
			<a class="text-sm font-semibold text-slate-900" href="/">Control Room</a>
			<nav class="flex gap-4 text-sm">
				<a class="text-slate-700 underline" href="/">Rooms</a>
				<a class="text-slate-700 underline" href="/audit">Audit</a>
			</nav>
		</div>
	</header>
	{@render children()}
	<DialogHost />
</div>
