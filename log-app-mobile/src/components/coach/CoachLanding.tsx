import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { makeUseStyles, useTheme } from "../../theme/ThemeContext";
import { spacing } from "../../theme/spacing";
import type { AgentId } from "../../api/types";

type Starter = { label: string; prompt: string };

const STARTERS: Record<AgentId, Starter[]> = {
  general: [
    { label: "Weekly check-in", prompt: "Give me this week's check-in" },
    { label: "How am I progressing?", prompt: "Am I on track this week?" },
  ],
  meal: [
    { label: "Log a meal", prompt: "Log a meal — " },
    { label: "Check my protein", prompt: "How is my protein intake?" },
  ],
  training: [
    { label: "Review training", prompt: "Review my training — " },
    { label: "Recovery check", prompt: "How is my recovery?" },
  ],
};

/** Compact empty state for the Coach tab; starters fill the composer for editing. */
export function CoachLanding({
  agent,
  onPrompt,
  showStarters,
}: {
  agent: AgentId;
  onPrompt: (prompt: string) => void;
  showStarters: boolean;
}) {
  const { colors, typography } = useTheme();
  const styles = useStyles();

  if (!showStarters) return null;

  return (
    <View>
      <Text style={[typography.small, styles.heading]}>Suggestions</Text>
      {STARTERS[agent].map(({ label, prompt }) => (
        <Pressable
          key={label}
          accessibilityRole="button"
          accessibilityHint="Fills the message for editing"
          onPress={() => onPrompt(prompt)}
          style={({ pressed }) => [styles.row, pressed && styles.pressed]}
        >
          <Text style={[typography.bodyStrong, styles.label]}>{label}</Text>
          <Ionicons name="arrow-up-outline" size={18} color={colors.textDim} style={styles.arrow} />
        </Pressable>
      ))}
    </View>
  );
}

const useStyles = makeUseStyles((t) =>
  StyleSheet.create({
    heading: { color: t.colors.textDim, fontWeight: "600", marginBottom: spacing.xs },
    row: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: spacing.md },
    label: { flex: 1 },
    arrow: { transform: [{ rotate: "-45deg" }] },
    pressed: { opacity: 0.6 },
  }),
);
