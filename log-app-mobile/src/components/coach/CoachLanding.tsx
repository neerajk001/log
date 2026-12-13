import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { makeUseStyles, useTheme } from "../../theme/ThemeContext";
import { radii, spacing } from "../../theme/spacing";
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

  return (
    <View style={styles.landing}>
      <View style={styles.intro}>
        <Text style={[typography.h2, styles.heading]}>How can I help?</Text>
        <Text style={[typography.small, styles.body]}>Ask about your meals, training, or progress.</Text>
      </View>

      {showStarters ? (
        <View style={styles.starters}>
          {STARTERS[agent].map(({ label, prompt }) => (
            <Pressable
              key={label}
              accessibilityRole="button"
              accessibilityLabel={label}
              onPress={() => onPrompt(prompt)}
              style={({ pressed }) => [styles.chip, pressed && styles.pressed]}
            >
              <Ionicons name="chatbubble-outline" size={15} color={colors.textDim} />
              <Text style={styles.chipText}>{label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeUseStyles((t) =>
  StyleSheet.create({
    landing: { gap: spacing.md, paddingTop: spacing.xs },
    intro: { gap: spacing.xs },
    heading: { letterSpacing: -0.3 },
    body: { lineHeight: 19 },
    starters: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
    chip: {
      minHeight: 40,
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.xs,
      borderRadius: radii.pill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: t.colors.border,
      backgroundColor: t.colors.surface,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs,
    },
    chipText: { fontSize: 13, fontWeight: "600", color: t.colors.text },
    pressed: { opacity: 0.72, transform: [{ scale: 0.98 }] },
  }),
);
