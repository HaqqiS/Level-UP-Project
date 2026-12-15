import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WeeklySplitConfig } from "@/lib/ai/split-config";

const mockDb = vi.hoisted(() => ({
	profile: {
		findUnique: vi.fn(),
		update: vi.fn(),
	},
	weeklyPlan: {
		findUnique: vi.fn(),
		findFirst: vi.fn(),
		update: vi.fn(),
		updateMany: vi.fn(),
		create: vi.fn(),
	},
	plannedSession: {
		findUnique: vi.fn(),
		update: vi.fn(),
		create: vi.fn(),
	},
	plannedExercise: {
		deleteMany: vi.fn(),
		createMany: vi.fn(),
	},
	exercise: {
		findMany: vi.fn(),
	},
	dailyWellnessLog: {
		findMany: vi.fn(),
	},
	menstrualCycle: {
		findMany: vi.fn(),
	},
	aiUsage: {
		count: vi.fn(),
		create: vi.fn(),
	},
	$transaction: vi.fn(),
}));

const mockAiClient = vi.hoisted(() => ({
	generateStructuredWithFallback: vi.fn(),
}));

const mockGamification = vi.hoisted(() => ({
	syncTodayDailyQuestAfterPlanEdit: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/env", () => ({}));
vi.mock("next/cache", () => ({
	cacheLife: vi.fn(),
	cacheTag: vi.fn(),
}));
vi.mock("@/lib/db", () => ({ db: mockDb }));
vi.mock("@/server/services/ai-client", () => mockAiClient);
vi.mock("@/server/services/gamification-service", () => mockGamification);

import {
	customizeWeeklyPlanForUser,
	DAILY_WEEKLY_PLAN_AI_LIMIT,
	generateWeeklyPlanForUser,
	getWeeklyPlanAiUsageToday,
	updatePlannedSessionForUser,
	updateTrainingSplitPreferenceForUser,
} from "./weekly-plan-service";

const SAMPLE_EXERCISES = [
	{
		id: "ex-push-1",
		name: "Incline Push-Up",
		pattern: "PUSH" as const,
		difficulty: 1,
		equipment: ["none"],
		measure: "REPS" as const,
		contraindications: [],
		status: "VERIFIED" as const,
		progressionNextId: "ex-push-2",
	},
	{
		id: "ex-push-2",
		name: "Push-Up",
		pattern: "PUSH" as const,
		difficulty: 2,
		equipment: ["none"],
		measure: "REPS" as const,
		contraindications: [],
		status: "VERIFIED" as const,
		progressionNextId: null,
	},
	{
		id: "ex-push-3",
		name: "Pike Push-Up",
		pattern: "PUSH" as const,
		difficulty: 3,
		equipment: ["none"],
		measure: "REPS" as const,
		contraindications: [],
		status: "VERIFIED" as const,
		progressionNextId: null,
	},
	{
		id: "ex-pull-1",
		name: "Australian Row",
		pattern: "PULL" as const,
		difficulty: 2,
		equipment: ["pullup_bar"],
		measure: "REPS" as const,
		contraindications: [],
		status: "VERIFIED" as const,
		progressionNextId: null,
	},
	{
		id: "ex-legs-1",
		name: "Bodyweight Squat",
		pattern: "LEGS" as const,
		difficulty: 1,
		equipment: ["none"],
		measure: "REPS" as const,
		contraindications: [],
		status: "VERIFIED" as const,
		progressionNextId: null,
	},
	{
		id: "ex-core-1",
		name: "Forearm Plank",
		pattern: "CORE" as const,
		difficulty: 1,
		equipment: ["none"],
		measure: "SECONDS" as const,
		contraindications: [],
		status: "VERIFIED" as const,
		progressionNextId: null,
	},
	{
		id: "ex-unverified",
		name: "Experimental Handstand",
		pattern: "SKILL" as const,
		difficulty: 3,
		equipment: ["none"],
		measure: "SECONDS" as const,
		contraindications: [],
		status: "UNVERIFIED" as const,
		progressionNextId: null,
	},
];

const BASE_PROFILE = {
	userId: "user-1",
	experienceLevel: "BEGINNER" as const,
	goals: ["strength"],
	equipment: ["none", "pullup_bar"],
	trainingDays: [1, 3, 5],
	splitConfig: null,
	sessionMinutes: 30,
	injuries: [],
	timezone: "UTC",
	tracksPeriod: false,
	lastPeriodStartDate: null,
	averageCycleDays: 28,
	averagePeriodDays: 5,
	lutealPhaseDays: 14,
	cycleRegularity: "UNKNOWN" as const,
	onboardingCompletedAt: new Date("2026-11-01T00:00:00.000Z"),
	disclaimerAcceptedAt: new Date("2026-11-01T00:00:00.000Z"),
};

// Fixed "today" = Wednesday 2026-11-18 UTC (weekStart = Monday 2026-11-16)
const FIXED_NOW = new Date("2026-11-18T12:00:00.000Z");

describe("weekly-plan-service customization, quota, locking, and manual edits", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.useFakeTimers();
		vi.setSystemTime(FIXED_NOW);

		mockDb.$transaction.mockImplementation(async (arg: unknown) => {
			if (typeof arg === "function") {
				return (arg as (tx: typeof mockDb) => Promise<unknown>)(mockDb);
			}
			return Promise.all(arg as Promise<unknown>[]);
		});
		mockDb.profile.findUnique.mockResolvedValue({ ...BASE_PROFILE });
		mockDb.profile.update.mockResolvedValue({ ...BASE_PROFILE });
		mockDb.exercise.findMany.mockResolvedValue(SAMPLE_EXERCISES);
		mockDb.weeklyPlan.findFirst.mockResolvedValue(null);
		mockDb.dailyWellnessLog.findMany.mockResolvedValue([]);
		mockDb.menstrualCycle.findMany.mockResolvedValue([]);
		mockDb.aiUsage.count.mockResolvedValue(0);
		mockDb.aiUsage.create.mockResolvedValue({ id: "usage-1" });
		mockDb.weeklyPlan.update.mockResolvedValue({ id: "plan-1" });
		mockDb.weeklyPlan.updateMany.mockResolvedValue({ count: 0 });
		mockDb.weeklyPlan.create.mockResolvedValue({ id: "plan-new" });
		mockDb.plannedSession.update.mockResolvedValue({ id: "sess-1" });
		mockDb.plannedSession.create.mockResolvedValue({ id: "sess-new" });
		mockDb.plannedExercise.deleteMany.mockResolvedValue({ count: 0 });
		mockDb.plannedExercise.createMany.mockResolvedValue({ count: 1 });
		mockGamification.syncTodayDailyQuestAfterPlanEdit.mockResolvedValue({});
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	describe("getWeeklyPlanAiUsageToday", () => {
		it("counts only successful WEEKLY AI calls for today's local date and clamps remaining", async () => {
			mockDb.aiUsage.count.mockResolvedValueOnce(2);
			const usage = await getWeeklyPlanAiUsageToday("user-1", "UTC");

			expect(mockDb.aiUsage.count).toHaveBeenCalledWith({
				where: {
					userId: "user-1",
					kind: "WEEKLY",
					date: "2026-11-18",
					success: true,
				},
			});
			expect(usage).toEqual({
				used: 2,
				limit: DAILY_WEEKLY_PLAN_AI_LIMIT,
				remaining: 1,
			});

			mockDb.aiUsage.count.mockResolvedValueOnce(5);
			const maxed = await getWeeklyPlanAiUsageToday("user-1", "UTC");
			expect(maxed.remaining).toBe(0);
		});
	});

	describe("generateWeeklyPlanForUser quota and split prompt", () => {
		it("skips AI when daily quota is exhausted, builds split-aware fallback, and does not insert AiUsage", async () => {
			mockDb.weeklyPlan.findUnique.mockResolvedValue(null);
			mockDb.aiUsage.count.mockResolvedValue(DAILY_WEEKLY_PLAN_AI_LIMIT);

			const pushOnly: WeeklySplitConfig = {
				mode: "PRESET",
				preset: "PUSH_ONLY",
			};

			const result = await generateWeeklyPlanForUser("user-1", {
				splitConfigOverride: pushOnly,
				trainingDaysOverride: [1, 3, 5],
			});

			expect(result).toEqual({
				ok: true,
				planId: "plan-new",
				fallbackUsed: true,
				quotaExceeded: true,
				aiRemainingToday: 0,
				preservedDays: 0,
			});
			expect(
				mockAiClient.generateStructuredWithFallback,
			).not.toHaveBeenCalled();
			expect(mockDb.aiUsage.create).not.toHaveBeenCalled();

			const createArgs = mockDb.weeklyPlan.create.mock.calls[0]?.[0];
			expect(createArgs.data.splitConfig).toEqual(pushOnly);
			expect(createArgs.data.fallbackUsed).toBe(true);

			// All non-rest sessions in fallback must strictly use PUSH exercises
			const pushIds = new Set(["ex-push-1", "ex-push-2", "ex-push-3"]);
			for (const session of createArgs.data.sessions.create) {
				if (!session.isRest) {
					expect(session.exercises.create.length).toBeGreaterThan(0);
					for (const ex of session.exercises.create) {
						expect(pushIds.has(ex.exerciseId)).toBe(true);
					}
				}
			}
		});

		it("enriches AI prompt with split description and per-day allowedPatterns when quota allows", async () => {
			mockDb.weeklyPlan.findUnique.mockResolvedValue(null);
			mockDb.aiUsage.count.mockResolvedValue(1);
			mockAiClient.generateStructuredWithFallback.mockResolvedValue({
				tokens: 420,
				modelId: "gemini-2.5-flash",
				object: {
					notes: "Push focus week.",
					sessions: [
						{
							dayOfWeek: 1,
							focus: "Push Day",
							notes: null,
							exercises: [
								{
									exerciseId: "ex-push-1",
									sets: 3,
									targetReps: 10,
									targetSeconds: null,
									restSeconds: 60,
								},
								{
									exerciseId: "ex-push-2",
									sets: 3,
									targetReps: 8,
									targetSeconds: null,
									restSeconds: 60,
								},
							],
						},
					],
				},
			});

			const splitConfig: WeeklySplitConfig = {
				mode: "PRESET",
				preset: "PUSH_ONLY",
			};

			const result = await generateWeeklyPlanForUser("user-1", {
				splitConfigOverride: splitConfig,
				trainingDaysOverride: [1, 3, 5],
			});

			expect(result).toEqual({
				ok: true,
				planId: "plan-new",
				fallbackUsed: false,
				quotaExceeded: false,
				aiRemainingToday: 1,
				preservedDays: 0,
			});
			const promptArg =
				mockAiClient.generateStructuredWithFallback.mock.calls[0]?.[0]
					?.prompt ?? "";
			expect(promptArg).toContain("Training split: Push Only");
			expect(promptArg).toContain("allowedPatterns=[PUSH]");
			expect(mockDb.aiUsage.create).toHaveBeenCalledWith({
				data: {
					userId: "user-1",
					kind: "WEEKLY",
					date: "2026-11-18",
					tokens: 420,
					success: true,
				},
			});
		});

		it("preserves past, checked-in, and logged sessions and updates unlocked sessions in place", async () => {
			// Today is Wednesday 2026-11-18 (dayOfWeek = 3)
			// Mon (1): past (2026-11-16) -> preserved
			// Tue (2): past (2026-11-17) -> preserved
			// Wed (3): today + dailyCheckin -> preserved
			// Thu (4): future + workoutLogs -> preserved
			// Fri (5): future unlocked -> updated IN PLACE
			// Sat (6): future unlocked -> updated IN PLACE
			// Sun (0): future unlocked -> updated IN PLACE
			mockDb.weeklyPlan.findUnique.mockResolvedValue({
				id: "plan-existing",
				fallbackUsed: false,
				splitConfig: null,
				sessions: [
					{
						id: "sess-mon",
						dayOfWeek: 1,
						date: new Date("2026-11-16T00:00:00.000Z"),
						dailyCheckin: null,
						workoutLogs: [],
					},
					{
						id: "sess-tue",
						dayOfWeek: 2,
						date: new Date("2026-11-17T00:00:00.000Z"),
						dailyCheckin: null,
						workoutLogs: [],
					},
					{
						id: "sess-wed",
						dayOfWeek: 3,
						date: new Date("2026-11-18T00:00:00.000Z"),
						dailyCheckin: { id: "chk-1" },
						workoutLogs: [],
					},
					{
						id: "sess-thu",
						dayOfWeek: 4,
						date: new Date("2026-11-19T00:00:00.000Z"),
						dailyCheckin: null,
						workoutLogs: [{ id: "log-1" }],
					},
					{
						id: "sess-fri",
						dayOfWeek: 5,
						date: new Date("2026-11-20T00:00:00.000Z"),
						dailyCheckin: null,
						workoutLogs: [],
					},
					{
						id: "sess-sat",
						dayOfWeek: 6,
						date: new Date("2026-11-21T00:00:00.000Z"),
						dailyCheckin: null,
						workoutLogs: [],
					},
					{
						id: "sess-sun",
						dayOfWeek: 0,
						date: new Date("2026-11-22T00:00:00.000Z"),
						dailyCheckin: null,
						workoutLogs: [],
					},
				],
			});
			// Use quota-exceeded fallback so deterministic generation updates unlocked days
			mockDb.aiUsage.count.mockResolvedValue(DAILY_WEEKLY_PLAN_AI_LIMIT);

			const result = await generateWeeklyPlanForUser("user-1", {
				forceRegenerate: true,
				splitConfigOverride: { mode: "PRESET", preset: "PUSH_ONLY" },
				trainingDaysOverride: [1, 3, 5],
			});

			expect(result).toEqual({
				ok: true,
				planId: "plan-existing",
				fallbackUsed: true,
				quotaExceeded: true,
				aiRemainingToday: 0,
				preservedDays: 4,
			});

			const updatedIds = mockDb.plannedSession.update.mock.calls.map(
				(call) => call[0].where.id,
			);
			expect(updatedIds).toEqual(["sess-fri", "sess-sat", "sess-sun"]);
			expect(updatedIds).not.toContain("sess-mon");
			expect(updatedIds).not.toContain("sess-tue");
			expect(updatedIds).not.toContain("sess-wed");
			expect(updatedIds).not.toContain("sess-thu");
			expect(mockDb.plannedSession.create).not.toHaveBeenCalled();

			const deletedExerciseSessionIds =
				mockDb.plannedExercise.deleteMany.mock.calls.map(
					(call) => call[0].where.plannedSessionId,
				);
			expect(deletedExerciseSessionIds).toEqual([
				"sess-fri",
				"sess-sat",
				"sess-sun",
			]);
		});
	});

	describe("customizeWeeklyPlanForUser & updateTrainingSplitPreferenceForUser", () => {
		it("updates Profile splitConfig & derived trainingDays for DEFAULT_AND_WEEK PER_DAY and syncs today quest", async () => {
			mockDb.weeklyPlan.findUnique.mockResolvedValue(null);
			mockDb.aiUsage.count.mockResolvedValue(DAILY_WEEKLY_PLAN_AI_LIMIT);

			const perDayConfig: WeeklySplitConfig = {
				mode: "PER_DAY",
				dayPatterns: {
					"1": ["PUSH"],
					"2": ["LEGS"],
					"4": ["PULL"],
				},
			};

			const result = await customizeWeeklyPlanForUser("user-1", {
				splitConfig: perDayConfig,
				scope: "DEFAULT_AND_WEEK",
			});

			expect(mockDb.profile.update).toHaveBeenCalledWith({
				where: { userId: "user-1" },
				data: {
					splitConfig: perDayConfig,
					trainingDays: [1, 2, 4],
				},
			});
			expect(
				mockGamification.syncTodayDailyQuestAfterPlanEdit,
			).toHaveBeenCalledWith("user-1", "UTC");
			expect(result.quotaExceeded).toBe(true);
		});

		it("does NOT update Profile when scope is WEEK_ONLY", async () => {
			mockDb.weeklyPlan.findUnique.mockResolvedValue(null);
			mockDb.aiUsage.count.mockResolvedValue(DAILY_WEEKLY_PLAN_AI_LIMIT);

			await customizeWeeklyPlanForUser("user-1", {
				splitConfig: { mode: "PRESET", preset: "PPL" },
				scope: "WEEK_ONLY",
				trainingDays: [1, 3, 5],
			});

			expect(mockDb.profile.update).not.toHaveBeenCalled();
			expect(
				mockGamification.syncTodayDailyQuestAfterPlanEdit,
			).toHaveBeenCalledTimes(1);
		});

		it("updates preference without regenerating when regenerateCurrentWeek is false", async () => {
			const res = await updateTrainingSplitPreferenceForUser("user-1", {
				splitConfig: { mode: "PRESET", preset: "UPPER_LOWER" },
				trainingDays: [1, 2, 4, 5],
				regenerateCurrentWeek: false,
			});

			expect(mockDb.profile.update).toHaveBeenCalledWith({
				where: { userId: "user-1" },
				data: {
					splitConfig: { mode: "PRESET", preset: "UPPER_LOWER" },
					trainingDays: [1, 2, 4, 5],
				},
			});
			expect(res).toEqual({
				updated: true,
				regenerated: false,
				fallbackUsed: false,
				quotaExceeded: false,
				aiRemainingToday: undefined,
			});
			expect(
				mockGamification.syncTodayDailyQuestAfterPlanEdit,
			).not.toHaveBeenCalled();
		});

		it("regenerates current week when regenerateCurrentWeek is true and plan exists", async () => {
			mockDb.weeklyPlan.findUnique
				.mockResolvedValueOnce({ id: "plan-1" }) // existence check
				.mockResolvedValueOnce({
					id: "plan-1",
					fallbackUsed: false,
					splitConfig: null,
					sessions: [],
				});
			mockDb.aiUsage.count.mockResolvedValue(DAILY_WEEKLY_PLAN_AI_LIMIT);

			const res = await updateTrainingSplitPreferenceForUser("user-1", {
				splitConfig: { mode: "CUSTOM_PATTERNS", patterns: ["PUSH", "CORE"] },
				regenerateCurrentWeek: true,
			});

			expect(res).toEqual({
				updated: true,
				regenerated: true,
				fallbackUsed: true,
				quotaExceeded: true,
				aiRemainingToday: 0,
			});
			expect(
				mockGamification.syncTodayDailyQuestAfterPlanEdit,
			).toHaveBeenCalledWith("user-1", "UTC");
		});
	});

	describe("updatePlannedSessionForUser guards and persistence", () => {
		it("rejects past sessions", async () => {
			mockDb.plannedSession.findUnique.mockResolvedValue({
				id: "sess-past",
				date: new Date("2026-11-17T00:00:00.000Z"),
				weeklyPlan: { userId: "user-1" },
				dailyCheckin: null,
				workoutLogs: [],
			});

			await expect(
				updatePlannedSessionForUser("user-1", {
					plannedSessionId: "sess-past",
					focus: "Push Focus",
					isRest: false,
					exercises: [
						{
							exerciseId: "ex-push-1",
							sets: 3,
							targetReps: 10,
							targetSeconds: null,
							restSeconds: 60,
						},
					],
				}),
			).rejects.toThrow("Past sessions cannot be edited.");
		});

		it("rejects logged sessions", async () => {
			mockDb.plannedSession.findUnique.mockResolvedValue({
				id: "sess-logged",
				date: new Date("2026-11-18T00:00:00.000Z"),
				weeklyPlan: { userId: "user-1" },
				dailyCheckin: null,
				workoutLogs: [{ id: "log-1" }],
			});

			await expect(
				updatePlannedSessionForUser("user-1", {
					plannedSessionId: "sess-logged",
					focus: "Push Focus",
					isRest: false,
					exercises: [
						{
							exerciseId: "ex-push-1",
							sets: 3,
							targetReps: 10,
							targetSeconds: null,
							restSeconds: 60,
						},
					],
				}),
			).rejects.toThrow("Logged sessions cannot be edited.");
		});

		it("rejects unverified exercises for NONE/BEGINNER profiles (hard-blocked)", async () => {
			mockDb.plannedSession.findUnique.mockResolvedValue({
				id: "sess-today",
				date: new Date("2026-11-18T00:00:00.000Z"),
				weeklyPlan: { userId: "user-1" },
				dailyCheckin: null,
				workoutLogs: [],
			});
			mockDb.exercise.findMany.mockResolvedValue([
				SAMPLE_EXERCISES.find((e) => e.id === "ex-unverified"),
			]);

			await expect(
				updatePlannedSessionForUser("user-1", {
					plannedSessionId: "sess-today",
					focus: "Skill Focus",
					isRest: false,
					exercises: [
						{
							exerciseId: "ex-unverified",
							sets: 3,
							targetReps: null,
							targetSeconds: 30,
							restSeconds: 60,
						},
					],
				}),
			).rejects.toThrow(
				"Unverified exercises are locked for your current level.",
			);
		});

		it("rejects non-rest sessions with zero exercises via Zod validation", async () => {
			await expect(
				updatePlannedSessionForUser("user-1", {
					plannedSessionId: "sess-today",
					focus: "Empty Day",
					isRest: false,
					exercises: [],
				}),
			).rejects.toThrow(
				"Active training sessions must include at least one exercise.",
			);
		});

		it("rejects duplicate exercises in the same session", async () => {
			mockDb.plannedSession.findUnique.mockResolvedValue({
				id: "sess-today",
				date: new Date("2026-11-18T00:00:00.000Z"),
				isRest: false,
				weeklyPlan: { userId: "user-1" },
				dailyCheckin: null,
				workoutLogs: [],
			});

			await expect(
				updatePlannedSessionForUser("user-1", {
					plannedSessionId: "sess-today",
					focus: "Push Focus",
					isRest: false,
					exercises: [
						{
							exerciseId: "ex-push-1",
							sets: 3,
							targetReps: 10,
							targetSeconds: null,
							restSeconds: 60,
						},
						{
							exerciseId: "ex-push-1",
							sets: 2,
							targetReps: 8,
							targetSeconds: null,
							restSeconds: 60,
						},
					],
				}),
			).rejects.toThrow(
				"Duplicate exercises are not allowed in the same session.",
			);
			expect(mockDb.exercise.findMany).not.toHaveBeenCalled();
		});

		it("updates today's unlocked session in place, recomputes baselineVolume, and syncs today daily quest", async () => {
			mockDb.plannedSession.findUnique.mockResolvedValue({
				id: "sess-today",
				date: new Date("2026-11-18T00:00:00.000Z"),
				isRest: false,
				weeklyPlan: { userId: "user-1" },
				dailyCheckin: null,
				workoutLogs: [],
			});
			mockDb.exercise.findMany.mockResolvedValue([
				SAMPLE_EXERCISES[0], // REPS
				SAMPLE_EXERCISES[5], // SECONDS
			]);

			const res = await updatePlannedSessionForUser("user-1", {
				plannedSessionId: "sess-today",
				focus: "Custom Push & Core",
				isRest: false,
				exercises: [
					{
						exerciseId: "ex-push-1",
						sets: 3,
						targetReps: 10,
						targetSeconds: null,
						restSeconds: 60,
					},
					{
						exerciseId: "ex-core-1",
						sets: 2,
						targetReps: null,
						targetSeconds: 30,
						restSeconds: 45,
					},
				],
			});

			expect(res).toEqual({ updated: true });
			// Volume = (3 * 10) + (2 * (30 / 5)) = 30 + 12 = 42
			expect(mockDb.plannedSession.update).toHaveBeenCalledWith({
				where: { id: "sess-today" },
				data: {
					focus: "Custom Push & Core",
					isRest: false,
					isAdjusted: true,
					baselineVolume: 42,
				},
			});
			expect(mockDb.plannedExercise.deleteMany).toHaveBeenCalledWith({
				where: { plannedSessionId: "sess-today" },
			});
			expect(mockDb.plannedExercise.createMany).toHaveBeenCalledWith({
				data: [
					{
						plannedSessionId: "sess-today",
						exerciseId: "ex-push-1",
						order: 0,
						sets: 3,
						targetReps: 10,
						targetSeconds: null,
						restSeconds: 60,
					},
					{
						plannedSessionId: "sess-today",
						exerciseId: "ex-core-1",
						order: 1,
						sets: 2,
						targetReps: null,
						targetSeconds: 30,
						restSeconds: 45,
					},
				],
			});
			expect(
				mockGamification.syncTodayDailyQuestAfterPlanEdit,
			).toHaveBeenCalledWith("user-1", "UTC");
		});

		it("clears stale rest notes when converting a Rest day to a Training day", async () => {
			mockDb.plannedSession.findUnique.mockResolvedValue({
				id: "sess-rest-to-train",
				date: new Date("2026-11-20T00:00:00.000Z"),
				isRest: true,
				weeklyPlan: { userId: "user-1" },
				dailyCheckin: null,
				workoutLogs: [],
			});
			mockDb.exercise.findMany.mockResolvedValue([SAMPLE_EXERCISES[0]]);

			const res = await updatePlannedSessionForUser("user-1", {
				plannedSessionId: "sess-rest-to-train",
				focus: "Extra Push Day",
				isRest: false,
				exercises: [
					{
						exerciseId: "ex-push-1",
						sets: 3,
						targetReps: 10,
						targetSeconds: null,
						restSeconds: 60,
					},
				],
			});

			expect(res).toEqual({ updated: true });
			expect(mockDb.plannedSession.update).toHaveBeenCalledWith({
				where: { id: "sess-rest-to-train" },
				data: {
					focus: "Extra Push Day",
					isRest: false,
					isAdjusted: true,
					baselineVolume: 30,
					notes: null,
				},
			});
		});

		it("converts a future unlocked session to Rest (clearing notes) without triggering today's quest sync", async () => {
			mockDb.plannedSession.findUnique.mockResolvedValue({
				id: "sess-future",
				date: new Date("2026-11-20T00:00:00.000Z"),
				isRest: false,
				weeklyPlan: { userId: "user-1" },
				dailyCheckin: null,
				workoutLogs: [],
			});

			const res = await updatePlannedSessionForUser("user-1", {
				plannedSessionId: "sess-future",
				focus: "Rest & Recovery",
				isRest: true,
				exercises: [],
			});

			expect(res).toEqual({ updated: true });
			expect(mockDb.plannedSession.update).toHaveBeenCalledWith({
				where: { id: "sess-future" },
				data: {
					focus: "Rest & Recovery",
					isRest: true,
					isAdjusted: true,
					baselineVolume: 0,
					notes: null,
				},
			});
			expect(mockDb.plannedExercise.deleteMany).toHaveBeenCalledWith({
				where: { plannedSessionId: "sess-future" },
			});
			expect(mockDb.plannedExercise.createMany).not.toHaveBeenCalled();
			expect(
				mockGamification.syncTodayDailyQuestAfterPlanEdit,
			).not.toHaveBeenCalled();
		});
	});
});
