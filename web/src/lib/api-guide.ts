import type { ApiScope } from '@judgesroom.com/protocol/src/api-scope';

export type ExampleCategory = 'setup' | 'judges' | 'awards' | 'displays';

export interface ExampleCategoryMeta {
	id: 'all' | ExampleCategory;
	label: string;
}

export interface ApiUsageExample {
	id: string;
	title: string;
	tagline: string;
	category: ExampleCategory;
	audience: 'AI Agent' | 'AI Agent / Script' | 'Developer / Display';
	featured?: boolean;
	summary: string;
	steps: string[];
	scopes: ApiScope[];
	endpoints: string[];
	skillPath?: string;
	externalLink?: {
		label: string;
		href: string;
	};
	buildPrompt: (baseUrl: string) => string;
}

export interface ApiSkillDoc {
	path: string;
	title: string;
	description: string;
	scopes: ApiScope[];
}

export const EXAMPLE_CATEGORIES: readonly ExampleCategoryMeta[] = [
	{ id: 'all', label: 'All examples' },
	{ id: 'setup', label: 'Room Setup' },
	{ id: 'judges', label: 'Judges & Access' },
	{ id: 'awards', label: 'Awards & Ceremony' },
	{ id: 'displays', label: 'Displays & Automation' }
];

export const API_USAGE_EXAMPLES: readonly ApiUsageExample[] = [
	{
		id: 'invite-judges-email',
		title: 'Create judge accounts & send personal invitation emails',
		tagline: 'Provision judges from a roster, fetch each judge’s private join link, and send tailored event reminders.',
		category: 'judges',
		audience: 'AI Agent',
		featured: true,
		summary:
			'Give an AI agent an API key with judge and access scopes (or your Judge Advisor join link). It creates judge groups and judge accounts in the room, fetches each judge’s unique access token from GET /api/v1/access, builds their personal /join?roomId=...&auth=... URL, and drafts or sends an individual email with event details.',
		steps: [
			'Create any missing judge groups and judge accounts from your volunteer spreadsheet.',
			'Confirm access control is enabled so every judge has a dedicated personal authToken.',
			'Call GET /api/v1/access to map each judge ID to their personal join link (never sharing the Judge Advisor token).',
			'Preview the recipient table with you, then draft or send individualized welcome and reminder emails.'
		],
		scopes: ['event:read', 'judges:read', 'judges:write', 'judge_groups:read', 'judge_groups:write', 'access:read'],
		endpoints: ['POST /api/v1/judge-groups', 'POST /api/v1/judges', 'GET /api/v1/access', 'PATCH /api/v1/access'],
		skillPath: '/api/skills/invite-judges.md',
		buildPrompt: (baseUrl) =>
			`Follow ${baseUrl}/api/skills/invite-judges.md to create judge accounts from my volunteer list, retrieve each judge's personal join link, and draft/send a dedicated email to each judge with our event reminder.\n\nRoom join link or API key: <paste here>\nEvent details (date, venue, arrival time, schedule): <paste here>\nJudge roster (name, email, group): <paste or attach>`
	},
	{
		id: 'conflict-free-judge-groups',
		title: 'Assign teams to judge groups without conflicts of interest',
		tagline: 'Turn a volunteer spreadsheet into balanced judge groups and conflict-checked team assignments.',
		category: 'setup',
		audience: 'AI Agent',
		featured: true,
		summary:
			'Share your volunteer sheet containing judge names, pairings, and school/team affiliations. The AI reads your event and team directory, plans balanced judge groups so no judge interviews an affiliated school or team, shows you the plan for approval, and writes everything into the room.',
		steps: [
			'Read event metadata, the team directory, and existing judge groups/unassigned teams.',
			'Cross-check judge affiliations against each team’s school and number, including person-to-organization chains.',
			'Present the full group plan and conflict rules applied before making any write.',
			'Create groups, add judges, and batch-assign teams via POST /api/v1/judge-groups/assignments.'
		],
		scopes: ['event:read', 'teams:read', 'judges:read', 'judges:write', 'judge_groups:read', 'judge_groups:write'],
		endpoints: [
			'GET /api/v1/event',
			'GET /api/v1/teams',
			'GET /api/v1/judge-groups',
			'POST /api/v1/judge-groups',
			'POST /api/v1/judges',
			'POST /api/v1/judge-groups/assignments'
		],
		skillPath: '/api/skills/initialize-judges-room.md',
		buildPrompt: (baseUrl) =>
			`Follow ${baseUrl}/api/skills/initialize-judges-room.md and set up my Judges' Room from the volunteer roster I will provide, avoiding any school or team conflicts of interest.\n\nRoom join link or API key: <paste here>\nVolunteer roster: <paste or attach>`
	},
	{
		id: 'setup-vex-events-token',
		title: 'Set up the room’s private VEX Events API Token',
		tagline: 'Walk through VEX Events login, apply for a token at events.vex.com/api/v2/, and save it to your room.',
		category: 'setup',
		audience: 'AI Agent',
		featured: true,
		summary:
			'Avoid shared token-pool limits on busy tournament days. An AI agent checks whether your room already has a private VEX Events API Token, guides you (or assists in your browser) to sign in to VEX Events and request a token at https://events.vex.com/api/v2/, and saves it securely to the room via PUT /api/v1/robotevents/token.',
		steps: [
			'Check GET /api/v1/robotevents/token to see whether a private room token is already configured.',
			'Sign in to your VEX Events account and apply for / copy an API token at https://events.vex.com/api/v2/.',
			'Save the token to your Judges’ Room with PUT /api/v1/robotevents/token (the token is stored encrypted and never returned by the API).',
			'Verify { "configured": true } so room downloads use your dedicated 50 pages/min room quota.'
		],
		scopes: ['event:read', 'robotevents:read', 'robotevents:write'],
		endpoints: ['GET /api/v1/robotevents/token', 'PUT /api/v1/robotevents/token'],
		skillPath: '/api/skills/setup-vex-events-token.md',
		externalLink: {
			label: 'VEX Events API v2 Portal',
			href: 'https://events.vex.com/api/v2/'
		},
		buildPrompt: (baseUrl) =>
			`Follow ${baseUrl}/api/skills/setup-vex-events-token.md to check my Judges' Room VEX Events token status, guide me through signing in and obtaining a VEX Events API Token at https://events.vex.com/api/v2/, and save it to my room.\n\nRoom join link or API key: <paste here>`
	},
	{
		id: 'award-ceremony-script',
		title: 'Generate an Award Ceremony script from your template',
		tagline: 'Pull published award winners and insert team numbers, team names, schools, and cities automatically.',
		category: 'awards',
		audience: 'AI Agent',
		featured: true,
		summary:
			'Hand an AI agent your announcer script template and formatting preferences. Once the Judge Advisor publishes winners, the agent reads GET /api/v1/award-winners (and GET /api/v1/teams if extra fields like state or shortName are needed) and outputs a proofread ceremony script ready for the stage.',
		steps: [
			'Verify judgingStep is winners_released (winners remain hidden until the Judge Advisor publishes them).',
			'Fetch winners in room display order from GET /api/v1/award-winners, plus extra team fields from GET /api/v1/teams if needed.',
			'Handle multi-winner awards, blended grade-level awards, and any no-winner awards cleanly.',
			'Insert team number, team name, school/organization, and location into your ceremony script template.'
		],
		scopes: ['event:read', 'teams:read', 'award_winners:read'],
		endpoints: ['GET /api/v1/event', 'GET /api/v1/award-winners', 'GET /api/v1/teams'],
		skillPath: '/api/skills/award-ceremony-script.md',
		buildPrompt: (baseUrl) =>
			`Follow ${baseUrl}/api/skills/award-ceremony-script.md to fetch the published award winners from my Judges' Room and fill in my ceremony script template. Include team number, team name, and school name for each winner.\n\nRoom join link or API key: <paste here>\nAward ceremony template: <paste or attach>`
	},
	{
		id: 'manage-awards',
		title: 'Add, edit, or reorder the event’s award list',
		tagline: 'Configure official awards, custom awards, blended grade splits, and display order via AI.',
		category: 'awards',
		audience: 'AI Agent',
		featured: true,
		summary:
			'Tell an AI agent which awards your tournament offers—such as adding Innovate, Think, Build, Sportsmanship, or a custom local award, or toggling separate Middle/High School Excellence and Design awards. The agent reads your current awards first and saves a schema-valid update via POST /api/v1/awards.',
		steps: [
			'Read GET /api/v1/event and GET /api/v1/awards so existing awards are preserved.',
			'Apply official awards with { name, winnersCount } and custom awards with full eligibility fields.',
			'Keep Excellence Award and Design Award first in judged_awards and check blended grade rules.',
			'Show you a diff and confirm before removing any award or changing Excellence/Design split counts.'
		],
		scopes: ['event:read', 'awards:read', 'awards:write'],
		endpoints: ['GET /api/v1/event', 'GET /api/v1/awards', 'POST /api/v1/awards'],
		skillPath: '/api/skills/manage-awards.md',
		buildPrompt: (baseUrl) =>
			`Follow ${baseUrl}/api/skills/manage-awards.md to update the award list in my Judges' Room.\n\nRoom join link or API key: <paste here>\nChanges requested (awards to add, edit, reorder, or remove): <describe here>`
	},
	{
		id: 'organize-team-groups',
		title: 'Organize teams into pit zones, organizations, or interview waves',
		tagline: 'Batch-tag teams with event-defined team groups separate from judge groups.',
		category: 'setup',
		audience: 'AI Agent / Script',
		summary:
			'Use POST /api/v1/teams/groups to place teams into pit zones (e.g., Hall A / Hall B), organization clusters, or morning/afternoon interview waves. Creating a new group name happens automatically when you assign a team to it, and untouched teams keep their existing group.',
		steps: [
			'Fetch all registered team numbers and schools with GET /api/v1/teams.',
			'Map each teamNumber to a pit zone, organization label, or schedule wave from your event sheet.',
			'Submit all assignments in a single batch via POST /api/v1/teams/groups.'
		],
		scopes: ['teams:read', 'teams:write'],
		endpoints: ['GET /api/v1/teams', 'POST /api/v1/teams/groups'],
		buildPrompt: (baseUrl) =>
			`Use the Judges' Room OpenAPI spec at ${baseUrl}/api/v1/openapi.json. Read GET /api/v1/teams and assign teams to event-defined team groups using POST /api/v1/teams/groups based on the grouping rules I provide. Show the planned mapping before writing.\n\nRoom join link or API key: <paste here>\nGrouping rules / pit map: <paste or attach>`
	},
	{
		id: 'configure-event-settings',
		title: 'Configure event settings & rubric score steps',
		tagline: 'Standardize notebook submission mode, judging method, event title, and rubric slider steps.',
		category: 'setup',
		audience: 'AI Agent / Script',
		summary:
			'Quickly standardize room settings before judges arrive: rename the event, switch between digital and physical engineering notebooks, set assigned vs. walk-in judging, or adjust notebook and interview rubric score increments (such as 0.1, 0.5, or 1).',
		steps: [
			'Read current settings via GET /api/v1/event.',
			'Send only the fields you want to change to PATCH /api/v1/event—omitted fields stay unchanged.',
			'Verify the returned Event object confirms your notebook submission method and score steps.'
		],
		scopes: ['event:read', 'event:write'],
		endpoints: ['GET /api/v1/event', 'PATCH /api/v1/event'],
		buildPrompt: (baseUrl) =>
			`Use the Judges' Room OpenAPI spec at ${baseUrl}/api/v1/openapi.json. Read GET /api/v1/event and update my room settings via PATCH /api/v1/event as requested below.\n\nRoom join link or API key: <paste here>\nSettings to update (e.g., physical notebooks, 0.5 score step, event name): <describe here>`
	},
	{
		id: 'pre-event-readiness-audit',
		title: 'Run a read-only pre-event readiness & conflict audit',
		tagline: 'Inspect your entire room configuration before doors open without changing a single record.',
		category: 'judges',
		audience: 'AI Agent',
		summary:
			'Give an AI assistant a read-only key the night before competition to produce a Judge Advisor preflight checklist: flag unassigned non-absent teams, uneven judge group workloads, potential school conflicts, access-control status, award configuration, and whether a private VEX Events token is set.',
		steps: [
			'Create a read-only API key (zero write scopes) covering event, teams, awards, judges, judge groups, access, and robotevents.',
			'The agent fetches all seven read endpoints and cross-checks against your volunteer conflict list.',
			'Review a concise action list of anything missing before judges check in.'
		],
		scopes: ['event:read', 'teams:read', 'awards:read', 'judges:read', 'judge_groups:read', 'access:read', 'robotevents:read'],
		endpoints: [
			'GET /api/v1/event',
			'GET /api/v1/teams',
			'GET /api/v1/awards',
			'GET /api/v1/judges',
			'GET /api/v1/judge-groups',
			'GET /api/v1/access',
			'GET /api/v1/robotevents/token'
		],
		buildPrompt: (baseUrl) =>
			`Use the Judges' Room OpenAPI spec at ${baseUrl}/api/v1/openapi.json. Using READ-ONLY calls only (do not modify anything), audit my Judges' Room readiness: check for unassigned non-absent teams, group balance, missing judges, access control status, award setup, and whether a private VEX Events API Token is configured. Never print any auth tokens in your report.\n\nRead-only API key: <paste here>`
	},
	{
		id: 'rotate-leaked-judge-link',
		title: 'Rotate a leaked judge link & reissue access immediately',
		tagline: 'Revoke a compromised judge token, kick old devices, and generate a replacement join link.',
		category: 'judges',
		audience: 'AI Agent / Script',
		summary:
			'If a judge’s personal link is accidentally forwarded or a shared tablet goes missing, rotate that single judge’s token without affecting anyone else in the room. Devices using the old token disconnect immediately, and the response returns the replacement link.',
		steps: [
			'Look up the judge’s ID via GET /api/v1/judges.',
			'Call POST /api/v1/access/rotate with { "judgeId": "<id>" } (or { "target": "judge_advisor" } for the advisor link).',
			'Send the newly issued /join?roomId=...&auth=... link directly to that judge.'
		],
		scopes: ['judges:read', 'access:read', 'access:write'],
		endpoints: ['GET /api/v1/judges', 'POST /api/v1/access/rotate'],
		skillPath: '/api/skills/invite-judges.md',
		buildPrompt: (baseUrl) =>
			`Follow the token rotation section of ${baseUrl}/api/skills/invite-judges.md. Find the judge named below using GET /api/v1/judges, confirm their ID with me, then rotate only their token with POST /api/v1/access/rotate and give me their replacement join link.\n\nRoom join link or API key: <paste here>\nJudge name to rotate: <name>`
	},
	{
		id: 'live-ceremony-displays',
		title: 'Power live award slides, certificates & venue displays',
		tagline: 'Connect slide generators, OBS overlays, or certificate mail-merges to publication-gated winners.',
		category: 'displays',
		audience: 'Developer / Display',
		summary:
			'Poll GET /api/v1/award-winners from a display dashboard, Google Slides/PowerPoint script, or broadcast overlay. Winners stay strictly empty (awards: []) throughout deliberations until the Judge Advisor clicks Publish—and immediately return to empty if unpublished.',
		steps: [
			'Create a minimal read-only key with only event:read, teams:read, and award_winners:read.',
			'Poll GET /api/v1/award-winners at a modest interval and inspect judgingStep.',
			'When judgingStep becomes winners_released, render your award slides, lower-thirds, or certificate exports.'
		],
		scopes: ['event:read', 'teams:read', 'award_winners:read'],
		endpoints: ['GET /api/v1/event', 'GET /api/v1/teams', 'GET /api/v1/award-winners'],
		buildPrompt: (baseUrl) =>
			`Using the Judges' Room OpenAPI spec at ${baseUrl}/api/v1/openapi.json, write a small script that polls GET ${baseUrl}/api/v1/award-winners using JUDGESROOM_API_KEY from an environment variable. While judgingStep !== "winners_released", wait safely; once published, export a clean CSV / slide deck JSON with award name, team number, team name, school, city, and grade.`
	}
];

export const API_SKILL_DOCS: readonly ApiSkillDoc[] = [
	{
		path: '/api/skills/invite-judges.md',
		title: 'Invite Judges & Send Personal Join Links',
		description: 'Create judge accounts, read personal access tokens, send tailored invite emails, and rotate leaked links.',
		scopes: ['event:read', 'judges:read', 'judges:write', 'judge_groups:read', 'judge_groups:write', 'access:read']
	},
	{
		path: '/api/skills/setup-vex-events-token.md',
		title: 'Set Up a Room’s VEX Events API Token',
		description: 'Guide VEX Events login at events.vex.com/api/v2/ and save a private room token for dedicated download quota.',
		scopes: ['event:read', 'robotevents:read', 'robotevents:write']
	},
	{
		path: '/api/skills/award-ceremony-script.md',
		title: 'Generate an Award Ceremony Script',
		description: 'Fetch published award winners and merge team number, team name, school, and location into your ceremony template.',
		scopes: ['event:read', 'teams:read', 'award_winners:read']
	},
	{
		path: '/api/skills/manage-awards.md',
		title: 'Add, Edit, or Reorder the Event Award List',
		description: 'Manage official and custom awards, blended grade splits, and display order while respecting required award rules.',
		scopes: ['event:read', 'awards:read', 'awards:write']
	},
	{
		path: '/api/skills/initialize-judges-room.md',
		title: 'Initialize a Judges’ Room from a Volunteer Roster',
		description: 'Create judge groups, add judges, and assign teams while checking for conflicts of interest.',
		scopes: ['event:read', 'teams:read', 'judges:read', 'judges:write', 'judge_groups:read', 'judge_groups:write']
	}
];
