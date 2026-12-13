import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { makeUseStyles, useTheme } from "../../theme/ThemeContext";
import { spacing } from "../../theme/spacing";
import { MealsCard } from "./MealsCard";
import type { MealLog } from "../../api/types";
import { ProgressBar } from "../ui/primitives";
import { formatNumber } from "../../utils/derive";
import { MAX_DAILY, parsePositiveInt } from "../../utils/parse";

function EditableValue({
  value,
  label,
  onSave,
  large = false,
}: {
  large?: boolean;
  value: number;
  label: string;
  onSave: (value: number | null) => void;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  const commit = () => {
    setEditing(false);
    const text = draft.trim();
    if (!text) {
      onSave(null);
      return;
    }
    const parsed = parsePositiveInt(text, MAX_DAILY.calories);
    if (parsed != null) onSave(parsed);
  };

  if (editing) {
    return (
      <TextInput
        value={draft}
        onChangeText={setDraft}
        onBlur={commit}
        autoFocus
        selectTextOnFocus
        keyboardType="numeric"
        placeholder="—"
        placeholderTextColor={colors.textMuted}
        accessibilityLabel={`Edit ${label}`}
        style={[styles.valueInput, large && styles.total]}
      />
    );
  }

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Edit ${label}: ${formatNumber(value)}`}
      onPress={() => {
        setDraft(String(value));
        setEditing(true);
      }}
      hitSlop={6}
    >
      <View style={styles.row}>
        <Text style={[styles.value, large && styles.total]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
          {formatNumber(value)}
        </Text>
        <Ionicons name="pencil-outline" size={12} color={colors.textMuted} />
      </View>
    </Pressable>
  );
}

export function NutritionCard({ loggedCalories, calorieTarget, loggedProtein, proteinTarget, meals,
  onPressMeals, onLogMeal, onEdit, onSettings }: {
  loggedCalories: number;
  calorieTarget: number | null;
  loggedProtein: number;
  proteinTarget: number | null;
  meals: MealLog[];
  onPressMeals: () => void;
  onLogMeal: () => void;
  onSettings: () => void;
  onEdit: (field: "calories" | "protein_g", value: number | null) => void;
}) {
  const { colors, typography } = useTheme();
  const styles = useStyles();
  const remaining = calorieTarget ? calorieTarget - loggedCalories : null;
  const mainValue = Math.abs(remaining ?? loggedCalories);
  return (
    <View style={styles.panel}>
      <View style={styles.header}>
        <Text style={styles.label}>{remaining == null ? "Calories logged" : remaining < 0 ? "Calories over goal" : "Calories left"}</Text>
        <Pressable onPress={onSettings} accessibilityRole="button" hitSlop={8} style={styles.row}>
          <Ionicons name="options-outline" size={16} color={colors.textDim} />
          <Text style={typography.small}>{calorieTarget && proteinTarget ? "Goals" : "Set goals"}</Text>
        </Pressable>
      </View>
      <View style={styles.hero}>
        {calorieTarget ? (
          <Text style={styles.total} numberOfLines={1} adjustsFontSizeToFit>{formatNumber(mainValue)}</Text>
        ) : (
          <EditableValue large label="calories" value={loggedCalories} onSave={value => onEdit("calories", value)} />
        )}
        <Text style={styles.unit}>kcal</Text>
      </View>
      {calorieTarget ? (
        <View style={styles.scale}>
          <ProgressBar value={loggedCalories} max={calorieTarget} />
          <View pointerEvents="none" style={styles.segments}>
            {Array.from({ length: 32 }, (_, index) => <View key={index} style={styles.tick} />)}
          </View>
        </View>
      ) : null}
      <View style={styles.summary}>
        {calorieTarget ? (
          <>
            <View style={styles.metric}>
              <Text style={typography.small}>Consumed</Text>
              <View style={styles.values}>
                <EditableValue label="calories" value={loggedCalories} onSave={value => onEdit("calories", value)} />
                <Text style={typography.small}>{calorieTarget ? "/ " + formatNumber(calorieTarget) + " " : ""}kcal</Text>
              </View>
            </View>
            <View style={styles.divider} />
          </>
        ) : null}
        <View style={styles.metric}>
          <Text style={typography.small}>Protein</Text>
          <View style={styles.values}>
            <EditableValue label="protein" value={loggedProtein} onSave={value => onEdit("protein_g", value)} />
            <Text style={typography.small}>{proteinTarget ? "/ " + formatNumber(proteinTarget) + " " : ""}g</Text>
          </View>
          {proteinTarget ? <ProgressBar value={loggedProtein} max={proteinTarget} color={colors.primary} /> : null}
        </View>
      </View>
      <MealsCard meals={meals} onOpenMeals={onPressMeals} onLogMeal={onLogMeal} />
    </View>
  );
}

const useStyles = makeUseStyles(t => StyleSheet.create({
  panel: { gap: spacing.md },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  label: { ...t.typography.bodyStrong, color: t.colors.textDim },
  row: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
  hero: { flexDirection: "row", alignItems: "baseline", gap: spacing.sm, marginTop: -8 },
  total: { ...t.typography.metric, flexShrink: 1, fontSize: 62, letterSpacing: -2.8, lineHeight: 72 },
  unit: { ...t.typography.h2, color: t.colors.textMuted, fontWeight: "500" },
  scale: { marginVertical: spacing.sm, transform: [{ scaleY: 2.5 }] },
  segments: { ...StyleSheet.absoluteFill, flexDirection: "row" },
  tick: { flex: 1, borderRightWidth: 2, borderColor: t.colors.bg },
  summary: { flexDirection: "row", gap: spacing.lg, paddingVertical: spacing.sm },
  divider: { width: 1, backgroundColor: t.colors.border },
  metric: { flex: 1, gap: spacing.xs },
  values: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 5, minHeight: 32 },
  value: { ...t.typography.metric, fontSize: 20 },
  valueInput: { ...t.typography.metric, fontSize: 20, minWidth: 60, padding: 0 },
}));
