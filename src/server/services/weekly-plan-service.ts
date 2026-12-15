import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import "@/lib/env";
import {
	buildFallbackWeeklyPlan,
	computeSessionVolume,
	computeWeeklyVolume,
	enforceWeeklySafetyBounds,
	type NormalizedPlannedExercise,
	normalizePlannedExercise,
	type PlanExerciseMeta,
} from "@/lib/ai/plan-safety";
import { WeeklyPlanAiWireSchema } from "@/lib/ai/plan-schema";
import {
	describeSplitConfig,
	parseSplitConfig,
	resolveWeekSplitSchedule,
	type WeeklySplitConfig,
} from "@/lib/ai/split-config";
import {
	filterEligibleExercises,
	getExerciseEligibilityWarnings,
} from "@/lib/exercises/eligibility";
import {
	type CustomizeWeeklyPlanInput,
	CustomizeWeeklyPlanInputSchema,
	type UpdatePlannedSessionInput,
	UpdatePlannedSessionInputSchema,
	type UpdateTrainingSplitPreferenceInput,
	UpdateTrainingSplitPreferenceInputSchema,
} from "@/lib/validation/plan-edit";
import {
	buildWeeklyWellnessTrendContext,
	buildWellnessAiContext,
	computeDetailedCyclePhaseForDate,
	parsePainDetailsRecord,
} from "@/lib/wellness/cycle-and-wellness";
import { generateStructuredWithFallback } from "@/server/services/ai-client";
import { syncTodayDailyQuestAfterPlanEdit } from "@/server/services/gamification-service";
import { assertCanGeneratePlan } from "@/server/services/plan-gate";

export const DAILY_WEEKLY_PLAN_AI_LIMIT = 3;

const ORDERED_WEEK_DAYS = [1, 2, 3, 4, 5, 6, 0] as const;

export async function getWeeklyPlanAiUsageToday(
	userId: string,
	timezone = "Asia/Jakarta",
): Promise<{ used: number; limit: number; remaining: number }> {
	const used = await db.aiUsage.count({
		where: {
			userId,
			kind: "WEEKLY",
			date: getLocalDateKey(timezone),
			success: true,
		},
	});
	return {
		used,
		limit: DAILY_WEEKLY_PLAN_AI_LIMIT,
		remaining: Math.max(0, DAILY_WEEKLY_PLAN_AI_LIMIT - used),
	};
}

export function getLocalDateKey(
	timezone = "Asia/Jakarta",
	now = new Date(),
): string {
	return new Intl.DateTimeFormat("en-CA", {
		timeZone: timezone,
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
	}).format(now);
}

/** Returns Monday 00:00:00.000Z of the week containing `dateKey` (YYYY-MM-DD). */
export function getWeekStartUtc(dateKey: string): Date {
	const date = new Date(`${dateKey}T00:00:00.000Z`);
	const day = date.getUTCDay(); // 0=Sun..6=Sat
	const diffToMonday = day === 0 ? -6 : 1 - day;
	date.setUTCDate(date.getUTCDate() + diffToMonday);
	return date;
}

export function getDateForDayOfWeek(weekStart: Date, dayOfWeek: number): Date {
	const offset = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
	const date = new Date(weekStart);
	date.setUTCDate(date.getUTCDate() + offset);
	return date;
}

export async function getCurrentWeeklyPlan(userId: string, timezone?: string) {
	const dateKey = getLocalDateKey(timezone);
	const weekStart = getWeekStartUtc(dateKey);

	return db.weeklyPlan.findUnique({
		where: { userId_weekStart: { userId, weekStart } },
		include: {
			sessions: {
				orderBy: { date: "asc" },
				include: {
					dailyCheckin: true,
					workoutLogs: {
						select: {
							id: true,
							completedAt: true,
							_count: { select: { sets: true } },
						},
						take: 1,
					},
					exercises: {
						orderBy: { order: "asc" },
						include: {
							exercise: {
								select: {
									id: true,
									slug: true,
									name: true,
									pattern: true,
									difficulty: true,
									equipment: true,
									measure: true,
									cues: true,
									demoVideoId: true,
									demoImages: true,
									contraindications: true,
									primaryMuscles: true,
									secondaryMuscles: true,
									muscles: {
										select: {
											muscleGroup: true,
											role: true,
											activationWeight: true,
										},
										orderBy: { activationWeight: "desc" },
									},
									masteryTargetSets: true,
									masteryTargetReps: true,
									masteryTargetSeconds: true,
									progressionNextId: true,
									status: true,
									source: true,
									sourceUrl: true,
									license: true,
								},
							},
						},
					},
				},
			},
		},
	});
}

export type GeneratePlanResult =
	| {
			ok: true;
			planId: string;
			fallbackUsed: boolean;
			quotaExceeded?: boolean;
			aiRemainingToday?: number;
			preservedDays?: number;
	  }
	| { ok: false; reason: "no_eligible_exercises" };

export async function generateWeeklyPlanForUser(
	userId: string,
	options?: {
		forceRegenerateFallback?: boolean;
		forceRegenerate?: boolean;
		splitConfigOverride?: WeeklySplitConfig;
		trainingDaysOverride?: number[];
	},
): Promise<GeneratePlanResult> {
	const profile = await db.profile.findUnique({ where: { userId } });
	assertCanGeneratePlan(profile);
	if (!profile) throw new Error("Profile missing");

	const dateKey = getLocalDateKey(profile.timezone);
	const weekStart = getWeekStartUtc(dateKey);

	const existing = await db.weeklyPlan.findUnique({
		where: { userId_weekStart: { userId, weekStart } },
		select: {
			id: true,
			fallbackUsed: true,
			splitConfig: true,
			sessions: {
				select: {
					id: true,
					dayOfWeek: true,
					date: true,
					dailyCheckin: { select: { id: true } },
					workoutLogs: { select: { id: true }, take: 1 },
				},
			},
		},
	});
	const canRegenerateFallback = Boolean(
		existing?.fallbackUsed && options?.forceRegenerateFallback,
	);
	const shouldRegenerateExisting = Boolean(
		existing && (options?.forceRegenerate || canRegenerateFallback),
	);
	if (existing && !shouldRegenerateExisting) {
		return {
			ok: true,
			planId: existing.id,
			fallbackUsed: existing.fallbackUsed,
		};
	}

	const effectiveSplitConfig =
		options?.splitConfigOverride ??
		parseSplitConfig(existing?.splitConfig ?? profile.splitConfig);
	const beginnerNoSkill =
		profile.experienceLevel === "NONE" && !profile.goals.includes("skills");
	const baseDaysForSchedule =
		options?.trainingDaysOverride ?? profile.trainingDays;
	const resolvedSchedule = resolveWeekSplitSchedule(
		effectiveSplitConfig,
		baseDaysForSchedule,
		{ beginnerNoSkill },
	);
	const effectiveTrainingDays =
		options?.trainingDaysOverride ??
		(effectiveSplitConfig.mode === "PER_DAY"
			? resolvedSchedule.trainingDays
			: profile.trainingDays);

	const allExercises = await db.exercise.findMany({
		select: {
			id: true,
			name: true,
			pattern: true,
			difficulty: true,
			equipment: true,
			measure: true,
			contraindications: true,
			status: true,
			progressionNextId: true,
		},
	});

	const eligibleExercises: PlanExerciseMeta[] = filterEligibleExercises(
		allExercises,
		{
			experienceLevel: profile.experienceLevel,
			equipment: profile.equipment,
			injuries: profile.injuries,
		},
	);

	if (eligibleExercises.length === 0) {
		return { ok: false, reason: "no_eligible_exercises" };
	}

	const previousPlan = await db.weeklyPlan.findFirst({
		where: { userId, weekStart: { lt: weekStart } },
		orderBy: { weekStart: "desc" },
		include: {
			sessions: {
				include: { exercises: true },
			},
		},
	});

	const previousWeekExerciseIds = new Set<string>();
	let previousWeekVolume = 0;
	if (previousPlan) {
		for (const session of previousPlan.sessions) {
			for (const ex of session.exercises) {
				previousWeekExerciseIds.add(ex.exerciseId);
			}
		}
		previousWeekVolume = computeWeeklyVolume(previousPlan.sessions);
	}

	const [recentWellnessRows, recentCycles] = await Promise.all([
		db.dailyWellnessLog.findMany({
			where: { userId },
			orderBy: { date: "desc" },
			take: 7,
			select: {
				date: true,
				periodFlow: true,
				painTags: true,
				painSeverity: true,
				painDetails: true,
				crampSeverity: true,
				medications: true,
				supplements: true,
				sleepDurationMinutes: true,
				sleepQuality: true,
				energyLevel: true,
				stressLevel: true,
				moodTags: true,
				hydrationMl: true,
			},
		}),
		profile.tracksPeriod
			? db.menstrualCycle.findMany({
					where: { userId },
					orderBy: { startDate: "desc" },
					take: 6,
					select: {
						startDate: true,
						endDate: true,
						cycleLengthDays: true,
						periodLengthDays: true,
						isConfirmed: true,
					},
				})
			: Promise.resolve([]),
	]);

	const recentWellness = recentWellnessRows.map((row) => ({
		...row,
		painDetails: parsePainDetailsRecord(row.painDetails),
	}));

	const cyclePhaseLines: string[] = [];
	if (
		profile.tracksPeriod &&
		(profile.lastPeriodStartDate || recentCycles.length > 0)
	) {
		for (const dayOfWeek of effectiveTrainingDays) {
			const dayDate = getDateForDayOfWeek(weekStart, dayOfWeek)
				.toISOString()
				.slice(0, 10);
			const info = computeDetailedCyclePhaseForDate({
				tracksPeriod: profile.tracksPeriod,
				lastPeriodStartDate: profile.lastPeriodStartDate,
				averageCycleDays: profile.averageCycleDays,
				averagePeriodDays: profile.averagePeriodDays,
				lutealPhaseDays: profile.lutealPhaseDays,
				cycleRegularity: profile.cycleRegularity,
				cycles: recentCycles,
				targetDateKey: dayDate,
			});
			if (info) {
				cyclePhaseLines.push(
					`dayOfWeek=${dayOfWeek} (${dayDate}): ${info.phase} (cycle day ${info.dayInCycle})`,
				);
			}
		}
	}

	const latestWellnessContext = buildWellnessAiContext({
		cyclePhase: computeDetailedCyclePhaseForDate({
			tracksPeriod: profile.tracksPeriod,
			lastPeriodStartDate: profile.lastPeriodStartDate,
			averageCycleDays: profile.averageCycleDays,
			averagePeriodDays: profile.averagePeriodDays,
			lutealPhaseDays: profile.lutealPhaseDays,
			cycleRegularity: profile.cycleRegularity,
			cycles: recentCycles,
			targetDateKey: dateKey,
		}),
		cycleRegularity: profile.cycleRegularity,
		log: recentWellness[0] ?? null,
	});
	const weeklyTrendContext = buildWeeklyWellnessTrendContext(recentWellness);

	const splitScheduleLines = ORDERED_WEEK_DAYS.map((dayOfWeek) => {
		const rule = resolvedSchedule.dayRules[dayOfWeek];
		if (!rule || rule.isRest) {
			return `- dayOfWeek=${dayOfWeek}: isRest=true, focus="${rule?.focusLabel ?? "Rest & Recovery"}", allowedPatterns=[]`;
		}
		return `- dayOfWeek=${dayOfWeek}: isRest=false, focus="${rule.focusLabel}", allowedPatterns=[${rule.allowedPatterns.join(", ")}]`;
	});

	const prompt = [
		"You are an expert calisthenics coach creating a 7-day weekly plan.",
		`User level: ${profile.experienceLevel}`,
		`Goals: ${profile.goals.join(", ")}`,
		`Training days (0=Sun..6=Sat): ${effectiveTrainingDays.join(", ")}`,
		`Training split: ${describeSplitConfig(effectiveSplitConfig)}`,
		"Per-day split rules (MUST follow strictly):",
		...splitScheduleLines,
		`Session length: ${profile.sessionMinutes} minutes`,
		profile.injuries.length > 0
			? `Injuries to avoid: ${profile.injuries.join(", ")}`
			: "No reported injuries.",
		cyclePhaseLines.length > 0
			? `Cycle schedule (adapt volume conservatively on menstrual days, no medical claims):\n${cyclePhaseLines.join("\n")}`
			: "",
		latestWellnessContext
			? `Recent wellness context (non-medical load adaptation):\n${latestWellnessContext}`
			: "",
		weeklyTrendContext
			? `7-day wellness trend (non-medical recovery cues):\n${weeklyTrendContext}`
			: "",
		previousWeekVolume > 0
			? `Previous week total volume: ${previousWeekVolume}. Keep weekly progression gradual (<= +10% volume, <= 1 progression step).`
			: "This is the user's first week; start conservatively.",
		"",
		"Rules:",
		"- Return sessions ONLY for the user's trainingDays (where isRest=false); each session must have 3-6 exercises.",
		"- Strictly choose exercises matching each day's allowedPatterns (NEVER schedule exercises from disallowed movement patterns).",
		"- ONLY use exerciseId values from the Eligible Exercises JSON list below.",
		"- Match targetReps for REPS exercises and targetSeconds for SECONDS exercises.",
		"- Never make medical claims.",
		"",
		"Eligible Exercises:",
		JSON.stringify(
			eligibleExercises.map((e) => ({
				id: e.id,
				name: e.name,
				pattern: e.pattern,
				difficulty: e.difficulty,
				measure: e.measure,
			})),
		),
	]
		.filter(Boolean)
		.join("\n");

	const aiUsageToday = await getWeeklyPlanAiUsageToday(
		userId,
		profile.timezone,
	);
	const quotaExceeded = aiUsageToday.used >= DAILY_WEEKLY_PLAN_AI_LIMIT;
	let aiRemainingToday = aiUsageToday.remaining;

	let fallbackUsed = false;
	let usedModelId = "rule-based-fallback";
	let tokens = 0;
	let rawJson: object | undefined;
	let safePlan: ReturnType<typeof enforceWeeklySafetyBounds>;

	const planProfileInput = {
		experienceLevel: profile.experienceLevel,
		trainingDays: effectiveTrainingDays,
		sessionMinutes: profile.sessionMinutes,
		goals: profile.goals,
		splitConfig: effectiveSplitConfig,
	};

	if (quotaExceeded) {
		fallbackUsed = true;
		aiRemainingToday = 0;
		safePlan = buildFallbackWeeklyPlan({
			profile: planProfileInput,
			eligibleExercises,
			allExercises,
			previousWeekExerciseIds,
			previousWeekVolume,
		});
	} else {
		try {
			const response = await generateStructuredWithFallback({
				schema: WeeklyPlanAiWireSchema,
				prompt,
				label: "weekly-plan",
			});
			tokens = response.tokens;
			usedModelId = response.modelId;
			rawJson = response.object;
			safePlan = enforceWeeklySafetyBounds({
				aiPlan: response.object,
				profile: planProfileInput,
				eligibleExercises,
				allExercises,
				previousWeekExerciseIds,
				previousWeekVolume,
			});
			aiRemainingToday = Math.max(0, aiUsageToday.remaining - 1);
		} catch (error) {
			console.error(
				"[ai:weekly-plan] all AI models failed, using rule-based fallback:",
				error,
			);
			fallbackUsed = true;
			safePlan = buildFallbackWeeklyPlan({
				profile: planProfileInput,
				eligibleExercises,
				allExercises,
				previousWeekExerciseIds,
				previousWeekVolume,
			});
		}
	}

	const splitConfigJson =
		effectiveSplitConfig as unknown as Prisma.InputJsonValue;

	if (existing && shouldRegenerateExisting) {
		// Retry-AI-only on an existing fallback plan: if AI failed or quota exceeded, keep existing plan intact.
		if (canRegenerateFallback && !options?.forceRegenerate && fallbackUsed) {
			if (!quotaExceeded) {
				await db.aiUsage.create({
					data: {
						userId,
						kind: "WEEKLY",
						date: dateKey,
						tokens,
						success: false,
					},
				});
			}
			return {
				ok: true,
				planId: existing.id,
				fallbackUsed: true,
				quotaExceeded,
				aiRemainingToday,
				preservedDays: 0,
			};
		}

		const existingByDay = new Map(
			existing.sessions.map((s) => [s.dayOfWeek, s]),
		);
		let preservedDays = 0;

		await db.$transaction(async (tx) => {
			await tx.weeklyPlan.update({
				where: { id: existing.id },
				data: {
					aiModel: fallbackUsed ? "rule-based-fallback" : usedModelId,
					notes: safePlan.notes,
					rawJson: rawJson ?? Prisma.DbNull,
					splitConfig: splitConfigJson,
					fallbackUsed,
				},
			});

			for (const session of safePlan.sessions) {
				const prev = existingByDay.get(session.dayOfWeek);
				const isPastSession = Boolean(
					prev && prev.date.toISOString().slice(0, 10) < dateKey,
				);
				// Preserve past days and any session the user already checked into or logged sets for.
				if (
					prev &&
					(isPastSession || prev.dailyCheckin || prev.workoutLogs.length > 0)
				) {
					preservedDays += 1;
					continue;
				}

				if (prev) {
					await tx.plannedExercise.deleteMany({
						where: { plannedSessionId: prev.id },
					});
					await tx.plannedSession.update({
						where: { id: prev.id },
						data: {
							date: getDateForDayOfWeek(weekStart, session.dayOfWeek),
							focus: session.focus,
							notes: session.notes,
							isRest: session.isRest,
							isAdjusted: false,
							baselineVolume: session.baselineVolume,
							exercises: {
								create: session.exercises.map((ex, index) => ({
									exerciseId: ex.exerciseId,
									order: index,
									sets: ex.sets,
									targetReps: ex.targetReps,
									targetSeconds: ex.targetSeconds,
									restSeconds: ex.restSeconds,
								})),
							},
						},
					});
				} else {
					await tx.plannedSession.create({
						data: {
							weeklyPlanId: existing.id,
							dayOfWeek: session.dayOfWeek,
							date: getDateForDayOfWeek(weekStart, session.dayOfWeek),
							focus: session.focus,
							notes: session.notes,
							isRest: session.isRest,
							baselineVolume: session.baselineVolume,
							exercises: {
								create: session.exercises.map((ex, index) => ({
									exerciseId: ex.exerciseId,
									order: index,
									sets: ex.sets,
									targetReps: ex.targetReps,
									targetSeconds: ex.targetSeconds,
									restSeconds: ex.restSeconds,
								})),
							},
						},
					});
				}
			}

			if (!quotaExceeded) {
				await tx.aiUsage.create({
					data: {
						userId,
						kind: "WEEKLY",
						date: dateKey,
						tokens,
						success: !fallbackUsed,
					},
				});
			}
		});

		return {
			ok: true,
			planId: existing.id,
			fallbackUsed,
			quotaExceeded,
			aiRemainingToday,
			preservedDays,
		};
	}

	const created = await db.$transaction(async (tx) => {
		await tx.weeklyPlan.updateMany({
			where: { userId, status: "ACTIVE" },
			data: { status: "ARCHIVED" },
		});

		const plan = await tx.weeklyPlan.create({
			data: {
				userId,
				weekStart,
				status: "ACTIVE",
				aiModel: fallbackUsed ? "rule-based-fallback" : usedModelId,
				notes: safePlan.notes,
				rawJson,
				splitConfig: splitConfigJson,
				fallbackUsed,
				sessions: {
					create: safePlan.sessions.map((session) => ({
						dayOfWeek: session.dayOfWeek,
						date: getDateForDayOfWeek(weekStart, session.dayOfWeek),
						focus: session.focus,
						notes: session.notes,
						isRest: session.isRest,
						baselineVolume: session.baselineVolume,
						exercises: {
							create: session.exercises.map((ex, index) => ({
								exerciseId: ex.exerciseId,
								order: index,
								sets: ex.sets,
								targetReps: ex.targetReps,
								targetSeconds: ex.targetSeconds,
								restSeconds: ex.restSeconds,
							})),
						},
					})),
				},
			},
			select: { id: true },
		});

		if (!quotaExceeded) {
			await tx.aiUsage.create({
				data: {
					userId,
					kind: "WEEKLY",
					date: dateKey,
					tokens,
					success: !fallbackUsed,
				},
			});
		}

		return plan;
	});

	return {
		ok: true,
		planId: created.id,
		fallbackUsed,
		quotaExceeded,
		aiRemainingToday,
		preservedDays: 0,
	};
}

export async function customizeWeeklyPlanForUser(
	userId: string,
	rawInput: CustomizeWeeklyPlanInput,
) {
	const parsed = CustomizeWeeklyPlanInputSchema.safeParse(rawInput);
	if (!parsed.success) {
		throw new Error(
			parsed.error.issues[0]?.message ?? "Invalid split configuration.",
		);
	}
	const input = parsed.data;

	const profile = await db.profile.findUnique({ where: { userId } });
	assertCanGeneratePlan(profile);
	if (!profile) throw new Error("Profile missing");

	const beginnerNoSkill =
		profile.experienceLevel === "NONE" && !profile.goals.includes("skills");
	const nextTrainingDays =
		input.splitConfig.mode === "PER_DAY"
			? resolveWeekSplitSchedule(input.splitConfig, profile.trainingDays, {
					beginnerNoSkill,
				}).trainingDays
			: (input.trainingDays ?? profile.trainingDays);

	if (input.scope === "DEFAULT_AND_WEEK") {
		await db.profile.update({
			where: { userId },
			data: {
				splitConfig: input.splitConfig as unknown as Prisma.InputJsonValue,
				trainingDays: nextTrainingDays,
			},
		});
	}

	const generated = await generateWeeklyPlanForUser(userId, {
		forceRegenerate: true,
		splitConfigOverride: input.splitConfig,
		trainingDaysOverride: nextTrainingDays,
	});
	if (!generated.ok) {
		throw new Error("No eligible exercises available for your profile.");
	}

	await syncTodayDailyQuestAfterPlanEdit(userId, profile.timezone);
	const plan = await getCurrentWeeklyPlan(userId, profile.timezone);

	return {
		plan,
		fallbackUsed: generated.fallbackUsed,
		quotaExceeded: generated.quotaExceeded ?? false,
		aiRemainingToday: generated.aiRemainingToday,
		preservedDays: generated.preservedDays ?? 0,
	};
}

export async function updateTrainingSplitPreferenceForUser(
	userId: string,
	rawInput: UpdateTrainingSplitPreferenceInput,
) {
	const parsed = UpdateTrainingSplitPreferenceInputSchema.safeParse(rawInput);
	if (!parsed.success) {
		throw new Error(
			parsed.error.issues[0]?.message ?? "Invalid training split preference.",
		);
	}
	const input = parsed.data;

	const profile = await db.profile.findUnique({ where: { userId } });
	assertCanGeneratePlan(profile);
	if (!profile) throw new Error("Profile missing");

	const beginnerNoSkill =
		profile.experienceLevel === "NONE" && !profile.goals.includes("skills");
	const nextTrainingDays =
		input.splitConfig.mode === "PER_DAY"
			? resolveWeekSplitSchedule(input.splitConfig, profile.trainingDays, {
					beginnerNoSkill,
				}).trainingDays
			: (input.trainingDays ?? profile.trainingDays);

	await db.profile.update({
		where: { userId },
		data: {
			splitConfig: input.splitConfig as unknown as Prisma.InputJsonValue,
			trainingDays: nextTrainingDays,
		},
	});

	if (input.regenerateCurrentWeek) {
		const dateKey = getLocalDateKey(profile.timezone);
		const weekStart = getWeekStartUtc(dateKey);
		const existingPlan = await db.weeklyPlan.findUnique({
			where: { userId_weekStart: { userId, weekStart } },
			select: { id: true },
		});

		if (existingPlan) {
			const regen = await generateWeeklyPlanForUser(userId, {
				forceRegenerate: true,
				splitConfigOverride: input.splitConfig,
				trainingDaysOverride: nextTrainingDays,
			});
			if (!regen.ok) {
				throw new Error("No eligible exercises available for your profile.");
			}
			await syncTodayDailyQuestAfterPlanEdit(userId, profile.timezone);
			return {
				updated: true as const,
				regenerated: true,
				fallbackUsed: regen.fallbackUsed,
				quotaExceeded: regen.quotaExceeded ?? false,
				aiRemainingToday: regen.aiRemainingToday,
			};
		}
	}

	return {
		updated: true as const,
		regenerated: false,
		fallbackUsed: false,
		quotaExceeded: false,
		aiRemainingToday: undefined as number | undefined,
	};
}

export async function updatePlannedSessionForUser(
	userId: string,
	rawInput: UpdatePlannedSessionInput,
) {
	const parsed = UpdatePlannedSessionInputSchema.safeParse(rawInput);
	if (!parsed.success) {
		throw new Error(
			parsed.error.issues[0]?.message ?? "Invalid planned session input.",
		);
	}
	const input = parsed.data;

	const [session, profile] = await Promise.all([
		db.plannedSession.findUnique({
			where: { id: input.plannedSessionId },
			include: {
				weeklyPlan: { select: { userId: true } },
				dailyCheckin: { select: { id: true } },
				workoutLogs: { select: { id: true }, take: 1 },
			},
		}),
		db.profile.findUnique({ where: { userId } }),
	]);
	assertCanGeneratePlan(profile);
	if (!profile) throw new Error("Profile missing");

	if (!session || session.weeklyPlan.userId !== userId) {
		throw new Error("Planned session not found.");
	}

	const todayKey = getLocalDateKey(profile.timezone);
	const sessionDateKey = session.date.toISOString().slice(0, 10);

	if (sessionDateKey < todayKey) {
		throw new Error("Past sessions cannot be edited.");
	}
	if (session.workoutLogs.length > 0) {
		throw new Error("Logged sessions cannot be edited.");
	}

	let normalizedExercises: NormalizedPlannedExercise[] = [];
	let newVolume = 0;

	if (!input.isRest) {
		const uniqueIds = Array.from(
			new Set(input.exercises.map((ex) => ex.exerciseId)),
		);
		if (uniqueIds.length !== input.exercises.length) {
			throw new Error(
				"Duplicate exercises are not allowed in the same session.",
			);
		}
		const foundExercises = await db.exercise.findMany({
			where: { id: { in: uniqueIds } },
			select: {
				id: true,
				difficulty: true,
				equipment: true,
				contraindications: true,
				status: true,
				measure: true,
			},
		});
		const exerciseById = new Map(foundExercises.map((ex) => [ex.id, ex]));

		if (exerciseById.size !== uniqueIds.length) {
			throw new Error("One or more selected exercises could not be found.");
		}

		normalizedExercises = input.exercises.map((item) => {
			const exercise = exerciseById.get(item.exerciseId);
			if (!exercise) {
				throw new Error("One or more selected exercises could not be found.");
			}
			const warnings = getExerciseEligibilityWarnings(exercise, {
				experienceLevel: profile.experienceLevel,
				equipment: profile.equipment,
				injuries: profile.injuries,
			});
			if (warnings.hardBlocked) {
				throw new Error(
					"Unverified exercises are locked for your current level.",
				);
			}
			return normalizePlannedExercise(item, exercise);
		});

		newVolume = computeSessionVolume(normalizedExercises);
	}

	await db.$transaction(async (tx) => {
		await tx.plannedSession.update({
			where: { id: session.id },
			data: {
				focus: input.focus,
				isRest: input.isRest,
				isAdjusted: true,
				baselineVolume: input.isRest ? 0 : newVolume,
				...(session.isRest !== input.isRest ? { notes: null } : {}),
			},
		});
		await tx.plannedExercise.deleteMany({
			where: { plannedSessionId: session.id },
		});
		if (!input.isRest && normalizedExercises.length > 0) {
			await tx.plannedExercise.createMany({
				data: normalizedExercises.map((ex, index) => ({
					plannedSessionId: session.id,
					exerciseId: ex.exerciseId,
					order: index,
					sets: ex.sets,
					targetReps: ex.targetReps,
					targetSeconds: ex.targetSeconds,
					restSeconds: ex.restSeconds,
				})),
			});
		}
	});

	if (sessionDateKey === todayKey) {
		await syncTodayDailyQuestAfterPlanEdit(userId, profile.timezone);
	}

	return { updated: true as const };
}

export async function getCachedExerciseCatalog() {
	"use cache";
	cacheLife("hours");
	cacheTag("exercises-catalog");

	return db.exercise.findMany({
		orderBy: [{ pattern: "asc" }, { difficulty: "asc" }, { name: "asc" }],
		select: {
			id: true,
			slug: true,
			name: true,
			pattern: true,
			difficulty: true,
			equipment: true,
			measure: true,
			cues: true,
			demoVideoId: true,
			demoImages: true,
			contraindications: true,
			primaryMuscles: true,
			secondaryMuscles: true,
			muscles: {
				select: {
					muscleGroup: true,
					role: true,
					activationWeight: true,
				},
				orderBy: { activationWeight: "desc" },
			},
			masteryTargetSets: true,
			masteryTargetReps: true,
			masteryTargetSeconds: true,
			progressionNextId: true,
			status: true,
			source: true,
			sourceUrl: true,
			license: true,
		},
	});
}

export async function getCurrentPlanPageData(
	userId: string,
	timezone?: string,
) {
	const todayKey = getLocalDateKey(timezone);
	const todayDayOfWeek = new Date(`${todayKey}T00:00:00.000Z`).getUTCDay();

	const [plan, allExercises] = await Promise.all([
		getCurrentWeeklyPlan(userId, timezone),
		getCachedExerciseCatalog(),
	]);

	return { todayKey, todayDayOfWeek, plan, allExercises };
}
