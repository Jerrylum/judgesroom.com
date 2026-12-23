import { DurableObject } from 'cloudflare:workers';
import { createWebSocketHandler } from '@jerrylum/wrpc/server';
import { ConnectionCloseCode } from '@jerrylum/wrpc/client';
import { ServerRouter, serverRouter, type ServerContext } from './server-router';
import { drizzle, DrizzleSqliteDODatabase } from 'drizzle-orm/durable-sqlite';
import { migrate } from 'drizzle-orm/durable-sqlite/migrator';
import migrations from '../drizzle/migrations';
import { broadcastDeviceListUpdate } from './routes/device';
import { shouldClearTopicsOnSocketClose, unsubscribeTopics } from './routes/subscriptions';
import { metadata } from './db/schema';
import { completePhotoUpload, getPhotoObject, listUploads } from './routes/media';
import { createPhotosBucket } from './media/r2';
import type { PhotosBucket } from './media/types';
import { photoCacheTag, photoContentHeaders } from './media/constants';
import { purgeDestroyedPhotos, refuseLiveDestruction, refusePolicyDuringDestruction, wipeDestroyedRoom } from './directory/destroy';
import type { ClientRouter } from './client-router';
import { MAX_PHOTO_BYTES } from '@judgesroom.com/protocol/src/media';
import type { ClientAuthentication } from '@judgesroom.com/protocol/src/access';
import type { StarterKit } from '@judgesroom.com/protocol/src/room';
import { RoomBudgetExceededCloseReason, RoomNotFoundCloseReason } from '@judgesroom.com/protocol/src/room-id';
import { Authentication } from './access/authentication';
import {
	ConnectIntentionSchema,
	JudgesRoomNetwork,
	WsAttachmentSchema,
	type ConnectIntention,
	type WsAttachment
} from './network/judges-room-network';
import { parseRoomId } from './room-id';
import { incomingMessageTooLargeResponse, isIncomingWebSocketMessageTooLarge } from './ws-message-size';
import { sqliteRoomWasInitialized } from './durable-room-state';
import { EMPTY_ROOM_TTL_MS, retentionDecision } from './retention';
import { handleCreateRoom } from './create-room';
import { ActivityWindow, notePausedRoomCreation, writeActivityPoint, type ActivityBalance } from './activity';
import { createRoomDirectory, readGlobalPolicy, type RoomDirectory, type RoomDirectorySyncOptions } from './directory/directory';
import { createJudgesRoomRecord } from './routes/handshake';
import {
	loadCreditDebt,
	meterDurableObjectStorage,
	budgetExceededWebSocketResponse,
	webSocketBudgetDecision,
	roomBudgetExceededResponse,
	roomSuspendedResponse,
	ROOM_SUSPENDED_REASON,
	saveCreditDebt,
	RoomCreditBudget,
	type CreditCharge,
	type RoomPolicyCommand,
	type RoomPolicyResult,
	type RoomPolicyState
} from './rate-limit';
import { roomApi } from './api/app';
import { dispatchRoomApi, type RoomApiCall } from './api/dispatch';
import { readRobotEventsApiToken } from './secret-vault';
import { acceptRobotEventsServerFetch, broadcastRobotEventsCacheUpdate } from './routes/robotevents';
import { notificationClientSource } from './routes/subscriptions';
import type { RobotEventsDownloadJob, RobotEventsServerFetchResult } from './api/robotevents-fetch';

export { CachedMedia } from './media/cached-media';
export { RoomAdmin } from './directory/admin';
export { RobotEventsFetch } from './api/robotevents-fetch-entrypoint';

function parseIntention(request: Request): ConnectIntention | null {
	const url = new URL(request.url);
	const result = ConnectIntentionSchema.safeParse({
		roomId: url.searchParams.get('roomId'),
		clientId: url.searchParams.get('clientId'),
		deviceId: url.searchParams.get('deviceId'),
		deviceName: url.searchParams.get('deviceName'),
		action: url.searchParams.get('action'),
		auth: url.searchParams.get('auth') // null when absent; invalid token still fails schema
	});

	if (!result.success) {
		return null;
	}

	return result.data;
}

/** A Durable Object's behavior is defined in an exported Javascript class */
export class WebSocketHibernationServer extends DurableObject<Env> {
	private wsHandler = createWebSocketHandler<ServerRouter>({
		router: serverRouter,
		loadData: () => this.storage.get('wrpc-data'),
		saveData: (data) => {
			const stored = data as { roomId?: unknown };
			if (typeof stored?.roomId === 'string' && stored.roomId) {
				this.roomId = stored.roomId;
			}
			return this.storage.put('wrpc-data', data);
		},
		destroy: async () => {
			const destructionAuditId = this.roomDirectory.takeDestructionAudit();
			await this.roomDirectory.markDeleting();

			const data = (await this.storage.get('wrpc-data')) as { roomId?: unknown } | undefined;
			const roomId = typeof data?.roomId === 'string' && data.roomId ? data.roomId : null;
			const photoIds = Array.from(await listUploads(this.db));

			await purgeDestroyedPhotos({
				roomId,
				photoIds,
				deletePhotos: (ids) => this.env.TEAM_PHOTOS.delete(ids),
				purgeTags: (tags) => this.env.CACHED_MEDIA.purgeTags(tags)
			});
			// wrpc has already called close(3001) on every socket. That only queues a
			// Close frame and leaves the socket CLOSING; the browser has not read it
			// yet. deleteAll() here aborts those sockets, so the browser reports a
			// generic disconnect instead of 3001, and the page treats the destroy as
			// a failure. Finish this request so the Close frame is sent, then wipe.
			this.ctx.waitUntil(
				wipeDestroyedRoom({
					wait: () => scheduler.wait(0),
					deleteAll: () => this.storage.deleteAll(),
					removeDirectory: () => this.roomDirectory.remove()
				})
					.then(() => {
						if (destructionAuditId !== null) {
							return this.roomDirectory.acknowledgeDestruction(destructionAuditId);
						}
					})
					.catch((error: unknown) => {
						console.error("Failed to delete a destroyed Judges' Room:", error);
						throw error;
					})
			);
		},
		getWebSockets: (clientId) => this.ctx.getWebSockets(clientId),
		getClientIdByWebSocket: (ws) => this.ctx.getTags(ws)[0] || null,
		onError: (opts) => {
			console.error('WRPC Error:', opts.error.message, opts.error);
		}
	});
	private db: DrizzleSqliteDODatabase;
	private roomDirectory: RoomDirectory;
	private photos: PhotosBucket;
	private network: JudgesRoomNetwork;
	private budget: RoomCreditBudget;
	private activity: ActivityWindow;
	private storage: DurableObjectStorage;
	/** Set when setup finishes and left set after destroy, so this live instance is not migrated again. */
	private isRoomInitialized = false;
	/** Public room id from `wrpc-data`. Null until initialize reads storage. */
	private roomId: string | null = null;
	/** Set synchronously once a destruction is accepted, before its first await. */
	private destructionInProgress = false;

	/**
	 * The constructor runs when an RPC or event first reaches this Durable Object, not when the stub is created.
	 * A brand-new room id only reads sqlite_schema here. Migrations run for a room that already has a database.
	 * A verified new room is migrated later by createJudgesRoom().
	 *
	 * @param ctx - The interface for interacting with Durable Object state
	 * @param env - The interface to reference bindings declared in wrangler.jsonc
	 */
	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env);
		this.budget = new RoomCreditBudget(ctx.id.toString());
		this.activity = new ActivityWindow(
			ctx.id.toString(),
			() => Date.now(),
			(point) => writeActivityPoint(env.ROOM_ACTIVITY, point),
			(delay, flush) => {
				ctx.waitUntil(scheduler.wait(delay).then(() => flush()));
			}
		);
		this.storage = meterDurableObjectStorage(ctx.storage, this.budget, (charge) => this.activity.noteCharge(charge));
		this.db = drizzle(this.storage);
		this.roomDirectory = createRoomDirectory(this.db, env.ROOM_DIRECTORY, ctx.id.toString());
		this.photos = createPhotosBucket(this.env.TEAM_PHOTOS, (photoIds) => this.env.CACHED_MEDIA.purgeTags(photoIds.map(photoCacheTag)));
		this.network = new JudgesRoomNetwork({
			inner: this.wsHandler.connectionManager,
			db: this.db,
			getWebSockets: () => this.ctx.getWebSockets(),
			durableObjectIdHex: this.ctx.id.toString()
		});

		// isRunning() is false until wrpc loads. An existing room must load before its handler runs.
		// A new id has no schema, so this read returns without writing or taking the concurrency gate.
		// initializeRoom() registers blockConcurrencyWhile before returning.
		if (sqliteRoomWasInitialized(this.storage.sql)) {
			void this.initializeRoom();
		}
	}

	/** True once setup has finished on this instance, including after destroy. */
	roomInitialized(): boolean {
		return this.isRoomInitialized;
	}

	/** Initialize a new room and write its starter kit. The HTTP handler verifies Turnstile before calling this. */
	async createJudgesRoom(input: StarterKit, roomId: string): Promise<ClientAuthentication> {
		try {
			await this.initializeRoom();
			this.roomId = roomId;
			const authentication = await createJudgesRoomRecord(this.db, input);
			await this.syncDirectory({ roomId, createdAt: Date.now() });
			writeActivityPoint(this.env.ROOM_ACTIVITY, { kind: 'create', index: this.ctx.id.toString() });
			return authentication;
		} finally {
			await this.persistCreditDebt();
		}
	}

	/**
	 * Migrate and load wrpc. The constructor calls this for a room that already has a database.
	 * createJudgesRoom calls it before writing a new room.
	 * The returned promise is the blockConcurrencyWhile gate, registered before this method returns.
	 */
	private initializeRoom(): Promise<void> {
		if (this.isRoomInitialized) {
			return Promise.resolve();
		}
		return this.ctx.blockConcurrencyWhile(async () => {
			if (this.isRoomInitialized) {
				return;
			}
			await loadCreditDebt(this.ctx.storage, this.budget);
			await migrate(this.db, migrations);
			await this.wsHandler.initialize();
			const stored = (await this.ctx.storage.get('wrpc-data')) as { roomId?: unknown } | undefined;
			if (typeof stored?.roomId === 'string' && stored.roomId) {
				this.roomId = stored.roomId;
				this.roomDirectory.setRoomId(stored.roomId);
			}
			if ((await this.storage.getAlarm()) === null) {
				await this.storage.setAlarm(Date.now() + EMPTY_ROOM_TTL_MS);
			}
			this.isRoomInitialized = true;
		});
	}

	private robotEventsEnv() {
		return {
			PRIVATE_ROBOTEVENTS_TOKENS: this.env.PRIVATE_ROBOTEVENTS_TOKENS,
			startDownload: (job: RobotEventsDownloadJob) => this.ctx.exports.RobotEventsFetch.startDownload(job)
		};
	}

	/** Store a balance that dropped by 300,000 credits or is empty. A smaller drop writes nothing. */
	private persistCreditDebt(): Promise<void> {
		return saveCreditDebt(this.ctx.storage, this.budget);
	}

	private noteCreditRefusal(): void {
		const state = this.budget.policyState();
		const balance: ActivityBalance = { balance: state.balance, cap: state.cap, refill: state.refill };
		this.activity.noteRefusal(balance);
	}

	private noteCharge(charge: CreditCharge): void {
		this.activity.noteCharge(charge);
	}

	/** Charge one room API call, media request, or WebSocket upgrade. */
	private chargeRequest(): void {
		this.noteCharge(this.budget.chargeRequest());
	}

	/** Charge one incoming WebSocket message. */
	private chargeWebSocketMessage(): void {
		this.noteCharge(this.budget.chargeWebSocketMessage());
	}

	/**
	 * Control Room entry. A stored room uses the same destroy callback as Judge Advisor and retention.
	 * An empty object has no storage to wipe, so only the directory row is removed.
	 */
	async destroyRoom(auditId: number, retry = false): Promise<void> {
		const storageExists = sqliteRoomWasInitialized(this.storage.sql);
		const refusal = refuseLiveDestruction({ storageExists, retry, suspended: this.budget.isSuspended() });
		if (refusal) {
			throw new Error(refusal);
		}
		this.destructionInProgress = true;
		if (storageExists) {
			this.roomDirectory.holdDestructionAudit(auditId);
			await this.network.destroy();
			return;
		}
		await this.roomDirectory.markDeleting();
		const removed = await this.roomDirectory.remove();
		if (!removed) {
			throw new Error('directory delete failed');
		}
		await this.roomDirectory.acknowledgeDestruction(auditId);
	}

	/** Read the live public fields and upsert the directory row. A missing binding does not write. */
	async syncDirectory(options?: RoomDirectorySyncOptions): Promise<boolean> {
		return this.roomDirectory.sync(options);
	}

	private httpServerContext(): ServerContext {
		return {
			db: this.db,
			network: this.network,
			photos: this.photos,
			auth: Authentication.unauthenticated(),
			robotEvents: this.robotEventsEnv(),
			directory: this.roomDirectory
		};
	}

	private async serverContextForWebSocket(ws: WebSocket): Promise<ServerContext> {
		const parsed = WsAttachmentSchema.safeParse(ws.deserializeAttachment());
		if (!parsed.success) {
			throw new Error('CRITICAL: Missing WebSocket attachment');
		}
		const attachment = parsed.data;
		this.budget.setRoomId(attachment.roomId);
		this.roomId = attachment.roomId;
		this.roomDirectory.setRoomId(attachment.roomId);

		return {
			db: this.db,
			network: this.network,
			photos: this.photos,
			auth: new Authentication({
				authentication: attachment.authentication,
				persist: (nextAuthentication) => {
					const current = WsAttachmentSchema.safeParse(ws.deserializeAttachment());
					if (!current.success) {
						throw new Error('CRITICAL: Missing WebSocket attachment');
					}
					ws.serializeAttachment({ ...current.data, authentication: nextAuthentication } satisfies WsAttachment);
				}
			}),
			robotEvents: this.robotEventsEnv(),
			directory: this.roomDirectory
		};
	}

	async readRoomPolicy(): Promise<RoomPolicyState> {
		return this.budget.policyState();
	}

	/** Operator command. Admin RPC still runs while the room is suspended or out of credits. */
	async applyRoomPolicy(command: RoomPolicyCommand): Promise<RoomPolicyResult> {
		const before = this.budget.policyState();
		const destructionRefusal = refusePolicyDuringDestruction(this.destructionInProgress);
		if (destructionRefusal) {
			return { ok: false, error: destructionRefusal, before };
		}
		const result = this.budget.applyPolicy(command);
		if (!result.ok) {
			return { ok: false, error: result.error, before };
		}
		await this.persistCreditDebt();
		if (this.budget.isSuspended()) {
			this.closeSuspendedSockets();
		}
		const after = this.budget.policyState();
		writeActivityPoint(this.env.ROOM_ACTIVITY, {
			kind: 'policy',
			index: this.ctx.id.toString(),
			cap: after.cap,
			refill: after.refill,
			suspended: after.suspended
		});
		return { ok: true, before, after };
	}

	private closeSuspendedSockets(): void {
		for (const socket of this.ctx.getWebSockets()) {
			try {
				socket.close(ConnectionCloseCode.KICKED, ROOM_SUSPENDED_REASON);
			} catch {
				// The socket may already be closing.
			}
		}
	}

	async getRoomRobotEventsApiToken(): Promise<string> {
		return readRobotEventsApiToken(this.db);
	}

	/** Worker download finished. Ignore a result whose lease is no longer the active one. */
	async acceptRobotEventsServerFetch(result: RobotEventsServerFetchResult): Promise<void> {
		try {
			if (!this.network.isRunning() || this.budget.isSuspended()) {
				return;
			}
			const updates = await acceptRobotEventsServerFetch(this.db, result);
			const source = notificationClientSource(this.network);
			for (const update of updates) await broadcastRobotEventsCacheUpdate(this.db, source, update);
		} finally {
			await this.persistCreditDebt();
		}
	}

	async getMetadata(): Promise<typeof metadata.$inferSelect | null> {
		if (!this.network.isRunning()) {
			return null;
		}

		const metadataRows = await this.db.select().from(metadata).limit(1);
		if (metadataRows.length === 0) {
			return null;
		}

		return metadataRows[0];
	}

	/** Room API. The gateway already resolved this object with idFromString. */
	async handleApiRequest(call: RoomApiCall): Promise<Response> {
		try {
			if (!this.isRoomInitialized) {
				return new Response('Unauthorized', { status: 401 });
			}
			if (this.budget.isSuspended()) {
				return roomSuspendedResponse();
			}
			if (this.budget.isExhausted()) {
				this.noteCreditRefusal();
				return roomBudgetExceededResponse();
			}

			this.chargeRequest();
			return await dispatchRoomApi(this.httpServerContext(), call, this.roomId);
		} finally {
			await this.persistCreditDebt();
		}
	}

	async handleMediaRequest(request: Request): Promise<Response> {
		try {
			return await this.handleMediaRequestBody(request);
		} finally {
			await this.persistCreditDebt();
		}
	}

	private async handleMediaRequestBody(request: Request): Promise<Response> {
		if (this.budget.isExhausted()) {
			this.noteCreditRefusal();
			return roomBudgetExceededResponse();
		}

		this.chargeRequest();
		if (!this.network.isRunning()) {
			return new Response('Not found', { status: 404 });
		}

		if (this.budget.isSuspended()) {
			// A cached photo GET never reaches this room. Suspension leaves that response available until its 24-hour lifetime ends.
			return roomSuspendedResponse();
		}

		const url = new URL(request.url);
		const ctx = this.httpServerContext();

		try {
			if (url.pathname === '/media/upload' && request.method === 'PUT') {
				const token = request.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ?? url.searchParams.get('token');
				if (!token) {
					return new Response('Missing upload token', { status: 401 });
				}

				const contentLengthHeader = request.headers.get('Content-Length');
				if (contentLengthHeader === null) {
					return new Response('Content-Length required', { status: 411 });
				}
				const contentLength = Number(contentLengthHeader);
				if (!Number.isFinite(contentLength) || contentLength < 0) {
					return new Response('Invalid Content-Length', { status: 400 });
				}
				if (contentLength > MAX_PHOTO_BYTES) {
					return new Response('Photo too large', { status: 413 });
				}
				if (!(await ctx.directory.photoUploadsAllowed())) {
					return new Response('Photo uploads are paused', { status: 403 });
				}

				const body = await request.arrayBuffer();
				if (body.byteLength !== contentLength) {
					return new Response('Content-Length does not match body size', { status: 400 });
				}
				const photo = await completePhotoUpload(ctx, token, body, request.headers.get('Content-Type'));
				writeActivityPoint(this.env.ROOM_ACTIVITY, { kind: 'photo', index: this.ctx.id.toString(), bytes: body.byteLength });

				void this.wsHandler.broadcast<ClientRouter>().onTeamPhotoUpdate.notify({
					action: 'added',
					photo
				});

				return Response.json(photo, { status: 201 });
			}

			if (url.pathname === '/media/photo' && request.method === 'GET') {
				const photoId = url.searchParams.get('photoId');
				const secret = url.searchParams.get('secret');
				if (!photoId || !secret) {
					return new Response('Missing photoId or secret', { status: 400 });
				}

				const { body, contentType, cacheControl } = await getPhotoObject(ctx, photoId, secret);
				return new Response(body.body, {
					headers: photoContentHeaders(contentType, cacheControl)
				});
			}

			return new Response('Not found', { status: 404 });
		} catch (error) {
			const message = error instanceof Error ? error.message : 'Media request failed';
			const status =
				message.includes('Invalid') || message.includes('expired') || message.includes('Unauthorized')
					? 401
					: message.includes('not found') || message.includes('missing')
						? 404
						: message.includes('paused')
							? 403
							: message.includes('size') || message.includes('Content-Type') || message.includes('Maximum')
								? 400
								: 500;
			return new Response(message, { status });
		}
	}

	async fetch(request: Request): Promise<Response> {
		try {
			return await this.handleFetch(request);
		} finally {
			await this.persistCreditDebt();
		}
	}

	private async handleFetch(request: Request): Promise<Response> {
		const url = new URL(request.url);
		if (url.pathname.startsWith('/media/')) {
			return this.handleMediaRequest(request);
		}

		const intention = parseIntention(request);
		if (this.budget.isExhausted()) {
			this.noteCreditRefusal();
			if (!intention) {
				return new Response('Invalid request', { status: 400 });
			}
			const refusedPair = new WebSocketPair();
			const [refusedClient, refusedServer] = Object.values(refusedPair);
			if (!refusedClient || !refusedServer) {
				return new Response('Failed to create WebSocket pair', { status: 500 });
			}
			this.ctx.acceptWebSocket(refusedServer);
			refusedServer.close(ConnectionCloseCode.KICKED, RoomBudgetExceededCloseReason);
			return new Response(null, { status: 101, webSocket: refusedClient });
		}

		this.chargeRequest();

		if (!intention) {
			return new Response('Invalid request', { status: 400 });
		}

		const { roomId, clientId, deviceId, deviceName, auth } = intention;

		// Creates two ends of a WebSocket connection.
		const webSocketPair = new WebSocketPair();
		const [client, server] = Object.values(webSocketPair);

		if (!client || !server) {
			return new Response('Failed to create WebSocket pair', { status: 500 });
		}

		// The worker fetch closes unknown rooms before forwarding. !isRunning() here
		// is a destroyed instance that is still in memory. After eviction, deleteAll() left no schema, so the same roomId is a vacant lot again.
		if (!this.network.isRunning()) {
			this.ctx.acceptWebSocket(server);
			server.close(ConnectionCloseCode.ROOM_DESTROYED, 'Room destroyed');
			return new Response(null, { status: 101, webSocket: client });
		}

		const connectAuth = await this.network.authorizeConnect(deviceId, auth);
		if (!connectAuth.allowed) {
			// Browser JS cannot read HTTP 401 on a failed upgrade. Accept then close with a
			// reason the client can read via onClosed. Use KICKED so stock wrpc does not reconnect.
			this.ctx.acceptWebSocket(server);
			server.close(ConnectionCloseCode.KICKED, connectAuth.reason);
			return new Response(null, { status: 101, webSocket: client });
		}

		if (this.budget.isSuspended()) {
			this.ctx.acceptWebSocket(server);
			server.close(ConnectionCloseCode.KICKED, ROOM_SUSPENDED_REASON);
			return new Response(null, { status: 101, webSocket: client });
		}

		// Calling `acceptWebSocket()` informs the runtime that this WebSocket is to begin terminating
		// request within the Durable Object. It has the effect of "accepting" the connection,
		// and allowing the WebSocket to send and receive messages.
		// Unlike `ws.accept()`, `state.acceptWebSocket(ws)` informs the Workers Runtime that the WebSocket
		// is "hibernatable", so the runtime does not need to pin this Durable Object to memory while
		// the connection is open. During periods of inactivity, the Durable Object can be evicted
		// from memory, but the WebSocket connection will remain open. If at some later point the
		// WebSocket receives a message, the runtime will recreate the Durable Object
		// (run the `constructor`) and deliver the message to the appropriate handler.
		this.ctx.acceptWebSocket(server, [clientId]);
		server.serializeAttachment({
			roomId,
			clientId,
			deviceId,
			deviceName,
			authentication: connectAuth.authentication
		} satisfies WsAttachment);

		// wrpc stores this id while handleConnection runs. A roster sync in this life needs it first.
		this.roomDirectory.setRoomId(roomId);
		await this.wsHandler.handleConnection(server, { roomId, clientId, deviceId, deviceName });

		// We do not broadcast device list update here, it will be done when the device sends a join request

		return new Response(null, { status: 101, webSocket: client });
	}

	async webSocketMessage(ws: WebSocket, rawMessage: string | ArrayBuffer): Promise<void> {
		if (!this.network.isRunning()) {
			return;
		}

		try {
			if (isIncomingWebSocketMessageTooLarge(rawMessage)) {
				if (!this.budget.isExhausted()) {
					this.chargeWebSocketMessage();
				}
				if (ws.readyState === WebSocket.OPEN) {
					ws.send(incomingMessageTooLargeResponse);
				}
				return;
			}

			const messageStr = typeof rawMessage === 'string' ? rawMessage : new TextDecoder().decode(rawMessage);
			if (this.budget.isSuspended()) {
				if (ws.readyState === WebSocket.OPEN) {
					ws.close(ConnectionCloseCode.KICKED, ROOM_SUSPENDED_REASON);
				}
				return;
			}
			if (this.budget.isExhausted()) {
				const decision = webSocketBudgetDecision(messageStr);
				if (decision === 'reply' && ws.readyState === WebSocket.OPEN) {
					ws.send(budgetExceededWebSocketResponse);
				}
				if (decision !== 'allow') {
					this.noteCreditRefusal();
					return;
				}
			} else {
				this.chargeWebSocketMessage();
			}
			const messageCtx = await this.serverContextForWebSocket(ws);
			await this.wsHandler.handleMessage(ws, messageStr, messageCtx);
		} finally {
			await this.persistCreditDebt();
		}
	}

	async alarm(): Promise<void> {
		// Retention does not write the credit balance. setAlarm is free, and this query is a few credits.
		if (!this.network.isRunning()) {
			return;
		}

		const now = Date.now();
		const meta = await this.getMetadata();
		const decision = retentionDecision(now, meta !== null, meta?.updatedAt?.getTime() ?? null);
		if (decision.action === 'destroy') {
			await this.wsHandler.initialize();
			await this.network.destroy();
			return;
		}
		if (decision.action === 'adopt') {
			await this.db.update(metadata).set({ updatedAt: new Date(now) });
		}
		await this.storage.setAlarm(decision.alarmAt);
	}

	async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
		// Delegate to the WebSocket handler
		const clientId = await this.wsHandler.handleClose(ws, code, reason);

		if (code === ConnectionCloseCode.ROOM_DESTROYED) {
			return;
		}

		if (clientId && shouldClearTopicsOnSocketClose(this.ctx.getWebSockets(clientId), ws)) {
			// Topic rows are keyed by clientId, which wrpc reuses on reconnect.
			// Skip delete when a replacement socket already has this tag.
			unsubscribeTopics(this.db, clientId);
		}

		// Broadcast device list update to all devices
		// Do not wait for the broadcast to complete
		broadcastDeviceListUpdate(this.httpServerContext(), this.wsHandler);
	}

	async webSocketError(ws: WebSocket, error: Error): Promise<void> {
		// Delegate to the WebSocket handler
		this.wsHandler.handleError(ws, error);
	}
}

function withMediaCors(request: Request, response: Response): Response {
	const origin = request.headers.get('Origin');
	if (!origin) {
		return response;
	}

	const headers = new Headers(response.headers);
	headers.set('Access-Control-Allow-Origin', origin);
	headers.set('Access-Control-Allow-Methods', 'GET, PUT, OPTIONS');
	headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
	headers.set('Vary', 'Origin');
	return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export default {
	/**
	 * This is the standard fetch handler for a Cloudflare Worker
	 *
	 * @param request - The request submitted to the Worker from the client
	 * @param env - The interface to reference bindings declared in wrangler.jsonc
	 * @param ctx - The execution context of the Worker
	 * @returns The response to be sent back to the client
	 */
	async fetch(request, env, ctx): Promise<Response> {
		const url = new URL(request.url);

		// Handle WebSocket upgrade requests
		if (request.headers.get('Upgrade') === 'websocket' || url.pathname === '/ws') {
			const intention = parseIntention(request);
			if (!intention) {
				return new Response('Invalid request', { status: 400 });
			}
			const { roomId } = intention;

			// Creation is POST /rooms. A socket to a room that was never created is closed here, before any migration.
			// KICKED stops wrpc from reconnecting. The reason is the message the join dialog shows.
			const id: DurableObjectId = env.WEBSOCKET_HIBERNATION_SERVER.idFromName(roomId);
			const stub = env.WEBSOCKET_HIBERNATION_SERVER.get(id);
			if (!(await stub.roomInitialized())) {
				const pair = new WebSocketPair();
				const [client, server] = Object.values(pair);
				if (!client || !server) {
					return new Response('Failed to create WebSocket pair', { status: 500 });
				}
				server.accept();
				server.close(ConnectionCloseCode.KICKED, RoomNotFoundCloseReason);
				return new Response(null, { status: 101, webSocket: client });
			}
			return stub.fetch(request);
		}

		if (url.pathname === '/rooms') {
			const policy = await readGlobalPolicy(env.ROOM_DIRECTORY);
			const roomCreation = policy === 'open' || (policy !== 'closed' && policy.roomCreation);
			if (request.method === 'POST' && !roomCreation) {
				notePausedRoomCreation(ctx, env.ROOM_ACTIVITY);
			}
			return handleCreateRoom(request, env.TURNSTILE_SECRET_KEY, env.WEBSOCKET_HIBERNATION_SERVER, { roomCreation });
		}

		if (url.pathname === '/api' || url.pathname === '/api/') {
			if (env.ASSETS) {
				const assetUrl = new URL(request.url);
				assetUrl.pathname = '/api';
				return env.ASSETS.fetch(new Request(assetUrl, request));
			}
			// wrangler --env development has no ASSETS binding. The SvelteKit
			// guide page is served by Vite, which uses 5173 when that port is free.
			const viteGuide = new URL(request.url);
			viteGuide.port = '5173';
			viteGuide.pathname = '/api';
			return Response.redirect(viteGuide, 302);
		}

		if (url.pathname.startsWith('/api/')) {
			return roomApi.fetch(request, env, ctx);
		}

		if (url.pathname.startsWith('/media/')) {
			if (request.method === 'OPTIONS') {
				return withMediaCors(request, new Response(null, { status: 204 }));
			}

			const roomId = parseRoomId(url.searchParams.get('roomId'));
			if (!roomId) {
				return withMediaCors(request, new Response('Invalid roomId', { status: 400 }));
			}

			// Photo GETs go through CachedMedia so Workers Cache can serve HITs without
			// re-entering the Durable Object. CORS is applied here on the gateway so
			// cached responses still get a correct Access-Control-Allow-Origin.
			if (request.method === 'GET' && url.pathname === '/media/photo') {
				const response = await ctx.exports.CachedMedia.fetch(request);
				return withMediaCors(request, response);
			}

			const id: DurableObjectId = env.WEBSOCKET_HIBERNATION_SERVER.idFromName(roomId);
			const stub = env.WEBSOCKET_HIBERNATION_SERVER.get(id);
			const response = await stub.handleMediaRequest(request);
			return withMediaCors(request, response);
		}

		if (url.pathname === '/join') {
			const roomId = parseRoomId(url.searchParams.get('roomId'));
			const assetResponse = await env.ASSETS.fetch(request);

			if (!roomId) {
				return assetResponse;
			}

			// Create a `DurableObjectId` for the WebSocket
			const id: DurableObjectId = env.WEBSOCKET_HIBERNATION_SERVER.idFromName(roomId);

			// Create a stub to open a communication channel with the Durable Object instance
			const stub = env.WEBSOCKET_HIBERNATION_SERVER.get(id);
			const metadata = await stub.getMetadata();

			if (!metadata) {
				return assetResponse;
			}

			const eventName = metadata.eventName;
			const sku = metadata.robotEventsSku;
			const divisionId = metadata.divisionId;
			let description = `You have been invited to ${eventName}. Division: ${divisionId}`;
			if (sku) {
				description += `. Event Code: ${sku}`;
			}

			return new HTMLRewriter()
				.on("meta[name='description']", {
					element(element) {
						element.setAttribute('content', description);
					}
				})
				.transform(assetResponse);
		}

		// Handle other requests (health check, etc.)
		return new Response('WRPC Server is running', { status: 200 });
	}
} satisfies ExportedHandler<Env>;
