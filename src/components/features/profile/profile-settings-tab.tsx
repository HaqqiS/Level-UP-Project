"use client";
import {
	Bell,
	CalendarHeart,
	ChevronRight,
	Dumbbell,
	Loader2,
	LogOut,
	RotateCcw,
	Trash2,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState } from "react";
import type { SplitConfigEditorExercise } from "@/components/features/plan/split-config-editor";
import { AppearanceCard } from "@/components/features/profile/appearance-card";
import { CycleSettingsCard } from "@/components/features/profile/cycle-settings-card";
import { DeleteAccountDialog } from "@/components/features/profile/delete-account-dialog";
import { TrainingSplitCard } from "@/components/features/profile/training-split-card";
import { PushRemindersCard } from "@/components/features/push/push-reminders-card";
import { Badge } from "@/components/reui/badge";
import { IconTile } from "@/components/reui/icon-tile";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
	Sheet,
	SheetContent,
	SheetDescription,
	SheetHeader,
	SheetTitle,
} from "@/components/ui/sheet";
import {
	describeSplitConfig,
	type WeeklySplitConfig,
} from "@/lib/ai/split-config";
import { signOut } from "@/lib/auth/client";
import type { ExperienceLevel } from "@/lib/exercises/eligibility";
import type { CycleRegularityValue } from "@/lib/wellness/cycle-and-wellness";

type SettingsSheet = "cycle" | "reminders" | "split" | null;

export type ProfileSettingsTabProps = {
	userEmail: string;
	isFemale: boolean;
	splitSettings: {
		splitConfig: WeeklySplitConfig;
		trainingDays: number[];
		experienceLevel: ExperienceLevel;
		equipment: string[];
		injuries: string[];
		allExercises?: SplitConfigEditorExercise[];
		hasActiveWeeklyPlan: boolean;
	};
	cycleSettings: {
		initialTracksPeriod: boolean;
		initialLastPeriodStartDate: string | null;
		initialAverageCycleDays: number;
		initialAveragePeriodDays: number;
		initialCycleRegularity: CycleRegularityValue;
		initialLutealPhaseDays: number;
		initialPeriodReminderEnabled: boolean;
		hasPushSubscription: boolean;
	};
	reminderSettings: {
		configured: boolean;
		publicVapidKey: string | null;
		initialEnabled: boolean;
		initialTime: string;
		subscriptionCount: number;
		trainingDaysCount: number;
		timezone: string;
	};
};

export function ProfileSettingsTab({
	userEmail,
	isFemale,
	splitSettings,
	cycleSettings,
	reminderSettings,
}: ProfileSettingsTabProps) {
	const t = useTranslations();
	const router = useRouter();
	const [activeSheet, setActiveSheet] = useState<SettingsSheet>(null);
	const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
	const [signingOut, setSigningOut] = useState(false);

	const [currentSplitConfig, setCurrentSplitConfig] =
		useState<WeeklySplitConfig>(splitSettings.splitConfig);
	const [currentTrainingDays, setCurrentTrainingDays] = useState<number[]>(
		splitSettings.trainingDays,
	);
	const [tracksPeriod, setTracksPeriod] = useState(
		cycleSettings.initialTracksPeriod,
	);
	const [reminderEnabled, setReminderEnabled] = useState(
		reminderSettings.initialEnabled,
	);
	const [reminderTime, setReminderTime] = useState(
		reminderSettings.initialTime,
	);

	async function handleSignOut() {
		if (signingOut) return;
		setSigningOut(true);
		try {
			await signOut();
			router.replace("/sign-in");
			router.refresh();
		} finally {
			setSigningOut(false);
		}
	}

	return (
		<>
			<div className="flex flex-col gap-4">
				<AppearanceCard />

				<Card size="sm" className="gap-2">
					<CardHeader>
						<CardTitle>{t("profile.settings.preferencesTitle")}</CardTitle>
					</CardHeader>
					<CardContent className="divide-y divide-border/60 px-0">
						<button
							type="button"
							onClick={() => setActiveSheet("split")}
							className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/45 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring/40"
						>
							<div className="flex min-w-0 flex-1 items-center gap-3">
								<IconTile variant="soft" size="sm">
									<Dumbbell aria-hidden="true" />
								</IconTile>
								<div className="min-w-0 flex-1">
									<div className="truncate text-sm font-medium">
										{t("profile.split.rowTitle")}
									</div>
									<div className="line-clamp-2 text-xs leading-snug text-muted-foreground">
										{t("profile.split.rowSubtitle")}
									</div>
								</div>
							</div>
							<div className="flex shrink-0 items-center gap-2">
								<Badge variant="outline">
									{describeSplitConfig(currentSplitConfig)}
								</Badge>
								<ChevronRight
									className="size-4 text-muted-foreground"
									aria-hidden="true"
								/>
							</div>
						</button>

						{isFemale && (
							<button
								type="button"
								onClick={() => setActiveSheet("cycle")}
								className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/45 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring/40"
							>
								<div className="flex min-w-0 flex-1 items-center gap-3">
									<IconTile variant="soft" size="sm">
										<CalendarHeart />
									</IconTile>
									<div className="min-w-0 flex-1">
										<div className="truncate text-sm font-medium">
											{t("profile.cycleSettings.title")}
										</div>
										<div className="line-clamp-2 text-xs leading-snug text-muted-foreground">
											{t("profile.settings.cycleRowDesc")}
										</div>
									</div>
								</div>
								<div className="flex shrink-0 items-center gap-2">
									<Badge
										variant={tracksPeriod ? "success-light" : "secondary"}
										size="sm"
									>
										{tracksPeriod
											? t("profile.cycleSettings.enabledBadge")
											: t("profile.cycleSettings.disabledBadge")}
									</Badge>
									<ChevronRight className="size-4 text-muted-foreground" />
								</div>
							</button>
						)}

						<button
							type="button"
							onClick={() => setActiveSheet("reminders")}
							className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/45 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring/40"
						>
							<div className="flex min-w-0 flex-1 items-center gap-3">
								<IconTile variant="soft" size="sm">
									<Bell />
								</IconTile>
								<div className="min-w-0 flex-1">
									<div className="truncate text-sm font-medium">
										{t("reminders.title")}
									</div>
									<div className="line-clamp-2 text-xs leading-snug text-muted-foreground">
										{t("profile.settings.remindersRowDesc")}
									</div>
								</div>
							</div>
							<div className="flex shrink-0 items-center gap-2">
								<Badge
									variant={reminderEnabled ? "success-light" : "secondary"}
									size="sm"
								>
									{reminderEnabled
										? `${t("reminders.enabledBadge")} · ${reminderTime}`
										: t("reminders.disabledBadge")}
								</Badge>
								<ChevronRight className="size-4 text-muted-foreground" />
							</div>
						</button>
					</CardContent>
				</Card>

				<Card size="sm" className="gap-2">
					<CardHeader>
						<CardTitle>{t("profile.settings.accountTitle")}</CardTitle>
					</CardHeader>
					<CardContent className="divide-y divide-border/60 px-0">
						<Link
							href="/onboarding"
							className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/45 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring/40"
						>
							<div className="flex min-w-0 flex-1 items-center gap-3">
								<IconTile variant="soft" size="sm">
									<RotateCcw />
								</IconTile>
								<div className="min-w-0 flex-1">
									<div className="truncate text-sm font-medium">
										{t("profile.redo")}
									</div>
									<div className="line-clamp-2 text-xs leading-snug text-muted-foreground">
										{t("profile.settings.redoDesc")}
									</div>
								</div>
							</div>
							<ChevronRight className="size-4 shrink-0 text-muted-foreground" />
						</Link>

						<button
							type="button"
							disabled={signingOut}
							onClick={handleSignOut}
							className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/45 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring/40"
						>
							<div className="flex min-w-0 flex-1 items-center gap-3">
								<IconTile variant="soft" size="sm">
									<LogOut />
								</IconTile>
								<div className="min-w-0 flex-1">
									<div className="truncate text-sm font-medium">
										{t("common.signOut")}
									</div>
									<div className="line-clamp-2 text-xs leading-snug text-muted-foreground">
										{t("profile.settings.signOutDesc")}
									</div>
								</div>
							</div>
							{signingOut ? (
								<Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" />
							) : (
								<ChevronRight className="size-4 shrink-0 text-muted-foreground" />
							)}
						</button>
					</CardContent>
				</Card>

				<Card size="sm" className="gap-2">
					<CardHeader>
						<CardTitle className="text-destructive">
							{t("profile.settings.dangerTitle")}
						</CardTitle>
					</CardHeader>
					<CardContent className="divide-y divide-border/60 px-0">
						<button
							type="button"
							onClick={() => setDeleteDialogOpen(true)}
							className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-destructive/5 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-destructive/30"
						>
							<div className="flex min-w-0 flex-1 items-center gap-3">
								<div className="flex size-8 shrink-0 items-center justify-center rounded-xl border border-destructive/20 bg-destructive/10 text-destructive">
									<Trash2 className="size-4" />
								</div>
								<div className="min-w-0 flex-1">
									<div className="truncate text-sm font-medium text-destructive">
										{t("profile.settings.deleteRowTitle")}
									</div>
									<div className="line-clamp-2 text-xs leading-snug text-muted-foreground">
										{t("profile.settings.deleteRowDesc")}
									</div>
								</div>
							</div>
							<ChevronRight className="size-4 shrink-0 text-destructive/70" />
						</button>
					</CardContent>
				</Card>
			</div>

			<Sheet
				open={activeSheet === "split"}
				onOpenChange={(open) => {
					if (!open) setActiveSheet(null);
				}}
			>
				<SheetContent
					side="bottom"
					className="mx-auto max-h-[85dvh] max-w-md overflow-y-auto"
				>
					<SheetHeader>
						<div className="flex flex-wrap items-center gap-2 pr-8">
							<SheetTitle>{t("profile.split.sheetTitle")}</SheetTitle>
							<Badge variant="outline">
								{describeSplitConfig(currentSplitConfig)}
							</Badge>
						</div>
						<SheetDescription>
							{t("profile.split.sheetDescription")}
						</SheetDescription>
					</SheetHeader>
					<TrainingSplitCard
						embedded
						initialSplitConfig={currentSplitConfig}
						initialTrainingDays={currentTrainingDays}
						experienceLevel={splitSettings.experienceLevel}
						equipment={splitSettings.equipment}
						injuries={splitSettings.injuries}
						allExercises={splitSettings.allExercises}
						hasActiveWeeklyPlan={splitSettings.hasActiveWeeklyPlan}
						onSaved={({ splitConfig, trainingDays }) => {
							setCurrentSplitConfig(splitConfig);
							setCurrentTrainingDays(trainingDays);
							setActiveSheet(null);
						}}
					/>
				</SheetContent>
			</Sheet>

			{isFemale && (
				<Sheet
					open={activeSheet === "cycle"}
					onOpenChange={(open) => {
						if (!open) setActiveSheet(null);
					}}
				>
					<SheetContent
						side="bottom"
						className="mx-auto max-h-[85dvh] max-w-md overflow-y-auto rounded-t-3xl"
					>
						<SheetHeader>
							<div className="flex flex-wrap items-center gap-2 pr-8">
								<SheetTitle>{t("profile.cycleSettings.title")}</SheetTitle>
								<Badge
									variant={tracksPeriod ? "success-light" : "secondary"}
									size="sm"
								>
									{tracksPeriod
										? t("profile.cycleSettings.enabledBadge")
										: t("profile.cycleSettings.disabledBadge")}
								</Badge>
							</div>
							<SheetDescription>
								{t("profile.cycleSettings.description")}
							</SheetDescription>
						</SheetHeader>
						<CycleSettingsCard
							embedded
							{...cycleSettings}
							onSaved={({ tracksPeriod: next }) => setTracksPeriod(next)}
						/>
					</SheetContent>
				</Sheet>
			)}

			<Sheet
				open={activeSheet === "reminders"}
				onOpenChange={(open) => {
					if (!open) setActiveSheet(null);
				}}
			>
				<SheetContent
					side="bottom"
					className="mx-auto max-h-[85dvh] max-w-md overflow-y-auto rounded-t-3xl"
				>
					<SheetHeader>
						<div className="flex flex-wrap items-center gap-2 pr-8">
							<SheetTitle>{t("reminders.title")}</SheetTitle>
							<Badge
								variant={reminderEnabled ? "success-light" : "secondary"}
								size="sm"
							>
								{reminderEnabled
									? t("reminders.enabledBadge")
									: t("reminders.disabledBadge")}
							</Badge>
						</div>
						<SheetDescription>{t("reminders.description")}</SheetDescription>
					</SheetHeader>
					<PushRemindersCard
						embedded
						{...reminderSettings}
						onStateChange={(next) => {
							setReminderEnabled(next.enabled);
							setReminderTime(next.reminderTime);
						}}
					/>
				</SheetContent>
			</Sheet>

			<DeleteAccountDialog
				open={deleteDialogOpen}
				onOpenChange={setDeleteDialogOpen}
				userEmail={userEmail}
			/>
		</>
	);
}
