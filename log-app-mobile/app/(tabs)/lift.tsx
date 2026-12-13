import { useCallback, useMemo, useRef, useState } from "react";
import {
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router, useLocalSearchParams, type ErrorBoundaryProps } from "expo-router";
import * as Crypto from "expo-crypto";
import { useClerk } from "@clerk/clerk-expo";
import { makeUseStyles, useTheme } from "../../src/theme/ThemeContext";
import { radii, spacing } from "../../src/theme/spacing";
import { ScreenHeader } from "../../src/components/ScreenHeader";
import { DayBanner } from "../../src/components/DayBanner";
import { ExerciseRow } from "../../src/components/ExerciseRow";
import { Banner, Button, Card, EmptyState, LoadingState, ErrorState, IconBadge } from "../../src/components/ui/primitives";
import { Chip, ChipRow, IconButton, OverflowMenu, SegmentedControl, StepField, TextField } from "../../src/components/ui/controls";
import { usePlanToday } from "../../src/hooks/usePlanToday";
import { useCurrentDate } from "../../src/hooks/useCurrentDate";
import { usePlans } from "../../src/hooks/usePlans";
import { useLiftLogs } from "../../src/hooks/useLiftLogs";
import { useRecentExercises } from "../../src/hooks/useRecentExercises";
import { muscleGroupsForDay } from "../../src/utils/derive";
import { isBodyweightName, type LoadMode } from "../../src/utils/bodyweight";
import { requestIdForAttempt, parsePositiveInt, parsePositiveNumber } from "../../src/utils/parse";
import { formatMediumDate } from "../../src/utils/date";
import { lightTick, successTick } from "../../src/hooks/useHaptics";
import { AskCoachRow } from "../../src/components/coach/AskCoachRow";

interface QuickSet {
  key: string;
  /** Stable per payload, so retrying a partial failure can't log the set twice. */
  requestId: string;
  /** The parsed payload the last attempt sent ("weight|reps"), null before any. */
  lastAttempt: string | null;
  weight: string;
  reps: string;
}

let quickKey = 0;
function blankQuickSet(): QuickSet {
  quickKey += 1;
  return { key: `q${quickKey}`, requestId: Crypto.randomUUID(), lastAttempt: null, weight: "", reps: "" };
}

export default function LiftScreen() {
  const today = useCurrentDate();
  const params = useLocalSearchParams<{ dayId?: string; date?: string }>();
  const requestedDate = typeof params.date === "string" ? params.date : null;
  // Never write a future day; a stale/forged param falls back to today.
  const logDate = requestedDate && requestedDate <= today ? requestedDate : today;
  const { signOut } = useClerk();
  const { colors, typography } = useTheme();
  const styles = useStyles();

  const { planId, day: rotatedDay, loading: planLoading, error: planError, refetch: refetchPlan } = usePlanToday(logDate);
  const { days, error: plansError, refetch: refetchPlans } = usePlans();
  const {
    entries,
    addEntry,
    deleteEntry,
    loading: liftsLoading,
    loadError: liftsLoadError,
    mutationError: liftsMutationError,
    pendingIds,
    clearMutationError,
    refetch: refetchLifts,
  } = useLiftLogs(logDate);
  const { names: recent, lastByExercise, lastSetsByExercise } = useRecentExercises();
  const quickRecent = useMemo(
    () =>
      recent.filter(
        (name) =>
          !(lastSetsByExercise.get(name)?.sets ?? []).some(
            (set) => set.plate_position != null,
          ),
      ),
    [recent, lastSetsByExercise],
  );

  // The selected plan day lives in the route param, so Today's workout strip can
  // open this screen on its day — and the choice sticks for the next set.
  const overrideDayId = typeof params.dayId === "string" ? params.dayId : null;
  const [menuOpen, setMenuOpen] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [quickName, setQuickName] = useState("");
  const [quickSets, setQuickSets] = useState<QuickSet[]>([blankQuickSet()]);
  const [quickModeOverride, setQuickModeOverride] = useState<LoadMode | null>(null);
  const scrollRef = useRef<ScrollView>(null);
  const listTop = useRef(0);
  const rowOffsets = useRef<number[]>([]);
  const jumpTo = useRef<string | null>(null);
  const [quickOpen, setQuickOpen] = useState(false);
  const [lastSaved, setLastSaved] = useState<{date: string; label: string} | null>(null);
  const [quickDirty, setQuickDirty] = useState(false);
  const submitting = useRef(false);
  const [quickSaving, setQuickSaving] = useState(false);

  // Bodyweight exercises are detected from the name; the toggle below overrides it.
  const quickMode: LoadMode =
    quickModeOverride ?? (isBodyweightName(quickName) ? "bw" : "kg");
  const quickBodyweight = quickMode === "bw";

  const day = useMemo(() => {
    if (overrideDayId) return days.find((d) => d.id === overrideDayId) ?? rotatedDay;
    return rotatedDay;
  }, [overrideDayId, days, rotatedDay]);

  const completedByExercise = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of entries) map.set(e.exercise_name, (map.get(e.exercise_name) ?? 0) + 1);
    return map;
  }, [entries]);

  const setsByExercise = useMemo(() => {
    const map = new Map<string, typeof entries>();
    for (const e of entries) {
      const arr = map.get(e.exercise_name) ?? [];
      arr.push(e);
      map.set(e.exercise_name, arr);
    }
    return map;
  }, [entries]);

  const patchQuickSet = useCallback((key: string, patch: Partial<QuickSet>) => {
    if (submitting.current) return;
    setQuickDirty(true);
    setQuickSets((prev) => prev.map((q) => (q.key === key ? { ...q, ...patch } : q)));
  }, []);

  const addQuickSetRow = useCallback(() => {
    lightTick();
    setQuickDirty(true);
    setQuickSets(prev => {
      const last = prev[prev.length - 1];
      return [...prev, { ...blankQuickSet(), weight: last.weight, reps: last.reps }];
    });
  }, []);

  /**
   * Picking a recent exercise fills the sets it was last done in, so re-logging a
   * familiar lift is one tap instead of six. Only replaces rows when the exercise
   * actually changes — values already typed for this one are never thrown away.
   */
  const pickRecentExercise = useCallback(
    (name: string) => {
      if (name === quickName) return;
      const select = () => {
        setQuickDirty(false);
        setQuickName(name);
        const last = lastSetsByExercise.get(name)?.sets ?? [];
        // Last session wins; otherwise fall back to the name heuristic. Plate sets
        // are not quick-loggable (they need a position), but if one is selected by
        // name anyway, treat it as weighted rather than bodyweight.
        const hasPlate = last.some((set) => set.plate_position != null);
        const mode: LoadMode =
          last.length > 0
            ? !hasPlate && last.every((set) => set.weight_kg == null)
              ? "bw"
              : "kg"
            : isBodyweightName(name)
              ? "bw"
              : "kg";
        setQuickModeOverride(mode);
        if (!last.length) {
          setQuickSets([blankQuickSet()]);
          return;
        }
        setQuickSets(
          last.map((set) => ({
            ...blankQuickSet(),
            weight: set.weight_kg == null ? "" : String(set.weight_kg),
            reps: String(set.reps),
          })),
        );
      };
      lightTick();
      if (quickDirty && quickSets.some(row => row.weight || row.reps)) {
        Alert.alert("Switch exercise?", "This replaces your unsaved sets with the selected exercise’s last session.", [
          { text: "Keep editing", style: "cancel" }, { text: "Switch", onPress: select },
        ]);
      } else select();
    },
    [lastSetsByExercise, quickName, quickSets, quickDirty],
  );

  const quickLog = useCallback(async () => {
    if (submitting.current) return;
    const name = quickName.trim().slice(0, 120);
    if (!name) {
      Alert.alert("Enter an exercise name first.");
      return;
    }
    const valid = quickSets
      .map((q) => ({
        key: q.key,
        requestId: q.requestId,
        lastAttempt: q.lastAttempt,
        weight: quickBodyweight ? null : parsePositiveNumber(q.weight.trim(), 9999),
        reps: parsePositiveInt(q.reps.trim(), 9999),
      }))
      .filter(
        (q): q is typeof q & { reps: number; weight: number | null } =>
          q.reps != null && (quickBodyweight || q.weight != null),
      );
    if (valid.length !== quickSets.length) {
      Alert.alert(
        quickBodyweight
          ? "Enter reps for every set or remove incomplete rows."
          : "Enter weight and reps for every set or remove incomplete rows.",
      );
      return;
    }
    // Ids stay stable while the values are unchanged (a retry replays the same
    // request); editing a row after a failure mints a new id so the old one's
    // changed-payload 409 can never lock the row. Reminted ids are written back
    // so the next retry continues from the right request.
    const prepared = valid.map((q) => ({
      ...q,
      ...requestIdForAttempt(q, JSON.stringify([logDate, name, q.weight, q.reps]), () => Crypto.randomUUID()),
    }));
    setQuickSets((prev) =>
      prev.map((q) => {
        const p = prepared.find((x) => x.key === q.key);
        return p ? { ...q, requestId: p.requestId, lastAttempt: p.lastAttempt } : q;
      }),
    );
    submitting.current = true;
    Keyboard.dismiss();
    setQuickSaving(true);
    const results = await Promise.all(
      prepared.map(async (q) => {
        try {
          await addEntry({
            id: q.requestId,
            date: logDate,
            exercise_name: name,
            weight_kg: q.weight,
            reps: q.reps,
            plan_day_id: null,
          });
          return { key: q.key, ok: true };
        } catch {
          // The hook surfaces the message; keep the draft so nothing is lost.
          return { key: q.key, ok: false };
        }
      }),
    );

    submitting.current = false;
    setQuickSaving(false);
    if (results.some(result => !result.ok)) setQuickDirty(true);
    const saved = new Set(results.filter((r) => r.ok).map((r) => r.key));
    setQuickSets((prev) => {
      const remaining = prev.filter((q) => !saved.has(q.key));
      return remaining.length > 0 ? remaining : [blankQuickSet()];
    });
    if (saved.size > 0) {
      successTick();
      // Clear the exercise only once nothing is left to retry.
      if (results.every((r) => r.ok)) {
        setLastSaved({ date: logDate, label: `${name} · ${saved.size} ${saved.size === 1 ? "set" : "sets"} saved` });
        setQuickName("");
        setQuickDirty(false);
        setQuickModeOverride(null);
      }
    }
  }, [quickName, quickSets, quickBodyweight, addEntry, logDate]);

  const nextIndex = day?.exercises.findIndex(ex => (completedByExercise.get(ex.name) ?? 0) < ex.sets) ?? -1;
  const scrollToExercise = (index: number) => {
    scrollRef.current?.scrollTo({ y: Math.max(0, listTop.current + (rowOffsets.current[index] ?? 0) - spacing.md), animated: true });
  };

  const completedExercises = useMemo(() => {
    if (!day) return 0;
    return day.exercises.filter((ex) => (completedByExercise.get(ex.name) ?? 0) >= ex.sets).length;
  }, [day, completedByExercise]);

  const refetch = useCallback(() => {
    refetchPlan();
    refetchLifts();
    refetchPlans();
  }, [refetchPlan, refetchLifts, refetchPlans]);

  // A plan that couldn't be fetched is not the same as having no plan: status errors
  // win, and the "no plan yet" empty state only shows when nothing failed.
  const planFailure = planError ?? plansError;

  if (planLoading && !planId && days.length === 0) {
    return (
      <View style={styles.container}>
        <View style={styles.padded}>
          <ScreenHeader variant="brand" />
          <LoadingState label="Loading your plan…" />
        </View>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === "ios" ? "padding" : "height"}
      keyboardVerticalOffset={Platform.OS === "ios" ? 0 : 0}
    >
      <ScrollView ref={scrollRef}
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={planLoading || liftsLoading} onRefresh={refetch} tintColor={colors.primary} />}
      >
        <ScreenHeader
          variant="brand"
          right={
            <>
              <IconButton
                name="calendar-outline"
                accessibilityLabel="Open history"
                onPress={() => router.navigate("/(tabs)/history" as never)}
              />
              <IconButton name="ellipsis-horizontal" accessibilityLabel="More options" onPress={() => setMenuOpen(true)} />
            </>
          }
        />

        {planFailure ? <ErrorState message={planFailure} onRetry={refetch} /> : null}
        {liftsLoadError ? <ErrorState message={liftsLoadError} onRetry={refetchLifts} /> : null}
        {liftsMutationError ? (
          <Banner
            tone="warning"
            message={liftsMutationError}
            actionLabel="Dismiss"
            onAction={clearMutationError}
          />
        ) : null}

        {logDate !== today ? (
          <Pressable
            onPress={() => router.setParams({ date: undefined, dayId: undefined })}
            style={styles.dateNotice}
            accessibilityRole="button"
            accessibilityLabel="Switch back to logging today"
          >
            <Ionicons name="calendar-outline" size={15} color={colors.primary} />
            <Text style={styles.dateNoticeText}>
              Logging for {formatMediumDate(logDate)}
            </Text>
            <Text style={styles.dateNoticeAction}>Today</Text>
          </Pressable>
        ) : null}

        {days.length > 1 ? (
          <ChipRow style={styles.dayChips}>
            <Chip
              label="Today"
              active={overrideDayId == null && logDate === today}
              onPress={() => router.setParams({ date: undefined, dayId: undefined })}
            />
            {days.map((d) => (
              <Chip
                key={d.id}
                label={d.day_name}
                active={overrideDayId === d.id}
                onPress={() => router.setParams({ dayId: overrideDayId === d.id ? undefined : d.id })}
              />
            ))}
          </ChipRow>
        ) : null}

        {day ? (
          <View style={styles.shortcuts}>
            {nextIndex >= 0 && !liftsLoading && !liftsLoadError ? (
              <Pressable accessibilityRole="button" style={({ pressed }) => [styles.resume, pressed && styles.pressed]}
                onPress={() => {
                  lightTick();
                  const key = day.id + ":" + nextIndex;
                  if (expanded === key) scrollToExercise(nextIndex);
                  else { jumpTo.current = key; setExpanded(key); }
                }}>
                <Ionicons name="play" size={15} color={colors.onPrimary} />
                <Text numberOfLines={1} style={styles.resumeText}>{completedByExercise.size ? "Resume" : "Start"} · {day.exercises[nextIndex].name}</Text>
              </Pressable>
            ) : null}
            <Pressable accessibilityRole="button" accessibilityState={{ expanded: quickOpen }}
              style={styles.quickToggle} onPress={() => { lightTick(); setQuickOpen(open => !open); }}>
              <Ionicons name={quickOpen ? "close" : "add"} color={colors.primary} size={18} />
              <Text style={typography.bodyStrong}>Quick log</Text>
            </Pressable>
          </View>
        ) : null}

        {quickOpen || !day ? (
          <Card style={styles.quickCard}>
            <Text style={typography.h3}>Quick log</Text>
            {!quickName && lastSaved?.date === logDate ? (
              <Text accessibilityLiveRegion="polite" style={[typography.small, { color: colors.primary }]}>{lastSaved.label}</Text>
            ) : null}
            <View pointerEvents={quickSaving ? "none" : "auto"} style={styles.quickFields}>
              <TextField
                label="Exercise"
                value={quickName}
                onChangeText={(text) => {
                  if (submitting.current) return;
                  if (!quickDirty && quickName && text !== quickName) setQuickSets([blankQuickSet()]);
                  setQuickName(text);
                  // A typed name re-derives the mode; the toggle still overrides it.
                  setQuickModeOverride(null);
                }}
                placeholder="e.g. Barbell Bench Press"
                autoCapitalize="words"
              />
              <SegmentedControl
                options={[
                  { value: "kg", label: "Weighted" },
                  { value: "bw", label: "Bodyweight" },
                ]}
                value={quickMode}
                onChange={(mode) => { setQuickDirty(true); setQuickModeOverride(mode); }}
              />
              {quickRecent.length > 0 ? (
                <ChipRow>
                  {quickRecent.map((r) => (
                    <Chip key={r} label={r} active={r === quickName} onPress={() => pickRecentExercise(r)} />
                  ))}
                </ChipRow>
              ) : null}
              {quickSets.map((q, i) => (
                <View key={q.key} style={styles.quickSet}>
                  <Text style={styles.quickNum}>{i + 1}</Text>
                  {quickBodyweight ? (
                    <View style={styles.quickSmall}>
                      {i === 0 ? <Text style={typography.caption}>Load</Text> : null}
                      <View style={styles.quickBw}>
                        <Text style={styles.quickBwText}>BW</Text>
                      </View>
                    </View>
                  ) : (
                    <View style={styles.quickSmall}>
                      {i === 0 ? <Text style={typography.caption}>Weight (kg)</Text> : null}
                      <StepField
                        value={q.weight}
                        onChangeText={(t) => patchQuickSet(q.key, { weight: t })}
                        placeholder="60"
                        label="Weight"
                      />
                    </View>
                  )}
                  <View style={styles.quickSmall}>
                    {i === 0 ? <Text style={typography.caption}>Reps</Text> : null}
                    <StepField
                      value={q.reps}
                      onChangeText={(t) => patchQuickSet(q.key, { reps: t })}
                      placeholder="8"
                      label="Reps"
                      step={1}
                      minNonZero={1}
                    />
                  </View>
                  {quickSets.length > 1 ? (
                    <Pressable
                      onPress={() => { setQuickDirty(true); setQuickSets(prev => prev.filter(x => x.key !== q.key)); }}
                      hitSlop={8}
                      accessibilityLabel="Remove set"
                      style={styles.quickRemove}
                    >
                      <Ionicons name="trash-outline" size={16} color={colors.textMuted} />
                    </Pressable>
                  ) : null}
                </View>
              ))}
              <Button label={quickSets[quickSets.length - 1].reps ? "Repeat last set" : "Add set"} icon="copy-outline" variant="soft" onPress={addQuickSetRow} />
            </View>
            <Button label={`Log ${quickSets.length > 1 ? `${quickSets.length} sets` : "set"}`} icon="checkmark" onPress={quickLog} loading={quickSaving} />
          </Card>
        ) : null}

        {day ? (
          <>
            <DayBanner
              dayName={day.day_name}
              muscles={muscleGroupsForDay(day.day_name, day.exercises.map((e) => e.name))}
              completed={completedExercises}
              total={day.exercises.length}
              />

            <View style={styles.list} onLayout={event => { listTop.current = event.nativeEvent.layout.y; }}>
              {day.exercises.map((ex, i) => {
                const key = `${day.id}:${i}`;
                return (
                  <View key={`${logDate}:${day.id}:${i}`} onLayout={event => {
                    rowOffsets.current[i] = event.nativeEvent.layout.y;
                    if (jumpTo.current === key && expanded === key) {
                      jumpTo.current = null;
                      scrollToExercise(i);
                    }
                  }}>
                    <ExerciseRow
                      index={i + 1}
                      name={ex.name}
                      instanceKey={String(i)}
                      sets={ex.sets}
                      reps={ex.reps}
                      plannedWeight={ex.weight_kg ?? null}
                      plateMode={ex.load_mode === "plate"}
                      plateConfig={ex.plate_config ?? null}
                      muscle={muscleGroupsForDay(day.day_name, [ex.name])[0]}
                      lastLog={lastByExercise.get(ex.name) ?? null}
                      lastSession={lastSetsByExercise.get(ex.name) ?? null}
                      setTargets={ex.set_targets ?? null}
                      loggedSets={setsByExercise.get(ex.name) ?? []}
                      planDayId={day.id}
                      date={logDate}
                      expanded={expanded === key}
                      onToggle={() => { lightTick(); jumpTo.current = null; setExpanded(cur => cur === key ? null : key); }}
                      onAddSet={addEntry}
                      onDeleteSet={deleteEntry}
                      logsLoading={liftsLoading}
                      pendingIds={pendingIds}
                    />
                  </View>
                );
              })}
            </View>

            <AskCoachRow
              agent="training"
              label="Ask the coach about my training"
              hint="Swap an exercise, check your progress"
              question="About my training — "
            />

            <View style={styles.actions}>
              <Button
                label="Save as Plan"
                icon="bookmark-outline"
                variant="outline"
                onPress={() => router.navigate("/(tabs)/plan" as never)}
                style={styles.flex}
              />
            </View>
          </>
        ) : planFailure ? null : (
          <View style={styles.emptyWrap}>
            <EmptyState
              icon="barbell-outline"
              title="No workout plan yet"
              subtitle="Import or build a plan, or just log a lift above."
            >
              <Button label="Add a plan" icon="add" onPress={() => router.navigate("/(tabs)/plan" as never)} />
            </EmptyState>
          </View>
        )}

      </ScrollView>

      <OverflowMenu
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        actions={[
          { label: "Settings", icon: "settings-outline", onPress: () => router.navigate("/settings" as never) },
          { label: "Log out", icon: "log-out-outline", destructive: true, onPress: () => signOut().catch(() => {}) },
        ]}
      />
    </KeyboardAvoidingView>
  );
}

const useStyles = makeUseStyles((t) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: t.colors.bg },
    padded: { padding: spacing.screen },
    scroll: { padding: spacing.screen, paddingBottom: spacing.xxxl, gap: spacing.lg },
    dateNotice: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.sm,
      backgroundColor: t.colors.primarySoft,
      borderRadius: radii.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      marginTop: spacing.sm,
    },
    dateNoticeText: { flex: 1, fontSize: 13, fontWeight: "600", color: t.colors.primary },
    dateNoticeAction: { fontSize: 13, fontWeight: "700", color: t.colors.primary },
    dayChips: { marginTop: spacing.xs },
    list: { gap: spacing.sm, marginTop: spacing.sm },
    actions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.sm },
    flex: { flex: 1 },
    emptyWrap: { marginTop: spacing.lg },
    shortcuts: { flexDirection: "row", gap: spacing.sm, flexWrap: "wrap" },
    resume: { flex: 1, minWidth: 124, paddingHorizontal: spacing.md, minHeight: 48, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: spacing.xs, borderRadius: radii.lg, backgroundColor: t.colors.primary },
    resumeText: { ...t.typography.bodyStrong, color: t.colors.onPrimary, flexShrink: 1 },
    quickToggle: { flexDirection: "row", alignItems: "center", justifyContent: "center", paddingHorizontal: spacing.md, gap: spacing.xs, minHeight: 48, backgroundColor: t.colors.surface, borderRadius: radii.lg },
    pressed: { opacity: 0.75 },
    quickFields: { gap: spacing.md },
    quickCard: { gap: spacing.md },
    quickSet: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
    quickNum: { fontSize: 13, fontWeight: "700", color: t.colors.textDim, width: 16, textAlign: "center" },
    quickSmall: { flex: 1 },
    quickBw: {
      height: 44,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: t.colors.border,
      backgroundColor: t.colors.surfaceAlt,
      alignItems: "center",
      justifyContent: "center",
    },
    quickBwText: { fontSize: 14, fontWeight: "700", color: t.colors.textDim, letterSpacing: 0.5 },
    quickRemove: { padding: 4 },

    errorWrap: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.sm, padding: spacing.xl },
    errorTitle: { textAlign: "center" },
    errorText: { textAlign: "center", color: t.colors.textDim },
  }),
);

/**
 * Route-level fallback (expo-router picks this up): a render crash on Lift becomes a
 * friendly, retryable card instead of a red box.
 */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const { colors, typography } = useTheme();
  const styles = useStyles();

  return (
    <View style={styles.container}>
      <View style={styles.errorWrap}>
        <IconBadge name="alert-circle-outline" bg={colors.surface} color={colors.danger} size={56} rounded={false} />
        <Text style={[typography.h3, styles.errorTitle]}>Lift couldn&apos;t load</Text>
        <Text style={[typography.small, styles.errorText]}>
          {error?.message ?? "Something went wrong on this screen."}
        </Text>
        <Button label="Try again" icon="refresh" onPress={() => void retry()} />
      </View>
    </View>
  );
}
