import { describe, expect, it } from 'vitest';
import {
	compareJudgeGuideVersions,
	isJudgeGuideVersionOlderThanLatest,
	JudgeGuideVersionSchema,
	LATEST_JUDGE_GUIDE_VERSION,
	resolveJudgeGuideVersion,
	rubricLayoutVersionForJudgeGuide,
	usesUpdatedJudgedAwardNotebookRules
} from './judge-guide';

describe('judge guide version', () => {
	it('accepts legacy pins and date pins', () => {
		expect(JudgeGuideVersionSchema.parse('1.0')).toBe('1.0');
		expect(JudgeGuideVersionSchema.parse('2.0')).toBe('2.0');
		expect(JudgeGuideVersionSchema.parse('2026.12.16')).toBe('2026.12.16');
		expect(JudgeGuideVersionSchema.parse('2027.01.01')).toBe('2027.01.01');
		expect(() => JudgeGuideVersionSchema.parse('3.0')).toThrow();
		expect(() => JudgeGuideVersionSchema.parse('2026-12-16')).toThrow();
	});

	it('resolves null and unknown values to 1.0', () => {
		expect(resolveJudgeGuideVersion(null)).toBe('1.0');
		expect(resolveJudgeGuideVersion(undefined)).toBe('1.0');
		expect(resolveJudgeGuideVersion('nope')).toBe('1.0');
		expect(resolveJudgeGuideVersion('2.0')).toBe('2.0');
		expect(resolveJudgeGuideVersion('2026.12.16')).toBe('2026.12.16');
	});

	it('orders 1.0 before 2.0 before date pins', () => {
		expect(compareJudgeGuideVersions('1.0', '2.0')).toBeLessThan(0);
		expect(compareJudgeGuideVersions('2.0', '2026.12.16')).toBeLessThan(0);
		expect(compareJudgeGuideVersions('2026.12.16', '2027.01.01')).toBeLessThan(0);
		expect(compareJudgeGuideVersions('2026.12.16', '2026.12.16')).toBe(0);
		expect(LATEST_JUDGE_GUIDE_VERSION).toBe('2026.12.16');
	});

	it('treats 1.0 and 2.0 as older than latest', () => {
		expect(isJudgeGuideVersionOlderThanLatest('1.0')).toBe(true);
		expect(isJudgeGuideVersionOlderThanLatest('2.0')).toBe(true);
		expect(isJudgeGuideVersionOlderThanLatest(null)).toBe(true);
		expect(isJudgeGuideVersionOlderThanLatest('2026.12.16')).toBe(false);
		expect(isJudgeGuideVersionOlderThanLatest('2027.01.01')).toBe(false);
	});

	it('applies updated notebook rules at 2026.12.16 and later', () => {
		expect(usesUpdatedJudgedAwardNotebookRules('1.0')).toBe(false);
		expect(usesUpdatedJudgedAwardNotebookRules('2.0')).toBe(false);
		expect(usesUpdatedJudgedAwardNotebookRules('2026.12.16')).toBe(true);
		expect(usesUpdatedJudgedAwardNotebookRules('2027.06.01')).toBe(true);
	});

	it('maps guide pins onto rubric layouts', () => {
		expect(rubricLayoutVersionForJudgeGuide('1.0')).toBe('1.0');
		expect(rubricLayoutVersionForJudgeGuide('2.0')).toBe('2.0');
		expect(rubricLayoutVersionForJudgeGuide('2026.12.16')).toBe('2.0');
		expect(rubricLayoutVersionForJudgeGuide(null)).toBe('1.0');
	});
});
