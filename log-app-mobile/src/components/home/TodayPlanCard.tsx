import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { makeUseStyles, useTheme } from "../../theme/ThemeContext";
import { radii, spacing } from "../../theme/spacing";
import { lightTick } from "../../hooks/useHaptics";
import type { PlanToday } from "../../api/types";

export function TodayPlanCard({ day, loggedSets, onLogLift, onViewPlan }: {
  day: PlanToday["day"];
  loggedSets: number;
  onLogLift: () => void;
  onViewPlan: () => void;
}) {
  const { colors, typography } = useTheme();
  const styles = useStyles();
  const [scale] = useState(() => new Animated.Value(1));
  const [reduced, setReduced] = useState(true);
  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled().then(enabled => {
      if (active) setReduced(enabled);
    }).catch(() => {});
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduced);
    return () => {
      active = false;
      subscription.remove();
      scale.stopAnimation();
    };
  }, [scale]);
  const animatePress = (pressed: boolean) => {
    if (reduced) return;
    Animated.timing(scale, {
      toValue: pressed ? 0.98 : 1,
      duration: pressed ? 95 : 150,
      useNativeDriver: true,
    }).start();
  };
  const count = day?.exercises.length ?? 0;
  const planned = day?.exercises.reduce((sum, exercise) => sum + exercise.sets, 0) ?? 0;
  const minutes = Math.max(20, Math.round((5 + planned * 2.5) / 5) * 5);
  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <Text style={typography.h3}>Workout</Text>
        <Pressable onPress={onViewPlan} accessibilityRole="button" hitSlop={8}
          style={({ pressed }) => [styles.plan, pressed && styles.pressed]}>
          <Text style={typography.small}>View plan</Text>
          <Ionicons name="chevron-forward" size={14} color={colors.textMuted} />
        </Pressable>
      </View>
      <Animated.View style={{ transform: [{ scale: reduced ? 1 : scale }] }}>
        <Pressable accessibilityRole="button" onPressIn={() => animatePress(true)} onPressOut={() => animatePress(false)}
          onPress={() => { lightTick(); onLogLift(); }}
          style={({ pressed }) => [styles.session, pressed && styles.pressed]}>
          <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
            style={styles.barbell}>
            <View style={styles.shaft} />
            {[38, 68, 94, 112].map((height, i) => (
              <View key={height} style={[styles.plate, { height, left: 10 + i * 16 }]} />
            ))}
            {[112, 94, 68, 38].map((height, i) => (
              <View key={height} style={[styles.plate, { height, right: 58 - i * 16 }]} />
            ))}
          </View>
          <View style={styles.details}>
            <Text style={styles.title}>{day?.day_name ?? "Strength training"}</Text>
            {day ? <Text style={styles.meta}>
              {count} {count === 1 ? "exercise" : "exercises"} · {planned} {planned === 1 ? "set" : "sets"}{planned > 0 ? ` · ~${minutes} min` : ""}
            </Text> : null}
            {loggedSets > 0 ? <Text style={styles.meta}>{loggedSets} {loggedSets === 1 ? "set" : "sets"} logged</Text> : null}
          </View>
          <View style={styles.action}>
            <Text style={styles.actionText}>{loggedSets ? "Continue" : day ? "Start workout" : "Log lift"}</Text>
            <Ionicons name="arrow-forward" size={16} color={colors.primary} />
          </View>
        </Pressable>
      </Animated.View>
    </View>
  );
}

const useStyles = makeUseStyles(t => StyleSheet.create({
  section: { marginTop: spacing.xl, gap: spacing.md },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  plan: { flexDirection: "row", alignItems: "center", gap: 2 },
  session: { padding: spacing.xl, gap: spacing.lg, overflow: "hidden",
    backgroundColor: t.colors.primary, borderRadius: radii.xl },
  details: { gap: 5, width: "80%" },
  title: { ...t.typography.h1, letterSpacing: -0.9, color: t.colors.onPrimary },
  meta: { ...t.typography.small, color: t.colors.onPrimary, fontWeight: "500" },
  action: { flexDirection: "row", alignSelf: "flex-start", alignItems: "center", gap: spacing.sm,
    backgroundColor: t.colors.onPrimary, paddingHorizontal: spacing.lg, minHeight: 42, borderRadius: radii.pill },
  actionText: { ...t.typography.bodyStrong, color: t.colors.primary },
  barbell: { position: "absolute", width: 224, height: 120, right: -49, bottom: 14, justifyContent: "center",
    transform: [{ rotate: "-37deg" }], opacity: 0.10 },
  shaft: { height: 15, borderRadius: 5, backgroundColor: t.colors.onPrimary },
  plate: { position: "absolute", width: 13, borderRadius: 5, backgroundColor: t.colors.onPrimary },
  pressed: { opacity: 0.8 },
}));
