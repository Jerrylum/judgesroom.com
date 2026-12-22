import { z } from 'zod';

export const LEGACY_JUDGE_GUIDE_VERSIONS = ['1.0', '2.0'] as const;
export type LegacyJudgeGuideVersion = (typeof LEGACY_JUDGE_GUIDE_VERSIONS)[number];

/** Date pin matching the Award Requirements Quick Reference v1.5 release. */
export const JUDGE_GUIDE_NOTEBOOK_RULES_VERSION = '2026.12.16';

export const LATEST_JUDGE_GUIDE_VERSION = JUDGE_GUIDE_NOTEBOOK_RULES_VERSION;

const DATE_PIN_PATTERN = /^\d{4}\.\d{2}\.\d{2}$/;

export type JudgeGuideVersion = LegacyJudgeGuideVersion | (string & {});

export function isJudgeGuideVersion(value: string): value is JudgeGuideVersion {
	return value === '1.0' || value === '2.0' || DATE_PIN_PATTERN.test(value);
}

export const JudgeGuideVersionSchema = z.string().refine(isJudgeGuideVersion, {
	message: 'Judge guide version must be 1.0, 2.0, or a YYYY.MM.DD date pin'
});

/** Null / unknown room pins are treated as 1.0 (pre-migration rooms). */
export function resolveJudgeGuideVersion(value: string | null | undefined): JudgeGuideVersion {
	if (typeof value === 'string' && isJudgeGuideVersion(value)) return value;
	return '1.0';
}

function judgeGuideVersionSortKey(version: JudgeGuideVersion): string {
	if (version === '1.0') return '0000.00.00';
	if (version === '2.0') return '0000.00.01';
	return version;
}

/** Negative when `left` is older, positive when `left` is newer. */
export function compareJudgeGuideVersions(left: JudgeGuideVersion, right: JudgeGuideVersion): number {
	return judgeGuideVersionSortKey(left).localeCompare(judgeGuideVersionSortKey(right));
}

export function isJudgeGuideVersionOlderThanLatest(value: string | null | undefined): boolean {
	return compareJudgeGuideVersions(resolveJudgeGuideVersion(value), LATEST_JUDGE_GUIDE_VERSION) < 0;
}

/** Pins at or after 2026.12.16 use the Quick Reference v1.5 notebook rules. */
export function usesUpdatedJudgedAwardNotebookRules(value: string | null | undefined): boolean {
	return compareJudgeGuideVersions(resolveJudgeGuideVersion(value), JUDGE_GUIDE_NOTEBOOK_RULES_VERSION) >= 0;
}

/** Rubric payload layout stays 1.0 / 2.0 even when the room pin is a date. */
export function rubricLayoutVersionForJudgeGuide(value: string | null | undefined): '1.0' | '2.0' {
	return resolveJudgeGuideVersion(value) === '1.0' ? '1.0' : '2.0';
}
