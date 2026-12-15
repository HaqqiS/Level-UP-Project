"use client";
import { AlertCircle, Dumbbell, Loader2, Save } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useId, useState, useTransition } from "react";
import { toast } from "sonner";
import {
	isSplitConfigValid,
	SplitConfigEditor,
	type SplitConfigEditorExercise,
} from "@/components/features/plan/split-config-editor";
import { Alert, AlertAction, AlertDescription } from "@/components/reui/alert";
import { Badge } from "@/components/reui/badge";
import { Button } from "@/components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardFooter,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
	Field,
	FieldContent,
	FieldDescription,
	FieldLabel,
	FieldTitle,
} from "@/components/ui/field";
import {
	describeSplitConfig,
	resolveWeekSplitSchedule,
	type WeeklySplitConfig,
} from "@/lib/ai/split-config";
import type { ExperienceLevel } from "@/lib/exercises/eligibility";
import { updateTrainingSplitPreferenceAction } from "@/server/actions/plan";

export interface TrainingSplitCardProps {
	initialSplitConfig: WeeklySplitConfig;
	initialTrainingDays: number[];
	experienceLevel: ExperienceLevel;
	equipment: string[];
	injuries: string[];
	allExercises?: SplitConfigEditorExercise[];
	hasActiveWeeklyPlan: boolean;
	embedded?: boolean;
	onSaved?: (next: {
		splitConfig: WeeklySplitConfig;
		trainingDays: number[];
	}) => void;
}

export function TrainingSplitCard({
	initialSplitConfig,
	initialTrainingDays,
	experienceLevel,
	equipment,
	injuries,
	allExercises,
	hasActiveWeeklyPlan,
	embedded = false,
	onSaved,
}: TrainingSplitCardProps) {
	const t = useTranslations();
	const router = useRouter();
	const regenerateId = useId();
	const [splitConfig, setSplitConfig] =
		useState<WeeklySplitConfig>(initialSplitConfig);
	const [trainingDays, setTrainingDays] = useState<number[]>(() =>
		initialSplitConfig.mode === "PER_DAY"
			? resolveWeekSplitSchedule(initialSplitConfig, initialTrainingDays)
					.trainingDays
			: initialTrainingDays,
	);
	const [regenerateCurrentWeek, setRegenerateCurrentWeek] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [pending, startTransition] = useTransition();

	const canSubmit = isSplitConfigValid(splitConfig, trainingDays);

	function handleSave() {
		if (!canSubmit || pending) return;
		setError(null);
		const effectiveTrainingDays =
			splitConfig.mode === "PER_DAY"
				? resolveWeekSplitSchedule(splitConfig, trainingDays).trainingDays
				: trainingDays;

		startTransition(async () => {
			try {
				const result = await updateTrainingSplitPreferenceAction({
					splitConfig,
					trainingDays: effectiveTrainingDays,
					regenerateCurrentWeek: hasActiveWeeklyPlan && regenerateCurrentWeek,
				});

				if (result.error) {
					setError(result.error);
					return;
				}

				if (result.regenerated) {
					if (result.fallbackUsed || result.quotaExceeded) {
						toast.info(t("profile.split.savedFallbackToast"));
					} else {
						toast.success(t("profile.split.savedAndRegeneratedToast"));
					}
				} else {
					toast.success(t("profile.split.savedToast"));
				}

				onSaved?.({
					splitConfig,
					trainingDays: effectiveTrainingDays,
				});
				router.refresh();
			} catch {
				setError(t("common.error"));
			}
		});
	}

	const fieldsContent = (
		<div className="flex flex-col gap-4">
			<SplitConfigEditor
				value={splitConfig}
				onChange={setSplitConfig}
				trainingDays={trainingDays}
				onTrainingDaysChange={setTrainingDays}
				experienceLevel={experienceLevel}
				equipment={equipment}
				injuries={injuries}
				allExercises={allExercises}
				disabled={pending}
			/>

			{hasActiveWeeklyPlan && (
				<FieldLabel htmlFor={regenerateId}>
					<Field orientation="horizontal">
						<Checkbox
							id={regenerateId}
							checked={regenerateCurrentWeek}
							disabled={pending}
							onCheckedChange={(checked) =>
								setRegenerateCurrentWeek(checked === true)
							}
						/>
						<FieldContent>
							<FieldTitle>{t("profile.split.regenerateLabel")}</FieldTitle>
							<FieldDescription>
								{t("profile.split.regenerateHint")}
							</FieldDescription>
						</FieldContent>
					</Field>
				</FieldLabel>
			)}

			{error && (
				<Alert variant="destructive" aria-live="polite">
					<AlertCircle aria-hidden="true" />
					<AlertDescription>{error}</AlertDescription>
					<AlertAction>
						<Button
							type="button"
							variant="outline"
							size="xs"
							disabled={pending || !canSubmit}
							onClick={handleSave}
						>
							{t("plan.customize.retryButton")}
						</Button>
					</AlertAction>
				</Alert>
			)}
		</div>
	);

	const saveButton = (
		<Button
			type="button"
			className="w-full"
			disabled={pending || !canSubmit}
			onClick={handleSave}
		>
			{pending ? (
				<Loader2 className="animate-spin" aria-hidden="true" />
			) : (
				<Save aria-hidden="true" />
			)}
			{pending
				? t("profile.split.savingButton")
				: t("profile.split.saveButton")}
		</Button>
	);

	if (embedded) {
		return (
			<div className="flex flex-col gap-4 px-6 pb-6">
				{fieldsContent}
				{saveButton}
			</div>
		);
	}

	return (
		<Card size="sm">
			<CardHeader>
				<div className="flex flex-wrap items-center justify-between gap-2">
					<CardTitle className="flex items-center gap-2">
						<Dumbbell className="size-4 text-primary" aria-hidden="true" />
						{t("profile.split.sheetTitle")}
					</CardTitle>
					<Badge variant="outline">{describeSplitConfig(splitConfig)}</Badge>
				</div>
				<CardDescription>{t("profile.split.sheetDescription")}</CardDescription>
			</CardHeader>

			<CardContent className="flex flex-col gap-4">{fieldsContent}</CardContent>

			<CardFooter className="flex-col items-stretch gap-2">
				{saveButton}
			</CardFooter>
		</Card>
	);
}
