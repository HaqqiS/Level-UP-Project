import { describe, expect, it } from "vitest";
import {
	buildFallbackWeeklyPlan,
	computeSessionVolume,
	computeWeeklyVolume,
	enforceDailyAdjustmentBounds,
	enforceWeeklySafetyBounds,
	type PlanExerciseMeta,
} from "./plan-safety";

const exercises: PlanExerciseMeta[] = [
	{
		id: "push-1",
		name: "Wall Push-up",
		pattern: "PUSH",
		difficulty: 1,
		equipment: ["none"],
		measure: "REPS",
		contraindications: ["wrist"],
		status: "VERIFIED",
		progressionNextId: "push-2",
	},
	{
		id: "push-2",
		name: "Incline Push-up",
		pattern: "PUSH",
		difficulty: 2,
		equipment: ["none"],
		measure: "REPS",
		contraindications: ["wrist"],
		status: "VERIFIED",
		progressionNextId: "push-3",
	},
	{
		id: "push-3",
		name: "Knee Push-up",
		pattern: "PUSH",
		difficulty: 3,
		equipment: ["none"],
		measure: "REPS",
		contraindications: ["wrist"],
		status: "VERIFIED",
		progressionNextId: "push-4",
	},
	{
		id: "push-4",
		name: "Standard Push-up",
		pattern: "PUSH",
		difficulty: 4,
		equipment: ["none"],
		measure: "REPS",
		contraindications: ["wrist"],
		status: "VERIFIED",
		progressionNextId: null,
	},
	{
		id: "legs-1",
		name: "Bodyweight Squat",
		pattern: "LEGS",
		difficulty: 2,
		equipment: ["none"],
		measure: "REPS",
		contraindications: ["knee"],
		status: "VERIFIED",
		progressionNextId: null,
	},
	{
		id: "core-1",
		name: "Dead Bug",
		pattern: "CORE",
		difficulty: 1,
		equipment: ["none"],
		measure: "REPS",
		contraindications: [],
		status: "VERIFIED",
		progressionNextId: null,
	},
	{
		id: "pull-1",
		name: "Dead Hang",
		pattern: "PULL",
		difficulty: 1,
		equipment: ["pullup_bar"],
		measure: "SECONDS",
		contraindications: ["shoulder"],
		status: "VERIFIED",
		progressionNextId: null,
	},
];

const profile = {
	experienceLevel: "INTERMEDIATE" as const,
	trainingDays: [1, 3, 5],
	sessionMinutes: 30,
	goals: ["strength"],
};

describe("enforceWeeklySafetyBounds", () => {
	it("produces 7 days with rest days outside trainingDays and rejects unknown IDs", () => {
		const plan = enforceWeeklySafetyBounds({
			aiPlan: {
				notes: "Week 1",
				sessions: [
					{
						dayOfWeek: 1,
						focus: "Push",
						exercises: [
							{
								exerciseId: "unknown-id",
								sets: 3,
								targetReps: 10,
								restSeconds: 60,
							},
							{
								exerciseId: "push-2",
								sets: 3,
								targetReps: 10,
								restSeconds: 60,
							},
						],
					},
					{
						// Even if AI returns a session on a rest day, it must become isRest: true
						dayOfWeek: 2,
						focus: "Sneaky Day",
						exercises: [
							{
								exerciseId: "legs-1",
								sets: 3,
								targetReps: 10,
								restSeconds: 60,
							},
						],
					},
				],
			},
			profile,
			eligibleExercises: exercises,
			allExercises: exercises,
		});

		expect(plan.sessions).toHaveLength(7);
		const mon = plan.sessions.find((s) => s.dayOfWeek === 1);
		const tue = plan.sessions.find((s) => s.dayOfWeek === 2);
		const wed = plan.sessions.find((s) => s.dayOfWeek === 3);

		expect(mon?.isRest).toBe(false);
		expect(mon?.exercises.map((e) => e.exerciseId)).toEqual(["push-2"]);
		expect(tue?.isRest).toBe(true);
		expect(tue?.exercises).toHaveLength(0);
		// Missing training day (Wed) is filled via rule-based fallback
		expect(wed?.isRest).toBe(false);
		expect(wed?.exercises.length).toBeGreaterThan(0);
	});

	it("clamps progression jumps to at most 1 step over previous week", () => {
		const plan = enforceWeeklySafetyBounds({
			aiPlan: {
				notes: "Week 2",
				sessions: [
					{
						dayOfWeek: 1,
						focus: "Push",
						exercises: [
							// Jumping from push-1 straight to push-4 should clamp to push-2
							{ exerciseId: "push-4", sets: 3, targetReps: 8, restSeconds: 60 },
						],
					},
				],
			},
			profile,
			eligibleExercises: exercises,
			allExercises: exercises,
			previousWeekExerciseIds: new Set(["push-1"]),
		});

		const mon = plan.sessions.find((s) => s.dayOfWeek === 1);
		expect(mon?.exercises[0]?.exerciseId).toBe("push-2");
	});

	it("caps weekly volume growth at +10% over previous week", () => {
		const plan = enforceWeeklySafetyBounds({
			aiPlan: {
				notes: "High volume attempt",
				sessions: [1, 3, 5].map((dayOfWeek) => ({
					dayOfWeek,
					focus: "Push & Legs",
					exercises: [
						{ exerciseId: "push-2", sets: 5, targetReps: 20, restSeconds: 60 },
						{ exerciseId: "legs-1", sets: 5, targetReps: 20, restSeconds: 60 },
					],
				})),
			},
			profile,
			eligibleExercises: exercises,
			allExercises: exercises,
			previousWeekVolume: 100,
		});

		expect(computeWeeklyVolume(plan.sessions)).toBeLessThanOrEqual(110);
	});
});

describe("buildFallbackWeeklyPlan", () => {
	it("builds a valid 7-day plan using only eligible exercises", () => {
		const plan = buildFallbackWeeklyPlan({
			profile,
			eligibleExercises: exercises,
			allExercises: exercises,
			previousWeekVolume: 80,
		});
		expect(plan.sessions).toHaveLength(7);
		expect(plan.sessions.filter((s) => !s.isRest)).toHaveLength(3);
		expect(computeWeeklyVolume(plan.sessions)).toBeLessThanOrEqual(88);
	});

	it("prioritizes level 1 exercises and gentle volume for NONE (never trained) users", () => {
		const noneEligible = exercises.filter((e) => e.difficulty <= 2);
		const plan = buildFallbackWeeklyPlan({
			profile: {
				experienceLevel: "NONE",
				trainingDays: [1, 3, 5],
				sessionMinutes: 30,
				goals: ["strength"],
			},
			eligibleExercises: noneEligible,
			allExercises: exercises,
		});

		const trainingSessions = plan.sessions.filter((s) => !s.isRest);
		expect(trainingSessions).toHaveLength(3);
		const mon = trainingSessions[0];
		// Push day should pick Wall Push-up (difficulty 1) over Incline Push-up (difficulty 2)
		expect(mon.exercises[0]?.exerciseId).toBe("push-1");
		expect(mon.exercises[0]?.sets).toBe(2);
		expect(mon.exercises[0]?.targetReps).toBe(6);
		expect(mon.exercises[0]?.restSeconds).toBe(75);
	});

	it("respects PUSH_ONLY split with strict PUSH exercises, no in-session duplicates, and varied order", () => {
		const byId = new Map(exercises.map((e) => [e.id, e]));
		const plan = buildFallbackWeeklyPlan({
			profile: {
				...profile,
				splitConfig: { mode: "PRESET", preset: "PUSH_ONLY" },
			},
			eligibleExercises: exercises,
			allExercises: exercises,
		});

		const trainingSessions = plan.sessions.filter((s) => !s.isRest);
		expect(trainingSessions).toHaveLength(3);
		for (const session of trainingSessions) {
			expect(session.focus).toBe("Push Focus");
			expect(session.exercises.length).toBeGreaterThanOrEqual(2);
			const ids = session.exercises.map((e) => e.exerciseId);
			expect(new Set(ids).size).toBe(ids.length);
			for (const id of ids) {
				expect(byId.get(id)?.pattern).toBe("PUSH");
			}
		}
		// Order varies across days when multiple PUSH exercises are available
		expect(trainingSessions[0].exercises[0]?.exerciseId).not.toBe(
			trainingSessions[1].exercises[0]?.exerciseId,
		);
	});

	it("respects PPL and PER_DAY splits and only falls back broadly if matching pool is empty", () => {
		const byId = new Map(exercises.map((e) => [e.id, e]));
		const pplPlan = buildFallbackWeeklyPlan({
			profile: {
				...profile,
				splitConfig: { mode: "PRESET", preset: "PPL" },
			},
			eligibleExercises: exercises,
			allExercises: exercises,
		});

		const mon = pplPlan.sessions.find((s) => s.dayOfWeek === 1);
		const wed = pplPlan.sessions.find((s) => s.dayOfWeek === 3);
		const fri = pplPlan.sessions.find((s) => s.dayOfWeek === 5);
		expect(mon?.focus).toBe("Push Day");
		expect(
			mon?.exercises.every((e) => byId.get(e.exerciseId)?.pattern === "PUSH"),
		).toBe(true);
		expect(wed?.focus).toBe("Pull Day");
		expect(
			wed?.exercises.every((e) => byId.get(e.exerciseId)?.pattern === "PULL"),
		).toBe(true);
		expect(fri?.focus).toBe("Legs Day");
		expect(
			fri?.exercises.every((e) => byId.get(e.exerciseId)?.pattern === "LEGS"),
		).toBe(true);

		const perDayPlan = buildFallbackWeeklyPlan({
			profile: {
				...profile,
				trainingDays: [1, 3, 5],
				splitConfig: {
					mode: "PER_DAY",
					dayPatterns: {
						"2": ["PULL"],
						"4": ["LEGS", "CORE"],
					},
				},
			},
			eligibleExercises: exercises,
			allExercises: exercises,
		});
		expect(
			perDayPlan.sessions.filter((s) => !s.isRest).map((s) => s.dayOfWeek),
		).toEqual([2, 4]);
		const tue = perDayPlan.sessions.find((s) => s.dayOfWeek === 2);
		expect(tue?.focus).toBe("Pull Only");
		expect(tue?.exercises.map((e) => e.exerciseId)).toEqual(["pull-1"]);

		// Empty matching pool (no MOBILITY exercises in catalog) falls back gracefully
		const emptyPoolPlan = buildFallbackWeeklyPlan({
			profile: {
				...profile,
				splitConfig: { mode: "CUSTOM_PATTERNS", patterns: ["MOBILITY"] },
			},
			eligibleExercises: exercises,
			allExercises: exercises,
		});
		const fallbackMon = emptyPoolPlan.sessions.find((s) => s.dayOfWeek === 1);
		expect(fallbackMon?.isRest).toBe(false);
		expect(fallbackMon?.exercises.length).toBeGreaterThan(0);
	});
});

describe("enforceWeeklySafetyBounds with custom splits", () => {
	it("filters off-split AI exercises, tops up to >= 2 matching exercises, and normalizes rest focus", () => {
		const byId = new Map(exercises.map((e) => [e.id, e]));
		const plan = enforceWeeklySafetyBounds({
			aiPlan: {
				notes: "Push week",
				sessions: [
					{
						dayOfWeek: 1,
						focus: "Rest & Recovery",
						exercises: [
							{
								exerciseId: "legs-1",
								sets: 3,
								targetReps: 10,
								restSeconds: 60,
							},
							{
								exerciseId: "push-2",
								sets: 3,
								targetReps: 10,
								restSeconds: 60,
							},
						],
					},
					{
						dayOfWeek: 3,
						focus: "",
						exercises: [
							// All off-split -> must fallback to matching PUSH exercises
							{
								exerciseId: "legs-1",
								sets: 3,
								targetReps: 10,
								restSeconds: 60,
							},
							{
								exerciseId: "pull-1",
								sets: 3,
								targetSeconds: 30,
								restSeconds: 60,
							},
						],
					},
				],
			},
			profile: {
				...profile,
				splitConfig: { mode: "PRESET", preset: "PUSH_ONLY" },
			},
			eligibleExercises: exercises,
			allExercises: exercises,
			previousWeekVolume: 180,
		});

		const mon = plan.sessions.find((s) => s.dayOfWeek === 1);
		const wed = plan.sessions.find((s) => s.dayOfWeek === 3);

		expect(mon?.focus).toBe("Push Focus");
		expect(mon?.exercises.length).toBeGreaterThanOrEqual(2);
		expect(mon?.exercises.some((e) => e.exerciseId === "push-2")).toBe(true);
		expect(
			mon?.exercises.every((e) => byId.get(e.exerciseId)?.pattern === "PUSH"),
		).toBe(true);

		expect(wed?.focus).toBe("Push Focus");
		expect(wed?.exercises.length).toBeGreaterThanOrEqual(2);
		expect(
			wed?.exercises.every((e) => byId.get(e.exerciseId)?.pattern === "PUSH"),
		).toBe(true);

		expect(computeWeeklyVolume(plan.sessions)).toBeLessThanOrEqual(198);
	});

	it("enforces PER_DAY training and rest days over profile.trainingDays", () => {
		const plan = enforceWeeklySafetyBounds({
			aiPlan: {
				notes: "Per day",
				sessions: [
					{
						dayOfWeek: 1,
						focus: "Push",
						exercises: [
							{ exerciseId: "push-1", sets: 3, targetReps: 8, restSeconds: 60 },
						],
					},
					{
						dayOfWeek: 2,
						focus: "Core & Legs",
						exercises: [
							{ exerciseId: "push-1", sets: 3, targetReps: 8, restSeconds: 60 },
							{
								exerciseId: "legs-1",
								sets: 3,
								targetReps: 10,
								restSeconds: 60,
							},
							{
								exerciseId: "core-1",
								sets: 3,
								targetReps: 10,
								restSeconds: 60,
							},
						],
					},
				],
			},
			profile: {
				...profile,
				trainingDays: [1, 3, 5],
				splitConfig: {
					mode: "PER_DAY",
					dayPatterns: {
						"2": ["LEGS", "CORE"],
					},
				},
			},
			eligibleExercises: exercises,
			allExercises: exercises,
		});

		const mon = plan.sessions.find((s) => s.dayOfWeek === 1);
		const tue = plan.sessions.find((s) => s.dayOfWeek === 2);
		expect(mon?.isRest).toBe(true);
		expect(mon?.exercises).toHaveLength(0);
		expect(tue?.isRest).toBe(false);
		expect(tue?.exercises.map((e) => e.exerciseId)).toEqual([
			"legs-1",
			"core-1",
		]);
	});
});

describe("enforceDailyAdjustmentBounds", () => {
	const planned = [
		{
			exerciseId: "push-2",
			sets: 3,
			targetReps: 10,
			targetSeconds: null,
			restSeconds: 60,
		},
		{
			exerciseId: "core-1",
			sets: 3,
			targetReps: 10,
			targetSeconds: null,
			restSeconds: 60,
		},
	];
	const baselineVolume = computeSessionVolume(planned); // 60

	it("removes exercises contraindicated by painAreas and clamps volume within -40% / +15%", () => {
		const adjustedTooLow = enforceDailyAdjustmentBounds({
			plannedExercises: planned,
			candidate: {
				focus: "Gentle Core",
				notes: "Avoiding wrists today.",
				exercises: [
					{ exerciseId: "push-2", sets: 3, targetReps: 10, restSeconds: 60 }, // wrist contraindication
					{ exerciseId: "core-1", sets: 1, targetReps: 5, restSeconds: 60 }, // volume 5 (< 60 * 0.60)
				],
			},
			eligibleExercises: exercises,
			painAreas: ["wrist"],
			baselineVolume,
		});

		expect(
			adjustedTooLow.exercises.some((e) => e.exerciseId === "push-2"),
		).toBe(false);
		const lowVol = computeSessionVolume(adjustedTooLow.exercises);
		expect(lowVol).toBeGreaterThanOrEqual(Math.ceil(baselineVolume * 0.6));
		expect(lowVol).toBeLessThanOrEqual(Math.floor(baselineVolume * 1.15));

		const adjustedTooHigh = enforceDailyAdjustmentBounds({
			plannedExercises: planned,
			candidate: {
				focus: "High Energy",
				notes: "Pushed hard.",
				exercises: [
					{ exerciseId: "legs-1", sets: 6, targetReps: 25, restSeconds: 60 }, // volume 150 (> 60 * 1.15)
				],
			},
			eligibleExercises: exercises,
			painAreas: [],
			baselineVolume,
		});

		const highVol = computeSessionVolume(adjustedTooHigh.exercises);
		expect(highVol).toBeLessThanOrEqual(Math.floor(baselineVolume * 1.15));
		expect(highVol).toBeGreaterThanOrEqual(Math.ceil(baselineVolume * 0.6));
	});

	it("excludes knee-contraindicated exercises when wellness pain areas are merged", () => {
		const adjusted = enforceDailyAdjustmentBounds({
			plannedExercises: planned,
			candidate: {
				focus: "Leg Swap",
				notes: "Skipping knee load.",
				exercises: [
					{ exerciseId: "legs-1", sets: 3, targetReps: 10, restSeconds: 60 },
					{ exerciseId: "core-1", sets: 3, targetReps: 10, restSeconds: 60 },
				],
			},
			eligibleExercises: exercises,
			painAreas: ["knee"],
			baselineVolume,
		});

		expect(adjusted.exercises.some((e) => e.exerciseId === "legs-1")).toBe(
			false,
		);
	});
});
