import { z } from "zod";
import { WeeklySplitConfigSchema } from "@/lib/ai/split-config";

export const CUSTOMIZE_PLAN_SCOPES = ["DEFAULT_AND_WEEK", "WEEK_ONLY"] as const;

export type CustomizePlanScope = (typeof CUSTOMIZE_PLAN_SCOPES)[number];

const TrainingDaysSchema = z
	.array(z.number().int().min(0).max(6))
	.min(1, "Select at least 1 training day.")
	.transform((days) => Array.from(new Set(days)))
	.pipe(
		z
			.array(z.number().int().min(0).max(6))
			.min(1, "Select at least 1 training day.")
			.max(6, "Select at most 6 training days to keep at least 1 rest day."),
	);

export const CustomizeWeeklyPlanInputSchema = z.object({
	splitConfig: WeeklySplitConfigSchema,
	scope: z.enum(CUSTOMIZE_PLAN_SCOPES),
	trainingDays: TrainingDaysSchema.optional(),
});

export const UpdateTrainingSplitPreferenceInputSchema = z.object({
	splitConfig: WeeklySplitConfigSchema,
	trainingDays: TrainingDaysSchema.optional(),
	regenerateCurrentWeek: z.boolean().optional().default(false),
});

export const ManualExerciseInputSchema = z
	.object({
		exerciseId: z.string().min(1),
		sets: z.number().int().min(1).max(6),
		targetReps: z.number().int().min(1).max(30).nullable(),
		targetSeconds: z.number().int().min(10).max(180).nullable(),
		restSeconds: z.number().int().min(30).max(180),
	})
	.refine(
		(value) => value.targetReps !== null || value.targetSeconds !== null,
		{
			message: "Either targetReps or targetSeconds must be provided.",
			path: ["targetReps"],
		},
	);

export const UpdatePlannedSessionInputSchema = z
	.object({
		plannedSessionId: z.string().min(1),
		focus: z.string().trim().min(1).max(80),
		isRest: z.boolean(),
		exercises: z.array(ManualExerciseInputSchema).max(8),
	})
	.refine((value) => value.isRest || value.exercises.length >= 1, {
		message: "Active training sessions must include at least one exercise.",
		path: ["exercises"],
	});

export type CustomizeWeeklyPlanInput = z.infer<
	typeof CustomizeWeeklyPlanInputSchema
>;
export type UpdateTrainingSplitPreferenceInput = z.infer<
	typeof UpdateTrainingSplitPreferenceInputSchema
>;
export type ManualExerciseInput = z.infer<typeof ManualExerciseInputSchema>;
export type UpdatePlannedSessionInput = z.infer<
	typeof UpdatePlannedSessionInputSchema
>;
