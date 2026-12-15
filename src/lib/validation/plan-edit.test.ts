import { describe, expect, it } from "vitest";
import {
	CustomizeWeeklyPlanInputSchema,
	ManualExerciseInputSchema,
	UpdatePlannedSessionInputSchema,
	UpdateTrainingSplitPreferenceInputSchema,
} from "./plan-edit";

describe("CustomizeWeeklyPlanInputSchema", () => {
	it("accepts valid scope, splitConfig, and deduplicates trainingDays", () => {
		const parsed = CustomizeWeeklyPlanInputSchema.parse({
			splitConfig: { mode: "PRESET", preset: "PUSH_ONLY" },
			scope: "DEFAULT_AND_WEEK",
			trainingDays: [1, 3, 3, 5],
		});

		expect(parsed).toEqual({
			splitConfig: { mode: "PRESET", preset: "PUSH_ONLY" },
			scope: "DEFAULT_AND_WEEK",
			trainingDays: [1, 3, 5],
		});
	});

	it("accepts WEEK_ONLY without trainingDays and rejects invalid day counts", () => {
		expect(
			CustomizeWeeklyPlanInputSchema.safeParse({
				splitConfig: { mode: "PRESET", preset: "PPL" },
				scope: "WEEK_ONLY",
			}).success,
		).toBe(true);

		expect(
			CustomizeWeeklyPlanInputSchema.safeParse({
				splitConfig: { mode: "PRESET", preset: "PPL" },
				scope: "WEEK_ONLY",
				trainingDays: [],
			}).success,
		).toBe(false);

		expect(
			CustomizeWeeklyPlanInputSchema.safeParse({
				splitConfig: { mode: "PRESET", preset: "PPL" },
				scope: "WEEK_ONLY",
				trainingDays: [0, 1, 2, 3, 4, 5, 6],
			}).success,
		).toBe(false);

		expect(
			CustomizeWeeklyPlanInputSchema.safeParse({
				splitConfig: { mode: "PRESET", preset: "PPL" },
				scope: "INVALID_SCOPE",
			}).success,
		).toBe(false);
	});
});

describe("UpdateTrainingSplitPreferenceInputSchema", () => {
	it("defaults regenerateCurrentWeek to false", () => {
		const parsed = UpdateTrainingSplitPreferenceInputSchema.parse({
			splitConfig: { mode: "CUSTOM_PATTERNS", patterns: ["PUSH", "CORE"] },
		});
		expect(parsed.regenerateCurrentWeek).toBe(false);
	});

	it("accepts explicit regenerateCurrentWeek and trainingDays", () => {
		const parsed = UpdateTrainingSplitPreferenceInputSchema.parse({
			splitConfig: { mode: "PRESET", preset: "UPPER_LOWER" },
			trainingDays: [1, 2, 4, 5],
			regenerateCurrentWeek: true,
		});
		expect(parsed.regenerateCurrentWeek).toBe(true);
		expect(parsed.trainingDays).toEqual([1, 2, 4, 5]);
	});
});

describe("ManualExerciseInputSchema", () => {
	it("accepts rep-based or time-based exercises", () => {
		expect(
			ManualExerciseInputSchema.safeParse({
				exerciseId: "ex-1",
				sets: 3,
				targetReps: 10,
				targetSeconds: null,
				restSeconds: 60,
			}).success,
		).toBe(true);

		expect(
			ManualExerciseInputSchema.safeParse({
				exerciseId: "ex-2",
				sets: 4,
				targetReps: null,
				targetSeconds: 45,
				restSeconds: 90,
			}).success,
		).toBe(true);
	});

	it("rejects when both targetReps and targetSeconds are null", () => {
		const result = ManualExerciseInputSchema.safeParse({
			exerciseId: "ex-1",
			sets: 3,
			targetReps: null,
			targetSeconds: null,
			restSeconds: 60,
		});
		expect(result.success).toBe(false);
	});

	it("enforces numeric bounds on sets, reps, seconds, and rest", () => {
		expect(
			ManualExerciseInputSchema.safeParse({
				exerciseId: "ex-1",
				sets: 7,
				targetReps: 10,
				targetSeconds: null,
				restSeconds: 60,
			}).success,
		).toBe(false);

		expect(
			ManualExerciseInputSchema.safeParse({
				exerciseId: "ex-1",
				sets: 3,
				targetReps: 31,
				targetSeconds: null,
				restSeconds: 60,
			}).success,
		).toBe(false);

		expect(
			ManualExerciseInputSchema.safeParse({
				exerciseId: "ex-1",
				sets: 3,
				targetReps: null,
				targetSeconds: 5,
				restSeconds: 60,
			}).success,
		).toBe(false);

		expect(
			ManualExerciseInputSchema.safeParse({
				exerciseId: "ex-1",
				sets: 3,
				targetReps: 10,
				targetSeconds: null,
				restSeconds: 15,
			}).success,
		).toBe(false);
	});
});

describe("UpdatePlannedSessionInputSchema", () => {
	const validExercise = {
		exerciseId: "ex-1",
		sets: 3,
		targetReps: 8,
		targetSeconds: null,
		restSeconds: 60,
	};

	it("accepts active training sessions with 1..8 exercises and trims focus", () => {
		const parsed = UpdatePlannedSessionInputSchema.parse({
			plannedSessionId: "sess-1",
			focus: "  Push Strength  ",
			isRest: false,
			exercises: [validExercise],
		});
		expect(parsed.focus).toBe("Push Strength");
	});

	it("rejects active training sessions with 0 exercises", () => {
		expect(
			UpdatePlannedSessionInputSchema.safeParse({
				plannedSessionId: "sess-1",
				focus: "Push Strength",
				isRest: false,
				exercises: [],
			}).success,
		).toBe(false);
	});

	it("accepts rest sessions with empty exercises array", () => {
		expect(
			UpdatePlannedSessionInputSchema.safeParse({
				plannedSessionId: "sess-1",
				focus: "Rest & Recovery",
				isRest: true,
				exercises: [],
			}).success,
		).toBe(true);
	});

	it("rejects more than 8 exercises or empty focus", () => {
		expect(
			UpdatePlannedSessionInputSchema.safeParse({
				plannedSessionId: "sess-1",
				focus: "Too Many",
				isRest: false,
				exercises: Array.from({ length: 9 }, () => validExercise),
			}).success,
		).toBe(false);

		expect(
			UpdatePlannedSessionInputSchema.safeParse({
				plannedSessionId: "sess-1",
				focus: "   ",
				isRest: true,
				exercises: [],
			}).success,
		).toBe(false);
	});
});
