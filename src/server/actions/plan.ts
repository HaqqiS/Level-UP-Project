"use server";
import { revalidatePath } from "next/cache";
import type { DailyCheckinInput } from "@/lib/ai/plan-schema";
import { requireOnboarded } from "@/lib/auth/session";
import type {
	CustomizeWeeklyPlanInput,
	UpdatePlannedSessionInput,
	UpdateTrainingSplitPreferenceInput,
} from "@/lib/validation/plan-edit";
import {
	type CheckinResult,
	submitDailyCheckinAndAdjust,
} from "@/server/services/daily-checkin-service";
import { ensureTodayQuestsAndStats } from "@/server/services/gamification-service";
import {
	customizeWeeklyPlanForUser,
	type GeneratePlanResult,
	generateWeeklyPlanForUser,
	updatePlannedSessionForUser,
	updateTrainingSplitPreferenceForUser,
} from "@/server/services/weekly-plan-service";

export type PlanActionState =
	| {
			ok: true;
			planId: string;
			generated: true;
			fallbackUsed: boolean;
			quotaExceeded?: boolean;
			aiRemainingToday?: number;
			preservedDays?: number;
			error?: undefined;
	  }
	| {
			ok: false;
			reason?: "no_eligible_exercises";
			error: string;
			generated?: false;
			fallbackUsed?: boolean;
			quotaExceeded?: boolean;
			aiRemainingToday?: number;
			preservedDays?: number;
	  };

function revalidatePlanRoutes() {
	revalidatePath("/today");
	revalidatePath("/calendar");
	revalidatePath("/plan");
	revalidatePath("/profile");
}

export async function generateCurrentWeekPlanAction(): Promise<GeneratePlanResult> {
	const { session } = await requireOnboarded();
	const result = await generateWeeklyPlanForUser(session.user.id);
	if (result.ok) {
		await ensureTodayQuestsAndStats(session.user.id);
		revalidatePlanRoutes();
	}
	return result;
}

export async function regenerateFallbackWeeklyPlanAction(): Promise<PlanActionState> {
	const { session } = await requireOnboarded();
	try {
		const result = await generateWeeklyPlanForUser(session.user.id, {
			forceRegenerateFallback: true,
		});
		if (!result.ok) {
			return {
				ok: false,
				reason: result.reason,
				error: "No eligible exercises available for your profile.",
				generated: false,
			};
		}
		await ensureTodayQuestsAndStats(session.user.id);
		revalidatePlanRoutes();
		return {
			...result,
			generated: true,
		};
	} catch (error) {
		return {
			ok: false,
			error:
				error instanceof Error
					? error.message
					: "Failed to regenerate weekly plan.",
			generated: false,
		};
	}
}

export async function customizeWeeklyPlanAction(
	rawInput: CustomizeWeeklyPlanInput,
): Promise<{
	error?: string;
	fallbackUsed?: boolean;
	quotaExceeded?: boolean;
	aiRemainingToday?: number;
	preservedDays?: number;
}> {
	const { session } = await requireOnboarded();
	try {
		const result = await customizeWeeklyPlanForUser(session.user.id, rawInput);
		revalidatePlanRoutes();
		return {
			fallbackUsed: result.fallbackUsed,
			quotaExceeded: result.quotaExceeded,
			aiRemainingToday: result.aiRemainingToday,
			preservedDays: result.preservedDays,
		};
	} catch (error) {
		return {
			error:
				error instanceof Error
					? error.message
					: "Failed to customize weekly plan.",
		};
	}
}

export async function updatePlannedSessionAction(
	rawInput: UpdatePlannedSessionInput,
): Promise<{
	error?: string;
	updated?: boolean;
}> {
	const { session } = await requireOnboarded();
	try {
		const result = await updatePlannedSessionForUser(session.user.id, rawInput);
		revalidatePlanRoutes();
		return { updated: result.updated };
	} catch (error) {
		return {
			error:
				error instanceof Error
					? error.message
					: "Failed to update workout session.",
		};
	}
}

export async function updateTrainingSplitPreferenceAction(
	rawInput: UpdateTrainingSplitPreferenceInput,
): Promise<{
	error?: string;
	updated?: boolean;
	regenerated?: boolean;
	fallbackUsed?: boolean;
	quotaExceeded?: boolean;
	aiRemainingToday?: number;
}> {
	const { session } = await requireOnboarded();
	try {
		const result = await updateTrainingSplitPreferenceForUser(
			session.user.id,
			rawInput,
		);
		revalidatePlanRoutes();
		return {
			updated: result.updated,
			regenerated: result.regenerated,
			fallbackUsed: result.fallbackUsed,
			quotaExceeded: result.quotaExceeded,
			aiRemainingToday: result.aiRemainingToday,
		};
	} catch (error) {
		return {
			error:
				error instanceof Error
					? error.message
					: "Failed to update training split preference.",
		};
	}
}

export async function submitDailyCheckinAction(
	input: DailyCheckinInput,
): Promise<CheckinResult> {
	const { session } = await requireOnboarded();
	const result = await submitDailyCheckinAndAdjust({
		userId: session.user.id,
		input,
	});
	if (result.ok) {
		await ensureTodayQuestsAndStats(session.user.id);
		revalidatePlanRoutes();
	}
	return result;
}
