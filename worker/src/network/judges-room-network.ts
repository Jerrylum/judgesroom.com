import {
	type ClientAuthentication,
	AuthTokenSchema,
	ClientAuthenticationSchema,
	uncontrolledAuthentication,
	clientAuthenticationsEqual,
	ConnectAuthCloseReason,
	MAX_CONNECTIONS_PER_ACCESS_LINK,
	type ConnectAuthCloseReason as ConnectAuthCloseReasonValue
} from '@judgesroom.com/protocol/src/access';
import { RoomIdSchema } from '@judgesroom.com/protocol/src/room-id';
import type { Network } from '@jerrylum/wrpc/server';
import type { DrizzleSqliteDODatabase } from 'drizzle-orm/durable-sqlite';
import { z } from 'zod';
import { metadata, offlineDevices } from '../db/schema';
import { resolveClientAuthentication } from '../access/tokens';
import { eq, inArray, ne } from 'drizzle-orm';

export type ConnectAuthDenial = {
	allowed: false;
	reason: ConnectAuthCloseReasonValue;
};

/** Identity carried on the connect URL and copied onto the socket attachment. */
export const SocketIdentitySchema = z.object({
	roomId: RoomIdSchema,
	clientId: z.uuidv4(),
	deviceId: z.uuidv4(),
	deviceName: z.string().min(1).max(20)
});

export type SocketIdentity = z.infer<typeof SocketIdentitySchema>;

export const WsAttachmentSchema = SocketIdentitySchema.extend({
	authentication: ClientAuthenticationSchema
});

export type WsAttachment = z.infer<typeof WsAttachmentSchema>;

export const ConnectIntentionSchema = SocketIdentitySchema.extend({
	action: z.enum(['create', 'join', 'rejoin']),
	auth: AuthTokenSchema.nullable()
});

export type ConnectIntention = z.infer<typeof ConnectIntentionSchema>;

export type ClientAuthenticationEntry = {
	clientId: string;
	deviceId: string;
	authentication: ClientAuthentication;
};

/** Hibernatable DO sockets. Avoid the DOM WebSocket type so web's svelte-check can import this file. */
type HibernatableWebSocket = {
	deserializeAttachment(): unknown;
};

/** When set, that socket is closed with `reason` instead of wrpc's "Client kicked". */
export type KickDeviceOptions = {
	clientId: string;
	reason: string;
};

export type JudgesRoomNetworkOptions = {
	inner: Network;
	db: DrizzleSqliteDODatabase;
	getWebSockets: () => readonly HibernatableWebSocket[];
	/** `ctx.id.toString()`. Not the room id. */
	durableObjectIdHex: string;
};

/** True when both attachments are the same AC-on judge. JA is not grouped. */
export function sameAccessLinkIdentity(a: ClientAuthentication, b: ClientAuthentication): boolean {
	return a.isAccessControlled && b.isAccessControlled && a.role === 'judge' && b.role === 'judge' && a.judgeId === b.judgeId;
}

/** Live sockets for this access-link identity. */
export function countAccessLinkConnections(entries: readonly ClientAuthenticationEntry[], authentication: ClientAuthentication): number {
	if (!authentication.isAccessControlled) {
		return 0;
	}
	let count = 0;
	for (const entry of entries) {
		if (sameAccessLinkIdentity(entry.authentication, authentication)) {
			count++;
		}
	}
	return count;
}

/**
 * Room-scoped network: wraps the WRPC connection manager with DO websocket + DB access.
 */
export class JudgesRoomNetwork implements Network {
	readonly durableObjectIdHex: string;

	constructor(private readonly opts: JudgesRoomNetworkOptions) {
		this.durableObjectIdHex = opts.durableObjectIdHex;
	}

	sendToClient(...args: Parameters<Network['sendToClient']>): ReturnType<Network['sendToClient']> {
		return this.opts.inner.sendToClient(...args);
	}

	broadcast(...args: Parameters<Network['broadcast']>): ReturnType<Network['broadcast']> {
		return this.opts.inner.broadcast(...args);
	}

	sendNotification(...args: Parameters<Network['sendNotification']>): ReturnType<Network['sendNotification']> {
		return this.opts.inner.sendNotification(...args);
	}

	broadcastNotification(...args: Parameters<Network['broadcastNotification']>): ReturnType<Network['broadcastNotification']> {
		return this.opts.inner.broadcastNotification(...args);
	}

	getConnectedClients(): Readonly<string[]> {
		return this.opts.inner.getConnectedClients();
	}

	isClientConnected(clientId: string): boolean {
		return this.opts.inner.isClientConnected(clientId);
	}

	isDeviceConnected(deviceId: string): boolean {
		return this.opts.inner.isDeviceConnected(deviceId);
	}

	getAllClientData() {
		return this.opts.inner.getAllClientData();
	}

	getClientData(clientId: string) {
		return this.opts.inner.getClientData(clientId);
	}

	async kickClient(clientId: string, reason?: string): Promise<void> {
		const client = this.getClientData(clientId);
		await this.opts.inner.kickClient(clientId, reason);
		if (client && !this.isDeviceConnected(client.deviceId)) {
			await this.opts.db.delete(offlineDevices).where(eq(offlineDevices.deviceId, client.deviceId));
		}
	}

	async kickOtherClients(exceptClientId: string): Promise<void> {
		const except = this.getClientData(exceptClientId);
		for (const client of this.getAllClientData()) {
			if (client.clientId !== exceptClientId) {
				await this.opts.inner.kickClient(client.clientId);
			}
		}
		if (except) {
			await this.opts.db.delete(offlineDevices).where(ne(offlineDevices.deviceId, except.deviceId));
		} else {
			await this.opts.db.delete(offlineDevices);
		}
	}

	/** Disconnect every live client and drop every offline device row. Used when the room API has no current session to keep. */
	async kickAllClients(): Promise<void> {
		for (const client of this.getAllClientData()) {
			await this.opts.inner.kickClient(client.clientId);
		}
		await this.opts.db.delete(offlineDevices);
	}

	/** Disconnect every Judge Advisor device. Matches rotateJudgeAdvisorAuth, without a current client to keep. */
	async kickJudgeAdvisors(): Promise<void> {
		const kickingDevices = new Set<string>();
		for (const ca of this.getAllClientAuthentications()) {
			if (ca.authentication.isAccessControlled && ca.authentication.role === 'judge_advisor') {
				kickingDevices.add(ca.deviceId);
				await this.opts.inner.kickClient(ca.clientId);
			}
		}
		if (kickingDevices.size === 0) {
			return;
		}
		await this.opts.db.delete(offlineDevices).where(inArray(offlineDevices.deviceId, Array.from(kickingDevices)));
	}

	async kickDevice(deviceId: string, leavingClient?: KickDeviceOptions): Promise<void> {
		if (this.isDeviceConnected(deviceId)) {
			for (const client of this.getAllClientData()) {
				if (client.deviceId !== deviceId) {
					continue;
				}
				const reason = leavingClient?.clientId === client.clientId ? leavingClient.reason : undefined;
				await this.opts.inner.kickClient(client.clientId, reason);
			}
		}
		await this.opts.db.delete(offlineDevices).where(eq(offlineDevices.deviceId, deviceId));
	}

	async kickJudge(judgeId: string): Promise<void> {
		const kickingDevices = new Set<string>();
		for (const ca of this.getAllClientAuthentications()) {
			if (ca.authentication.isAccessControlled && ca.authentication.role === 'judge' && ca.authentication.judgeId === judgeId) {
				kickingDevices.add(ca.deviceId);
				await this.opts.inner.kickClient(ca.clientId);
			}
		}
		if (kickingDevices.size === 0) {
			return;
		}
		await this.opts.db.delete(offlineDevices).where(inArray(offlineDevices.deviceId, Array.from(kickingDevices)));
	}

	destroy(): Promise<void> {
		return this.opts.inner.destroy();
	}

	isRunning(): boolean {
		return this.opts.inner.isRunning();
	}

	async isAccessControlEnabled(): Promise<boolean> {
		const rows = await this.opts.db.select({ accessControlEnabled: metadata.accessControlEnabled }).from(metadata).limit(1);
		return rows[0]?.accessControlEnabled ?? false;
	}

	/**
	 * Gate WebSocket accept and return the attachment authentication to persist.
	 * A room with no Metadata row is not access-controlled, so connect is allowed.
	 * When AC is on, auth must resolve to a controlled ClientAuthentication.
	 *
	 * Together with kicking all other clients when AC is toggled (essential.ts), this is
	 * what guarantees no uncontrolled socket exists while AC is on — mutation handlers
	 * rely on that and do not re-check requireAuthenticated.
	 */
	async authorizeConnect(
		deviceId: string,
		auth: string | null
	): Promise<{ allowed: true; authentication: ClientAuthentication } | ConnectAuthDenial> {
		// No Metadata row means access control is off.
		if (!(await this.isAccessControlEnabled())) {
			return { allowed: true, authentication: uncontrolledAuthentication };
		}
		if (!auth) {
			return { allowed: false, reason: ConnectAuthCloseReason.ACCESS_LINK_REQUIRED };
		}
		const authentication = await resolveClientAuthentication(this.opts.db, auth);
		if (!authentication) {
			return { allowed: false, reason: ConnectAuthCloseReason.INVALID_ACCESS_LINK };
		}
		const existingAuthentication = this.getClientAuthenticationByDeviceId(deviceId);
		if (existingAuthentication && !clientAuthenticationsEqual(existingAuthentication, authentication)) {
			return { allowed: false, reason: ConnectAuthCloseReason.DEVICE_AUTH_CONFLICT };
		}
		const connected = countAccessLinkConnections(this.getAllClientAuthentications(), authentication);
		if (connected >= MAX_CONNECTIONS_PER_ACCESS_LINK) {
			return { allowed: false, reason: ConnectAuthCloseReason.TOO_MANY_CONNECTIONS };
		}
		return { allowed: true, authentication };
	}

	getClientAuthenticationByDeviceId(deviceId: string): ClientAuthentication | null {
		for (const entry of this.getAllClientAuthentications()) {
			if (entry.deviceId === deviceId) {
				return entry.authentication;
			}
		}
		return null;
	}

	getAllClientAuthentications(): readonly ClientAuthenticationEntry[] {
		const entries: ClientAuthenticationEntry[] = [];
		for (const ws of this.opts.getWebSockets()) {
			const attachment = WsAttachmentSchema.safeParse(ws.deserializeAttachment());
			if (!attachment.success) continue;
			entries.push({
				clientId: attachment.data.clientId,
				deviceId: attachment.data.deviceId,
				authentication: attachment.data.authentication
			});
		}
		return entries;
	}
}
