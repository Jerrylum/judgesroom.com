import type { GlobalPolicy, RoomPolicyCommand, RoomPolicyState } from '@judgesroom.com/worker/src/directory/policy-types';
import type { RoomDirectoryListItem } from '@judgesroom.com/worker/src/directory/list-item';
import type { GlobalActivitySummary, RoomActivityHistory } from './lib/activity';
import type { DirectoryAuditRecord } from '@judgesroom.com/worker/src/directory/audit-record';
import type { ListedBackfillApply } from '@judgesroom.com/worker/src/directory/backfill';

declare global {
	namespace App {
		// interface Error {}
		interface Locals {
			operator: string;
		}
		interface PageData {
			rooms?: RoomDirectoryListItem[];
			room?: RoomDirectoryListItem | null;
			policy?: GlobalPolicy;
			policyError?: string;
			usage?: GlobalActivitySummary | null;
			activity?: RoomActivityHistory | null;
			audits?: DirectoryAuditRecord[];
		}
		// interface PageState {}
		// interface Platform {}
	}

	interface BackfillPageResult {
		configured: boolean;
		read: number;
		skipped: number;
		done: boolean;
		error?: string;
	}

	interface RoomInspection {
		room: RoomDirectoryListItem | null;
		roomPolicy: RoomPolicyState | null;
		error?: string;
		pendingDestruction?: boolean;
	}

	interface GlobalPolicyResult {
		policy: GlobalPolicy;
		error?: string;
		unavailable?: boolean;
	}

	interface RoomAdminBinding {
		listRooms(): Promise<RoomDirectoryListItem[]>;
		listAudits(): Promise<DirectoryAuditRecord[]>;
		getRoom(durableObjectId: string): Promise<RoomDirectoryListItem | null>;
		refreshRoom(durableObjectId: string): Promise<RoomInspection>;
		getGlobalPolicy(): Promise<GlobalPolicyResult>;
		setGlobalPolicy(input: GlobalPolicy & { operator: string; reason: string }): Promise<GlobalPolicyResult>;
		applyRoomPolicy(input: {
			durableObjectId: string;
			command: RoomPolicyCommand;
			operator: string;
			reason: string;
		}): Promise<RoomInspection>;
		destroyRoom(input: {
			durableObjectId: string;
			operator: string;
			reason: string;
			eventName: string;
			syncedAt: number;
		}): Promise<RoomInspection>;
		getBackfillState(): Promise<{ configured: boolean; cursor: string | null; done: boolean }>;
		applyListedBackfillPage(input: ListedBackfillApply): Promise<BackfillPageResult>;
	}

	interface Env {
		ROOM_ADMIN: RoomAdminBinding;
		CONTROL_ACCESS?: string;
		ACCESS_TEAM_DOMAIN?: string;
		ACCESS_AUD?: string;
		ANALYTICS_DATASET?: string;
		ANALYTICS_READ_TOKEN?: string;
		CLOUDFLARE_ACCOUNT_ID?: string;
		/** API token that can list Durable Objects. The browser never receives it. */
		CLOUDFLARE_API_TOKEN?: string;
		/** Durable Object namespace id for WebSocketHibernationServer. */
		ROOM_NAMESPACE_ID?: string;
	}
}

export {};
