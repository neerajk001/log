import { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { BodyAnalysisWeightPoint } from "../../api/types";
import { useTheme } from "../../theme/ThemeContext";
import { spacing } from "../../theme/spacing";
import { addDays, formatMediumDate } from "../../utils/date";
import { WeightChart } from "../body/WeightChart";
import { SegmentedControl } from "../ui/controls";
import { Card, ErrorState, LoadingState } from "../ui/primitives";

const WINDOWS = [1, 2, 3, 4].map(weeks => ({ value: String(weeks), label: weeks + "W" }));
const MIN_COMPARISON_READINGS = 3;

function summarize(points: BodyAnalysisWeightPoint[], end: string, days: number) {
  const start = addDays(end, 1 - days);
  const readings = points.filter(point => point.date >= start && point.date <= end);
  return {
    count: readings.length,
    average: readings.length ? readings.reduce((sum, point) => sum + point.kg, 0) / readings.length : null,
  };
}

export function WeightTrendCard({ points, today, rangeDays, width, error, retry }: {
  points: BodyAnalysisWeightPoint[] | undefined;
  today: string;
  rangeDays: number;
  width: number;
  error?: boolean;
  retry: () => void;
}) {
  const { colors, typography } = useTheme();
  const [selectedWindow, setSelectedWindow] = useState<string>();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const fallback = points && summarize(points, today, 14).count >= MIN_COMPARISON_READINGS &&
    summarize(points, addDays(today, -7), 7).count > 0 ? "2" : "1";
  const window = selectedWindow ?? fallback;
  const days = Number(window) * 7;
  const { visible, rollingAverage, current, prior } = useMemo(() => {
    const history = points ?? [];
    const start = addDays(today, 1 - rangeDays);
    const visible = history.filter(point => point.date >= start);
    const values = visible.map(point => {
      const stats = summarize(history, point.date, days);
      return stats.count >= 2 ? stats.average : null;
    });
    return {
      visible,
      rollingAverage: { days, values },
      current: summarize(history, today, days),
      prior: summarize(history, addDays(today, -days), days),
    };
  }, [days, points, rangeDays, today]);
  const delta = current.count >= MIN_COMPARISON_READINGS && prior.count >= MIN_COMPARISON_READINGS &&
    current.average != null && prior.average != null
    ? Math.round((current.average - prior.average) * 10) / 10 : null;
  const first = visible[0];
  const last = visible[visible.length - 1];

  return (
    <Card style={styles.card}>
      <Text style={typography.h3}>Weight</Text>
      {error ? (
        <ErrorState message="Couldn’t load weigh-ins." onRetry={retry} />
      ) : !points ? (
        <LoadingState label="Loading weigh-ins…" />
      ) : points.length === 0 ? (
        <Text style={typography.small}>Log your weight on Today to see your trend here.</Text>
      ) : (
        <>
          <Text style={typography.small}>Average window</Text>
          <SegmentedControl options={WINDOWS} value={window} onChange={setSelectedWindow} />
          <Text style={typography.metric}>
            {current.average == null ? "—" : current.average.toFixed(1) + " kg"}
          </Text>
          <Text style={typography.small}>
            Last {window} {days === 7 ? "week" : "weeks"} · {current.count} {current.count === 1 ? "weigh-in" : "weigh-ins"}
          </Text>
          {delta != null && (
            <Text style={typography.bodyStrong}>
              {delta === 0 ? "No change" : (delta > 0 ? "+" : "−") + Math.abs(delta).toFixed(1) + " kg"} vs. prior {window} {days === 7 ? "week" : "weeks"}
            </Text>
          )}
          {last ? (
            <>
              <WeightChart
                key={rangeDays + "/" + window}
                points={visible}
                width={width}
                height={138}
                color={colors.teal}
                showRange={false}
                rollingAverage={rollingAverage}
              />
              <View style={styles.row}>
                <Text style={typography.caption}>{formatMediumDate(first.date)}</Text>
                {first !== last && <Text style={typography.caption}>{formatMediumDate(last.date)}</Text>}
              </View>
              {rollingAverage.values.some(value => value != null) && (
                <Text style={typography.caption}>Dots are weigh-ins · Line is the rolling average</Text>
              )}
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: detailsOpen }}
                onPress={() => setDetailsOpen(open => !open)}
                style={styles.row}
              >
                <Text style={typography.small}>Recent weigh-ins</Text>
                <Ionicons name={detailsOpen ? "chevron-up" : "chevron-down"} size={18} color={colors.textDim} />
              </Pressable>
              {detailsOpen && visible.slice(-5).reverse().map(point => (
                <View key={point.date} style={styles.row}>
                  <Text style={typography.small}>{formatMediumDate(point.date)}</Text>
                  <Text style={typography.bodyStrong}>{point.kg.toFixed(1)} kg</Text>
                </View>
              ))}
            </>
          ) : <Text style={typography.small}>No weigh-ins in the chart’s date range.</Text>}
        </>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.sm },
  row: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm },
});
