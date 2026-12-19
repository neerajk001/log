import { useCallback, useState } from "react";
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import Svg, { Circle } from "react-native-svg";
import { AskCoachRow } from "../../src/components/coach/AskCoachRow";
import { router } from "expo-router";
import { makeUseStyles, useTheme } from "../../src/theme/ThemeContext";
import { spacing } from "../../src/theme/spacing";
import { ScreenHeader } from "../../src/components/ScreenHeader";
import { SegmentedControl } from "../../src/components/ui/controls";
import { WeightChart } from "../../src/components/body/WeightChart";
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  Tag,
} from "../../src/components/ui/primitives";
import { LockedCard } from "../../src/components/billing/ProGate";
import { useBodyAnalysis } from "../../src/hooks/useBodyAnalysis";
import { useEntitlement } from "../../src/hooks/useEntitlement";
import { useCurrentDate } from "../../src/hooks/useCurrentDate";
import { formatMediumDate } from "../../src/utils/date";
import { formatNumber } from "../../src/utils/derive";
import type {
  BodyAnalysis,
  BodyAnalysisMacro,
  BodyAnalysisRange,
} from "../../src/api/types";

const RANGES: { value: BodyAnalysisRange; label: string }[] = [
  { value: "30d", label: "30D" },
  { value: "90d", label: "90D" },
  { value: "1y", label: "1Y" },
];

export default function BodyAnalysisScreen() {
  const today = useCurrentDate();
  const [range, setRange] = useState<BodyAnalysisRange>("90d");
  const { isPro, isLocked } = useEntitlement();
  const locked = !isPro || isLocked("insights_full");
  const { data, loading, error, refetch } = useBodyAnalysis(range, today, !locked);
  // A range switch must never show the previous window's numbers under the new
  // label while the fresh read is in flight.
  const stale = data != null && data.range !== range;
  const { colors, typography } = useTheme();
  const styles = useStyles();
  const { width } = useWindowDimensions();
  const chartWidth = Math.max(220, width - spacing.screen * 2 - spacing.lg * 2);
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refetch(true);
    } finally {
      setRefreshing(false);
    }
  }, [refetch]);

  const header = (
    <ScreenHeader
      variant="detail"
      title="Body & nutrition"
      onBack={() => router.back()}
    />
  );

  if (locked) {
    return (
      <View style={styles.container}>
        <ScrollView contentContainerStyle={styles.scroll}>
          {header}
          <LockedCard
            title="Detailed body & nutrition analysis"
            subtitle="Pro breaks down your weight rate, calorie/protein hit rates, weekend patterns and estimated maintenance."
            icon="analytics-outline"
          />
          <Card style={styles.card}>
            <Text style={typography.h3}>What you&apos;ll see</Text>
            {[
              "Weight rate and plateau detection",
              "Calorie and protein hit rates",
              "Weekday vs weekend patterns",
              "Estimated maintenance calories",
              "Goal weight ETA with a data-quality check",
            ].map((item) => (
              <View key={item} style={styles.bulletRow}>
                <View style={[styles.dot, { backgroundColor: colors.primary }]} />
                <Text style={[typography.small, styles.bulletText]}>{item}</Text>
              </View>
            ))}
          </Card>
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.primary}
          />
        }
      >
        {header}

        <SegmentedControl
          value={range}
          onChange={setRange}
          options={RANGES.map((option) => ({ value: option.value, label: option.label }))}
        />

        {error ? (
          <ErrorState message={error} onRetry={() => void refetch()} />
        ) : (loading && !data) || stale ? (
          <LoadingState label="Reading your weight and nutrition…" />
        ) : !data || (data.weight.weigh_ins === 0 && data.calories.days_logged === 0 && data.protein.days_logged === 0) ? (
          <EmptyState
            icon="analytics-outline"
            title="Not enough data yet"
            subtitle="Log weight, calories and protein for a few weeks and the detailed analysis appears here."
          >
            <Button
              label="Go to Today"
              icon="arrow-forward"
              iconPosition="trailing"
              onPress={() => router.navigate("/(tabs)/today" as never)}
            />
          </EmptyState>
        ) : (
          <AnalysisContent key={range} data={data} chartWidth={chartWidth} />
        )}
      </ScrollView>
    </View>
  );
}

function NutritionRing({ title, unit, macro, comparison }: {
  title: string;
  unit: string;
  macro: BodyAnalysisMacro;
  comparison?: string;
}) {
  const { colors, typography } = useTheme();
  const styles = useStyles();
  const rate = macro.hit_rate_pct;
  const circumference = 2 * Math.PI * 45;
  const target = macro.target && macro.target > 0 ? formatNumber(macro.target) : null;
  return (
    <View style={styles.column}>
      <Text style={typography.h3}>{title}</Text>
      <View style={styles.ring}>
        <Svg width="100%" height="100%" viewBox="0 0 100 100">
          <Circle cx={50} cy={50} r={45} stroke={colors.chartTrack} strokeWidth={8} fill="none" />
          {rate != null && rate > 0 && (
            <Circle
              cx={50} cy={50} r={45} stroke={colors.primary} strokeWidth={8} fill="none"
              strokeDasharray={[circumference, circumference]}
              strokeDashoffset={circumference * (1 - rate / 100)}
              transform="rotate(-90 50 50)"
            />
          )}
        </Svg>
        <View style={styles.center}>
          <Text style={styles.percent} numberOfLines={1} adjustsFontSizeToFit>
            {rate == null ? "—" : rate + "%"}
          </Text>
        </View>
      </View>
      <Text style={typography.bodyStrong}>
        {macro.average == null ? "No logs" : formatNumber(macro.average) + " " + unit + "/day"}
      </Text>
      <Text style={styles.note}>{target ? "Goal " + target + " " + unit : "No target set"}</Text>
      {comparison && <Text style={styles.comparison}>{comparison}</Text>}
    </View>
  );
}

function WeeklyPattern({ data }: { data: BodyAnalysis }) {
  const styles = useStyles();
  const { colors, typography } = useTheme();
  const [metric, setMetric] = useState<"calories" | "protein_g">("calories");
  const [selected, setSelected] = useState<number | null>(null);
  const days = data.weekly_pattern;
  const unit = metric === "calories" ? "kcal" : "g";
  const peak = Math.max(1, ...days.map(day => day[metric] ?? 0));
  const active = days.find(day => day.day === selected) ?? days.find(day => day[metric] != null);
  const value = active?.[metric];

  return (
    <Card style={styles.card}>
      <Text style={typography.h3}>Weekly pattern</Text>
      <SegmentedControl
        options={[{ label: "Calories", value: "calories" }, { label: "Protein", value: "protein_g" }]}
        value={metric}
        onChange={(next) => { setMetric(next); setSelected(null); }}
      />
      <View style={styles.bars}>
        {days.map(day => {
          const amount = day[metric];
          const chosen = active?.day === day.day;
          return (
            <Pressable
              key={day.day}
              accessibilityRole="button"
              accessibilityState={{ selected: chosen }}
              accessibilityLabel={day.label + ", " + (amount == null ? "No logs" : formatNumber(amount) + " " + unit)}
              onPress={() => setSelected(day.day)}
              style={styles.day}
            >
              <View style={styles.plot}>
                {amount != null && (
                  <View style={[styles.bar, {
                    height: Math.max(2, 100 * amount / peak),
                    backgroundColor: chosen ? colors.primary : colors.primarySoftBorder,
                  }]} />
                )}
              </View>
              <Text adjustsFontSizeToFit numberOfLines={1} style={[styles.note, chosen && styles.selected]}>
                {day.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.row}>
        <Text style={typography.bodyStrong} accessibilityLiveRegion="polite">
          {active?.label} {value == null ? "· No logs" : "· " + formatNumber(value) + " " + unit + " avg"}
        </Text>
        {active && value != null && (
          <Text style={styles.note}>{active.days} {active.days === 1 ? "day logged" : "days logged"}</Text>
        )}
      </View>
    </Card>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  const styles = useStyles();
  const { typography } = useTheme();
  return (
    <View style={styles.row}>
      <Text style={styles.note}>{label}</Text>
      <Text style={typography.bodyStrong}>{value}</Text>
    </View>
  );
}

function MoreDetails({ data }: { data: BodyAnalysis }) {
  const styles = useStyles();
  const { colors, typography } = useTheme();
  const [open, setOpen] = useState(false);
  const { weight, protein, previous, implied_maintenance: maintenance, data_quality: quality } = data;

  return (
    <Card style={styles.card}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        hitSlop={8}
        style={styles.row}
      >
        <Text style={typography.h3}>More details</Text>
        <Ionicons name={open ? "chevron-up" : "chevron-down"} size={20} color={colors.textDim} />
      </Pressable>
      {open && (
        <>
          <Stat label="Weigh-ins" value={String(quality.weigh_ins)} />
          {weight.average_7d_kg != null && <Stat label="7-day average" value={weight.average_7d_kg.toFixed(1) + " kg"} />}
          {weight.change_kg != null && <Stat label="Total change" value={signed(weight.change_kg, 1) + " kg"} />}
          <Stat label="Calories logged" value={quality.days_with_calories + " / " + quality.days + " days"} />
          <Stat label="Protein logged" value={quality.days_with_protein + " / " + quality.days + " days"} />
          {protein.grams_per_kg != null && <Stat label="Protein per kg" value={protein.grams_per_kg.toFixed(1) + " g/kg"} />}
          <Text style={styles.note}>
            Calories count within 5% of your target. Protein counts when you reach or exceed your target.
          </Text>
          <Text style={typography.h3}>Estimated maintenance</Text>
          {maintenance ? (
            <>
              <Stat label="Daily estimate" value={formatNumber(maintenance.kcal) + " kcal"} />
              <Stat label="Likely range" value={formatNumber(maintenance.low) + "–" + formatNumber(maintenance.high) + " kcal"} />
              <Text style={styles.note}>{maintenance.note}</Text>
            </>
          ) : (
            <Text style={styles.note}>Needs at least three weeks of weigh-ins and consistent calorie logs.</Text>
          )}
          {previous && (
            <>
              <Text style={typography.h3}>Previous period</Text>
              <Text style={styles.note}>{formatMediumDate(previous.from)} – {formatMediumDate(previous.to)}</Text>
              <Stat label="Weight trend" value={previous.weight_rate_kg_per_week == null ? "—" : signed(previous.weight_rate_kg_per_week, 2) + " kg/wk"} />
              <Stat label="Daily calories" value={previous.calories_average == null ? "—" : formatNumber(previous.calories_average) + " kcal"} />
              <Stat label="Protein target met" value={previous.protein_hit_rate_pct == null ? "—" : previous.protein_hit_rate_pct + "%"} />
              <Text style={styles.note}>{previous.weigh_ins} weigh-ins · {previous.calories_days} days with calories</Text>
            </>
          )}
        </>
      )}
    </Card>
  );
}

function signed(value: number, digits: number) {
  return (value > 0 ? "+" : "") + value.toFixed(digits);
}

function AnalysisContent({ data, chartWidth }: { data: BodyAnalysis; chartWidth: number }) {
  const { colors, typography } = useTheme();
  const styles = useStyles();
  const { weight, data_quality: quality, calories, protein } = data;
  const rate = weight.rate_kg_per_week;
  const goal = weight.goal;
  const weeks = goal?.weeks_to_target;
  const insight = data.insights.find(line => /weekend|highest-calorie|lowest on/i.test(line))
    ?? data.insights[0];

  return (
    <>
      {!quality.sufficient && (
        <Text style={[styles.note, { color: colors.warning }]}>
          Limited data · {quality.weigh_ins} weigh-ins and {quality.days_with_calories} days with calories
        </Text>
      )}
      {weight.latest_kg != null && (
        <Card style={styles.card}>
          <View style={styles.row}>
            <Text style={typography.h3}>Weight trend</Text>
            {weight.plateau && <Tag label="Plateau" bg={colors.warningSoft} text={colors.warning} />}
          </View>
          <View style={styles.row}>
            <Text style={styles.weight}>{weight.latest_kg.toFixed(1)} kg</Text>
            {rate != null && <Text style={typography.bodyStrong}>{signed(rate, 2)} kg/wk</Text>}
          </View>
          {weight.points.length >= 2 && (
            <>
              <WeightChart points={weight.points} width={chartWidth} height={174} goalKg={goal?.target_kg} showRange={false} />
              <View style={styles.row}>
                <Text style={styles.note}>{formatMediumDate(weight.points[0].date)}</Text>
                <Text style={styles.note}>{formatMediumDate(weight.points[weight.points.length - 1].date)}</Text>
              </View>
            </>
          )}
          {goal?.target_kg != null && (
            <View style={styles.row}>
              <Text style={typography.bodyStrong}>Goal {goal.target_kg} kg</Text>
              {weeks != null ? (
                <Text style={styles.note}>About {weeks} {weeks === 1 ? "week" : "weeks"} away</Text>
              ) : goal.direction === "maintaining" ? <Text style={styles.note}>Maintaining</Text> : null}
            </View>
          )}
        </Card>
      )}
      <Card style={styles.card}>
        <Text style={typography.h3}>Nutrition consistency</Text>
        <Text style={styles.note}>Share of logged days on target</Text>
        <View style={styles.rings}>
          <NutritionRing
            title="Calories"
            unit="kcal"
            macro={calories}
            comparison={data.previous?.calories_average != null && calories.average != null
              ? signed(calories.average - data.previous.calories_average, 0) + " kcal/day vs prior"
              : undefined}
          />
          <NutritionRing
            title="Protein"
            unit="g"
            macro={protein}
            comparison={data.previous?.protein_hit_rate_pct != null && protein.hit_rate_pct != null
              ? "Previously " + data.previous.protein_hit_rate_pct + "% on target"
              : undefined}
          />
        </View>
      </Card>
      {(calories.days_logged > 0 || protein.days_logged > 0) && <WeeklyPattern data={data} />}
      {insight && (
        <Card style={styles.card}>
          <Text style={typography.h3}>Coach insight</Text>
          <Text style={typography.body}>{insight}</Text>
          <AskCoachRow compact agent="general" label="Ask Coach" question={`My analysis for ${data.from} to ${data.to} says "${insight}" What should I focus on?`} />
        </Card>
      )}
      <MoreDetails data={data} />
    </>
  );
}

const useStyles = makeUseStyles((t) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: t.colors.bg },
    scroll: { padding: spacing.screen, paddingBottom: spacing.xxxl, gap: spacing.md },
    card: { gap: spacing.md },
    row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: spacing.xs },
    weight: { ...t.typography.h1, fontSize: 34 },
    note: { ...t.typography.small, color: t.colors.textDim, lineHeight: 19 },
    rings: { flexDirection: "row", gap: spacing.sm },
    column: { flex: 1, alignItems: "center", gap: spacing.sm },
    ring: { width: "90%", maxWidth: 112, aspectRatio: 1 },
    center: { ...StyleSheet.absoluteFill, justifyContent: "center", alignItems: "center", paddingHorizontal: "12%" },
    comparison: { ...t.typography.caption, color: t.colors.textDim, textAlign: "center" },
    percent: { ...t.typography.h2, fontSize: 23 },
    bars: { flexDirection: "row" },
    day: { flex: 1, alignItems: "center", gap: spacing.sm },
    plot: { height: 104, width: "100%", alignItems: "center", justifyContent: "flex-end", borderBottomWidth: 1, borderColor: t.colors.borderStrong },
    bar: { width: "60%", maxWidth: 32, borderTopLeftRadius: 5, borderTopRightRadius: 5 },
    selected: { color: t.colors.primary, fontWeight: "700" },
    bulletRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
    dot: { width: 5, height: 5, borderRadius: 3 },
    bulletText: { flex: 1, color: t.colors.text, lineHeight: 19 },
  }),
);
