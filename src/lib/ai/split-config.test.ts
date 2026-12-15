import { describe, expect, it } from "vitest";
import {
	buildPresetDayMap,
	DEFAULT_SPLIT_CONFIG,
	describeSplitConfig,
	isCustomSplitConfig,
	parseSplitConfig,
	resolveWeekSplitSchedule,
	SPLIT_MODES,
	SPLIT_PRESET_META,
	SPLIT_PRESETS,
	WeeklySplitConfigSchema,
} from "./split-config";

describe("WeeklySplitConfigSchema", () => {
	it("accepts all supported split presets", () => {
		expect(SPLIT_MODES).toEqual(["PRESET", "CUSTOM_PATTERNS", "PER_DAY"]);
		for (const preset of SPLIT_PRESETS) {
			const result = WeeklySplitConfigSchema.safeParse({
				mode: "PRESET",
				preset,
			});
			expect(result.success).toBe(true);
		}
	});

	it("rejects unknown presets", () => {
		expect(
			WeeklySplitConfigSchema.safeParse({
				mode: "PRESET",
				preset: "BRO_SPLIT",
			}).success,
		).toBe(false);
	});

	it("validates and deduplicates CUSTOM_PATTERNS", () => {
		const parsed = WeeklySplitConfigSchema.parse({
			mode: "CUSTOM_PATTERNS",
			patterns: ["PUSH", "CORE", "PUSH"],
		});
		expect(parsed).toEqual({
			mode: "CUSTOM_PATTERNS",
			patterns: ["PUSH", "CORE"],
		});

		expect(
			WeeklySplitConfigSchema.safeParse({
				mode: "CUSTOM_PATTERNS",
				patterns: [],
			}).success,
		).toBe(false);
	});

	it("validates PER_DAY keys, deduplicates patterns, and enforces 1..6 active days", () => {
		const valid = WeeklySplitConfigSchema.parse({
			mode: "PER_DAY",
			dayPatterns: {
				"1": ["PUSH", "PUSH", "CORE"],
				"3": ["PULL"],
				"5": ["LEGS"],
				"0": [],
			},
		});
		expect(valid).toEqual({
			mode: "PER_DAY",
			dayPatterns: {
				"1": ["PUSH", "CORE"],
				"3": ["PULL"],
				"5": ["LEGS"],
				"0": [],
			},
		});

		// Rejects 0 active days
		expect(
			WeeklySplitConfigSchema.safeParse({
				mode: "PER_DAY",
				dayPatterns: { "1": [], "3": [] },
			}).success,
		).toBe(false);

		// Rejects all 7 active days (no rest day)
		expect(
			WeeklySplitConfigSchema.safeParse({
				mode: "PER_DAY",
				dayPatterns: {
					"0": ["PUSH"],
					"1": ["PUSH"],
					"2": ["PUSH"],
					"3": ["PUSH"],
					"4": ["PUSH"],
					"5": ["PUSH"],
					"6": ["PUSH"],
				},
			}).success,
		).toBe(false);

		// Rejects invalid day keys
		expect(
			WeeklySplitConfigSchema.safeParse({
				mode: "PER_DAY",
				dayPatterns: { "7": ["PUSH"] },
			}).success,
		).toBe(false);
		expect(
			WeeklySplitConfigSchema.safeParse({
				mode: "PER_DAY",
				dayPatterns: { monday: ["PUSH"] },
			}).success,
		).toBe(false);
	});
});

describe("parseSplitConfig & isCustomSplitConfig", () => {
	it("falls back to DEFAULT_SPLIT_CONFIG on null, undefined, or invalid input", () => {
		expect(parseSplitConfig(null)).toEqual(DEFAULT_SPLIT_CONFIG);
		expect(parseSplitConfig(undefined)).toEqual(DEFAULT_SPLIT_CONFIG);
		expect(parseSplitConfig({ mode: "UNKNOWN" })).toEqual(DEFAULT_SPLIT_CONFIG);
		expect(parseSplitConfig({ mode: "CUSTOM_PATTERNS", patterns: [] })).toEqual(
			DEFAULT_SPLIT_CONFIG,
		);
	});

	it("returns false for isCustomSplitConfig only on BALANCED preset", () => {
		expect(isCustomSplitConfig(DEFAULT_SPLIT_CONFIG)).toBe(false);
		expect(isCustomSplitConfig({ mode: "PRESET", preset: "PPL" })).toBe(true);
		expect(isCustomSplitConfig({ mode: "PRESET", preset: "PUSH_ONLY" })).toBe(
			true,
		);
		expect(
			isCustomSplitConfig({ mode: "CUSTOM_PATTERNS", patterns: ["PUSH"] }),
		).toBe(true);
		expect(
			isCustomSplitConfig({ mode: "PER_DAY", dayPatterns: { "1": ["PUSH"] } }),
		).toBe(true);
	});
});

describe("resolveWeekSplitSchedule", () => {
	it("resolves BALANCED rotation and avoids SKILL when beginnerNoSkill is true", () => {
		const standard = resolveWeekSplitSchedule(
			DEFAULT_SPLIT_CONFIG,
			[1, 3, 5, 6],
		);
		expect(standard.trainingDays).toEqual([1, 3, 5, 6]);
		expect(standard.dayRules[1].allowedPatterns).toEqual(["PUSH", "CORE"]);
		expect(standard.dayRules[3].allowedPatterns).toEqual(["LEGS", "MOBILITY"]);
		expect(standard.dayRules[5].allowedPatterns).toEqual(["PULL", "SKILL"]);
		expect(standard.dayRules[6].allowedPatterns).toEqual([
			"PUSH",
			"PULL",
			"LEGS",
			"CORE",
		]);
		expect(standard.dayRules[2].isRest).toBe(true);
		expect(standard.dayRules[2].focusLabel).toBe("Rest & Recovery");

		const beginner = resolveWeekSplitSchedule(DEFAULT_SPLIT_CONFIG, [1, 3, 5], {
			beginnerNoSkill: true,
		});
		expect(beginner.dayRules[5].allowedPatterns).toEqual(["PULL", "CORE"]);
	});

	it("cycles PPL across trainingDays in Monday-first order", () => {
		const schedule = resolveWeekSplitSchedule(
			{ mode: "PRESET", preset: "PPL" },
			[0, 5, 1, 3],
		);
		expect(schedule.trainingDays).toEqual([1, 3, 5, 0]);
		expect(schedule.dayRules[1]).toMatchObject({
			isRest: false,
			focusLabel: "Push Day",
			allowedPatterns: ["PUSH"],
		});
		expect(schedule.dayRules[3]).toMatchObject({
			isRest: false,
			focusLabel: "Pull Day",
			allowedPatterns: ["PULL"],
		});
		expect(schedule.dayRules[5]).toMatchObject({
			isRest: false,
			focusLabel: "Legs Day",
			allowedPatterns: ["LEGS"],
		});
		expect(schedule.dayRules[0]).toMatchObject({
			isRest: false,
			focusLabel: "Push Day",
			allowedPatterns: ["PUSH"],
		});
	});

	it("alternates UPPER_LOWER and applies single-focus presets including CORE_SKILL", () => {
		const ul = resolveWeekSplitSchedule(
			{ mode: "PRESET", preset: "UPPER_LOWER" },
			[1, 2, 4, 5],
		);
		expect(ul.dayRules[1]).toMatchObject({
			focusLabel: "Upper Body",
			allowedPatterns: ["PUSH", "PULL"],
		});
		expect(ul.dayRules[2]).toMatchObject({
			focusLabel: "Lower Body & Core",
			allowedPatterns: ["LEGS", "CORE"],
		});
		expect(ul.dayRules[4].allowedPatterns).toEqual(["PUSH", "PULL"]);
		expect(ul.dayRules[5].allowedPatterns).toEqual(["LEGS", "CORE"]);

		const coreSkill = resolveWeekSplitSchedule(
			{ mode: "PRESET", preset: "CORE_SKILL" },
			[1, 4],
			{ beginnerNoSkill: true },
		);
		expect(coreSkill.dayRules[1]).toMatchObject({
			focusLabel: "Core & Skill Focus",
			allowedPatterns: ["CORE", "SKILL"],
		});
		expect(coreSkill.dayRules[4].allowedPatterns).toEqual(["CORE", "SKILL"]);
	});

	it("resolves CUSTOM_PATTERNS with readable focus labels", () => {
		const single = resolveWeekSplitSchedule(
			{ mode: "CUSTOM_PATTERNS", patterns: ["PUSH"] },
			[1, 3],
		);
		expect(single.dayRules[1].focusLabel).toBe("Push Only");
		expect(single.dayRules[1].allowedPatterns).toEqual(["PUSH"]);

		const pair = resolveWeekSplitSchedule(
			{ mode: "CUSTOM_PATTERNS", patterns: ["PUSH", "CORE"] },
			[1],
		);
		expect(pair.dayRules[1].focusLabel).toBe("Push & Core");

		const triple = resolveWeekSplitSchedule(
			{ mode: "CUSTOM_PATTERNS", patterns: ["PUSH", "PULL", "LEGS"] },
			[1],
		);
		expect(triple.dayRules[1].focusLabel).toBe("Push, Pull & Legs");
	});

	it("derives trainingDays and rest days directly from PER_DAY map", () => {
		const schedule = resolveWeekSplitSchedule(
			{
				mode: "PER_DAY",
				dayPatterns: {
					"2": ["PUSH", "CORE"],
					"4": ["PULL"],
					"6": ["LEGS", "MOBILITY"],
				},
			},
			[1, 3, 5], // ignored in PER_DAY mode
		);

		expect(schedule.trainingDays).toEqual([2, 4, 6]);
		expect(schedule.dayRules[1]).toEqual({
			dayOfWeek: 1,
			isRest: true,
			focusLabel: "Rest & Recovery",
			allowedPatterns: [],
		});
		expect(schedule.dayRules[2]).toEqual({
			dayOfWeek: 2,
			isRest: false,
			focusLabel: "Push & Core",
			allowedPatterns: ["PUSH", "CORE"],
		});
		expect(schedule.dayRules[4].focusLabel).toBe("Pull Only");
		expect(schedule.dayRules[6].focusLabel).toBe("Legs & Mobility");
	});
});

describe("buildPresetDayMap, describeSplitConfig & SPLIT_PRESET_META", () => {
	it("pre-fills all 7 days '0'..'6' from a preset", () => {
		const map = buildPresetDayMap("PPL", [1, 3, 5]);
		expect(Object.keys(map).sort()).toEqual([
			"0",
			"1",
			"2",
			"3",
			"4",
			"5",
			"6",
		]);
		expect(map["1"]).toEqual(["PUSH"]);
		expect(map["2"]).toEqual([]);
		expect(map["3"]).toEqual(["PULL"]);
		expect(map["5"]).toEqual(["LEGS"]);
		expect(map["0"]).toEqual([]);
	});

	it("describes presets, custom patterns, and per-day configs concisely", () => {
		expect(describeSplitConfig(DEFAULT_SPLIT_CONFIG)).toBe("Balanced (Auto)");
		expect(describeSplitConfig({ mode: "PRESET", preset: "PPL" })).toBe(
			"Push / Pull / Legs",
		);
		expect(describeSplitConfig({ mode: "PRESET", preset: "PUSH_ONLY" })).toBe(
			"Push Only",
		);
		expect(
			describeSplitConfig({
				mode: "CUSTOM_PATTERNS",
				patterns: ["PUSH", "CORE"],
			}),
		).toBe("Push & Core");
		expect(
			describeSplitConfig({
				mode: "PER_DAY",
				dayPatterns: { "1": ["PUSH"] },
			}),
		).toBe("Custom Per-Day");
	});

	it("provides metadata for every split preset", () => {
		expect(SPLIT_PRESET_META.map((m) => m.id)).toEqual([...SPLIT_PRESETS]);
	});
});
