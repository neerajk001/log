import { useMemo, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router, type ErrorBoundaryProps } from "expo-router";
import { makeUseStyles, useTheme } from "../../src/theme/ThemeContext";
import { layout, radii, spacing } from "../../src/theme/spacing";
import { ScreenHeader } from "../../src/components/ScreenHeader";
import { Sparkline } from "../../src/components/ui/charts";
import { WeightChart } from "../../src/components/body/WeightChart";
import {
  Banner,
  Button,
  Card,
  Divider,
  ErrorState,
  IconBadge,
  LoadingState,
  Tag,
} from "../../src/components/ui/primitives";
import { Sheet } from "../../src/components/ui/controls";
import { TrainingSummary } from "../../src/components/insights/TrainingSummary";
import { lightTick } from "../../src/hooks/useHaptics";
import { useInsights } from "../../src/hooks/useInsights";
import { useLiftProgress } from "../../src/hooks/useLiftProgress";
import { useTrends } from "../../src/hooks/useTrends";
import { useMe } from "../../src/hooks/useMe";
import { useEntitlement } from "../../src/hooks/useEntitlement";
import { useWeeklyVerdict } from "../../src/hooks/useWeeklyVerdict";
import { AskCoachRow } from "../../src/components/coach/AskCoachRow";
import { ProGate } from "../../src/components/billing/ProGate";
import { VERDICT_LABELS } from "../../src/components/VerdictStamp";
import { formatNumber } from "../../src/utils/derive";
import {
  formatProgressBest,
  progressChange,
  progressSparkValues,
} from "../../src/utils/liftProgress";
import type { TrendBucket, TrendRange } from "../../src/api/types";

const WEEKDAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTH_NAMES = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

const RANGES: { value: TrendRange; label: string }[] = [
  { value: "7d", label: "7D" },
  { value: "30d", label: "30D" },
  { value: "90d", label: "3M" },
  { value: "1y", label: "1Y" },
];

/** The range also picks the training window for the metrics below. */
const RANGE_DAYS: Record<TrendRange, number> = { "7d": 7, "30d": 30, "90d": 90, "1y": 365 };
const RANGE_PHRASE: Record<TrendRange, string> = {
  "7d": "this week",
  "30d": "in 30 days",
  "90d": "in 3 months",
  "1y": "this year",
};
const RANGE_NOUN: Record<TrendRange, string> = {
  "7d": "last 7 days",
  "30d": "last 30 days",
  "90d": "last 3 months",
  "1y": "last 12 months",
};

type Category = "overview" | "training" | "nutrition" | "body" | "all";

const CATEGORIES: { value: Category; label: string }[] = [
  { value: "overview", label: "Overview" },
  { value: "training", label: "Training" },
  { value: "nutrition", label: "Nutrition" },
  { value: "body", label: "Body" },
  { value: "all", label: "All" },
];

/** Nutrition windows — the card averages over its own window, independent of the range. */
const NUTRITION_WINDOWS: { weeks: number; label: string; phrase: string }[] = [
  { weeks: 1, label: "1W", phrase: "week" },
  { weeks: 2, label: "2W", phrase: "2 weeks" },
  { weeks: 3, label: "3W", phrase: "3 weeks" },
  { weeks: 4, label: "1M", phrase: "month" },
  { weeks: 8, label: "2M", phrase: "2 months" },
  { weeks: 13, label: "3M", phrase: "3 months" },
  { weeks: 26, label: "6M", phrase: "6 months" },
  { weeks: 52, label: "1Y", phrase: "year" },
];

function signedPct(n: number | null): string {
  if (n == null) return "—";
  return `${n > 0 ? "+" : ""}${n}%`;
}

/** Mean of the buckets that actually hold a value, or null when none do. */
function windowAverage(
  buckets: TrendBucket[],
  pick: (b: TrendBucket) => number | null,
): number | null {
  const values = buckets.map(pick).filter((v): v is number => v != null);
  if (values.length === 0) return null;
  return Math.round(values.reduce((a, b) => a + b, 0) / values.length);
}

const pickNutrient = (metric: "calories" | "protein") => (b: TrendBucket) =>
  metric === "calories" ? b.calories : b.protein_g;

/** Short x-axis / bucket label: weekday, day-of-month, or month. */
function bucketLabel(start: string, bucket: "day" | "week" | "month"): string {
  const d = new Date(`${start}T00:00:00Z`);
  if (bucket === "day") return WEEKDAY_NAMES[d.getUTCDay()];
  if (bucket === "week") return `${d.getUTCDate()} ${MONTH_NAMES[d.getUTCMonth()]}`;
  return MONTH_NAMES[d.getUTCMonth()];
}

/** Weekly verdict, training volume and interactive metric histories. */
export default function InsightsScreen() {
  const [range, setRange] = useState<TrendRange>("7d");
  const [category, setCategory] = useState<Category>("overview");
  const [nutritionMetric, setNutritionMetric] = useState<"calories" | "protein">("calories");
  const [picker, setPicker] = useState<"range" | "nutrition" | null>(null);
  const [nutritionWeeks, setNutritionWeeks] = useState(1);
  const [nutritionDetailOpen, setNutritionDetailOpen] = useState(false);

  // The daily detail list is a 7-day view. Leaving 1W must close it so a 2W/3W
  // average is never paired with last week's daily numbers.
  const changeNutritionWindow = (weeks: number) => {
    setNutritionWeeks(weeks);
    if (weeks !== 1) setNutritionDetailOpen(false);
  };
  const [weightRowsOpen, setWeightRowsOpen] = useState(false);
  const { colors, typography } = useTheme();
  const styles = useStyles();
  const { width } = useWindowDimensions();
  const chartWidth = Math.max(120, Math.min(width, layout.maxWidth) - spacing.screen * 2 - spacing.lg * 2 - 2);

  const rangeDays = RANGE_DAYS[range];
  const { profile } = useMe();
  const { isLocked } = useEntitlement();
  const trackWeight = profile?.track_weight !== false;

  // The wider ranges are the Pro analytics gate. Keep every chip visible (it was
  // there before) but send a locked tap to the paywall instead of silently
  // re-rendering the same 7-day numbers under a different label.
  const changeRange = (next: TrendRange) => {
    if (next !== "7d" && isLocked("insights_full")) {
      router.navigate("/paywall" as never);
      return;
    }
    setRange(next);
  };

  const { metrics, days, today, loading, error, refetch } = useInsights(rangeDays);
  const {
    data: liftProgress,
    loading: liftProgressLoading,
    error: liftProgressError,
    refetch: refetchLiftProgress,
  } = useLiftProgress(rangeDays);
  // The server caps the nutrition window at 52 weeks. For 1Y there is no prior
  // year in the payload; requesting 104 made the whole trends call 400.
  const nutritionFetchWeeks = Math.min(nutritionWeeks * 2, 52);
  // The nutrition window is fetched twice over: the second half is the equally-long
  // window before it, which is what the "vs previous" readout compares against. The
  // headline still averages only the buckets the window actually covers.
  const {
    data: trendResult,
    loading: trendsLoading,
    error: trendsError,
    refetch: refetchTrends,
  } = useTrends(range, nutritionFetchWeeks);
  // The bars always show the last seven days, whatever range/window is selected. The
  // weeks argument only shapes the nutrition buckets — which this call ignores — so
  // passing the same value keeps the cache key identical to the fetch above when the
  // range is 7d, and the two share one request.
  const { data: weekTrends, refetch: refetchWeek } = useTrends("7d", nutritionFetchWeeks);
  const { data: verdict, refetch: refreshVerdict } = useWeeklyVerdict();

  const trends = trendResult?.range && trendResult.range !== range && !trendResult.limited ? null : trendResult;
  const bucket = trends?.bucket ?? "day";
  const series = useMemo(() => trends?.series ?? [], [trends]);

  /* ------------------------------------------------------------- weight */
  const weightPoints = useMemo(
    () =>
      series
        .filter((b) => b.weight_kg != null)
        .map((b) => ({ start: b.start, value: b.weight_kg as number })),
    [series],
  );
  // The Insights weight series is daily for 7d and bucketed averages for wider
  // ranges; the interactive chart shows whichever point is under the finger.
  const interactiveWeightPoints = useMemo(
    () =>
      weightPoints.map((point) => ({
        date: point.start,
        kg: point.value,
        calories: null,
        protein_g: null,
      })),
    [weightPoints],
  );
  const weightValues = weightPoints.map((p) => p.value);
  const latestWeight = weightValues.length > 0 ? weightValues[weightValues.length - 1] : null;
  const firstWeight = weightValues.length > 0 ? weightValues[0] : null;
  const weightDeltaKg =
    weightValues.length > 1 && latestWeight != null && firstWeight != null ? latestWeight - firstWeight : null;
  const weightDeltaPct =
    weightValues.length > 1 && latestWeight != null && firstWeight != null && firstWeight > 0
      ? ((latestWeight - firstWeight) / firstWeight) * 100
      : null;

  /* ---------------------------------------------------------- nutrition */
  // The nutrition card keeps its own window of weekly averages, independent of
  // the top range — the 1W / 2W / … control the screen has always had.
  const nutritionBuckets = useMemo(() => trends?.nutrition ?? [], [trends]);
  // The server clamps the requested window at 52 weeks, so 1Y asks for (and gets)
  // 52 buckets, not 104. The held response is "fresh" only when its bucket count
  // matches the window on screen: after a window switch the previous window's
  // buckets must not be relabelled as the new window's numbers.
  const requestedNutritionBuckets = Math.min(nutritionWeeks * 2, 52);
  const nutritionFresh =
    trends != null && nutritionBuckets.length === requestedNutritionBuckets;
  // The chosen window is the tail of the fetched buckets; the slice before it is the
  // previous, equally-long window it is compared against.
  // `nutrition_days` holds the selected window plus the preceding equally-long
  // window as completed daily buckets (ending yesterday). That keeps "2 weeks"
  // equal to 14 completed days instead of two calendar weeks with only 8
  // elapsed days so far.
  const nutritionDays = weekTrends?.nutrition_days;
  const dailyNutritionReady =
    (nutritionDays?.length ?? 0) >= nutritionWeeks * 14;
  const nutritionReady = dailyNutritionReady || nutritionFresh;
  const nutritionCurrent = useMemo(
    () =>
      dailyNutritionReady && nutritionDays
        ? nutritionDays.slice(-nutritionWeeks * 7)
        : nutritionFresh
          ? nutritionBuckets.slice(-nutritionWeeks)
          : [],
    [dailyNutritionReady, nutritionBuckets, nutritionDays, nutritionFresh, nutritionWeeks],
  );
  const nutritionPrevious = useMemo(
    () =>
      dailyNutritionReady && nutritionDays
        ? nutritionDays.slice(-nutritionWeeks * 14, -nutritionWeeks * 7)
        : nutritionFresh
          ? nutritionBuckets.slice(-nutritionWeeks * 2, -nutritionWeeks)
          : [],
    [dailyNutritionReady, nutritionBuckets, nutritionDays, nutritionFresh, nutritionWeeks],
  );
  const averages = {
    calories: windowAverage(nutritionCurrent, pickNutrient("calories")),
    protein: windowAverage(nutritionCurrent, pickNutrient("protein")),
  };
  const nutritionAverage = averages[nutritionMetric];
  const nutritionPrevAverage = windowAverage(nutritionPrevious, pickNutrient(nutritionMetric));
  // Change against the previous window of the same length — not against the target,
  // which the line under the number already covers.
  const nutritionChangePct =
    nutritionAverage != null && nutritionPrevAverage != null && nutritionPrevAverage > 0
      ? Math.round(((nutritionAverage - nutritionPrevAverage) / nutritionPrevAverage) * 100)
      : null;
  const nutritionUnit = nutritionMetric === "calories" ? "kcal" : "g";
  const nutritionAccent = nutritionMetric === "calories" ? colors.orange : colors.blue;
  const proteinTarget = profile?.protein_target_g ?? null;
  const calorieTarget = profile?.calorie_target ?? null;
  const nutritionTarget = nutritionMetric === "calories" ? calorieTarget : proteinTarget;
  const nutritionDiff =
    nutritionTarget != null && nutritionAverage != null ? nutritionAverage - nutritionTarget : null;
  // The average spans the chosen window (weekly averages)…
  const nutritionWindow =
    NUTRITION_WINDOWS.find((w) => w.weeks === nutritionWeeks) ?? NUTRITION_WINDOWS[0];
  const nutritionWindowLabel =
    nutritionWeeks === 1 ? "Last 7 days" : `Last ${nutritionWindow.phrase}`;
  const nutritionCompareLabel =
    nutritionWeeks === 52
      ? "no prior year loaded"
      : nutritionWeeks === 1
        ? "vs previous 7 days"
        : `vs previous ${nutritionWindow.phrase}`;

  const weekSeries = useMemo(
    () =>
      dailyNutritionReady && nutritionDays
        ? nutritionDays.slice(-7)
        : weekTrends?.series ?? [],
    [dailyNutritionReady, nutritionDays, weekTrends],
  );
  const nutritionChart = useMemo(
    () =>
      weekSeries.map((b) => ({
        iso: b.start,
        label: bucketLabel(b.start, "day"),
        value: pickNutrient(nutritionMetric)(b),
      })),
    [weekSeries, nutritionMetric],
  );
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [chartFade] = useState(() => new Animated.Value(1));
  const selected = nutritionChart.find(day => day.iso === selectedDay);
  const ceiling = Math.max(1, nutritionTarget ?? 0, ...nutritionChart.map(day => day.value ?? 0)) * 1.12;
  const switchNutrient = (metric: typeof nutritionMetric) => {
    if (metric === nutritionMetric) return;
    lightTick();
    setNutritionMetric(metric);
    AccessibilityInfo.isReduceMotionEnabled().then(reduced => {
      if (reduced) return;
      chartFade.setValue(0.45);
      Animated.timing(chartFade, { toValue: 1, duration: 180, useNativeDriver: true }).start();
    }).catch(() => {});
  };
  // Logged days in the window whose average is on screen (weekly buckets for
  // 2W+); the bars stay on the last seven days and are labelled as such.
  const windowLoggedDays = nutritionCurrent.reduce((sum, b) => sum + b.days, 0);

  /* ------------------------------------------------------------- weight rows */
  const recentWeightRows = useMemo(() => {
    const points = series.filter((b) => b.weight_kg != null);
    return points
      .slice(-6)
      .reverse()
      .map((b, i, arr) => ({
        start: b.start,
        avg: b.weight_kg as number,
        delta:
          arr[i + 1]?.weight_kg != null
            ? (b.weight_kg as number) - (arr[i + 1].weight_kg as number)
            : null,
        label: i === 0 ? "Latest" : bucketLabel(b.start, bucket),
      }));
  }, [series, bucket]);

  /* ------------------------------------------------------------- training */
  const progressExercises = liftProgress?.exercises.slice(0, 5) ?? [];

  const adherence = verdict ? verdict.adherence_pct : trends?.adherence_pct ?? null;

  // Always expose the verdict entry; the screen itself explains insufficient
  // weigh-in data instead of hiding the only route to it.
  const verdictLabel = verdict ? VERDICT_LABELS[verdict.verdict] : null;

  const show = {
    summary: category === "overview" || category === "all" || category === "training",
    verdict: category === "overview" || category === "all",
    weight: (category === "overview" || category === "body" || category === "all") && trackWeight,
    nutrition: category === "overview" || category === "nutrition" || category === "all",
    progress: category === "overview" || category === "training" || category === "all",
    records: category === "training" || category === "all",
  };
  const refresh = () => {
    refreshVerdict();
    refetch();
    refetchLiftProgress();
    refetchTrends();
    refetchWeek();
  };

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={loading || trendsLoading}
            onRefresh={refresh}
            tintColor={colors.primary}
          />
        }
      >
        <ScreenHeader title="Insights" right={category !== "nutrition" ? (
          <Pressable style={styles.period} accessibilityRole="button" accessibilityLabel="Choose date range"
            onPress={() => setPicker("range")}>
            <Ionicons name="calendar-outline" size={16} color={colors.primary} />
            <Text style={typography.small}>{RANGE_NOUN[range]}</Text>
            <Ionicons name="chevron-down" size={14} color={colors.textDim} />
          </Pressable>
        ) : null} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>
          {CATEGORIES.map(c => (
            <Pressable key={c.value} accessibilityRole="tab" accessibilityState={{ selected: category === c.value }}
              onPress={() => {
                if (category !== c.value) { lightTick(); setCategory(c.value); }
              }}
              style={[styles.tab, category === c.value && styles.activeTab]}>
              <Text style={[styles.tabText, category === c.value && styles.activeText]}>{c.label}</Text>
            </Pressable>
          ))}
        </ScrollView>

        {error ? <ErrorState message={error} onRetry={refetch} /> : null}
        {trendsError ? (
          <Banner tone="danger" message={trendsError} actionLabel="Retry" onAction={refetchTrends} />
        ) : null}

        {show.verdict ? (
          <Pressable accessibilityRole="button" onPress={() => router.navigate("/verdict" as never)}
            style={({ pressed }) => [styles.verdictCard, pressed && styles.pressed]}>
            <View style={styles.verdictText}>
              <View style={styles.cardHeader}>
                <Text style={styles.verdictCaption}>Weekly verdict</Text>
                <Ionicons name="arrow-forward" size={20} color={colors.onPrimary} />
              </View>
              <Text style={styles.verdictLabel}>{verdictLabel ?? "View check-in"}</Text>
              {verdict?.reasoning?.[0] ? <Text style={styles.reason} numberOfLines={3}>{verdict.reasoning[0]}</Text> : null}
              {adherence != null ? (
                <View style={styles.hitRow}>
                  <View style={styles.hitTrack}>
                    <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.onPrimary, opacity: 0.16 }]} />
                    <View style={[styles.hitFill, { width: `${Math.min(100, adherence)}%` }]} />
                  </View>
                  <Text style={styles.verdictCaption}>Protein goal met on {adherence}% of days</Text>
                </View>
              ) : null}
            </View>
          </Pressable>
        ) : null}

        {show.summary && days ? (
          <TrainingSummary key={range + today} days={days} today={today} rangeDays={rangeDays} strength={metrics.strengthPct} />
        ) : null}

        {category === "body" && !trackWeight ? (
          <Card style={styles.section}>
            <Text style={[typography.small, styles.note]}>
              Bodyweight tracking is off. Turn it on in Settings to see your weight trend here.
            </Text>
          </Card>
        ) : null}

        {show.weight ? (
          <Card style={styles.section}>
            <Pressable
              onPress={() => setWeightRowsOpen((open) => !open)}
              accessibilityRole="button"
              accessibilityLabel="Weight detail"
              accessibilityState={{ expanded: weightRowsOpen }}
              style={styles.cardHeader}
            >
              <View style={styles.cardHeaderLeft}>
                <IconBadge name="scale-outline" bg={colors.surfaceAlt} color={colors.text} size={32} rounded={false} />
                <View style={styles.cardHeaderText}>
                  <Text style={typography.bodyStrong}>Weight</Text>
                  <Text style={typography.caption}>{bucket === "day" ? "Daily weigh-ins" : bucket === "week" ? "Weekly average" : "Monthly average"}</Text>
                </View>
              </View>
              <Ionicons
                name={weightRowsOpen ? "chevron-up" : "chevron-down"}
                size={18}
                color={colors.textMuted}
              />
            </Pressable>

            {weightValues.length > 0 ? (
              <>
                <View style={styles.metricRow}>
                  <Text style={typography.metric}>
                    {latestWeight != null ? formatNumber(latestWeight) : "—"}
                    <Text style={typography.metricUnit}> kg</Text>
                  </Text>
                  {weightDeltaPct != null ? (
                    <Tag
                      label={`${weightDeltaPct > 0 ? "+" : ""}${weightDeltaPct.toFixed(1)}%`}
                      bg={weightDeltaPct <= 0 ? colors.successSoft : colors.tagNeutralBg}
                      text={weightDeltaPct <= 0 ? colors.success : colors.tagNeutralText}
                    />
                  ) : null}
                </View>
                {weightDeltaKg != null ? (
                  <Text style={[typography.small, weightDeltaKg <= 0 ? styles.down : styles.up]}>
                    {weightDeltaKg === 0 ? "→" : weightDeltaKg < 0 ? "↓" : "↑"} {Math.abs(weightDeltaKg).toFixed(1)} kg{" "}
                    {RANGE_PHRASE[range]}
                  </Text>
                ) : null}
                <WeightChart
                  points={interactiveWeightPoints}
                  width={chartWidth}
                  key={range}
                  color={colors.teal}
                  height={138}
                  showTrailingAverage={false}
                  showRange={false}
                />
                <View style={styles.xLabels}>
                  {weightPoints.filter((_, index) => index === weightPoints.length - 1 || index % Math.ceil(weightPoints.length / 5) === 0).map((p) => (
                    <Text
                      key={p.start}
                      style={styles.xLabel}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.7}
                    >
                      {bucketLabel(p.start, bucket)}
                    </Text>
                  ))}
                </View>
                {weightRowsOpen && recentWeightRows.length > 1 ? (
                  <View style={styles.rows}>
                    {recentWeightRows.map((w) => (
                      <View key={w.start} style={styles.row}>
                        <Text style={[typography.small, styles.rowName]} numberOfLines={1}>
                          {w.label}
                        </Text>
                        <Text style={typography.bodyStrong}>{formatNumber(w.avg)} kg</Text>
                        <Text
                          style={[
                            typography.small,
                            w.delta == null ? styles.flat : w.delta < 0 ? styles.down : styles.up,
                          ]}
                        >
                          {w.delta == null ? "—" : `${w.delta > 0 ? "+" : ""}${w.delta.toFixed(1)} kg`}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : null}
                <Text style={[typography.caption, styles.note]}>
                  Drag across the chart to inspect a weigh-in.
                </Text>
              </>
            ) : (
              <Text style={[typography.small, styles.note]}>
                Log your weight on the Today screen to see a trend here.
              </Text>
            )}
          </Card>
        ) : null}

        {show.nutrition ? (
          <Card style={styles.section}>
            <View style={styles.cardHeader}>
              <Text style={typography.h3}>Nutrition</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Choose nutrition average period"
                style={styles.period} onPress={() => setPicker("nutrition")}>
                <Text style={typography.small}>{nutritionWindowLabel}</Text>
                <Ionicons name="chevron-down" size={14} color={colors.textDim} />
              </Pressable>
            </View>

            {!nutritionReady && !trendsError ? (
              <LoadingState label="Loading your nutrition…" />
            ) : averages.calories != null || averages.protein != null ? (
              <>
                <Text style={typography.small}>
                  Daily averages · {windowLoggedDays} of {nutritionWeeks * 7} days logged
                </Text>
                <View style={styles.nutrientRow}>
                  {(["calories", "protein"] as const).map(metric => {
                    const active = nutritionMetric === metric;
                    const accent = metric === "calories" ? colors.orange : colors.blue;
                    const value = averages[metric];
                    return (
                      <Pressable key={metric} accessibilityRole="tab" accessibilityState={{ selected: active }}
                        onPress={() => switchNutrient(metric)}
                        style={({ pressed }) => [styles.nutrient, {
                          borderBottomColor: active ? accent : colors.border,
                          opacity: pressed ? 0.65 : 1,
                        }]}>
                        <View style={styles.nutrientLabel}>
                          <View style={[styles.dot, { backgroundColor: accent }]} />
                          <Text style={typography.small}>{metric === "calories" ? "Calories" : "Protein"}</Text>
                        </View>
                        <Text numberOfLines={1} adjustsFontSizeToFit style={styles.nutrientValue}>
                          {value == null ? "—" : formatNumber(value)}
                          <Text style={typography.small}>{metric === "calories" ? " kcal" : " g"}</Text>
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                <Animated.View style={{ opacity: chartFade }}>
                  <View style={styles.plotHeading} accessibilityLiveRegion="polite">
                    <Text style={typography.bodyStrong}>
                      {selected ? selected.label + " · " + (selected.value == null ? "No log" : formatNumber(selected.value) + " " + nutritionUnit)
                        : nutritionMetric === "calories" ? "Calories · 7 days" : "Protein · 7 days"}
                    </Text>
                    <Text style={typography.small}>{nutritionTarget != null
                      ? "Goal " + formatNumber(nutritionTarget) + " " + nutritionUnit : "No goal set"}</Text>
                  </View>
                  <View style={styles.nutrientRow}>
                    {nutritionChart.map(day => {
                      const active = selected?.iso === day.iso;
                      return (
                        <Pressable key={day.iso} accessibilityRole="button" accessibilityState={{ selected: active }}
                          accessibilityLabel={day.iso + ", " + (day.value == null ? "No log" : day.value + " " + nutritionUnit)}
                          onPress={() => { lightTick(); setSelectedDay(active ? null : day.iso); }}
                          style={({ pressed }) => [styles.dayColumn, pressed && styles.pressed]}>
                          <View style={styles.dayTrack}>
                            <View style={[styles.intakeBar, {
                              height: day.value ? Math.max(3, 104 * day.value / ceiling) : 3,
                              backgroundColor: day.value == null ? colors.borderStrong : nutritionAccent,
                              opacity: selected && !active ? 0.35 : 1,
                            }]} />
                          </View>
                          <Text style={[typography.caption, active && { color: colors.text, fontWeight: "700" }]}>{day.label}</Text>
                        </Pressable>
                      );
                    })}
                    {nutritionTarget != null && nutritionTarget > 0 ? (
                      <View pointerEvents="none" style={[styles.goalLine, { top: 104 * (1 - nutritionTarget / ceiling) }]} />
                    ) : null}
                  </View>
                </Animated.View>

                <View style={styles.footerRow}>
                  <View style={styles.footerText}>
                    <Text style={typography.small}>
                      {nutritionAverage == null ? "No intake recorded" : nutritionDiff == null ? "Set a goal in Settings"
                        : nutritionDiff === 0 ? "Average on target"
                        : formatNumber(Math.abs(nutritionDiff)) + " " + nutritionUnit + (nutritionDiff > 0 ? " above goal" : " below goal") + " per day"}
                    </Text>
                    {nutritionChangePct != null ? (
                      <Text style={typography.caption}>{signedPct(nutritionChangePct)} {nutritionCompareLabel}</Text>
                    ) : null}
                  </View>
                  {nutritionWeeks === 1 ? (
                    <Pressable
                      onPress={() => setNutritionDetailOpen((open) => !open)}
                      accessibilityRole="button"
                      accessibilityLabel="Daily nutrition breakdown"
                      accessibilityState={{ expanded: nutritionDetailOpen }}
                      hitSlop={8}
                      style={styles.footerLink}
                    >
                      <Text style={styles.footerLinkText}>{nutritionDetailOpen ? "Hide days" : "Daily log"}</Text>
                      <Ionicons
                        name={nutritionDetailOpen ? "chevron-up" : "chevron-forward"}
                        size={14}
                        color={colors.primary}
                      />
                    </Pressable>
                  ) : null}
                </View>

                {nutritionDetailOpen && nutritionWeeks === 1 ? (
                  <View style={styles.detailRows}>
                    {nutritionChart.map((d) => (
                      <View key={d.iso} style={styles.detailRow}>
                        <Text style={[typography.small, styles.detailLabel]}>{d.label}</Text>
                        <Text style={typography.bodyStrong}>
                          {d.value != null ? `${formatNumber(d.value)} ${nutritionUnit}` : "—"}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : null}
              </>
            ) : (
              <Text style={[typography.small, styles.note]}>
                No completed days logged in this window yet — anything you log today counts from
                tomorrow.
              </Text>
            )}
          </Card>
        ) : null}

        {category !== "training" ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open detailed body and nutrition analysis"
          onPress={() => router.navigate("/insights/body" as never)}
          style={({ pressed }) => [pressed && styles.pressed]}
        >
          <Card style={styles.deepDive}>
            <IconBadge name="analytics-outline" bg={colors.primarySoft} color={colors.primary} size={38} rounded={false} />
            <View style={styles.deepDiveText}>
              <View style={styles.deepDiveTitleRow}>
                <Text style={typography.bodyStrong} numberOfLines={1}>
                  Body & nutrition analysis
                </Text>
                {isLocked("insights_full") ? (
                  <Tag label="PRO" bg={colors.primarySoft} text={colors.primary} />
                ) : null}
              </View>

            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </Card>
        </Pressable>
        ) : null}

        {show.progress ? (
          <ProGate
            gate="insights_full"
            icon="trending-up-outline"
            title="Lift progress over time"
            subtitle="Per-exercise trends, best sets and sparklines from your full history."
          >
            <Card style={styles.section}>
              <View style={styles.cardHeader}>
                <View style={styles.cardHeaderLeft}>
                  <IconBadge name="trending-up-outline" bg={colors.surfaceAlt} color={colors.text} size={32} rounded={false} />
                  <View style={styles.cardHeaderText}>
                    <Text style={typography.bodyStrong}>Lift progress</Text>
                    <Text style={typography.caption}>Top set by exercise · {RANGE_NOUN[range]}</Text>
                  </View>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="View all lift progress"
                  onPress={() => router.navigate("/lift-progress" as never)}
                  hitSlop={8}
                >
                  <Text style={[typography.caption, styles.progressLink]}>View all</Text>
                </Pressable>
              </View>
              {progressExercises.length > 0 ? (
                <View style={styles.progressList}>
                  {progressExercises.map((exercise, i) => {
                    const change = progressChange(exercise);
                    const spark = progressSparkValues(exercise);
                    const tone =
                      change?.tone === "positive"
                        ? colors.success
                        : change?.tone === "negative"
                          ? colors.danger
                          : colors.textDim;
                    return (
                      <View key={exercise.name}>
                        {i > 0 ? <Divider /> : null}
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`View ${exercise.name} progress`}
                          onPress={() =>
                            router.navigate({
                              pathname: "/lift-progress/detail",
                              params: { name: exercise.name, days: String(rangeDays) },
                            } as never)
                          }
                          style={({ pressed }) => [styles.progressRow, pressed && styles.pressed]}
                        >
                          <View style={styles.progressText}>
                            <Text style={[typography.small, styles.progressName]} numberOfLines={1}>
                              {exercise.name}
                            </Text>
                            <Text style={typography.caption} numberOfLines={1}>
                              {formatProgressBest(exercise) ?? "No sets"} · {exercise.sessions}{" "}
                              {exercise.sessions === 1 ? "session" : "sessions"}
                            </Text>
                          </View>
                          {spark.length > 1 ? (
                            <Sparkline
                              values={spark}
                              width={64}
                              height={28}
                              dots={false}
                              color={change?.tone === "negative" ? colors.danger : colors.primary}
                            />
                          ) : null}
                          <Text style={[styles.progressChange, { color: tone }]}>
                            {change?.text ?? "—"}
                          </Text>
                        </Pressable>
                      </View>
                    );
                  })}
                </View>
              ) : liftProgressError ? (
                <Text style={[typography.small, styles.note]}>
                  Could not load lift progress. Pull to refresh.
                </Text>
              ) : liftProgressLoading ? (
                <Text style={[typography.small, styles.note]}>Loading lift progress…</Text>
              ) : (
                <Text style={[typography.small, styles.note]}>
                  Log the same exercise a few times to see its trend here.
                </Text>
              )}
            </Card>
          </ProGate>
        ) : null}

        {/* Personal records */}
        {show.records ? (
          <ProGate
            gate="insights_full"
            icon="trophy-outline"
            title="Personal records"
            subtitle="Your best set per exercise, PR deltas and new records."
          >
          <Card style={styles.section}>
            <View style={styles.cardHeader}>
              <View style={styles.cardHeaderLeft}>
                <IconBadge name="trophy" bg={colors.surfaceAlt} color={colors.text} size={32} rounded={false} />
                <View style={styles.cardHeaderText}>
                  <Text style={typography.bodyStrong}>Personal records</Text>
                  <Text style={typography.caption}>Best kg set per exercise</Text>
                </View>
              </View>
              <Text style={typography.caption}>In range</Text>
            </View>
            {metrics.records.length > 0 ? (
              <View>
                {metrics.records.map((r, i) => (
                  <View key={r.exercise}>
                    {i > 0 ? <Divider /> : null}
                    <View style={styles.recordRow}>
                      <View style={styles.recordText}>
                        <Text style={[typography.small, styles.recordName]} numberOfLines={1}>
                          {r.exercise}
                        </Text>
                        <Text style={typography.caption}>
                          {r.weight_kg} kg × {r.reps} rep{r.reps === 1 ? "" : "s"}
                        </Text>
                      </View>
                      {r.delta != null ? (
                        <Tag label={`+${r.delta} kg`} bg={colors.successSoft} text={colors.success} />
                      ) : r.isNew ? (
                        <Tag label="New PR" bg={colors.blueSoft} text={colors.blue} />
                      ) : null}
                    </View>
                  </View>
                ))}
              </View>
            ) : (
              <Text style={[typography.small, styles.note]}>
                Log some lifts and your best sets show up here.
              </Text>
            )}
          </Card>
          </ProGate>
        ) : null}

        <AskCoachRow
          agent="general"
          label="Ask the coach about my progress"
          hint="What's working — and what to change next"
          question="About my progress — "
        />

        <View style={styles.footerSpace} />
      </ScrollView>
      <Sheet visible={picker !== null} title={picker === "nutrition" ? "Nutrition average" : "Date range"}
        onClose={() => setPicker(null)}>
        <ScrollView style={{ maxHeight: 390 }}>
          {(picker === "nutrition" ? NUTRITION_WINDOWS.map(w => ({
            label: w.weeks === 1 ? "Last 7 days" : "Last " + w.phrase,
            selected: w.weeks === nutritionWeeks,
            select: () => changeNutritionWindow(w.weeks),
            locked: false,
          })) : RANGES.map(r => ({
            label: RANGE_NOUN[r.value].replace("last", "Last"),
            selected: range === r.value,
            select: () => changeRange(r.value),
            locked: r.value !== "7d" && isLocked("insights_full"),
          }))).map(option => (
            <Pressable key={option.label} accessibilityRole="button" accessibilityState={{ selected: option.selected }}
              style={styles.option} onPress={() => {
                setPicker(null);
                lightTick();
                option.select();
              }}>
              <Text style={typography.bodyStrong}>{option.label}</Text>
              {option.locked ? <Ionicons name="lock-closed-outline" size={17} color={colors.textDim} /> :
                option.selected ? <Ionicons name="checkmark" size={20} color={colors.primary} /> : null}
            </Pressable>
          ))}
        </ScrollView>
      </Sheet>
    </View>
  );
}

const useStyles = makeUseStyles((t) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: t.colors.bg },
    scroll: { width: "100%", maxWidth: layout.maxWidth, alignSelf: "center", padding: spacing.screen, paddingBottom: spacing.xxxl, gap: spacing.lg },
    footerSpace: { height: spacing.xxl },
    period: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 40, paddingHorizontal: spacing.md,
      backgroundColor: t.colors.surfaceAlt, borderRadius: radii.pill, flexShrink: 1 },
    option: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 50 },
    tabs: { gap: spacing.xl, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: t.colors.border },
    tab: { minHeight: 43, justifyContent: "center", borderBottomWidth: 2, borderColor: "transparent" },
    activeTab: { borderColor: t.colors.primary },
    tabText: { ...t.typography.bodyStrong, color: t.colors.textMuted },
    activeText: { color: t.colors.primary },
    deepDive: { flexDirection: "row", alignItems: "center", gap: spacing.md, borderColor: t.colors.cardBorder },
    deepDiveText: { flex: 1, gap: 2, minWidth: 0 },
    deepDiveTitleRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },

    section: { gap: spacing.md, borderRadius: radii.xl, borderWidth: 0, padding: spacing.lg },
    cardHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    cardHeaderLeft: { flexDirection: "row", alignItems: "center", gap: spacing.sm, flexShrink: 1 },
    cardHeaderText: { gap: 1, flexShrink: 1 },
    note: { color: t.colors.textDim },
    nutrientRow: { flexDirection: "row" },
    nutrient: { flex: 1, gap: spacing.xs, paddingBottom: spacing.sm, borderBottomWidth: 2 },
    nutrientLabel: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
    dot: { height: 7, width: 7, borderRadius: 4 },
    nutrientValue: { ...t.typography.metric, fontSize: 30, letterSpacing: -0.9 },
    plotHeading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between",
      flexWrap: "wrap", gap: spacing.xs, marginBottom: spacing.sm },
    dayColumn: { flex: 1, alignItems: "center", gap: spacing.xs },
    dayTrack: { height: 104, width: "55%", maxWidth: 32, justifyContent: "flex-end",
      backgroundColor: t.colors.surfaceAlt, borderRadius: radii.sm, overflow: "hidden" },
    intakeBar: { width: "100%", borderRadius: radii.sm },
    goalLine: { position: "absolute", left: 0, right: 0, borderTopWidth: 1,
      borderStyle: "dashed", borderColor: t.colors.textMuted },
    footerRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm,
      borderTopWidth: StyleSheet.hairlineWidth, borderColor: t.colors.border, paddingTop: spacing.md },
    footerText: { flex: 1, gap: 3 },
    footerLink: { flexDirection: "row", alignItems: "center", gap: 2 },
    footerLinkText: { fontSize: 12, fontWeight: "700", color: t.colors.primary },
    detailRows: { gap: spacing.xs },
    detailRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: spacing.sm,
    },
    detailLabel: { color: t.colors.text },

    verdictCard: { backgroundColor: t.colors.primary, borderRadius: radii.xl, padding: spacing.xl },
    verdictText: { gap: spacing.sm },
    verdictLabel: { ...t.typography.h1, fontSize: 30, letterSpacing: -1, color: t.colors.onPrimary },
    verdictCaption: { ...t.typography.small, fontWeight: "600", color: t.colors.onPrimary },
    reason: { ...t.typography.body, lineHeight: 21, color: t.colors.onPrimary },
    hitRow: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginTop: spacing.sm, flexWrap: "wrap" },
    hitTrack: { height: 5, flex: 1, minWidth: 40, borderRadius: 3, overflow: "hidden" },
    hitFill: { height: 5, backgroundColor: t.colors.onPrimary },
    metricRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm },
    down: { color: t.colors.success },
    up: { color: t.colors.textDim },
    flat: { color: t.colors.textMuted },

    xLabels: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 12, marginTop: 2 },
    xLabel: { ...t.typography.caption, color: t.colors.textMuted, fontSize: 10, textAlign: "center" },

    rows: { gap: spacing.xs },
    row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm },
    rowName: { flex: 1, color: t.colors.text },

    pressed: { opacity: 0.8 },
    progressList: { gap: 0 },
    progressRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.sm,
      paddingVertical: spacing.sm,
    },
    progressText: { flex: 1, gap: 1, minWidth: 0 },
    progressName: { color: t.colors.text, fontWeight: "600" },
    progressChange: { fontSize: 12, fontWeight: "700", width: 52, textAlign: "right" },
    progressLink: { color: t.colors.primary, fontWeight: "700" },

    recordRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.sm,
      paddingVertical: spacing.md,
    },
    recordText: { flex: 1, gap: 2 },
    recordName: { color: t.colors.text },

    errorWrap: { flex: 1, alignItems: "center", justifyContent: "center", gap: spacing.sm, padding: spacing.xl },
    errorTitle: { textAlign: "center" },
    errorText: { textAlign: "center", color: t.colors.textDim },
  }),
);

/**
 * Route-level fallback (expo-router picks this up): a render crash on Insights becomes
 * a friendly, retryable card instead of a red box.
 */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const { colors, typography } = useTheme();
  const styles = useStyles();

  return (
    <View style={styles.container}>
      <View style={styles.errorWrap}>
        <IconBadge name="alert-circle-outline" bg={colors.surface} color={colors.danger} size={56} rounded={false} />
        <Text style={[typography.h3, styles.errorTitle]}>Insights couldn&apos;t load</Text>
        <Text style={[typography.small, styles.errorText]}>
          {error?.message ?? "Something went wrong on this screen."}
        </Text>
        <Button label="Try again" icon="refresh" onPress={() => void retry()} />
      </View>
    </View>
  );
}
