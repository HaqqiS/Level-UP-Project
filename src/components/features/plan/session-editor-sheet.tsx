"use client";

import {
	AlertCircle,
	ArrowDown,
	ArrowLeft,
	ArrowLeftRight,
	ArrowUp,
	Dumbbell,
	Loader2,
	Plus,
	Search,
	Trash2,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
	useEffect,
	useId,
	useMemo,
	useRef,
	useState,
	useTransition,
} from "react";
import { toast } from "sonner";
import type { ExerciseItem } from "@/components/features/exercises/types";
import { Alert, AlertAction, AlertDescription } from "@/components/reui/alert";
import { Badge } from "@/components/reui/badge";
import {
	NumberField,
	NumberFieldDecrement,
	NumberFieldGroup,
	NumberFieldIncrement,
	NumberFieldInput,
} from "@/components/reui/number-field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "@/components/ui/empty";
import {
	Field,
	FieldContent,
	FieldDescription,
	FieldError,
	FieldLabel,
	FieldTitle,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
	Item,
	ItemActions,
	ItemContent,
	ItemTitle,
} from "@/components/ui/item";
import { Label } from "@/components/ui/label";
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetFooter,
	SheetHeader,
	SheetTitle,
} from "@/components/ui/sheet";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
	type EligibilityWarningReason,
	getExerciseEligibilityWarnings,
	MOVEMENT_PATTERNS,
} from "@/lib/exercises/eligibility";
import { updatePlannedSessionAction } from "@/server/actions/plan";
import type { PlanCustomizationContext, PlannedSessionView } from "./types";

const MAX_EXERCISES = 8;
const PATTERN_FILTER_OPTIONS = ["ALL", ...MOVEMENT_PATTERNS] as const;
type PatternFilterOption = (typeof PATTERN_FILTER_OPTIONS)[number];

type DraftExerciseRow = {
	localId: string;
	exercise: ExerciseItem;
	sets: number;
	targetReps: number | null;
	targetSeconds: number | null;
	restSeconds: number;
};

type PickerState = null | { mode: "add" } | { mode: "swap"; index: number };

export interface SessionEditorSheetProps {
	session: PlannedSessionView | null;
	allExercises: readonly ExerciseItem[];
	customization: PlanCustomizationContext;
	onOpenChange: (open: boolean) => void;
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, Math.round(value)));
}

function buildDefaultTargets(exercise: ExerciseItem): {
	sets: number;
	targetReps: number | null;
	targetSeconds: number | null;
	restSeconds: number;
} {
	const sets = clamp(exercise.masteryTargetSets || 3, 1, 6);
	if (exercise.measure === "SECONDS") {
		return {
			sets,
			targetReps: null,
			targetSeconds: clamp(exercise.masteryTargetSeconds ?? 30, 10, 180),
			restSeconds: 60,
		};
	}
	return {
		sets,
		targetReps: clamp(exercise.masteryTargetReps ?? 8, 1, 30),
		targetSeconds: null,
		restSeconds: 60,
	};
}

function usesSecondsMeasure(row: DraftExerciseRow): boolean {
	return (
		row.exercise.measure === "SECONDS" ||
		(row.targetSeconds !== null && row.targetReps === null)
	);
}

function warningReasonKey(
	reason: EligibilityWarningReason,
):
	| "plan.editor.warningEquipment"
	| "plan.editor.warningInjury"
	| "plan.editor.warningDifficulty"
	| null {
	switch (reason) {
		case "equipment":
			return "plan.editor.warningEquipment";
		case "injury":
			return "plan.editor.warningInjury";
		case "difficulty":
			return "plan.editor.warningDifficulty";
		default:
			return null;
	}
}

export function SessionEditorSheet({
	session,
	allExercises,
	customization,
	onOpenChange,
}: SessionEditorSheetProps) {
	const t = useTranslations();
	const router = useRouter();
	const baseId = useId();
	const nextRowCounter = useRef(1);
	const [pending, startTransition] = useTransition();

	const [focus, setFocus] = useState("");
	const [isRest, setIsRest] = useState(false);
	const [rows, setRows] = useState<DraftExerciseRow[]>([]);
	const [pickerState, setPickerState] = useState<PickerState>(null);
	const [searchQuery, setSearchQuery] = useState("");
	const [patternFilter, setPatternFilter] =
		useState<PatternFilterOption>("ALL");
	const [showAllExercises, setShowAllExercises] = useState(false);
	const [validationError, setValidationError] = useState<string | null>(null);
	const [serverError, setServerError] = useState<string | null>(null);

	useEffect(() => {
		if (!session) return;
		setFocus(session.focus);
		setIsRest(session.isRest);
		setRows(
			session.exercises.map((item) => ({
				localId: item.id,
				exercise: item.exercise,
				sets: clamp(item.sets, 1, 6),
				targetReps:
					item.targetReps !== null ? clamp(item.targetReps, 1, 30) : null,
				targetSeconds:
					item.targetSeconds !== null
						? clamp(item.targetSeconds, 10, 180)
						: null,
				restSeconds: clamp(item.restSeconds, 30, 180),
			})),
		);
		setPickerState(null);
		setSearchQuery("");
		setPatternFilter("ALL");
		setShowAllExercises(false);
		setValidationError(null);
		setServerError(null);
	}, [session]);

	const eligibilityProfile = useMemo(
		() => ({
			experienceLevel: customization.experienceLevel,
			equipment: customization.equipment,
			injuries: customization.injuries,
		}),
		[
			customization.experienceLevel,
			customization.equipment,
			customization.injuries,
		],
	);

	const pickerCandidates = useMemo(() => {
		const normalizedQuery = searchQuery.trim().toLowerCase();
		const items = allExercises
			.map((exercise) => ({
				exercise,
				warnings: getExerciseEligibilityWarnings(exercise, eligibilityProfile),
			}))
			.filter(({ warnings }) => !warnings.hardBlocked)
			.filter(({ warnings }) => showAllExercises || warnings.eligible)
			.filter(
				({ exercise }) =>
					patternFilter === "ALL" || exercise.pattern === patternFilter,
			)
			.filter(({ exercise }) =>
				normalizedQuery.length === 0
					? true
					: exercise.name.toLowerCase().includes(normalizedQuery),
			);

		items.sort((a, b) => {
			if (a.warnings.eligible !== b.warnings.eligible) {
				return a.warnings.eligible ? -1 : 1;
			}
			return a.exercise.name.localeCompare(b.exercise.name);
		});

		return items;
	}, [
		allExercises,
		eligibilityProfile,
		showAllExercises,
		patternFilter,
		searchQuery,
	]);

	if (!session) return null;

	const currentSession = session;
	const dayLabel = t(
		`onboarding.schedule.dayNames.${currentSession.dayOfWeek}` as "onboarding.schedule.dayNames.0",
	);
	const selectedExerciseIds = new Set(rows.map((row) => row.exercise.id));
	const swapTargetRow =
		pickerState?.mode === "swap" ? rows[pickerState.index] : null;

	function handleMoveRow(index: number, direction: -1 | 1) {
		const targetIndex = index + direction;
		if (targetIndex < 0 || targetIndex >= rows.length) return;
		setRows((prev) => {
			const next = [...prev];
			const [moved] = next.splice(index, 1);
			next.splice(targetIndex, 0, moved);
			return next;
		});
	}

	function handleRemoveRow(index: number) {
		setRows((prev) => prev.filter((_, idx) => idx !== index));
	}

	function handleUpdateRow(
		index: number,
		updater: (row: DraftExerciseRow) => DraftExerciseRow,
	) {
		setRows((prev) =>
			prev.map((row, idx) => (idx === index ? updater(row) : row)),
		);
	}

	function handleOpenPicker(nextPicker: PickerState) {
		setSearchQuery("");
		setPatternFilter("ALL");
		setShowAllExercises(false);
		setPickerState(nextPicker);
	}

	function handlePickExercise(exercise: ExerciseItem) {
		if (!pickerState) return;
		setValidationError(null);

		if (pickerState.mode === "add") {
			if (
				rows.length >= MAX_EXERCISES ||
				rows.some((row) => row.exercise.id === exercise.id)
			) {
				return;
			}
			const defaults = buildDefaultTargets(exercise);
			const localId = `added-${nextRowCounter.current++}`;
			setRows((prev) => [
				...prev,
				{
					localId,
					exercise,
					...defaults,
				},
			]);
			setPickerState(null);
			return;
		}

		const targetIndex = pickerState.index;
		if (
			rows.some(
				(row, idx) => idx !== targetIndex && row.exercise.id === exercise.id,
			)
		) {
			return;
		}
		setRows((prev) =>
			prev.map((row, idx) => {
				if (idx !== targetIndex) return row;
				const defaults = buildDefaultTargets(exercise);
				const nextUsesSeconds = exercise.measure === "SECONDS";
				return {
					...row,
					exercise,
					targetReps: nextUsesSeconds
						? null
						: (row.targetReps ?? defaults.targetReps ?? 8),
					targetSeconds: nextUsesSeconds
						? (row.targetSeconds ?? defaults.targetSeconds ?? 30)
						: null,
				};
			}),
		);
		setPickerState(null);
	}

	function handleClearPickerFilters() {
		setSearchQuery("");
		setPatternFilter("ALL");
		setShowAllExercises(false);
	}

	function handleSave() {
		const trimmedFocus = focus.trim();
		if (trimmedFocus.length === 0) {
			setValidationError(t("plan.editor.validationFocusRequired"));
			return;
		}
		if (!isRest && rows.length === 0) {
			setValidationError(t("plan.editor.validationExerciseRequired"));
			return;
		}

		setValidationError(null);
		setServerError(null);

		startTransition(async () => {
			const payloadExercises = isRest
				? []
				: rows.map((row) => {
						const isSec = usesSecondsMeasure(row);
						return {
							exerciseId: row.exercise.id,
							sets: clamp(row.sets, 1, 6),
							targetReps: isSec ? null : clamp(row.targetReps ?? 8, 1, 30),
							targetSeconds: isSec
								? clamp(row.targetSeconds ?? 30, 10, 180)
								: null,
							restSeconds: clamp(row.restSeconds, 30, 180),
						};
					});

			const result = await updatePlannedSessionAction({
				plannedSessionId: currentSession.id,
				focus: trimmedFocus,
				isRest,
				exercises: payloadExercises,
			});

			if (result.error) {
				setServerError(result.error);
				toast.error(result.error);
				return;
			}

			toast.success(t("plan.editor.savedToast"));
			onOpenChange(false);
			router.refresh();
		});
	}

	return (
		<Sheet open={Boolean(session)} onOpenChange={onOpenChange}>
			<SheetContent side="bottom" className="max-h-[90dvh] overflow-hidden">
				{pickerState ? (
					<>
						<SheetHeader>
							<div className="flex items-center gap-2 pr-10">
								<Button
									type="button"
									variant="ghost"
									size="sm"
									onClick={() => setPickerState(null)}
								>
									<ArrowLeft aria-hidden="true" />
									{t("plan.editor.pickerBackButton")}
								</Button>
							</div>
							<SheetTitle>
								{pickerState.mode === "add"
									? t("plan.editor.pickerAddTitle")
									: t("plan.editor.pickerSwapTitle", {
											name: swapTargetRow?.exercise.name ?? "",
										})}
							</SheetTitle>
						</SheetHeader>

						<div className="flex flex-col gap-3 border-b px-6 pb-4">
							<Input
								type="search"
								value={searchQuery}
								onChange={(event) => setSearchQuery(event.target.value)}
								placeholder={t("plan.editor.pickerSearchPlaceholder")}
								aria-label={t("plan.editor.pickerSearchPlaceholder")}
							/>

							<ToggleGroup
								variant="outline"
								size="sm"
								className="flex w-full flex-wrap gap-1.5"
								value={[patternFilter]}
								onValueChange={(vals) => {
									const next = vals[0];
									if (next)
										setPatternFilter(String(next) as PatternFilterOption);
								}}
							>
								{PATTERN_FILTER_OPTIONS.map((pattern) => (
									<ToggleGroupItem key={pattern} value={pattern}>
										{t(
											`exercises.patterns.${pattern}` as "exercises.patterns.ALL",
										)}
									</ToggleGroupItem>
								))}
							</ToggleGroup>

							<FieldLabel htmlFor={`${baseId}-show-all`}>
								<Field orientation="horizontal">
									<Checkbox
										id={`${baseId}-show-all`}
										checked={showAllExercises}
										onCheckedChange={(checked) =>
											setShowAllExercises(Boolean(checked))
										}
									/>
									<FieldContent>
										<FieldTitle>
											{t("plan.editor.pickerShowAllLabel")}
										</FieldTitle>
										<FieldDescription className="text-xs">
											{t("plan.editor.pickerShowAllHint")}
										</FieldDescription>
									</FieldContent>
								</Field>
							</FieldLabel>
						</div>

						<div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">
							{pickerCandidates.length === 0 ? (
								<Empty>
									<EmptyHeader>
										<EmptyMedia variant="icon">
											<Search aria-hidden="true" />
										</EmptyMedia>
										<EmptyTitle>{t("plan.editor.pickerEmptyTitle")}</EmptyTitle>
										<EmptyDescription>
											{t("plan.editor.pickerEmptyDescription")}
										</EmptyDescription>
									</EmptyHeader>
									<EmptyContent>
										<Button
											type="button"
											variant="outline"
											size="sm"
											onClick={handleClearPickerFilters}
										>
											{t("plan.editor.pickerClearFilters")}
										</Button>
									</EmptyContent>
								</Empty>
							) : (
								<div className="flex flex-col gap-2">
									{pickerCandidates.map(({ exercise, warnings }) => {
										const isAdded = selectedExerciseIds.has(exercise.id);
										const isDuplicate =
											pickerState.mode === "add"
												? isAdded
												: isAdded && exercise.id !== swapTargetRow?.exercise.id;
										const warningPills = showAllExercises
											? warnings.reasons
													.map((reason) => warningReasonKey(reason))
													.filter(
														(key): key is NonNullable<typeof key> =>
															key !== null,
													)
											: [];

										return (
											<Item key={exercise.id} variant="outline" size="xs">
												<ItemContent className="min-w-0 gap-1">
													<ItemTitle className="truncate">
														{exercise.name}
													</ItemTitle>
													<div className="flex flex-wrap items-center gap-1">
														<Badge variant="outline">
															{t(
																`exercises.patterns.${exercise.pattern}` as "exercises.patterns.PUSH",
															)}
														</Badge>
														<Badge variant="outline" className="tabular-nums">
															{t("exercises.levelBadge", {
																level: exercise.difficulty,
															})}
														</Badge>
														{isAdded && (
															<Badge variant="outline">
																{t("plan.editor.pickerAlreadyAdded")}
															</Badge>
														)}
														{warningPills.map((key) => (
															<Badge key={key} variant="warning-light">
																{t(key)}
															</Badge>
														))}
													</div>
												</ItemContent>
												<ItemActions>
													<Button
														type="button"
														size="xs"
														variant="outline"
														disabled={isDuplicate}
														onClick={() => handlePickExercise(exercise)}
													>
														{t("plan.editor.pickerSelectButton")}
													</Button>
												</ItemActions>
											</Item>
										);
									})}
								</div>
							)}
						</div>
					</>
				) : (
					<>
						<SheetHeader>
							<SheetTitle>
								{t("plan.editor.title", { day: dayLabel })}
							</SheetTitle>
							<SheetDescription>
								{t("plan.editor.description")}
							</SheetDescription>
						</SheetHeader>

						<div className="min-h-0 flex-1 overflow-y-auto px-6">
							<div className="flex flex-col gap-4 pb-4">
								<Field className="gap-1.5">
									<Label htmlFor={`${baseId}-focus`}>
										{t("plan.editor.focusLabel")}
									</Label>
									<Input
										id={`${baseId}-focus`}
										value={focus}
										maxLength={80}
										disabled={pending}
										placeholder={t("plan.editor.focusPlaceholder")}
										onChange={(event) => {
											setFocus(event.target.value);
											setValidationError(null);
										}}
									/>
								</Field>

								<FieldLabel htmlFor={`${baseId}-is-rest`}>
									<Field orientation="horizontal">
										<Checkbox
											id={`${baseId}-is-rest`}
											checked={isRest}
											disabled={pending}
											onCheckedChange={(checked) => {
												setIsRest(Boolean(checked));
												setValidationError(null);
											}}
										/>
										<FieldContent>
											<FieldTitle>{t("plan.editor.restDayLabel")}</FieldTitle>
											<FieldDescription className="text-xs">
												{t("plan.editor.restDayHint")}
											</FieldDescription>
										</FieldContent>
									</Field>
								</FieldLabel>

								{!isRest && (
									<div className="flex flex-col gap-3">
										<div className="flex items-center justify-between gap-2">
											<span className="text-sm font-medium tabular-nums">
												{t("plan.editor.exercisesHeading", {
													count: rows.length,
													max: MAX_EXERCISES,
												})}
											</span>
											<Button
												type="button"
												variant="outline"
												size="sm"
												disabled={pending || rows.length >= MAX_EXERCISES}
												onClick={() => handleOpenPicker({ mode: "add" })}
											>
												<Plus aria-hidden="true" />
												{t("plan.editor.addExerciseButton")}
											</Button>
										</div>

										{rows.length >= MAX_EXERCISES && (
											<p className="text-xs text-muted-foreground">
												{t("plan.editor.maxExercisesHint")}
											</p>
										)}

										{rows.length === 0 ? (
											<Empty>
												<EmptyHeader>
													<EmptyMedia variant="icon">
														<Dumbbell aria-hidden="true" />
													</EmptyMedia>
													<EmptyTitle>
														{t("plan.editor.emptyExercisesTitle")}
													</EmptyTitle>
													<EmptyDescription>
														{t("plan.editor.emptyExercisesDescription")}
													</EmptyDescription>
												</EmptyHeader>
												<EmptyContent>
													<Button
														type="button"
														size="sm"
														disabled={pending}
														onClick={() => handleOpenPicker({ mode: "add" })}
													>
														<Plus aria-hidden="true" />
														{t("plan.editor.addExerciseButton")}
													</Button>
												</EmptyContent>
											</Empty>
										) : (
											<div className="flex flex-col gap-3">
												{rows.map((row, index) => {
													const isSec = usesSecondsMeasure(row);
													const setsFieldId = `${baseId}-${row.localId}-sets`;
													const targetFieldId = `${baseId}-${row.localId}-target`;
													const restFieldId = `${baseId}-${row.localId}-rest`;

													return (
														<Item
															key={row.localId}
															variant="outline"
															size="sm"
															className="flex-col items-stretch gap-3"
														>
															<div className="flex w-full items-start justify-between gap-2">
																<div className="flex min-w-0 flex-1 flex-col gap-1">
																	<p className="truncate text-sm font-semibold">
																		{row.exercise.name}
																	</p>
																	<Badge variant="outline">
																		{t(
																			`exercises.patterns.${row.exercise.pattern}` as "exercises.patterns.PUSH",
																		)}
																	</Badge>
																</div>
																<div className="flex shrink-0 items-center gap-1">
																	<Button
																		type="button"
																		variant="ghost"
																		size="icon-xs"
																		disabled={pending || index === 0}
																		aria-label={t("plan.editor.moveUpAria", {
																			name: row.exercise.name,
																		})}
																		onClick={() => handleMoveRow(index, -1)}
																	>
																		<ArrowUp aria-hidden="true" />
																	</Button>
																	<Button
																		type="button"
																		variant="ghost"
																		size="icon-xs"
																		disabled={
																			pending || index === rows.length - 1
																		}
																		aria-label={t("plan.editor.moveDownAria", {
																			name: row.exercise.name,
																		})}
																		onClick={() => handleMoveRow(index, 1)}
																	>
																		<ArrowDown aria-hidden="true" />
																	</Button>
																	<Button
																		type="button"
																		variant="outline"
																		size="xs"
																		disabled={pending}
																		onClick={() =>
																			handleOpenPicker({ mode: "swap", index })
																		}
																	>
																		<ArrowLeftRight aria-hidden="true" />
																		{t("plan.editor.swapButton")}
																	</Button>
																	<Button
																		type="button"
																		variant="ghost"
																		size="icon-xs"
																		disabled={pending}
																		aria-label={t("plan.editor.removeAria", {
																			name: row.exercise.name,
																		})}
																		onClick={() => handleRemoveRow(index)}
																	>
																		<Trash2 aria-hidden="true" />
																	</Button>
																</div>
															</div>

															<div className="grid w-full grid-cols-3 gap-2">
																<NumberField
																	id={setsFieldId}
																	size="sm"
																	min={1}
																	max={6}
																	step={1}
																	disabled={pending}
																	value={row.sets}
																	onValueChange={(val) => {
																		if (val === null) return;
																		handleUpdateRow(index, (prev) => ({
																			...prev,
																			sets: clamp(val, 1, 6),
																		}));
																	}}
																	className="gap-1"
																>
																	<Label
																		htmlFor={setsFieldId}
																		className="text-xs text-muted-foreground"
																	>
																		{t("plan.editor.setsLabel")}
																	</Label>
																	<NumberFieldGroup>
																		<NumberFieldDecrement />
																		<NumberFieldInput />
																		<NumberFieldIncrement />
																	</NumberFieldGroup>
																</NumberField>

																{isSec ? (
																	<NumberField
																		key="seconds"
																		id={targetFieldId}
																		size="sm"
																		min={10}
																		max={180}
																		step={5}
																		disabled={pending}
																		value={row.targetSeconds ?? 30}
																		onValueChange={(val) => {
																			if (val === null) return;
																			handleUpdateRow(index, (prev) => ({
																				...prev,
																				targetReps: null,
																				targetSeconds: clamp(val, 10, 180),
																			}));
																		}}
																		className="gap-1"
																	>
																		<Label
																			htmlFor={targetFieldId}
																			className="text-xs text-muted-foreground"
																		>
																			{t("plan.editor.secondsLabel")}
																		</Label>
																		<NumberFieldGroup>
																			<NumberFieldDecrement />
																			<NumberFieldInput />
																			<NumberFieldIncrement />
																		</NumberFieldGroup>
																	</NumberField>
																) : (
																	<NumberField
																		key="reps"
																		id={targetFieldId}
																		size="sm"
																		min={1}
																		max={30}
																		step={1}
																		disabled={pending}
																		value={row.targetReps ?? 8}
																		onValueChange={(val) => {
																			if (val === null) return;
																			handleUpdateRow(index, (prev) => ({
																				...prev,
																				targetReps: clamp(val, 1, 30),
																				targetSeconds: null,
																			}));
																		}}
																		className="gap-1"
																	>
																		<Label
																			htmlFor={targetFieldId}
																			className="text-xs text-muted-foreground"
																		>
																			{t("plan.editor.repsLabel")}
																		</Label>
																		<NumberFieldGroup>
																			<NumberFieldDecrement />
																			<NumberFieldInput />
																			<NumberFieldIncrement />
																		</NumberFieldGroup>
																	</NumberField>
																)}

																<NumberField
																	id={restFieldId}
																	size="sm"
																	min={30}
																	max={180}
																	step={15}
																	disabled={pending}
																	value={row.restSeconds}
																	onValueChange={(val) => {
																		if (val === null) return;
																		handleUpdateRow(index, (prev) => ({
																			...prev,
																			restSeconds: clamp(val, 30, 180),
																		}));
																	}}
																	className="gap-1"
																>
																	<Label
																		htmlFor={restFieldId}
																		className="text-xs text-muted-foreground"
																	>
																		{t("plan.editor.restSecondsLabel")}
																	</Label>
																	<NumberFieldGroup>
																		<NumberFieldDecrement />
																		<NumberFieldInput />
																		<NumberFieldIncrement />
																	</NumberFieldGroup>
																</NumberField>
															</div>
														</Item>
													);
												})}
											</div>
										)}
									</div>
								)}

								{validationError && (
									<FieldError className="text-xs">{validationError}</FieldError>
								)}

								{serverError && (
									<Alert variant="destructive">
										<AlertCircle aria-hidden="true" />
										<AlertDescription>{serverError}</AlertDescription>
										<AlertAction>
											<Button
												type="button"
												variant="outline"
												size="xs"
												disabled={pending}
												onClick={handleSave}
											>
												{t("plan.editor.retryButton")}
											</Button>
										</AlertAction>
									</Alert>
								)}
							</div>
						</div>

						<SheetFooter className="border-t">
							<Button
								type="button"
								className="w-full"
								disabled={pending}
								onClick={handleSave}
							>
								{pending && (
									<Loader2 className="animate-spin" aria-hidden="true" />
								)}
								{pending
									? t("plan.editor.savingButton")
									: t("plan.editor.saveButton")}
							</Button>
						</SheetFooter>
					</>
				)}
			</SheetContent>
		</Sheet>
	);
}
