import { initWRPC } from '@jerrylum/wrpc/server';
import { DrizzleSqliteDODatabase } from 'drizzle-orm/durable-sqlite';
import type { Authentication } from './access/authentication';
import type { JudgesRoomNetwork } from './network/judges-room-network';
import { buildHandshakeRoute } from './routes/handshake';
import { buildTeamRoute } from './routes/team';
import { buildJudgeRoute } from './routes/judge';
import { buildJudgingRoute } from './routes/judging';
import { buildEssentialRoute } from './routes/essential';
import { buildJudgeGroupRoute } from './routes/judge-group';
import { buildDeviceRoute } from './routes/device';
import { buildMediaRoute } from './routes/media';
import { buildAccessRoute } from './routes/access';
import { buildRobotEventsRoute } from './routes/robotevents';
import { buildApiKeysRoute } from './routes/api-keys';
import type { PhotosBucket } from './media/types';
import type { RobotEventsRefetchEnv } from './api/robotevents-fetch';

export interface ServerLimits {
	/** Charge the room write budget before a SQLite write. Weight 1 is one write statement. */
	consumeWriteBudget: (weight: number) => Promise<void>;
	/** Charge the room read budget on a wrpc read. Weight 1 is one user action. */
	consumeReadBudget: (weight: number) => Promise<void>;
}

export interface ServerContext {
	db: DrizzleSqliteDODatabase;
	network: JudgesRoomNetwork;
	photos: PhotosBucket;
	auth: Authentication;
	limits: ServerLimits;
	robotEvents: RobotEventsRefetchEnv;
}

export type Transaction = Parameters<Parameters<DrizzleSqliteDODatabase['transaction']>[0]>[0];
export type DatabaseOrTransaction = DrizzleSqliteDODatabase | Transaction;

// Initialize WRPC server
export const w = initWRPC.createServer<ServerContext>();

/**
 * Server router defines procedures that clients can call
 * These are the API endpoints available to connected clients
 */
const serverRouter = w.router({
	handshake: buildHandshakeRoute(w),
	essential: buildEssentialRoute(w),
	judgeGroup: buildJudgeGroupRoute(w),
	team: buildTeamRoute(w),
	judge: buildJudgeRoute(w),
	judging: buildJudgingRoute(w),
	device: buildDeviceRoute(w),
	media: buildMediaRoute(w),
	access: buildAccessRoute(w),
	robotevents: buildRobotEventsRoute(w),
	apiKeys: buildApiKeysRoute(w)
});

export { serverRouter };

/**
 * Type definition for the server router
 * Used by client-side code to get type-safe server procedure calls
 */
export type ServerRouter = typeof serverRouter;
