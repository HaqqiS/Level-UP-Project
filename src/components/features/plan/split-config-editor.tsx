"use client";

import { cn } from "cn";
import { TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/reui/alert";
import { Badge } from "@/components/reui/badge";
import { Button } from "@/components/ui/button";
import {
	FieldDescription,
	FieldError,
	FieldLegend,
	FieldSet,
} from "@/components/ui/field";
import {
	Item,
	ItemContent,
	ItemDescription,
	ItemTitle,
} from "@/components/ui/item";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
	buildPresetDayMap,
	SPLIT_PRESET_META,
	type SplitMode,
	type SplitPreset,
	type WeeklySplitConfig,
} from "@/lib/ai/split-config";
import {
	type ExperienceLevel,
	filterEligibleExercises,
	MOVEMENT_PATTERNS,
	type MovementPattern,
} from "@/lib/exercises/eligibility";

const ORDERED_WEEK_DAYS = [1, 2, 3, 4, 5, 6, 0] as const;
const LOW_POOL_THRESHOLD = 3;

const QUICK_FILL_PRESETS: readonly {
	id: SplitPreset;
	labelKey:
		| "quickFillPpl"
		| "quickFillUpperLower"
		| "quickFillFullBody"
		| "quickFillPushOnly";
}[] = [
	{ id: "PPL", labelKey: "quickFillPpl" },
	{ id: "UPPER_LOWER", labelKey: "quickFillUpperLower" },
	{ id: "FULL_BODY", labelKey: "quickFillFullBody" },
	{ id: "PUSH_ONLY", labelKey: "quickFillPushOnly" },
];

export interface SplitConfigEditorExercise {
	id: string;
	movementPattern: MovementPattern;
	difficulty: number;
	equipment: string[];
	contraindications: string[];
	status: string;
}

export interface SplitConfigEditorProps {
	value: WeeklySplitConfig;
	onChange: (next: WeeklySplitConfig) => void;
	trainingDays: number[];
	onTrainingDaysChange?: (days: number[]) => void;
	experienceLevel: ExperienceLevel;
	equipment: string[];
	injuries: string[];
	allExercises?: SplitConfigEditorExercise[];
	disabled?: boolean;
}

export function isSplitConfigValid(
	config: WeeklySplitConfig,
	trainingDays: number[],
): boolean {
	if (config.mode === "PER_DAY") {
		let activeDays = 0;
		for (const day of ORDERED_WEEK_DAYS) {
			const patterns = config.dayPatterns[String(day)] ?? [];
			if (patterns.length > 0) activeDays += 1;
		}
		return activeDays >= 1 && activeDays <= 6;
	}

	const uniqueTrainingDays = new Set(trainingDays);
	if (uniqueTrainingDays.size < 1 || uniqueTrainingDays.size > 6) {
		return false;
	}

	if (config.mode === "CUSTOM_PATTERNS") {
		return config.patterns.length >= 1;
	}

	return true;
}

function deriveActivePatterns(config: WeeklySplitConfig): MovementPattern[] {
	if (config.mode === "CUSTOM_PATTERNS") {
		return config.patterns.length > 0 ? [...config.patterns] : ["PUSH"];
	}
	if (config.mode === "PRESET") {
		const meta = SPLIT_PRESET_META.find((item) => item.id === config.preset);
		return meta && meta.patternsSummary.length > 0
			? [...meta.patternsSummary]
			: ["PUSH"];
	}
	const unique = new Set<MovementPattern>();
	for (const day of ORDERED_WEEK_DAYS) {
		for (const pattern of config.dayPatterns[String(day)] ?? []) {
			unique.add(pattern);
		}
	}
	return unique.size > 0 ? Array.from(unique) : ["PUSH"];
}

function sortDaysMonToSun(days: readonly number[]): number[] {
	const set = new Set(days);
	return ORDERED_WEEK_DAYS.filter((day) => set.has(day));
}

function getActiveDaysFromDayMap(
	dayPatterns: Record<string, MovementPattern[]>,
): number[] {
	return ORDERED_WEEK_DAYS.filter(
		(day) => (dayPatterns[String(day)]?.length ?? 0) > 0,
	);
}

export function SplitConfigEditor({
	value,
	onChange,
	trainingDays,
	onTrainingDaysChange,
	experienceLevel,
	equipment,
	injuries,
	allExercises,
	disabled = false,
}: SplitConfigEditorProps) {
	const t = useTranslations();
	const [lastPreset, setLastPreset] = useState<SplitPreset>(
		value.mode === "PRESET" ? value.preset : "BALANCED",
	);
	const [lastCustomPatterns, setLastCustomPatterns] = useState<
		MovementPattern[] | null
	>(value.mode === "CUSTOM_PATTERNS" ? value.patterns : null);
	const [lastDayPatterns, setLastDayPatterns] = useState<Record<
		string,
		MovementPattern[]
	> | null>(value.mode === "PER_DAY" ? value.dayPatterns : null);
	const [patternGuardMessage, setPatternGuardMessage] = useState(false);

	const eligibleCountsByPattern = useMemo(() => {
		if (!allExercises) return null;
		const normalized = allExercises.map((exercise) => ({
			...exercise,
			status: (exercise.status === "UNVERIFIED" ? "UNVERIFIED" : "VERIFIED") as
				| "VERIFIED"
				| "UNVERIFIED",
		}));
		const eligible = filterEligibleExercises(normalized, {
			experienceLevel,
			equipment,
			injuries,
		});
		const counts: Record<MovementPattern, number> = {
			PUSH: 0,
			PULL: 0,
			LEGS: 0,
			CORE: 0,
			SKILL: 0,
			MOBILITY: 0,
		};
		for (const exercise of eligible) {
			counts[exercise.movementPattern] += 1;
		}
		return counts;
	}, [allExercises, experienceLevel, equipment, injuries]);

	const lowPoolPatterns = useMemo(() => {
		if (!eligibleCountsByPattern) return [];
		const selected =
			value.mode === "CUSTOM_PATTERNS"
				? value.patterns
				: value.mode === "PER_DAY"
					? Array.from(
							new Set(
								ORDERED_WEEK_DAYS.flatMap(
									(day) => value.dayPatterns[String(day)] ?? [],
								),
							),
						)
					: [];

		return selected
			.filter(
				(pattern) => eligibleCountsByPattern[pattern] < LOW_POOL_THRESHOLD,
			)
			.map((pattern) => ({
				pattern,
				count: eligibleCountsByPattern[pattern],
			}));
	}, [eligibleCountsByPattern, value]);

	const activePerDayCount =
		value.mode === "PER_DAY"
			? getActiveDaysFromDayMap(value.dayPatterns).length
			: 0;
	const perDayInvalid =
		value.mode === "PER_DAY" &&
		(activePerDayCount < 1 || activePerDayCount > 6);
	const trainingDaysInvalid =
		value.mode !== "PER_DAY" &&
		Boolean(onTrainingDaysChange) &&
		(trainingDays.length < 1 || trainingDays.length > 6);

	function handleModeChange(nextRaw: unknown) {
		const nextMode = String(nextRaw) as SplitMode;
		if (nextMode === value.mode) return;
		setPatternGuardMessage(false);

		if (value.mode === "PRESET") {
			setLastPreset(value.preset);
		} else if (value.mode === "CUSTOM_PATTERNS") {
			setLastCustomPatterns(value.patterns);
		} else if (value.mode === "PER_DAY") {
			setLastDayPatterns(value.dayPatterns);
		}

		if (nextMode === "PRESET") {
			onChange({ mode: "PRESET", preset: lastPreset });
			return;
		}

		if (nextMode === "CUSTOM_PATTERNS") {
			const nextPatterns =
				lastCustomPatterns && lastCustomPatterns.length > 0
					? lastCustomPatterns
					: deriveActivePatterns(value);
			onChange({
				mode: "CUSTOM_PATTERNS",
				patterns: nextPatterns,
			});
			return;
		}

		let nextDayPatterns: Record<string, MovementPattern[]>;
		if (lastDayPatterns) {
			nextDayPatterns = lastDayPatterns;
		} else {
			const safeDays =
				trainingDays.length >= 1 && trainingDays.length <= 6
					? trainingDays
					: [1, 3, 5];

			if (value.mode === "PRESET") {
				nextDayPatterns = buildPresetDayMap(value.preset, safeDays, {
					beginnerNoSkill: experienceLevel === "NONE",
				});
			} else {
				const patterns =
					value.mode === "CUSTOM_PATTERNS" && value.patterns.length > 0
						? [...value.patterns]
						: ["PUSH" as MovementPattern];
				const daySet = new Set(safeDays);
				nextDayPatterns = {};
				for (let day = 0; day <= 6; day++) {
					nextDayPatterns[String(day)] = daySet.has(day) ? [...patterns] : [];
				}
			}
		}

		onChange({ mode: "PER_DAY", dayPatterns: nextDayPatterns });
		onTrainingDaysChange?.(getActiveDaysFromDayMap(nextDayPatterns));
	}

	function handleSelectPreset(preset: SplitPreset) {
		setLastPreset(preset);
		onChange({ mode: "PRESET", preset });
	}

	function handleTrainingDaysUpdate(rawValues: string[]) {
		if (!onTrainingDaysChange) return;
		const nextDays = sortDaysMonToSun(rawValues.map(Number));
		onTrainingDaysChange(nextDays);
	}

	function handleCustomPatternsChange(rawValues: string[]) {
		const nextPatterns = rawValues as MovementPattern[];
		if (nextPatterns.length === 0) {
			setPatternGuardMessage(true);
			return;
		}
		setPatternGuardMessage(false);
		setLastCustomPatterns(nextPatterns);
		onChange({ mode: "CUSTOM_PATTERNS", patterns: nextPatterns });
	}

	function handleQuickFill(preset: SplitPreset) {
		const baseDays =
			value.mode === "PER_DAY"
				? getActiveDaysFromDayMap(value.dayPatterns)
				: trainingDays;
		const safeDays =
			baseDays.length >= 1 && baseDays.length <= 6
				? baseDays
				: trainingDays.length >= 1 && trainingDays.length <= 6
					? trainingDays
					: [1, 3, 5];
		const dayPatterns = buildPresetDayMap(preset, safeDays, {
			beginnerNoSkill: experienceLevel === "NONE",
		});
		setLastDayPatterns(dayPatterns);
		onChange({ mode: "PER_DAY", dayPatterns });
		onTrainingDaysChange?.(getActiveDaysFromDayMap(dayPatterns));
	}

	function handleDayModeToggle(day: number, mode: "train" | "rest") {
		if (value.mode !== "PER_DAY") return;
		const nextDayPatterns: Record<string, MovementPattern[]> = {
			...value.dayPatterns,
		};
		if (mode === "rest") {
			nextDayPatterns[String(day)] = [];
		} else {
			const existing = nextDayPatterns[String(day)] ?? [];
			nextDayPatterns[String(day)] = existing.length > 0 ? existing : ["PUSH"];
		}
		setLastDayPatterns(nextDayPatterns);
		onChange({ mode: "PER_DAY", dayPatterns: nextDayPatterns });
		onTrainingDaysChange?.(getActiveDaysFromDayMap(nextDayPatterns));
	}

	function handleDayPatternsChange(day: number, rawValues: string[]) {
		if (value.mode !== "PER_DAY") return;
		const nextPatterns = rawValues as MovementPattern[];
		const nextDayPatterns: Record<string, MovementPattern[]> = {
			...value.dayPatterns,
			[String(day)]: nextPatterns,
		};
		setLastDayPatterns(nextDayPatterns);
		onChange({ mode: "PER_DAY", dayPatterns: nextDayPatterns });
		onTrainingDaysChange?.(getActiveDaysFromDayMap(nextDayPatterns));
	}

	const trainingDaysSection = onTrainingDaysChange ? (
		<FieldSet className="gap-2">
			<FieldLegend variant="label" className="mb-0">
				{t("plan.splits.trainingDaysLabel")}
			</FieldLegend>
			<FieldDescription className="text-xs">
				{t("plan.splits.trainingDaysHint")}
			</FieldDescription>
			<ToggleGroup
				multiple
				variant="outline"
				size="sm"
				disabled={disabled}
				className="flex w-full flex-wrap gap-1.5"
				value={trainingDays.map(String)}
				onValueChange={(vals) => handleTrainingDaysUpdate(vals.map(String))}
			>
				{ORDERED_WEEK_DAYS.map((day) => (
					<ToggleGroupItem key={day} value={String(day)}>
						{t(
							`onboarding.schedule.dayNames.${day}` as "onboarding.schedule.dayNames.0",
						)}
					</ToggleGroupItem>
				))}
			</ToggleGroup>
			{trainingDaysInvalid && (
				<FieldError className="text-xs">
					{t("plan.splits.trainingDaysValidation")}
				</FieldError>
			)}
		</FieldSet>
	) : null;

	const lowPoolAlert =
		lowPoolPatterns.length > 0 ? (
			<Alert variant="warning">
				<TriangleAlert aria-hidden="true" />
				<AlertTitle>{t("plan.splits.lowPoolTitle")}</AlertTitle>
				<AlertDescription>
					{t("plan.splits.lowPoolDescription", {
						patterns: lowPoolPatterns
							.map(
								({ pattern, count }) =>
									`${t(`exercises.patterns.${pattern}`)} (${count})`,
							)
							.join(", "),
					})}
				</AlertDescription>
			</Alert>
		) : null;

	return (
		<Tabs
			value={value.mode}
			onValueChange={handleModeChange}
			className="flex flex-col gap-4"
		>
			<TabsList className="w-full">
				<TabsTrigger value="PRESET" disabled={disabled}>
					{t("plan.splits.modePresets")}
				</TabsTrigger>
				<TabsTrigger value="CUSTOM_PATTERNS" disabled={disabled}>
					{t("plan.splits.modeFocus")}
				</TabsTrigger>
				<TabsTrigger value="PER_DAY" disabled={disabled}>
					{t("plan.splits.modePerDay")}
				</TabsTrigger>
			</TabsList>

			<TabsContent value="PRESET" className="flex flex-col gap-4">
				<div className="flex flex-col gap-2">
					{SPLIT_PRESET_META.map((meta) => {
						const isSelected =
							value.mode === "PRESET" && value.preset === meta.id;
						return (
							<Item
								key={meta.id}
								variant="outline"
								size="sm"
								render={
									<button
										type="button"
										disabled={disabled}
										aria-pressed={isSelected}
										onClick={() => handleSelectPreset(meta.id)}
									/>
								}
								className={cn(
									"text-left transition-colors",
									isSelected
										? "border-primary bg-primary/5"
										: "hover:bg-muted/50",
								)}
							>
								<ItemContent className="min-w-0 gap-1.5">
									<ItemTitle>
										{t(
											`plan.splits.presets.${meta.id}.name` as "plan.splits.presets.BALANCED.name",
										)}
									</ItemTitle>
									<ItemDescription className="text-xs">
										{t(
											`plan.splits.presets.${meta.id}.description` as "plan.splits.presets.BALANCED.description",
										)}
									</ItemDescription>
									<div className="flex flex-wrap items-center gap-1">
										{meta.patternsSummary.map((pattern) => (
											<Badge key={pattern} variant="outline">
												{t(`exercises.patterns.${pattern}`)}
											</Badge>
										))}
									</div>
								</ItemContent>
							</Item>
						);
					})}
				</div>

				{trainingDaysSection}
			</TabsContent>

			<TabsContent value="CUSTOM_PATTERNS" className="flex flex-col gap-4">
				<FieldSet className="gap-2">
					<FieldLegend variant="label" className="mb-0">
						{t("plan.splits.focusPatternsLabel")}
					</FieldLegend>
					<FieldDescription className="text-xs">
						{t("plan.splits.focusPatternsHint")}
					</FieldDescription>
					<ToggleGroup
						multiple
						variant="outline"
						size="sm"
						disabled={disabled}
						className="flex w-full flex-wrap gap-2"
						value={value.mode === "CUSTOM_PATTERNS" ? value.patterns : []}
						onValueChange={(vals) =>
							handleCustomPatternsChange(vals.map(String))
						}
					>
						{MOVEMENT_PATTERNS.map((pattern) => (
							<ToggleGroupItem key={pattern} value={pattern}>
								{t(`exercises.patterns.${pattern}`)}
							</ToggleGroupItem>
						))}
					</ToggleGroup>
					{patternGuardMessage && (
						<FieldError className="text-xs">
							{t("plan.splits.focusPatternsValidation")}
						</FieldError>
					)}
				</FieldSet>

				{lowPoolAlert}
				{trainingDaysSection}
			</TabsContent>

			<TabsContent value="PER_DAY" className="flex flex-col gap-4">
				<div className="flex flex-wrap items-center gap-1.5">
					<span className="text-xs font-medium text-muted-foreground">
						{t("plan.splits.quickFillLabel")}
					</span>
					{QUICK_FILL_PRESETS.map((preset) => (
						<Button
							key={preset.id}
							type="button"
							variant="outline"
							size="xs"
							disabled={disabled}
							onClick={() => handleQuickFill(preset.id)}
						>
							{t(`plan.splits.${preset.labelKey}`)}
						</Button>
					))}
				</div>

				{perDayInvalid && (
					<FieldError className="text-xs">
						{t("plan.splits.perDayValidation")}
					</FieldError>
				)}

				<div className="flex flex-col gap-2">
					{ORDERED_WEEK_DAYS.map((day) => {
						const dayPatterns =
							value.mode === "PER_DAY"
								? (value.dayPatterns[String(day)] ?? [])
								: [];
						const isActive = dayPatterns.length > 0;
						const dayLabel = t(
							`onboarding.schedule.dayNames.${day}` as "onboarding.schedule.dayNames.0",
						);

						return (
							<Item
								key={day}
								variant="outline"
								size="xs"
								className="flex-col items-stretch gap-2"
							>
								<div className="flex w-full items-center justify-between gap-2">
									<span className="text-sm font-medium">{dayLabel}</span>
									<ToggleGroup
										variant="outline"
										size="sm"
										spacing={0}
										disabled={disabled}
										value={[isActive ? "train" : "rest"]}
										onValueChange={(vals) => {
											const next = vals[0];
											if (next === "train" || next === "rest") {
												handleDayModeToggle(day, next);
											}
										}}
									>
										<ToggleGroupItem value="train">
											{t("plan.splits.dayTrainLabel")}
										</ToggleGroupItem>
										<ToggleGroupItem value="rest">
											{t("plan.splits.dayRestLabel")}
										</ToggleGroupItem>
									</ToggleGroup>
								</div>

								{isActive && (
									<ToggleGroup
										multiple
										variant="outline"
										size="sm"
										disabled={disabled}
										className="flex w-full flex-wrap gap-1.5"
										value={dayPatterns}
										onValueChange={(vals) =>
											handleDayPatternsChange(day, vals.map(String))
										}
									>
										{MOVEMENT_PATTERNS.map((pattern) => (
											<ToggleGroupItem key={pattern} value={pattern}>
												{t(`exercises.patterns.${pattern}`)}
											</ToggleGroupItem>
										))}
									</ToggleGroup>
								)}
							</Item>
						);
					})}
				</div>

				{lowPoolAlert}
			</TabsContent>
		</Tabs>
	);
}
