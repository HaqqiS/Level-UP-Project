import type { ExerciseItem } from "@/components/features/exercises/types";
import type { WeeklySplitConfig } from "@/lib/ai/split-config";
import type { ExperienceLevel } from "@/lib/exercises/eligibility";

export type PlannedExerciseView = {
	id: string;
	order: number;
	sets: number;
	targetReps: number | null;
	targetSeconds: number | null;
	restSeconds: number;
	exercise: ExerciseItem;
};

export type DailyCheckinView = {
	id: string;
	energy: number;
	soreness: number;
	painAreas: string[];
	minutesAvailable: number;
	aiNote: string | null;
	fallbackUsed: boolean;
};

export type PlannedSessionView = {
	id: string;
	dayOfWeek: number;
	dateKey: string;
	focus: string;
	notes: string | null;
	isRest: boolean;
	isAdjusted: boolean;
	isPast: boolean;
	isLogged: boolean;
	isLocked: boolean;
	exercises: PlannedExerciseView[];
	dailyCheckin: DailyCheckinView | null;
};

export type WeeklyPlanViewData = {
	id: string;
	notes: string | null;
	fallbackUsed: boolean;
	splitConfig: WeeklySplitConfig;
	sessions: PlannedSessionView[];
};

export type PlanCustomizationContext = {
	profileSplitConfig: WeeklySplitConfig;
	trainingDays: number[];
	experienceLevel: ExperienceLevel;
	equipment: string[];
	injuries: string[];
	aiRegensRemainingToday: number;
	aiRegensLimitToday: number;
};
