import type { Program, Grade } from '@judgesroom.com/protocol/src/award';
import { getEventGrades, type EventGradeLevel } from '@judgesroom.com/protocol/src/event';

export interface EventGradeLevelOptions {
	value: EventGradeLevel;
	label: string;
	grades: Grade[];
}

export function isCompetitionSetupReady(eventName: string, robotEventsEventId: number | null, teamCount: number): boolean {
	const trimmed = eventName.trim();
	return trimmed.length > 0 && eventName === trimmed && eventName.length <= 200 && (robotEventsEventId !== null || teamCount > 0);
}

export function getEventGradeLevelOptions(program: Program): EventGradeLevelOptions[] {
	switch (program) {
		case 'VIQRC':
			return [
				{
					value: 'ES Only',
					label: 'Elementary School Only',
					grades: getEventGrades(program, 'ES Only')
				},
				{ value: 'MS Only', label: 'Middle School Only', grades: getEventGrades(program, 'MS Only') },
				{
					value: 'Blended',
					label: 'Blended (ES & MS)',
					grades: getEventGrades(program, 'Blended')
				}
			];
		case 'V5RC':
			return [
				{ value: 'MS Only', label: 'Middle School Only', grades: getEventGrades(program, 'MS Only') },
				{ value: 'HS Only', label: 'High School Only', grades: getEventGrades(program, 'HS Only') },
				{
					value: 'Blended',
					label: 'Blended (MS & HS)',
					grades: getEventGrades(program, 'Blended')
				}
			];
		case 'VURC':
			return [{ value: 'College Only', label: 'College Only', grades: getEventGrades(program, 'College Only') }];
		default:
			return [];
	}
}
