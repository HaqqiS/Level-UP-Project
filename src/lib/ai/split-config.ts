import { z } from "zod";
import {
	MOVEMENT_PATTERNS,
	type MovementPattern,
} from "@/lib/exercises/eligibility";

export const SPLIT_MODES = ["PRESET", "CUSTOM_PATTERNS", "PER_DAY"] as const;
export type SplitMode = (typeof SPLIT_MODES)[number];

export const SPLIT_PRESETS = [
	"BALANCED",
	"PPL",
	"UPPER_LOWER",
	"FULL_BODY",
	"PUSH_ONLY",
	"PULL_ONLY",
	"LEGS_ONLY",
	"UPPER_ONLY",
	"CORE_SKILL",
] as const;
export type SplitPreset = (typeof SPLIT_PRESETS)[number];

const ORDERED_WEEK_DAYS = [1, 2, 3, 4, 5, 6, 0] as const;
const DAY_KEY_REGEX = /^[0-6]$/;
const MovementPatternSchema = z.enum(MOVEMENT_PATTERNS);

const PATTERN_DISPLAY_LABELS: Record<MovementPattern, string> = {
	PUSH: "Push",
	PULL: "Pull",
	LEGS: "Legs",
	CORE: "Core",
	SKILL: "Skill",
	MOBILITY: "Mobility",
};

export const WeeklySplitConfigSchema = z.discriminatedUnion("mode", [
	z.object({
		mode: z.literal("PRESET"),
		preset: z.enum(SPLIT_PRESETS),
	}),
	z.object({
		mode: z.literal("CUSTOM_PATTERNS"),
		patterns: z
			.array(MovementPatternSchema)
			.min(1, "Select at least one movement pattern.")
			.transform((patterns) => Array.from(new Set(patterns)))
			.pipe(
				z
					.array(MovementPatternSchema)
					.min(1, "Select at least one movement pattern.")
					.max(6, "At most 6 movement patterns are allowed."),
			),
	}),
	z.object({
		mode: z.literal("PER_DAY"),
		dayPatterns: z
			.record(z.string(), z.array(MovementPatternSchema))
			.superRefine((dayPatterns, ctx) => {
				let activeDays = 0;
				for (const [key, patterns] of Object.entries(dayPatterns)) {
					if (!DAY_KEY_REGEX.test(key)) {
						ctx.addIssue({
							code: "custom",
							message: `Invalid day key "${key}". Expected "0" through "6".`,
							path: [key],
						});
						continue;
					}
					const uniqueCount = new Set(patterns).size;
					if (uniqueCount > 6) {
						ctx.addIssue({
							code: "custom",
							message: "At most 6 movement patterns per day are allowed.",
							path: [key],
						});
					}
					if (uniqueCount > 0) {
						activeDays++;
					}
				}
				if (activeDays < 1 || activeDays > 6) {
					ctx.addIssue({
						code: "custom",
						message:
							"Per-day split must have between 1 and 6 active training days (at least 1 rest day).",
					});
				}
			})
			.transform((dayPatterns) => {
				const normalized: Record<string, MovementPattern[]> = {};
				for (const [key, patterns] of Object.entries(dayPatterns)) {
					normalized[key] = Array.from(new Set(patterns));
				}
				return normalized;
			}),
	}),
]);

export type WeeklySplitConfig = z.infer<typeof WeeklySplitConfigSchema>;

export const DEFAULT_SPLIT_CONFIG: WeeklySplitConfig = {
	mode: "PRESET",
	preset: "BALANCED",
};

export type ResolvedDayRule = {
	dayOfWeek: number;
	isRest: boolean;
	focusLabel: string;
	allowedPatterns: MovementPattern[];
};

export type ResolvedWeekSplitSchedule = {
	trainingDays: number[];
	dayRules: Record<number, ResolvedDayRule>;
};

export type SplitPresetMeta = {
	id: SplitPreset;
	labelKey: string;
	defaultLabel: string;
	patternsSummary: readonly MovementPattern[];
};

export const SPLIT_PRESET_META: readonly SplitPresetMeta[] = [
	{
		id: "BALANCED",
		labelKey: "presets.balanced",
		defaultLabel: "Balanced (Auto)",
		patternsSummary: ["PUSH", "PULL", "LEGS", "CORE", "SKILL", "MOBILITY"],
	},
	{
		id: "PPL",
		labelKey: "presets.ppl",
		defaultLabel: "Push / Pull / Legs",
		patternsSummary: ["PUSH", "PULL", "LEGS"],
	},
	{
		id: "UPPER_LOWER",
		labelKey: "presets.upperLower",
		defaultLabel: "Upper / Lower",
		patternsSummary: ["PUSH", "PULL", "LEGS", "CORE"],
	},
	{
		id: "FULL_BODY",
		labelKey: "presets.fullBody",
		defaultLabel: "Full Body",
		patternsSummary: ["PUSH", "PULL", "LEGS", "CORE"],
	},
	{
		id: "PUSH_ONLY",
		labelKey: "presets.pushOnly",
		defaultLabel: "Push Only",
		patternsSummary: ["PUSH"],
	},
	{
		id: "PULL_ONLY",
		labelKey: "presets.pullOnly",
		defaultLabel: "Pull Only",
		patternsSummary: ["PULL"],
	},
	{
		id: "LEGS_ONLY",
		labelKey: "presets.legsOnly",
		defaultLabel: "Legs Only",
		patternsSummary: ["LEGS"],
	},
	{
		id: "UPPER_ONLY",
		labelKey: "presets.upperOnly",
		defaultLabel: "Upper Body Only",
		patternsSummary: ["PUSH", "PULL"],
	},
	{
		id: "CORE_SKILL",
		labelKey: "presets.coreSkill",
		defaultLabel: "Core & Skill",
		patternsSummary: ["CORE", "SKILL"],
	},
] as const;

const PRESET_LABEL_MAP: Record<SplitPreset, string> = Object.fromEntries(
	SPLIT_PRESET_META.map((meta) => [meta.id, meta.defaultLabel]),
) as Record<SplitPreset, string>;

type FocusRotationEntry = {
	focusLabel: string;
	allowedPatterns: MovementPattern[];
};

const BALANCED_ROTATION: readonly FocusRotationEntry[] = [
	{ focusLabel: "Upper Push & Core", allowedPatterns: ["PUSH", "CORE"] },
	{
		focusLabel: "Lower Body & Mobility",
		allowedPatterns: ["LEGS", "MOBILITY"],
	},
	{ focusLabel: "Upper Pull & Skill", allowedPatterns: ["PULL", "SKILL"] },
	{
		focusLabel: "Full Body Calisthenics",
		allowedPatterns: ["PUSH", "PULL", "LEGS", "CORE"],
	},
];

const BALANCED_BEGINNER_ROTATION: readonly FocusRotationEntry[] = [
	{ focusLabel: "Upper Push & Core", allowedPatterns: ["PUSH", "CORE"] },
	{
		focusLabel: "Lower Body & Mobility",
		allowedPatterns: ["LEGS", "MOBILITY"],
	},
	{ focusLabel: "Upper Pull & Core", allowedPatterns: ["PULL", "CORE"] },
	{
		focusLabel: "Full Body Fundamentals",
		allowedPatterns: ["PUSH", "PULL", "LEGS", "CORE"],
	},
];

const PPL_ROTATION: readonly FocusRotationEntry[] = [
	{ focusLabel: "Push Day", allowedPatterns: ["PUSH"] },
	{ focusLabel: "Pull Day", allowedPatterns: ["PULL"] },
	{ focusLabel: "Legs Day", allowedPatterns: ["LEGS"] },
];

const UPPER_LOWER_ROTATION: readonly FocusRotationEntry[] = [
	{ focusLabel: "Upper Body", allowedPatterns: ["PUSH", "PULL"] },
	{ focusLabel: "Lower Body & Core", allowedPatterns: ["LEGS", "CORE"] },
];

function formatPatternsFocusLabel(
	patterns: readonly MovementPattern[],
): string {
	const unique = Array.from(new Set(patterns));
	if (unique.length === 0) return "Rest & Recovery";
	const names = unique.map((pattern) => PATTERN_DISPLAY_LABELS[pattern]);
	if (names.length === 1) return `${names[0]} Only`;
	if (names.length === 2) return `${names[0]} & ${names[1]}`;
	return `${names.slice(0, -1).join(", ")} & ${names[names.length - 1]}`;
}

function normalizeTrainingDays(days: readonly number[]): number[] {
	const valid = new Set(
		days.filter((day) => Number.isInteger(day) && day >= 0 && day <= 6),
	);
	return ORDERED_WEEK_DAYS.filter((day) => valid.has(day));
}

function getPresetDayEntry(
	preset: SplitPreset,
	rotationIndex: number,
	beginnerNoSkill: boolean,
): FocusRotationEntry {
	switch (preset) {
		case "BALANCED": {
			const rotation = beginnerNoSkill
				? BALANCED_BEGINNER_ROTATION
				: BALANCED_ROTATION;
			return rotation[rotationIndex % rotation.length];
		}
		case "PPL":
			return PPL_ROTATION[rotationIndex % PPL_ROTATION.length];
		case "UPPER_LOWER":
			return UPPER_LOWER_ROTATION[rotationIndex % UPPER_LOWER_ROTATION.length];
		case "FULL_BODY":
			return {
				focusLabel: "Full Body",
				allowedPatterns: ["PUSH", "PULL", "LEGS", "CORE"],
			};
		case "PUSH_ONLY":
			return { focusLabel: "Push Focus", allowedPatterns: ["PUSH"] };
		case "PULL_ONLY":
			return { focusLabel: "Pull Focus", allowedPatterns: ["PULL"] };
		case "LEGS_ONLY":
			return { focusLabel: "Legs Focus", allowedPatterns: ["LEGS"] };
		case "UPPER_ONLY":
			return {
				focusLabel: "Upper Body Focus",
				allowedPatterns: ["PUSH", "PULL"],
			};
		case "CORE_SKILL":
			return {
				focusLabel: "Core & Skill Focus",
				allowedPatterns: ["CORE", "SKILL"],
			};
	}
}

export function parseSplitConfig(raw: unknown): WeeklySplitConfig {
	const parsed = WeeklySplitConfigSchema.safeParse(raw);
	return parsed.success ? parsed.data : DEFAULT_SPLIT_CONFIG;
}

export function isCustomSplitConfig(config: WeeklySplitConfig): boolean {
	return !(config.mode === "PRESET" && config.preset === "BALANCED");
}

export function resolveWeekSplitSchedule(
	config: WeeklySplitConfig,
	baseTrainingDays: number[],
	options?: { beginnerNoSkill?: boolean },
): ResolvedWeekSplitSchedule {
	const beginnerNoSkill = options?.beginnerNoSkill ?? false;
	const dayRules: Record<number, ResolvedDayRule> = {};

	if (config.mode === "PER_DAY") {
		const trainingDays: number[] = [];
		for (const dayOfWeek of ORDERED_WEEK_DAYS) {
			const rawPatterns = config.dayPatterns[String(dayOfWeek)] ?? [];
			const allowedPatterns = Array.from(new Set(rawPatterns));
			if (allowedPatterns.length === 0) {
				dayRules[dayOfWeek] = {
					dayOfWeek,
					isRest: true,
					focusLabel: "Rest & Recovery",
					allowedPatterns: [],
				};
			} else {
				trainingDays.push(dayOfWeek);
				dayRules[dayOfWeek] = {
					dayOfWeek,
					isRest: false,
					focusLabel: formatPatternsFocusLabel(allowedPatterns),
					allowedPatterns,
				};
			}
		}
		return { trainingDays, dayRules };
	}

	const trainingDays = normalizeTrainingDays(baseTrainingDays);
	const trainingSet = new Set(trainingDays);

	if (config.mode === "CUSTOM_PATTERNS") {
		const allowedPatterns = Array.from(new Set(config.patterns));
		const focusLabel = formatPatternsFocusLabel(allowedPatterns);
		for (const dayOfWeek of ORDERED_WEEK_DAYS) {
			if (!trainingSet.has(dayOfWeek)) {
				dayRules[dayOfWeek] = {
					dayOfWeek,
					isRest: true,
					focusLabel: "Rest & Recovery",
					allowedPatterns: [],
				};
			} else {
				dayRules[dayOfWeek] = {
					dayOfWeek,
					isRest: false,
					focusLabel,
					allowedPatterns: [...allowedPatterns],
				};
			}
		}
		return { trainingDays, dayRules };
	}

	let rotationIndex = 0;
	for (const dayOfWeek of ORDERED_WEEK_DAYS) {
		if (!trainingSet.has(dayOfWeek)) {
			dayRules[dayOfWeek] = {
				dayOfWeek,
				isRest: true,
				focusLabel: "Rest & Recovery",
				allowedPatterns: [],
			};
		} else {
			const entry = getPresetDayEntry(
				config.preset,
				rotationIndex++,
				beginnerNoSkill,
			);
			dayRules[dayOfWeek] = {
				dayOfWeek,
				isRest: false,
				focusLabel: entry.focusLabel,
				allowedPatterns: [...entry.allowedPatterns],
			};
		}
	}

	return { trainingDays, dayRules };
}

export function buildPresetDayMap(
	preset: SplitPreset,
	trainingDays: number[],
	options?: { beginnerNoSkill?: boolean },
): Record<string, MovementPattern[]> {
	const schedule = resolveWeekSplitSchedule(
		{ mode: "PRESET", preset },
		trainingDays,
		options,
	);
	const dayMap: Record<string, MovementPattern[]> = {};
	for (let day = 0; day <= 6; day++) {
		dayMap[String(day)] = [...(schedule.dayRules[day]?.allowedPatterns ?? [])];
	}
	return dayMap;
}

export function describeSplitConfig(config: WeeklySplitConfig): string {
	switch (config.mode) {
		case "PRESET":
			return PRESET_LABEL_MAP[config.preset];
		case "CUSTOM_PATTERNS":
			return formatPatternsFocusLabel(config.patterns);
		case "PER_DAY":
			return "Custom Per-Day";
	}
}
