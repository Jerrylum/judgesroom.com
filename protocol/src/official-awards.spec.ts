import { describe, expect, it } from 'vitest';
import type { Award } from './award';
import { getEventGrades } from './event';
import {
	collapseAwardsForApi,
	expandExcellenceOrDesignAward,
	getOfficialAwardTemplates,
	isGradeSpecificExcellenceOrDesign,
	isOfficialAwardName
} from './official-awards';

describe('event grades', () => {
	it('returns the grades for each program and grade level', () => {
		expect(getEventGrades('VIQRC', 'Blended')).toEqual(['Elementary School', 'Middle School']);
		expect(getEventGrades('V5RC', 'Blended')).toEqual(['Middle School', 'High School']);
		expect(getEventGrades('V5RC', 'HS Only')).toEqual(['High School']);
		expect(getEventGrades('VURC', 'College Only')).toEqual(['College']);
	});
});

describe('official award templates', () => {
	it('hides grade-specific Excellence and Design on a single-grade event', () => {
		const awards = getOfficialAwardTemplates('V5RC', ['High School'], '2.0');
		expect(awards.some((award) => award.name === 'Excellence Award')).toBe(true);
		expect(awards.some((award) => award.name === 'Excellence Award - High School')).toBe(false);
		expect(awards.some((award) => award.name === 'Create Award')).toBe(true);
		expect(awards.find((award) => award.name === 'Create Award')?.acceptedGrades).toEqual([
			'Middle School',
			'High School',
			'College'
		]);
	});

	it('includes grade-specific Excellence and Design on a blended event', () => {
		const awards = getOfficialAwardTemplates('V5RC', ['Middle School', 'High School'], '2.0');
		expect(awards.some((award) => award.name === 'Excellence Award - High School')).toBe(true);
		expect(awards.some((award) => award.name === 'Excellence Award - Middle School')).toBe(true);
		expect(isOfficialAwardName('V5RC', ['Middle School', 'High School'], 'Tournament Champions')).toBe(true);
		expect(isOfficialAwardName('VIQRC', ['Middle School'], 'Tournament Champions')).toBe(false);
	});
});

describe('Excellence and Design translation', () => {
	it('expands blended winnersCount 2 into grade-specific rows', () => {
		expect(expandExcellenceOrDesignAward('excellence', 2, 'V5RC', 'Blended', '2.0').map((award) => award.name)).toEqual([
			'Excellence Award - High School',
			'Excellence Award - Middle School'
		]);
		expect(expandExcellenceOrDesignAward('design', 1, 'V5RC', 'Blended', '2.0').map((award) => award.name)).toEqual(['Design Award']);
	});

	it('collapses stored grade-specific rows into winnersCount 2', () => {
		const stored: Award[] = [
			{
				name: 'Excellence Award - High School',
				type: 'judged',
				acceptedGrades: ['High School'],
				winnersCount: 1,
				requireNotebook: true,
				requireTeamInterview: true
			},
			{
				name: 'Excellence Award - Middle School',
				type: 'judged',
				acceptedGrades: ['Middle School'],
				winnersCount: 1,
				requireNotebook: true,
				requireTeamInterview: true
			},
			{
				name: 'Design Award',
				type: 'judged',
				acceptedGrades: ['Elementary School', 'Middle School', 'High School', 'College'],
				winnersCount: 1,
				requireNotebook: true,
				requireTeamInterview: true
			}
		];

		expect(collapseAwardsForApi(stored, 'V5RC', 'Blended', '2.0')).toEqual([
			{
				name: 'Excellence Award',
				type: 'judged',
				acceptedGrades: ['Middle School', 'High School'],
				winnersCount: 2,
				requireNotebook: true,
				requireTeamInterview: true
			},
			stored[2]
		]);
		expect(isGradeSpecificExcellenceOrDesign('Excellence Award - Middle School')).toBe(true);
		expect(isGradeSpecificExcellenceOrDesign('Excellence Award')).toBe(false);
	});
});

describe('notebook requirements by judge guide version', () => {
	it('keeps scored-notebook flags on 2.0 rooms', () => {
		const awards = getOfficialAwardTemplates('V5RC', ['High School'], '2.0');
		expect(awards.find((award) => award.name === 'Think Award')?.requireNotebook).toBe(true);
		expect(awards.find((award) => award.name === 'Amaze Award')?.requireNotebook).toBe(true);
		expect(awards.find((award) => award.name === 'Build Award')?.requireNotebook).toBe(true);
		expect(awards.find((award) => award.name === 'Create Award')?.requireNotebook).toBe(true);
		expect(awards.find((award) => award.name === 'Excellence Award')?.requireNotebook).toBe(true);
		expect(awards.find((award) => award.name === 'Judges Award')?.requireNotebook).toBe(false);
	});

	it('requires notebooks only for Excellence, Design, and Innovate from 2026.12.16', () => {
		const awards = getOfficialAwardTemplates('V5RC', ['High School'], '2026.12.16');
		expect(awards.find((award) => award.name === 'Excellence Award')?.requireNotebook).toBe(true);
		expect(awards.find((award) => award.name === 'Design Award')?.requireNotebook).toBe(true);
		expect(awards.find((award) => award.name === 'Innovate Award')?.requireNotebook).toBe(true);
		expect(awards.find((award) => award.name === 'Think Award')?.requireNotebook).toBe(false);
		expect(awards.find((award) => award.name === 'Amaze Award')?.requireNotebook).toBe(false);
		expect(awards.find((award) => award.name === 'Build Award')?.requireNotebook).toBe(false);
		expect(awards.find((award) => award.name === 'Create Award')?.requireNotebook).toBe(false);
		expect(awards.find((award) => award.name === 'Judges Award')?.requireNotebook).toBe(false);
		expect(awards.find((award) => award.name === 'Inspire Award')?.requireNotebook).toBe(false);
	});
});
