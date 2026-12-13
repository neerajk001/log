import { useEffect, useMemo, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, Text, View } from "react-native";
import { makeUseStyles, useTheme } from "../../theme/ThemeContext";
import { radii, spacing } from "../../theme/spacing";
import { lightTick } from "../../hooks/useHaptics";
import { addDays, formatMediumDate, weekdayShort } from "../../utils/date";
import type { LiftMetrics } from "../../api/types";

type Props = {
  days: LiftMetrics["days"];
  today: string;
  rangeDays: number;
  strength: number | null;
};

export function TrainingSummary({ days, today, rangeDays, strength }: Props) {
  const styles = useStyles();
  const { colors, typography } = useTheme();
  const [selected, setSelected] = useState<number | null>(null);
  const [reveal] = useState(() => new Animated.Value(1));
  const columns = useMemo(() => {
    const count = rangeDays === 7 ? 7 : 10;
    const start = addDays(today, 1 - rangeDays);
    return Array.from({ length: count }, (_, i) => {
      const from = addDays(start, Math.floor(i * rangeDays / count));
      const to = addDays(start, Math.floor((i + 1) * rangeDays / count) - 1);
      const entries = days.filter(day => day.date >= from && day.date <= to);
      const sets = entries.reduce((total, day) => total + day.sets, 0);
      const label = from === to ? formatMediumDate(from) : formatMediumDate(from) + " – " + formatMediumDate(to);
      return { from, label, sets, workouts: entries.length };
    });
  }, [today, rangeDays, days]);

  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled().then(reduced => {
      if (!active || reduced) return;
      reveal.setValue(0.82);
      Animated.timing(reveal, {
        toValue: 1, duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: true,
      }).start();
    }).catch(() => {});
    return () => { active = false; reveal.stopAnimation(); };
  }, [reveal]);

  const peak = Math.max(1, ...columns.map(column => column.sets));
  const total = days.reduce((sum, day) => sum + day.sets, 0);
  const focus = selected == null ? null : columns[selected];
  const sets = focus?.sets ?? total;
  const workouts = focus?.workouts ?? days.length;

  return (
    <View style={styles.panel}>
      <View style={styles.heading}>
        <Text style={typography.h3}>Training volume</Text>
        <Text style={typography.small}>{focus?.label ?? `Last ${rangeDays} days`}</Text>
      </View>
      <View style={styles.stats} accessibilityLiveRegion="polite">
        <Text style={styles.total}>{sets}</Text>
        <Text style={typography.body}>{sets === 1 ? "set" : "sets"} · {workouts} {workouts === 1 ? "workout" : "workouts"}</Text>
      </View>
      {total ? (
        <>
          <View style={styles.plot}>
            {columns.map(({ from, label, sets: value }, i) => {
              const active = selected === i;
              return (
                <Pressable key={from} accessibilityRole="button" accessibilityState={{ selected: active }}
                  accessibilityLabel={`${label}, ${value} sets`}
                  onPress={() => { lightTick(); setSelected(active ? null : i); }}
                  style={({ pressed }) => [styles.column, pressed && styles.pressed]}>
                  <View style={styles.track}>
                    <Animated.View style={[styles.bar, {
                      height: value ? `${100 * value / peak}%` : 3,
                      backgroundColor: !value ? colors.borderStrong : active ? colors.primary : colors.purple,
                      opacity: focus && !active ? 0.4 : 1,
                      transform: [{ scaleY: reveal }],
                    }]} />
                  </View>
                  {rangeDays === 7 ? <Text style={active ? styles.highlight : typography.caption}>{weekdayShort(from)}</Text> : null}
                </Pressable>
              );
            })}
          </View>
          {rangeDays > 7 ? (
            <View style={styles.heading}>
              <Text style={typography.caption}>{formatMediumDate(columns[0].from)}</Text>
              <Text style={typography.caption}>{formatMediumDate(today)}</Text>
            </View>
          ) : null}
          <View style={styles.footer}>
            {focus ? (
              <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setSelected(null)}>
                <Text style={styles.highlight}>Show period totals</Text>
              </Pressable>
            ) : (
              <Text style={typography.small}>{Math.round(total / days.length)} sets per workout</Text>
            )}
            {strength != null ? <Text style={typography.small}>Strength {strength > 0 ? "+" : ""}{strength}% vs prior</Text> : null}
          </View>
        </>
      ) : <Text style={typography.small}>Log a lift to see your sets over time.</Text>}
    </View>
  );
}

const useStyles = makeUseStyles(t => StyleSheet.create({
  panel: { gap: spacing.md, backgroundColor: t.colors.surface, borderRadius: radii.xl, padding: spacing.lg },
  heading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: spacing.xs },
  stats: { flexDirection: "row", alignItems: "baseline", gap: spacing.sm, flexWrap: "wrap" },
  total: { ...t.typography.metric, fontSize: 40, letterSpacing: -1.4 },
  plot: { flexDirection: "row" },
  column: { flex: 1, alignItems: "center", gap: spacing.sm },
  track: { height: 102, width: "64%", maxWidth: 36, justifyContent: "flex-end",
    backgroundColor: t.colors.surfaceAlt, borderRadius: radii.sm, overflow: "hidden" },
  bar: { width: "100%", borderRadius: radii.sm, transformOrigin: "bottom center" },
  highlight: { ...t.typography.small, color: t.colors.primary, fontWeight: "600" },
  pressed: { opacity: 0.65 },
  footer: { flexDirection: "row", justifyContent: "space-between", flexWrap: "wrap", gap: spacing.sm,
    paddingTop: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderColor: t.colors.border },
}));
