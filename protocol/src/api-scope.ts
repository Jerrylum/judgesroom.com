import { z } from 'zod';

/** Scopes a room API key can carry. Add a value here when a new call is enforced. */
export const ApiScopeSchema = z.enum([
	'event:read',
	'event:write',
	'teams:read',
	'teams:write',
	'awards:read',
	'awards:write',
	'award_winners:read',
	'access:read',
	'access:write',
	'judges:read',
	'judges:write',
	'judge_groups:read',
	'judge_groups:write',
	'robotevents:read',
	'robotevents:write'
]);

export type ApiScope = z.infer<typeof ApiScopeSchema>;

export const API_SCOPES = ApiScopeSchema.options;

export const EVENT_READ_SCOPE = 'event:read' satisfies ApiScope;
export const EVENT_WRITE_SCOPE = 'event:write' satisfies ApiScope;
export const TEAMS_READ_SCOPE = 'teams:read' satisfies ApiScope;
export const TEAMS_WRITE_SCOPE = 'teams:write' satisfies ApiScope;
export const AWARDS_READ_SCOPE = 'awards:read' satisfies ApiScope;
export const AWARDS_WRITE_SCOPE = 'awards:write' satisfies ApiScope;
export const AWARD_WINNERS_READ_SCOPE = 'award_winners:read' satisfies ApiScope;
export const ACCESS_READ_SCOPE = 'access:read' satisfies ApiScope;
export const ACCESS_WRITE_SCOPE = 'access:write' satisfies ApiScope;
export const JUDGES_READ_SCOPE = 'judges:read' satisfies ApiScope;
export const JUDGES_WRITE_SCOPE = 'judges:write' satisfies ApiScope;
export const JUDGE_GROUPS_READ_SCOPE = 'judge_groups:read' satisfies ApiScope;
export const JUDGE_GROUPS_WRITE_SCOPE = 'judge_groups:write' satisfies ApiScope;
export const ROBOTEVENTS_READ_SCOPE = 'robotevents:read' satisfies ApiScope;
export const ROBOTEVENTS_WRITE_SCOPE = 'robotevents:write' satisfies ApiScope;
