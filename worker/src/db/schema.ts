import { sqliteTable, integer, real, text, primaryKey, index, uniqueIndex, unique } from 'drizzle-orm/sqlite-core';

// JERRY: To prevent potential issues, do not limit the length of the text columns

export const subscriptions = sqliteTable(
	'Subscriptions',
	{
		id: text('id').notNull(),
		judgeGroupId: text('judgeGroupId').references(() => judgeGroups.id, { onDelete: 'cascade' }),
		topic: text('topic').notNull()
	},
	(table) => [primaryKey({ columns: [table.id, table.judgeGroupId, table.topic] })]
);

export const offlineDevices = sqliteTable('OfflineDevices', {
	deviceId: text('deviceId').primaryKey(),
	deviceName: text('deviceName').notNull(),
	connectedAt: integer('connectedAt', { mode: 'timestamp' }).notNull()
});

export const metadata = sqliteTable('Metadata', {
	robotEventsSku: text('robotEventsSku'), // nullable, for example: RE-VIQRC-24-8288
	robotEventsEventId: integer('robotEventsEventId'), // nullable, for example: 58288
	divisionId: integer('divisionId'), // nullable, for example: 1
	eventName: text('eventName').notNull(),
	program: text('program', { enum: ['V5RC', 'VIQRC', 'VURC'] }).notNull(),
	eventGradeLevel: text('eventGradeLevel', { enum: ['ES Only', 'MS Only', 'HS Only', 'Blended', 'College Only'] }).notNull(),
	judgingMethod: text('judgingMethod', { enum: ['assigned', 'walk_in'] }).notNull(),
	judgingStep: text('judgingStep', { enum: ['beginning', 'award_deliberations', 'winners_released'] }).notNull(),
	accessControlEnabled: integer('accessControlEnabled', { mode: 'boolean' }).notNull().default(false),
	/** Slider increment for notebook rubrics. Existing rooms stay on 0.1. */
	notebookRubricScoreStep: real('notebookRubricScoreStep').notNull().default(0.1),
	/** Digital rooms use notebook links. Physical rooms do not. Existing rooms stay digital. */
	notebookSubmissionMethod: text('notebookSubmissionMethod', { enum: ['digital', 'physical'] })
		.notNull()
		.default('digital'),
	/** Slider increment for interview rubrics. Existing rooms stay on 0.1. */
	interviewRubricScoreStep: real('interviewRubricScoreStep').notNull().default(0.1),
	/** Null in SQLite = pre-pin rooms; getEssentialData resolves that to 1.0. */
	judgeGuideVersion: text('judgeGuideVersion', { enum: ['1.0', '2.0'] }),
	/** Last event-setup save. Null on v2.0.0 rooms until the first retention alarm adopts them. */
	updatedAt: integer('updatedAt', { mode: 'timestamp' })
});

export const judgeAdvisors = sqliteTable(
	'JudgeAdvisors',
	{
		id: text('id').primaryKey(),
		authToken: text('authToken').notNull()
	},
	(table) => [uniqueIndex('judge_advisors_authToken').on(table.authToken)]
);

export const awards = sqliteTable(
	'Awards',
	{
		name: text('name').primaryKey(),
		type: text('type', { enum: ['performance', 'judged', 'volunteer_nominated'] }).notNull(), // Performance, Judged, Volunteer Nominated award
		acceptedGrades: text('acceptedGrades', { mode: 'json' }).notNull(),
		winnersCount: integer('winnersCount').notNull(),
		requireNotebook: integer('requireNotebook', { mode: 'boolean' }).notNull(),
		requireTeamInterview: integer('requireTeamInterview', { mode: 'boolean' }).notNull(),
		position: integer('position').notNull()
	},
	(table) => [index('type').on(table.type)]
);

export const teams = sqliteTable(
	'Teams',
	{
		id: text('id').primaryKey(),
		number: text('number').notNull(),
		name: text('name').notNull(),
		city: text('city').notNull(),
		state: text('state').notNull(),
		country: text('country').notNull(),
		shortName: text('shortName').notNull(),
		school: text('school').notNull(),
		grade: text('grade', { enum: ['Elementary School', 'Middle School', 'High School', 'College'] }).notNull(),
		group: text('group_').notNull(),
		notebookLink: text('notebookLink').notNull().default(''),
		hasInnovateAwardSubmissionForm: integer('hasInnovateAwardSubmissionForm', { mode: 'boolean' }).notNull().default(false),
		notebookDevelopmentStatus: text('notebookDevelopmentStatus', {
			enum: ['undetermined', 'not_submitted', 'developing', 'fully_developed', 'notebook_link_broken', 'turned_in']
		})
			.notNull()
			.default('undetermined'),
		absent: integer('absent', { mode: 'boolean' }).notNull().default(false)
	},
	(table) => [uniqueIndex('teams_number').on(table.number), index('teams_group').on(table.group)]
);

export const judgeGroups = sqliteTable('JudgeGroups', {
	id: text('id').primaryKey(),
	name: text('name').notNull()
});

export const judgeGroupsAssignedTeams = sqliteTable(
	'JudgeGroupsAssignedTeams',
	{
		order: integer('order').unique().notNull(),
		judgeGroupId: text('judgeGroupId')
			.references(() => judgeGroups.id, { onDelete: 'cascade' })
			.notNull(),
		teamId: text('teamId')
			.primaryKey()
			.references(() => teams.id, { onDelete: 'cascade' })
	},
	(table) => [index('assignment').on(table.judgeGroupId, table.teamId)]
);

export const judges = sqliteTable(
	'Judges',
	{
		id: text('id').primaryKey(),
		name: text('name').notNull(),
		groupId: text('groupId')
			.references(() => judgeGroups.id, { onDelete: 'cascade' })
			.notNull(),
		/** Always minted; enforced only when access control is enabled. */
		authToken: text('authToken').notNull()
	},
	(table) => [uniqueIndex('judges_authToken').on(table.authToken)]
);

export const engineeringNotebookRubrics = sqliteTable(
	'EngineeringNotebookRubrics',
	{
		id: text('id').primaryKey(),
		teamId: text('teamId')
			.references(() => teams.id, { onDelete: 'cascade' })
			.notNull(),
		judgeId: text('judgeId')
			.references(() => judges.id, { onDelete: 'cascade' })
			.notNull(),
		rubric: text('rubric', { mode: 'json' }).notNull(),
		notes: text('notes').notNull(),
		timestamp: integer('timestamp').notNull()
	},
	(table) => [
		index('engineering_notebook_rubrics_teamId').on(table.teamId),
		index('engineering_notebook_rubrics_judgeId').on(table.judgeId)
	]
);

export const teamInterviewRubrics = sqliteTable(
	'TeamInterviewRubrics',
	{
		id: text('id').primaryKey(),
		teamId: text('teamId')
			.references(() => teams.id, { onDelete: 'cascade' })
			.notNull(),
		judgeId: text('judgeId')
			.references(() => judges.id, { onDelete: 'cascade' })
			.notNull(),
		rubric: text('rubric', { mode: 'json' }).notNull(),
		notes: text('notes').notNull(),
		timestamp: integer('timestamp').notNull()
	},
	(table) => [index('team_interview_rubrics_teamId').on(table.teamId), index('team_interview_rubrics_judgeId').on(table.judgeId)]
);

export const teamInterviewNotes = sqliteTable(
	'TeamInterviewNotes',
	{
		id: text('id').primaryKey(),
		teamId: text('teamId')
			.references(() => teams.id, { onDelete: 'cascade' })
			.notNull(),
		judgeId: text('judgeId')
			.references(() => judges.id, { onDelete: 'cascade' })
			.notNull(),
		rows: text('rows', { mode: 'json' }).notNull(),
		timestamp: integer('timestamp').notNull()
	},
	(table) => [index('team_interview_notes_teamId').on(table.teamId), index('team_interview_notes_judgeId').on(table.judgeId)]
);

export const judgeGroupsSubmissionsCache = sqliteTable(
	'JudgeGroupsSubmissionsCache',
	{
		judgeGroupId: text('judgeGroupId')
			.references(() => judgeGroups.id, { onDelete: 'cascade' })
			.notNull(),
		teamId: text('teamId')
			.references(() => teams.id, { onDelete: 'cascade' })
			.notNull(),
		judgeId: text('judgeId')
			.references(() => judges.id, { onDelete: 'cascade' })
			.notNull(),
		timestamp: integer('timestamp').notNull(),
		enrId: text('enrId').references(() => engineeringNotebookRubrics.id, { onDelete: 'cascade' }),
		tiId: text('tiId').references(() => teamInterviewRubrics.id, { onDelete: 'cascade' }),
		tnId: text('tnId').references(() => teamInterviewNotes.id, { onDelete: 'cascade' }),
		score: integer('score') // optional for backward compatibility, added in 0.2.0
	},
	(table) => [
		primaryKey({ columns: [table.enrId, table.tiId, table.tnId] }),
		index('judge_groups_submissions_cache_judgeGroupId').on(table.judgeGroupId)
	]
);

export const judgeGroupsReviewedTeams = sqliteTable(
	'JudgeGroupsReviewedTeams',
	{
		judgeGroupId: text('judgeGroupId')
			.references(() => judgeGroups.id, { onDelete: 'cascade' })
			.notNull(),
		teamId: text('teamId')
			.references(() => teams.id, { onDelete: 'cascade' })
			.notNull()
	},
	(table) => [primaryKey({ columns: [table.judgeGroupId, table.teamId] })]
);

export const awardRankings = sqliteTable(
	'AwardRankings',
	{
		judgeGroupId: text('judgeGroupId')
			.references(() => judgeGroups.id, { onDelete: 'cascade' })
			.notNull(),
		awardName: text('awardName')
			.references(() => awards.name, { onDelete: 'cascade' })
			.notNull(),
		teamId: text('teamId')
			.references(() => teams.id, { onDelete: 'cascade' })
			.notNull(),
		ranking: integer('ranking').notNull()
	},
	(table) => [
		primaryKey({ columns: [table.judgeGroupId, table.awardName, table.teamId] }),
		index('award_rankings_judgeGroupId').on(table.judgeGroupId)
	]
);

export const finalAwardNominations = sqliteTable(
	'FinalAwardNominations',
	{
		awardName: text('awardName')
			.references(() => awards.name, { onDelete: 'cascade' })
			.notNull(),
		ranking: integer('ranking').notNull(), // start at 0
		teamId: text('teamId')
			.references(() => teams.id, { onDelete: 'cascade' })
			.notNull(),
		judgeGroupId: text('judgeGroupId').references(() => judgeGroups.id, { onDelete: 'cascade' })
	},
	(table) => [
		uniqueIndex('final_award_nominations_awardName_ranking').on(table.awardName, table.ranking),
		unique('final_award_nominations_awardName_teamId').on(table.awardName, table.teamId)
	]
);

export const awardNoWinners = sqliteTable('AwardNoWinners', {
	awardName: text('awardName')
		.primaryKey()
		.references(() => awards.name, { onDelete: 'cascade' })
		.notNull()
});

export const teamPhotos = sqliteTable(
	'TeamPhotos',
	{
		id: text('id').primaryKey(),
		teamId: text('teamId')
			.references(() => teams.id, { onDelete: 'cascade' })
			.notNull(),
		contentType: text('contentType').notNull(),
		byteSize: integer('byteSize').notNull(),
		createdAt: integer('createdAt', { mode: 'timestamp' }).notNull(),
		createdByDeviceId: text('createdByDeviceId').notNull(),
		createdByJudgeId: text('createdByJudgeId'),
		viewSecret: text('viewSecret').notNull()
	},
	(table) => [index('team_photos_teamId').on(table.teamId)]
);

/** One row per VEX resource. Rankings are shared by attendance and Excellence. */
export const robotEventsCache = sqliteTable('RobotEventsCache', {
	resource: text('resource', { enum: ['teams', 'rankings', 'skills', 'matches'] }).primaryKey(),
	payload: text('payload', { mode: 'json' }).$type<unknown[] | null>(),
	fetchedAt: integer('fetchedAt'),
	fetchingStarted: integer('fetchingStarted').notNull().default(0)
});

/**
 * Room secrets. One row per kind. Event setup does not read or write this table, and its rows are not sent to clients.
 * `content` stays recoverable: the Worker has to present a VEX Events API Token upstream.
 */
export const secretVault = sqliteTable('SecretVault', {
	type: text('type', { enum: ['robot_events_api_token'] }).primaryKey(),
	content: text('content').notNull()
});

/**
 * Bearer API keys. `id` is SHA-256 of the key id. The key id itself is not stored.
 * The list shows the first 8 hex characters of this hash. A tool hashes the key id from its token to get the same characters.
 */
export const apiKeys = sqliteTable('ApiKeys', {
	id: text('id').primaryKey(),
	name: text('name').notNull(),
	scopes: text('scopes', { mode: 'json' }).$type<string[]>().notNull(),
	createdAt: integer('createdAt', { mode: 'timestamp' }).notNull(),
	lastUsedAt: integer('lastUsedAt', { mode: 'timestamp' })
});

export const pendingPhotoUploads = sqliteTable('PendingPhotoUploads', {
	token: text('token').primaryKey(),
	photoId: text('photoId').notNull(),
	teamId: text('teamId')
		.references(() => teams.id, { onDelete: 'cascade' })
		.notNull(),
	contentType: text('contentType').notNull(),
	byteSize: integer('byteSize').notNull(),
	createdByDeviceId: text('createdByDeviceId').notNull(),
	createdByJudgeId: text('createdByJudgeId'),
	expiresAt: integer('expiresAt', { mode: 'timestamp' }).notNull()
});
