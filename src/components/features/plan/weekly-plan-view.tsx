"use client";

import {
	Info,
	Loader2,
	Lock,
	Pencil,
	SlidersHorizontal,
	Sparkles,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { ExerciseDetailSheet } from "@/components/features/exercises/exercise-detail-sheet";
import type { ExerciseItem } from "@/components/features/exercises/types";
import {
	Alert,
	AlertAction,
	AlertDescription,
	AlertTitle,
} from "@/components/reui/alert";
import { Badge } from "@/components/reui/badge";
import {
	Accordion,
	AccordionContent,
	AccordionItem,
	AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Item, ItemActions, ItemContent } from "@/components/ui/item";
import { describeSplitConfig } from "@/lib/ai/split-config";
import { regenerateFallbackWeeklyPlanAction } from "@/server/actions/plan";
import { CustomizePlanSheet } from "./customize-plan-sheet";
import { SessionEditorSheet } from "./session-editor-sheet";
import type {
	PlanCustomizationContext,
	PlannedSessionView,
	WeeklyPlanViewData,
} from "./types";

export function WeeklyPlanView({
	plan,
	todayDayOfWeek,
	allExercises,
	planCustomization,
}: {
	plan: WeeklyPlanViewData;
	todayDayOfWeek: number;
	allExercises: readonly ExerciseItem[];
	planCustomization: PlanCustomizationContext;
}) {
	const t = useTranslations();
	const router = useRouter();
	const [retrying, startRetry] = useTransition();
	const [selectedExercise, setSelectedExercise] = useState<ExerciseItem | null>(
		null,
	);
	const [customizeOpen, setCustomizeOpen] = useState(false);
	const [editingSession, setEditingSession] =
		useState<PlannedSessionView | null>(null);

	const todaySession = plan.sessions.find(
		(s) => s.dayOfWeek === todayDayOfWeek,
	);
	const [openItems, setOpenItems] = useState<string[]>(
		todaySession ? [todaySession.id] : [],
	);

	function handleRetryWithAi() {
		startRetry(async () => {
			const result = await regenerateFallbackWeeklyPlanAction();
			if (!result.ok || result.error) {
				toast.error(result.error ?? t("today.generateError"));
				return;
			}
			if (result.quotaExceeded) {
				toast.info(t("plan.quotaReachedNote"));
			} else if (result.fallbackUsed) {
				toast.info(t("today.generateFallback"));
			} else {
				toast.success(t("today.generateSuccess"));
			}
			router.refresh();
		});
	}

	const splitLabel = describeSplitConfig(plan.splitConfig);
	const quotaExhausted = planCustomization.aiRegensRemainingToday === 0;

	return (
		<div className="flex flex-col gap-4">
			<Item variant="outline" size="sm">
				<ItemContent className="min-w-0 gap-1">
					<span className="text-xs text-muted-foreground">
						{t("plan.splitLabel")}
					</span>
					<div className="flex flex-wrap items-center gap-1.5">
						<Badge variant="outline">{splitLabel}</Badge>
					</div>
				</ItemContent>
				<ItemActions>
					<Button
						type="button"
						variant="outline"
						size="sm"
						onClick={() => setCustomizeOpen(true)}
					>
						<SlidersHorizontal aria-hidden="true" />
						{t("plan.customizeButton")}
					</Button>
				</ItemActions>
			</Item>

			{plan.fallbackUsed && (
				<Alert variant="warning">
					<AlertDescription>
						{quotaExhausted
							? t("plan.quotaReachedNote")
							: t("plan.fallbackNote")}
					</AlertDescription>
					{!quotaExhausted && (
						<AlertAction>
							<Button
								type="button"
								size="xs"
								variant="outline"
								disabled={retrying}
								onClick={handleRetryWithAi}
							>
								{retrying ? (
									<Loader2 className="animate-spin" aria-hidden="true" />
								) : (
									<Sparkles aria-hidden="true" />
								)}
								{retrying ? t("plan.retryingAi") : t("plan.retryAiButton")}
							</Button>
						</AlertAction>
					)}
				</Alert>
			)}

			{plan.notes && (
				<Alert variant="info">
					<Info aria-hidden="true" />
					<AlertTitle>{t("plan.coachNotes")}</AlertTitle>
					<AlertDescription>{plan.notes}</AlertDescription>
				</Alert>
			)}

			<Accordion
				multiple={false}
				value={openItems}
				onValueChange={(value) => setOpenItems(value.map(String))}
			>
				{plan.sessions.map((session) => {
					const isToday = session.dayOfWeek === todayDayOfWeek;
					const dayLabel = t(
						`onboarding.schedule.dayNames.${session.dayOfWeek}` as "onboarding.schedule.dayNames.0",
					);

					return (
						<AccordionItem key={session.id} value={session.id}>
							<AccordionTrigger>
								<div className="flex min-w-0 flex-wrap items-center gap-2">
									<span>{dayLabel}</span>
									<span className="truncate font-normal text-muted-foreground">
										{session.focus}
									</span>
									{isToday && (
										<Badge variant="primary-light">
											{t("plan.todayBadge")}
										</Badge>
									)}
									{session.isLogged && (
										<Badge variant="success-light">
											{t("plan.loggedBadge")}
										</Badge>
									)}
									{session.isRest && (
										<Badge variant="outline">{t("plan.restBadge")}</Badge>
									)}
									{session.isAdjusted && (
										<Badge variant="info-light">
											{t("plan.adjustedBadge")}
										</Badge>
									)}
								</div>
							</AccordionTrigger>
							<AccordionContent>
								<div className="flex flex-col gap-3">
									{session.isRest ? (
										<p className="text-muted-foreground">
											{session.notes ?? t("today.restBody")}
										</p>
									) : (
										<div className="flex flex-col gap-2">
											{session.notes && (
												<p className="text-xs text-muted-foreground">
													{session.notes}
												</p>
											)}
											{session.exercises.map((item) => (
												<Item
													key={item.id}
													variant="muted"
													size="xs"
													render={
														<button
															type="button"
															onClick={() => setSelectedExercise(item.exercise)}
														/>
													}
													className="justify-between text-left hover:bg-muted/75"
												>
													<span className="min-w-0 flex-1 truncate text-sm font-semibold">
														{item.exercise.name}
													</span>
													<Badge variant="outline" className="tabular-nums">
														{item.targetSeconds
															? t("today.setsSeconds", {
																	sets: item.sets,
																	sec: item.targetSeconds,
																})
															: t("today.setsReps", {
																	sets: item.sets,
																	reps: item.targetReps ?? 8,
																})}
													</Badge>
												</Item>
											))}
										</div>
									)}

									<div className="flex items-center justify-between gap-2">
										{session.isLocked ? (
											<p className="flex items-center gap-1.5 text-xs text-muted-foreground">
												<Lock
													aria-hidden="true"
													className="size-3.5 shrink-0"
												/>
												<span>
													{session.isLogged
														? t("plan.lockedLoggedHint")
														: t("plan.lockedPastHint")}
												</span>
											</p>
										) : (
											<Button
												type="button"
												variant="outline"
												size="sm"
												onClick={() => setEditingSession(session)}
											>
												<Pencil aria-hidden="true" />
												{t("plan.editDayButton")}
											</Button>
										)}
									</div>
								</div>
							</AccordionContent>
						</AccordionItem>
					);
				})}
			</Accordion>

			<CustomizePlanSheet
				open={customizeOpen}
				onOpenChange={setCustomizeOpen}
				currentSplitConfig={plan.splitConfig}
				customization={planCustomization}
				allExercises={allExercises}
			/>

			<SessionEditorSheet
				session={editingSession}
				allExercises={allExercises}
				customization={planCustomization}
				onOpenChange={(open) => {
					if (!open) setEditingSession(null);
				}}
			/>

			<ExerciseDetailSheet
				exercise={selectedExercise}
				allExercises={allExercises}
				onOpenChange={(open) => {
					if (!open) setSelectedExercise(null);
				}}
				onSelectExercise={setSelectedExercise}
			/>
		</div>
	);
}
