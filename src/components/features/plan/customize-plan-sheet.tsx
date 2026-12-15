"use client";

import { AlertCircle, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useId, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import type { ExerciseItem } from "@/components/features/exercises/types";
import { Alert, AlertAction, AlertDescription } from "@/components/reui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
	Field,
	FieldContent,
	FieldDescription,
	FieldLabel,
	FieldTitle,
} from "@/components/ui/field";
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetFooter,
	SheetHeader,
	SheetTitle,
} from "@/components/ui/sheet";
import {
	resolveWeekSplitSchedule,
	type WeeklySplitConfig,
} from "@/lib/ai/split-config";
import { customizeWeeklyPlanAction } from "@/server/actions/plan";
import {
	isSplitConfigValid,
	SplitConfigEditor,
	type SplitConfigEditorExercise,
} from "./split-config-editor";
import type { PlanCustomizationContext } from "./types";

export interface CustomizePlanSheetProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	currentSplitConfig: WeeklySplitConfig;
	customization: PlanCustomizationContext;
	allExercises: readonly ExerciseItem[];
}

function resolveInitialTrainingDays(
	splitConfig: WeeklySplitConfig,
	fallbackDays: number[],
): number[] {
	if (splitConfig.mode === "PER_DAY") {
		return resolveWeekSplitSchedule(splitConfig, fallbackDays).trainingDays;
	}
	return fallbackDays;
}

export function CustomizePlanSheet({
	open,
	onOpenChange,
	currentSplitConfig,
	customization,
	allExercises,
}: CustomizePlanSheetProps) {
	const t = useTranslations();
	const router = useRouter();
	const saveDefaultId = useId();
	const [pending, startTransition] = useTransition();

	const [draftSplitConfig, setDraftSplitConfig] =
		useState<WeeklySplitConfig>(currentSplitConfig);
	const [draftTrainingDays, setDraftTrainingDays] = useState<number[]>(() =>
		resolveInitialTrainingDays(currentSplitConfig, customization.trainingDays),
	);
	const [saveAsDefault, setSaveAsDefault] = useState(true);
	const [errorMessage, setErrorMessage] = useState<string | null>(null);

	useEffect(() => {
		if (!open) return;
		setDraftSplitConfig(currentSplitConfig);
		setDraftTrainingDays(
			resolveInitialTrainingDays(
				currentSplitConfig,
				customization.trainingDays,
			),
		);
		setSaveAsDefault(true);
		setErrorMessage(null);
	}, [open, currentSplitConfig, customization.trainingDays]);

	const editorExercises = useMemo<SplitConfigEditorExercise[]>(
		() =>
			allExercises.map((exercise) => ({
				id: exercise.id,
				movementPattern: exercise.pattern,
				difficulty: exercise.difficulty,
				equipment: exercise.equipment,
				contraindications: exercise.contraindications,
				status: exercise.status,
			})),
		[allExercises],
	);

	const canSubmit = isSplitConfigValid(draftSplitConfig, draftTrainingDays);

	function handleSubmit() {
		if (!canSubmit || pending) return;
		setErrorMessage(null);

		startTransition(async () => {
			const result = await customizeWeeklyPlanAction({
				splitConfig: draftSplitConfig,
				scope: saveAsDefault ? "DEFAULT_AND_WEEK" : "WEEK_ONLY",
				trainingDays:
					draftSplitConfig.mode === "PER_DAY" ? undefined : draftTrainingDays,
			});

			if (result.error) {
				setErrorMessage(result.error);
				return;
			}

			const preserved = result.preservedDays ?? 0;
			if (result.quotaExceeded) {
				toast.info(
					preserved > 0
						? t("plan.customize.quotaFallbackWithPreservedToast", { preserved })
						: t("plan.customize.quotaFallbackToast"),
				);
			} else if (result.fallbackUsed) {
				toast.info(
					preserved > 0
						? t("plan.customize.fallbackWithPreservedToast", { preserved })
						: t("plan.customize.fallbackToast"),
				);
			} else {
				toast.success(
					preserved > 0
						? t("plan.customize.successWithPreservedToast", { preserved })
						: t("plan.customize.successToast"),
				);
			}

			onOpenChange(false);
			router.refresh();
		});
	}

	return (
		<Sheet open={open} onOpenChange={onOpenChange}>
			<SheetContent side="bottom" className="max-h-[90dvh] overflow-hidden">
				<SheetHeader>
					<SheetTitle>{t("plan.customize.title")}</SheetTitle>
					<SheetDescription>{t("plan.customize.description")}</SheetDescription>
				</SheetHeader>

				<div className="min-h-0 flex-1 overflow-y-auto px-6">
					<div className="flex flex-col gap-4 pb-4">
						<SplitConfigEditor
							value={draftSplitConfig}
							onChange={setDraftSplitConfig}
							trainingDays={draftTrainingDays}
							onTrainingDaysChange={setDraftTrainingDays}
							experienceLevel={customization.experienceLevel}
							equipment={customization.equipment}
							injuries={customization.injuries}
							allExercises={editorExercises}
							disabled={pending}
						/>

						<FieldLabel htmlFor={saveDefaultId}>
							<Field orientation="horizontal">
								<Checkbox
									id={saveDefaultId}
									checked={saveAsDefault}
									disabled={pending}
									onCheckedChange={(checked) =>
										setSaveAsDefault(Boolean(checked))
									}
								/>
								<FieldContent>
									<FieldTitle>
										{t("plan.customize.saveAsDefaultLabel")}
									</FieldTitle>
									<FieldDescription className="text-xs">
										{t("plan.customize.saveAsDefaultHint")}
									</FieldDescription>
								</FieldContent>
							</Field>
						</FieldLabel>

						<p className="text-xs text-muted-foreground">
							{t("plan.customize.preservationNote")}
						</p>

						{errorMessage && (
							<Alert variant="destructive">
								<AlertCircle aria-hidden="true" />
								<AlertDescription>{errorMessage}</AlertDescription>
								<AlertAction>
									<Button
										type="button"
										variant="outline"
										size="xs"
										disabled={pending}
										onClick={handleSubmit}
									>
										{t("plan.customize.retryButton")}
									</Button>
								</AlertAction>
							</Alert>
						)}
					</div>
				</div>

				<SheetFooter className="border-t">
					<p
						role="status"
						aria-live="polite"
						className="text-center text-xs text-muted-foreground tabular-nums"
					>
						{customization.aiRegensRemainingToday > 0
							? t("plan.customize.aiRemaining", {
									remaining: customization.aiRegensRemainingToday,
									limit: customization.aiRegensLimitToday,
								})
							: t("plan.customize.aiQuotaExhausted", {
									limit: customization.aiRegensLimitToday,
								})}
					</p>
					<Button
						type="button"
						className="w-full"
						disabled={pending || !canSubmit}
						onClick={handleSubmit}
					>
						{pending && <Loader2 className="animate-spin" aria-hidden="true" />}
						{pending
							? t("plan.customize.submittingButton")
							: t("plan.customize.submitButton")}
					</Button>
				</SheetFooter>
			</SheetContent>
		</Sheet>
	);
}
