import { env } from 'cloudflare:workers';
import type { DirectoryAuditRecord } from '@judgesroom.com/worker/src/directory/audit-record';

export async function load(): Promise<{ audits: DirectoryAuditRecord[] }> {
	return { audits: await env.ROOM_ADMIN.listAudits() };
}
