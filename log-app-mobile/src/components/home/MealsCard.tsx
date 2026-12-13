import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { makeUseStyles, useTheme } from "../../theme/ThemeContext";
import { spacing } from "../../theme/spacing";
import { Button } from "../ui/primitives";
import type { MealLog } from "../../api/types";

export function MealsCard({ meals, onOpenMeals, onLogMeal }: {
  meals: MealLog[];
  onOpenMeals: () => void;
  onLogMeal: () => void;
}) {
  const { colors, typography } = useTheme();
  const styles = useStyles();
  const latest = meals[meals.length - 1];
  return (
    <View style={styles.row}>
      <Pressable accessibilityRole="button" accessibilityLabel="View meals" onPress={onOpenMeals}
        style={({ pressed }) => [styles.history, pressed && styles.pressed]}>
        <View style={styles.details}>
          <View style={styles.heading}>
            <Text style={typography.h3}>Meals{meals.length ? ` (${meals.length})` : ""}</Text>
            <Ionicons name="chevron-forward" size={14} color={colors.textMuted} />
          </View>
          {latest ? <Text style={typography.small} numberOfLines={1}>{latest.title} · {latest.calories} kcal</Text> : null}
        </View>
      </Pressable>
      <Button label="Log meal" icon="add" size="sm" onPress={onLogMeal} />
    </View>
  );
}

const useStyles = makeUseStyles(t => StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between",
    gap: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderColor: t.colors.border, paddingTop: spacing.md },
  history: { flex: 1, minWidth: 100, justifyContent: "center", minHeight: 48 },
  heading: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  details: { gap: 4 },
  pressed: { opacity: 0.65 },
}));

