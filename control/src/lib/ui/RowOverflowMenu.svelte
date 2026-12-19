<script lang="ts">
	import EllipsisVerticalIcon from '#lib/icon/EllipsisVerticalIcon.svelte';
	import { onDestroy, type Snippet } from 'svelte';

	interface Props {
		children: Snippet<[{ close: () => void }]>;
		align?: 'left' | 'right';
		label?: string;
	}

	let { children, align = 'right', label = 'More options' }: Props = $props();

	let open = $state(false);
	let rootEl: HTMLDivElement | null = $state(null);

	function toggle() {
		open = !open;
	}

	function close() {
		open = false;
	}

	function onDocumentPointerDown(event: PointerEvent) {
		if (!open || !rootEl) return;
		if (!rootEl.contains(event.target as Node)) {
			close();
		}
	}

	$effect(() => {
		if (!open) return;
		document.addEventListener('pointerdown', onDocumentPointerDown);
		return () => document.removeEventListener('pointerdown', onDocumentPointerDown);
	});

	onDestroy(() => {
		if (typeof document !== 'undefined') {
			document.removeEventListener('pointerdown', onDocumentPointerDown);
		}
	});
</script>

<div class="relative inline-block" bind:this={rootEl}>
	<button
		type="button"
		onclick={toggle}
		class="rounded-md p-2 text-gray-500 hover:bg-gray-100 hover:text-gray-800"
		aria-label={label}
		aria-haspopup="menu"
		aria-expanded={open}
	>
		<EllipsisVerticalIcon size={14} />
	</button>
	{#if open}
		<div
			role="menu"
			class={[
				'absolute z-20 mt-1 min-w-40 rounded-md border border-gray-200 bg-white py-1 shadow-lg **:[[role=menuitem]]:w-full **:[[role=menuitem]]:px-3 **:[[role=menuitem]]:py-2 **:[[role=menuitem]]:text-left **:[[role=menuitem]]:text-sm **:[[role=menuitem]]:hover:bg-gray-50',
				align === 'left' ? 'left-0' : 'right-0'
			]}
		>
			{@render children({ close })}
		</div>
	{/if}
</div>
