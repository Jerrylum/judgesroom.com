import {
	type Award,
	type AwardType,
	type Grade,
	type Program,
	isDesignAward,
	isExcellenceAward
} from './award';
import { getEventGrades, type EventGradeLevel } from './event';
import { usesUpdatedJudgedAwardNotebookRules, type JudgeGuideVersion } from './judge-guide';

/** Official award template used by Event Settings and the room awards API. */
export type OfficialAwardTemplate = {
	name: string;
	possiblePrograms: Program[];
	type: AwardType;
	acceptedGrades: Grade[];
	winnersCount: number;
	requireNotebook: boolean;
	requireTeamInterview: boolean;
	isSelected: boolean;
};

const OFFICIAL_AWARD_TEMPLATES: OfficialAwardTemplate[] = [
	{
		name: 'Tournament Champions',
		possiblePrograms: ['V5RC', 'VURC'],
		type: 'performance',
		acceptedGrades: ['Middle School', 'High School', 'College'],
		winnersCount: 2,
		requireNotebook: false,
		requireTeamInterview: false,
		isSelected: true
	},
	{
		name: 'Tournament Finalists',
		possiblePrograms: ['V5RC', 'VURC'],
		type: 'performance',
		acceptedGrades: ['Middle School', 'High School', 'College'],
		winnersCount: 2,
		requireNotebook: false,
		requireTeamInterview: false,
		isSelected: true
	},
	{
		name: 'Tournament Semifinalists',
		possiblePrograms: ['V5RC', 'VURC'],
		type: 'performance',
		acceptedGrades: ['Middle School', 'High School', 'College'],
		winnersCount: 4,
		requireNotebook: false,
		requireTeamInterview: false,
		isSelected: false
	},
	{
		name: 'Tournament Quartnerfinalists',
		possiblePrograms: ['V5RC', 'VURC'],
		type: 'performance',
		acceptedGrades: ['Middle School', 'High School', 'College'],
		winnersCount: 8,
		requireNotebook: false,
		requireTeamInterview: false,
		isSelected: false
	},
	{
		name: 'Teamwork Champion Award',
		possiblePrograms: ['VIQRC'],
		type: 'performance',
		acceptedGrades: ['Elementary School', 'Middle School'],
		winnersCount: 2,
		requireNotebook: false,
		requireTeamInterview: false,
		isSelected: true
	},
	{
		name: 'Teamwork 2nd Place Award',
		possiblePrograms: ['VIQRC'],
		type: 'performance',
		acceptedGrades: ['Elementary School', 'Middle School'],
		winnersCount: 2,
		requireNotebook: false,
		requireTeamInterview: false,
		isSelected: true
	},
	{
		name: 'Teamwork 3rd Place Award',
		possiblePrograms: ['VIQRC'],
		type: 'performance',
		acceptedGrades: ['Elementary School', 'Middle School'],
		winnersCount: 2,
		requireNotebook: false,
		requireTeamInterview: false,
		isSelected: true
	},
	{
		name: 'Teamwork 4rd Place Award',
		possiblePrograms: ['VIQRC'],
		type: 'performance',
		acceptedGrades: ['Elementary School', 'Middle School'],
		winnersCount: 2,
		requireNotebook: false,
		requireTeamInterview: false,
		isSelected: false
	},
	{
		name: 'Teamwork 5rd Place Award',
		possiblePrograms: ['VIQRC'],
		type: 'performance',
		acceptedGrades: ['Elementary School', 'Middle School'],
		winnersCount: 2,
		requireNotebook: false,
		requireTeamInterview: false,
		isSelected: false
	},
	{
		name: 'Robot Skills Champion',
		possiblePrograms: ['VIQRC', 'V5RC', 'VURC'],
		type: 'performance',
		acceptedGrades: ['Elementary School', 'Middle School'],
		winnersCount: 1,
		requireNotebook: false,
		requireTeamInterview: false,
		isSelected: true
	},
	{
		name: 'Robot Skills 2nd Place',
		possiblePrograms: ['VIQRC', 'V5RC', 'VURC'],
		type: 'performance',
		acceptedGrades: ['Elementary School', 'Middle School'],
		winnersCount: 1,
		requireNotebook: false,
		requireTeamInterview: false,
		isSelected: false
	},
	{
		name: 'Robot Skills 3rd Place',
		possiblePrograms: ['VIQRC', 'V5RC', 'VURC'],
		type: 'performance',
		acceptedGrades: ['Elementary School', 'Middle School'],
		winnersCount: 1,
		requireNotebook: false,
		requireTeamInterview: false,
		isSelected: false
	},
	{
		name: 'Excellence Award',
		possiblePrograms: ['VIQRC', 'V5RC', 'VURC'],
		type: 'judged',
		acceptedGrades: ['Elementary School', 'Middle School', 'High School', 'College'],
		winnersCount: 1,
		requireNotebook: true,
		requireTeamInterview: true,
		isSelected: true
	},
	{
		name: 'Excellence Award - High School',
		possiblePrograms: ['V5RC'],
		type: 'judged',
		acceptedGrades: ['High School'],
		winnersCount: 1,
		requireNotebook: true,
		requireTeamInterview: true,
		isSelected: false
	},
	{
		name: 'Excellence Award - Middle School',
		possiblePrograms: ['VIQRC', 'V5RC'],
		type: 'judged',
		acceptedGrades: ['Middle School'],
		winnersCount: 1,
		requireNotebook: true,
		requireTeamInterview: true,
		isSelected: false
	},
	{
		name: 'Excellence Award - Elementary School',
		possiblePrograms: ['VIQRC'],
		type: 'judged',
		acceptedGrades: ['Elementary School'],
		winnersCount: 1,
		requireNotebook: true,
		requireTeamInterview: true,
		isSelected: false
	},
	{
		name: 'Design Award',
		possiblePrograms: ['VIQRC', 'V5RC', 'VURC'],
		type: 'judged',
		acceptedGrades: ['Elementary School', 'Middle School', 'High School', 'College'],
		winnersCount: 1,
		requireNotebook: true,
		requireTeamInterview: true,
		isSelected: true
	},
	{
		name: 'Design Award - High School',
		possiblePrograms: ['V5RC'],
		type: 'judged',
		acceptedGrades: ['High School'],
		winnersCount: 1,
		requireNotebook: true,
		requireTeamInterview: true,
		isSelected: false
	},
	{
		name: 'Design Award - Middle School',
		possiblePrograms: ['VIQRC', 'V5RC'],
		type: 'judged',
		acceptedGrades: ['Middle School'],
		winnersCount: 1,
		requireNotebook: true,
		requireTeamInterview: true,
		isSelected: false
	},
	{
		name: 'Design Award - Elementary School',
		possiblePrograms: ['VIQRC'],
		type: 'judged',
		acceptedGrades: ['Elementary School'],
		winnersCount: 1,
		requireNotebook: true,
		requireTeamInterview: true,
		isSelected: false
	},
	{
		name: 'Innovate Award',
		possiblePrograms: ['VIQRC', 'V5RC', 'VURC'],
		type: 'judged',
		acceptedGrades: ['Elementary School', 'Middle School', 'High School', 'College'],
		winnersCount: 1,
		requireNotebook: true,
		requireTeamInterview: true,
		isSelected: false
	},
	{
		name: 'Think Award',
		possiblePrograms: ['VIQRC', 'V5RC', 'VURC'],
		type: 'judged',
		acceptedGrades: ['Elementary School', 'Middle School', 'High School', 'College'],
		winnersCount: 1,
		requireNotebook: true,
		requireTeamInterview: true,
		isSelected: false
	},
	{
		name: 'Amaze Award',
		possiblePrograms: ['VIQRC', 'V5RC', 'VURC'],
		type: 'judged',
		acceptedGrades: ['Elementary School', 'Middle School', 'High School', 'College'],
		winnersCount: 1,
		requireNotebook: true,
		requireTeamInterview: true,
		isSelected: false
	},
	{
		name: 'Build Award',
		possiblePrograms: ['VIQRC', 'V5RC', 'VURC'],
		type: 'judged',
		acceptedGrades: ['Elementary School', 'Middle School', 'High School', 'College'],
		winnersCount: 1,
		requireNotebook: true,
		requireTeamInterview: true,
		isSelected: false
	},
	{
		name: 'Create Award',
		possiblePrograms: ['VIQRC'],
		type: 'judged',
		acceptedGrades: ['Elementary School', 'Middle School'],
		winnersCount: 1,
		requireNotebook: true,
		requireTeamInterview: true,
		isSelected: false
	},
	{
		name: 'Create Award',
		possiblePrograms: ['V5RC', 'VURC'],
		type: 'judged',
		acceptedGrades: ['Middle School', 'High School', 'College'],
		winnersCount: 1,
		requireNotebook: true,
		requireTeamInterview: true,
		isSelected: false
	},
	{
		name: 'Judges Award',
		possiblePrograms: ['VIQRC', 'V5RC', 'VURC'],
		type: 'judged',
		acceptedGrades: ['Elementary School', 'Middle School', 'High School', 'College'],
		winnersCount: 1,
		requireNotebook: false,
		requireTeamInterview: true,
		isSelected: true
	},
	{
		name: 'Inspire Award',
		possiblePrograms: ['VIQRC', 'V5RC', 'VURC'],
		type: 'judged',
		acceptedGrades: ['Elementary School', 'Middle School', 'High School', 'College'],
		winnersCount: 1,
		requireNotebook: false,
		requireTeamInterview: true,
		isSelected: false
	},
	{
		name: 'Sportsmanship Award',
		possiblePrograms: ['VIQRC', 'V5RC', 'VURC'],
		type: 'volunteer_nominated',
		acceptedGrades: ['Elementary School', 'Middle School', 'High School', 'College'],
		winnersCount: 1,
		requireNotebook: false,
		requireTeamInterview: false,
		isSelected: false
	},
	{
		name: 'Energy Award',
		possiblePrograms: ['VIQRC', 'V5RC', 'VURC'],
		type: 'volunteer_nominated',
		acceptedGrades: ['Elementary School', 'Middle School', 'High School', 'College'],
		winnersCount: 1,
		requireNotebook: false,
		requireTeamInterview: false,
		isSelected: false
	}
];

function isAvailableOfficialAward(template: OfficialAwardTemplate, program: Program, possibleGrades: Grade[]): boolean {
	return (
		template.possiblePrograms.includes(program) &&
		template.acceptedGrades.some((grade) => possibleGrades.includes(grade)) &&
		!(possibleGrades.length === 1 && template.acceptedGrades.length === 1)
	);
}

function officialJudgedAwardRequiresFullyDevelopedNotebook(name: string): boolean {
	return isExcellenceAward(name) || isDesignAward(name) || name === 'Innovate Award';
}

function requireNotebookForGuide(template: OfficialAwardTemplate, judgeGuideVersion: JudgeGuideVersion): boolean {
	if (!usesUpdatedJudgedAwardNotebookRules(judgeGuideVersion) || template.type !== 'judged') {
		return template.requireNotebook;
	}
	return officialJudgedAwardRequiresFullyDevelopedNotebook(template.name);
}

/** Official awards available for this program and grade list, in Event Settings order. */
export function getOfficialAwardTemplates(
	program: Program,
	possibleGrades: Grade[],
	judgeGuideVersion: JudgeGuideVersion
): OfficialAwardTemplate[] {
	return OFFICIAL_AWARD_TEMPLATES.filter((template) => isAvailableOfficialAward(template, program, possibleGrades)).map(
		(template) => ({
			...template,
			possiblePrograms: [...template.possiblePrograms],
			acceptedGrades: [...template.acceptedGrades],
			requireNotebook: requireNotebookForGuide(template, judgeGuideVersion)
		})
	);
}

export function findOfficialAwardTemplate(
	program: Program,
	possibleGrades: Grade[],
	name: string,
	judgeGuideVersion: JudgeGuideVersion
): OfficialAwardTemplate | undefined {
	return getOfficialAwardTemplates(program, possibleGrades, judgeGuideVersion).find((template) => template.name === name);
}

export function isOfficialAwardName(program: Program, possibleGrades: Grade[], name: string): boolean {
	return OFFICIAL_AWARD_TEMPLATES.some(
		(template) => template.name === name && isAvailableOfficialAward(template, program, possibleGrades)
	);
}

export function isGradeSpecificExcellenceOrDesign(name: string): boolean {
	return (isExcellenceAward(name) && name !== 'Excellence Award') || (isDesignAward(name) && name !== 'Design Award');
}

export function officialAwardFromTemplate(template: OfficialAwardTemplate, winnersCount: number): Award {
	return {
		name: template.name,
		type: template.type,
		acceptedGrades: [...template.acceptedGrades],
		winnersCount,
		requireNotebook: template.requireNotebook,
		requireTeamInterview: template.requireTeamInterview
	};
}

function gradeSpecificAwards(
	program: Program,
	possibleGrades: Grade[],
	kind: 'excellence' | 'design',
	judgeGuideVersion: JudgeGuideVersion
): OfficialAwardTemplate[] {
	return getOfficialAwardTemplates(program, possibleGrades, judgeGuideVersion).filter((template) =>
		kind === 'excellence'
			? isExcellenceAward(template.name) && template.name !== 'Excellence Award'
			: isDesignAward(template.name) && template.name !== 'Design Award'
	);
}

/** Stored Excellence or Design rows for the API winnersCount. */
export function expandExcellenceOrDesignAward(
	kind: 'excellence' | 'design',
	winnersCount: number,
	program: Program,
	eventGradeLevel: EventGradeLevel,
	judgeGuideVersion: JudgeGuideVersion
): Award[] {
	const possibleGrades = getEventGrades(program, eventGradeLevel);
	const genericName = kind === 'excellence' ? 'Excellence Award' : 'Design Award';
	if (winnersCount === 1) {
		const template = findOfficialAwardTemplate(program, possibleGrades, genericName, judgeGuideVersion);
		if (!template) {
			return [];
		}
		return [officialAwardFromTemplate(template, 1)];
	}

	return gradeSpecificAwards(program, possibleGrades, kind, judgeGuideVersion).map((template) =>
		officialAwardFromTemplate(template, 1)
	);
}

function collapsedExcellenceOrDesign(
	kind: 'excellence' | 'design',
	winnersCount: 1 | 2,
	program: Program,
	eventGradeLevel: EventGradeLevel,
	judgeGuideVersion: JudgeGuideVersion
): Award | null {
	const possibleGrades = getEventGrades(program, eventGradeLevel);
	const genericName = kind === 'excellence' ? 'Excellence Award' : 'Design Award';
	const template = findOfficialAwardTemplate(program, possibleGrades, genericName, judgeGuideVersion);
	if (!template) {
		return null;
	}
	if (winnersCount === 1) {
		return officialAwardFromTemplate(template, 1);
	}
	return {
		...officialAwardFromTemplate(template, 2),
		acceptedGrades: [...possibleGrades]
	};
}

/**
 * Collapse stored grade-specific Excellence and Design rows into the API names.
 * A stored generic award wins when both generic and grade-specific rows exist.
 */
export function collapseAwardsForApi(
	stored: readonly Award[],
	program: Program,
	eventGradeLevel: EventGradeLevel,
	judgeGuideVersion: JudgeGuideVersion
): Award[] {
	const collapsed: Award[] = [];
	let excellenceEmitted = false;
	let designEmitted = false;

	const hasGenericExcellence = stored.some((award) => award.name === 'Excellence Award');
	const hasGradeExcellence = stored.some((award) => isExcellenceAward(award.name) && award.name !== 'Excellence Award');
	const hasGenericDesign = stored.some((award) => award.name === 'Design Award');
	const hasGradeDesign = stored.some((award) => isDesignAward(award.name) && award.name !== 'Design Award');

	for (const award of stored) {
		if (isExcellenceAward(award.name)) {
			if (excellenceEmitted) {
				continue;
			}
			if (hasGenericExcellence) {
				const generic = stored.find((item) => item.name === 'Excellence Award');
				if (generic) {
					collapsed.push(generic);
				}
			} else if (hasGradeExcellence) {
				const apiAward = collapsedExcellenceOrDesign('excellence', 2, program, eventGradeLevel, judgeGuideVersion);
				if (apiAward) {
					collapsed.push(apiAward);
				}
			}
			excellenceEmitted = true;
			continue;
		}

		if (isDesignAward(award.name)) {
			if (designEmitted) {
				continue;
			}
			if (hasGenericDesign) {
				const generic = stored.find((item) => item.name === 'Design Award');
				if (generic) {
					collapsed.push(generic);
				}
			} else if (hasGradeDesign) {
				const apiAward = collapsedExcellenceOrDesign('design', 2, program, eventGradeLevel, judgeGuideVersion);
				if (apiAward) {
					collapsed.push(apiAward);
				}
			}
			designEmitted = true;
			continue;
		}

		collapsed.push(award);
	}

	return collapsed;
}

export function categorizeAwards(awards: readonly Award[]): {
	performance_awards: Award[];
	judged_awards: Award[];
	volunteer_nominated_awards: Award[];
} {
	return {
		performance_awards: awards.filter((award) => award.type === 'performance'),
		judged_awards: awards.filter((award) => award.type === 'judged'),
		volunteer_nominated_awards: awards.filter((award) => award.type === 'volunteer_nominated')
	};
}
