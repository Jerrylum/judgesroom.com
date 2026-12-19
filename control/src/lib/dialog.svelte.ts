import type { Component } from 'svelte';
import { SvelteMap } from 'svelte/reactivity';

interface BaseDialog {
	id: string;
	type: string;
}

export interface AlertDialog extends BaseDialog {
	type: 'alert';
	title: string;
	message: string;
	confirmText?: string;
	confirmButtonClass?: string;
}

export interface ConfirmationDialog extends BaseDialog {
	type: 'confirmation';
	title: string;
	message: string;
	confirmText?: string;
	cancelText?: string;
	confirmButtonClass?: string;
	cancelButtonClass?: string;
}

export interface PromptDialog extends BaseDialog {
	type: 'prompt';
	title: string;
	message: string;
	placeholder?: string;
	defaultValue?: string;
	inputType?: 'text' | 'email' | 'url' | 'password';
	confirmText?: string;
	cancelText?: string;
}

export interface CustomDialog extends BaseDialog {
	type: 'custom';
	component: Component;
	props: Record<string, unknown>;
	maxWidth?: string;
}

export type Dialog = AlertDialog | ConfirmationDialog | PromptDialog | CustomDialog;

export class DialogController {
	private dialogs: Dialog[] = $state([]);
	private resolvers = new SvelteMap<string, (result: unknown) => void>();

	get currentDialog(): Dialog | null {
		return this.dialogs[this.dialogs.length - 1] || null;
	}

	get hasDialogs() {
		return this.dialogs.length > 0;
	}

	private generateId(): string {
		return `dialog-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
	}

	showAlert(options: Omit<AlertDialog, 'id' | 'type'>): Promise<void> {
		const id = this.generateId();
		const dialog: AlertDialog = { id, type: 'alert', ...options };
		return new Promise<void>((resolve) => {
			this.resolvers.set(id, () => resolve());
			this.dialogs.push(dialog);
		});
	}

	showConfirmation(options: Omit<ConfirmationDialog, 'id' | 'type'>): Promise<boolean> {
		const id = this.generateId();
		const dialog: ConfirmationDialog = {
			id,
			type: 'confirmation',
			confirmText: 'Confirm',
			cancelText: 'Cancel',
			confirmButtonClass: 'primary',
			cancelButtonClass: 'cancel',
			...options
		};
		return new Promise<boolean>((resolve) => {
			this.resolvers.set(id, (result: unknown) => resolve(result as boolean));
			this.dialogs.push(dialog);
		});
	}

	showPrompt(options: Omit<PromptDialog, 'id' | 'type'>): Promise<string | null> {
		const id = this.generateId();
		const dialog: PromptDialog = {
			id,
			type: 'prompt',
			inputType: 'text',
			confirmText: 'OK',
			cancelText: 'Cancel',
			defaultValue: '',
			placeholder: '',
			...options
		};
		return new Promise<string | null>((resolve) => {
			this.resolvers.set(id, (result: unknown) => resolve(result as string | null));
			this.dialogs.push(dialog);
		});
	}

	showCustom<TProps extends Record<string, unknown>>(
		component: Component<TProps>,
		options: { props: TProps; maxWidth?: string }
	): Promise<unknown> {
		const id = this.generateId();
		const dialog: CustomDialog = {
			id,
			type: 'custom',
			component: component as Component,
			props: options.props,
			maxWidth: options.maxWidth || 'max-w-md'
		};
		return new Promise<unknown>((resolve) => {
			this.resolvers.set(id, resolve);
			this.dialogs.push(dialog);
		});
	}

	closeDialog(result?: unknown): void {
		if (this.dialogs.length === 0) return;
		const dialog = this.dialogs.pop();
		if (!dialog) return;
		const resolver = this.resolvers.get(dialog.id);
		if (resolver) {
			resolver(result);
			this.resolvers.delete(dialog.id);
		}
	}

	closeAllDialogs(): void {
		while (this.dialogs.length > 0) {
			const dialog = this.dialogs.pop();
			if (!dialog) continue;
			const resolver = this.resolvers.get(dialog.id);
			if (resolver) {
				resolver(dialog.type === 'confirmation' ? false : null);
				this.resolvers.delete(dialog.id);
			}
		}
	}
}

export const dialogs = new DialogController();
