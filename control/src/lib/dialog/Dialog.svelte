<script lang="ts">
	import type { Snippet } from 'svelte';

	interface Props {
		open: boolean;
		onClose: () => void;
		innerContainerClass?: string;
		children?: Snippet;
	}

	let { open, onClose, innerContainerClass = 'max-w-md', children }: Props = $props();

	let dialogElement = $state<HTMLDivElement>();
	let previousActiveElement: Element | null = null;

	function getFocusableElements(container: HTMLElement): HTMLElement[] {
		const focusableSelectors = [
			'button:not([disabled]):not([tabindex="-1"])',
			'input:not([disabled]):not([tabindex="-1"])',
			'textarea:not([disabled]):not([tabindex="-1"])',
			'select:not([disabled]):not([tabindex="-1"])',
			'a[href]:not([tabindex="-1"])',
			'area[href]:not([tabindex="-1"])',
			'[tabindex]:not([tabindex="-1"])',
			'[contenteditable="true"]:not([tabindex="-1"])'
		].join(', ');

		return Array.from(container.querySelectorAll(focusableSelectors)).filter((element) => {
			const style = window.getComputedStyle(element as HTMLElement);
			return (
				style.display !== 'none' &&
				style.visibility !== 'hidden' &&
				(element as HTMLElement).offsetWidth > 0 &&
				(element as HTMLElement).offsetHeight > 0
			);
		}) as HTMLElement[];
	}

	function handleDialogKeydown(event: KeyboardEvent) {
		if (!dialogElement) return;

		if (event.key === 'Escape') {
			event.preventDefault();
			onClose();
			return;
		}

		if (event.key === 'Tab') {
			const focusableElements = getFocusableElements(dialogElement);
			if (focusableElements.length === 0) {
				event.preventDefault();
				return;
			}
			const firstElement = focusableElements[0];
			const lastElement = focusableElements[focusableElements.length - 1];
			if (event.shiftKey) {
				if (document.activeElement === firstElement) {
					event.preventDefault();
					lastElement.focus();
				}
			} else if (document.activeElement === lastElement) {
				event.preventDefault();
				firstElement.focus();
			}
		}
	}

	function handleKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape' && open) {
			onClose();
		}
	}

	function handleBackdropClick(event: MouseEvent) {
		if (event.target === event.currentTarget) {
			onClose();
		}
	}

	$effect(() => {
		if (typeof document !== 'undefined' && open) {
			previousActiveElement = document.activeElement;
			document.body.style.overflow = 'hidden';
			setTimeout(() => {
				if (!dialogElement) return;
				const focusableElements = getFocusableElements(dialogElement);
				if (focusableElements.length > 0) {
					focusableElements[0].focus();
				} else {
					dialogElement.focus();
				}
			}, 0);
		}

		return () => {
			if (typeof document !== 'undefined') {
				document.body.style.overflow = '';
			}
			if (previousActiveElement && typeof (previousActiveElement as HTMLElement).focus === 'function') {
				setTimeout(() => {
					(previousActiveElement as HTMLElement).focus();
				}, 0);
			}
		};
	});
</script>

<svelte:window onkeydown={handleKeydown} />

{#if open}
	<div
		class="fixed inset-0 z-50 flex h-full w-full items-center justify-center bg-black/50 md:p-16"
		role="dialog"
		aria-modal="true"
		aria-labelledby="dialog-title"
		tabindex="-1"
		onmousedown={handleBackdropClick}
		onkeydown={handleDialogKeydown}
	>
		<div
			bind:this={dialogElement}
			class="max-h-full w-full overflow-auto bg-white p-4 max-md:h-full max-md:max-w-full md:rounded-lg md:p-6 {innerContainerClass}"
			role="document"
		>
			{@render children?.()}
		</div>
	</div>
{/if}
