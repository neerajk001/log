import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { StepScaffold } from "../../src/components/onboarding/StepScaffold";
import { TextField } from "../../src/components/ui/controls";
import { Banner, type IoniconName } from "../../src/components/ui/primitives";
import { makeUseStyles, useTheme } from "../../src/theme/ThemeContext";
import { radii, spacing } from "../../src/theme/spacing";
import { draftToPayload, getDraft, resetDraft, setDevPreview } from "../../src/state/onboarding";
import { useMe } from "../../src/hooks/useMe";
import { parsePositiveInt, parsePositiveNumber } from "../../src/utils/parse";

type Sex = "male" | "female" | "other";

const SEX_OPTIONS: { value: Sex; label: string; icon: IoniconName }[] = [
  { value: "male", label: "Male", icon: "male" },
  { value: "female", label: "Female", icon: "female" },
  { value: "other", label: "Other", icon: "male-female" },
];

/** The single setup step — about you. Finishing here marks onboarding complete. */
export default function BasicsScreen() {
  const d = getDraft();
  const [sex, setSex] = useState<Sex | null>(d.sex);
  const [age, setAge] = useState(d.age);
  const [height, setHeight] = useState(d.height_cm);
  const [weight, setWeight] = useState(d.weight_kg);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ age?: string; height?: string; weight?: string }>({});
  const { completeOnboarding } = useMe();
  const { colors, typography } = useTheme();
  const styles = useStyles();

  const finish = async () => {
    if (busy) return;
    const errors = {
      age: age.trim() && parsePositiveInt(age.trim(), 100) == null
        ? "Enter an age from 13 to 100, or leave it blank." : undefined,
      height: height.trim() && parsePositiveInt(height.trim(), 300) == null
        ? "Enter a height in cm, or leave it blank." : undefined,
      weight: weight.trim() && parsePositiveNumber(weight.trim(), 999) == null
        ? "Enter a weight in kg, or leave it blank." : undefined,
    };
    if (age.trim() && parsePositiveInt(age.trim(), 100) != null && Number(age) < 13) {
      errors.age = "Age must be 13 or older.";
    }
    setFieldErrors(errors);
    if (errors.age || errors.height || errors.weight) return;
    setBusy(true);
    setError(null);
    try {
      await completeOnboarding(draftToPayload({ sex, age, height_cm: height, weight_kg: weight }));
      resetDraft();
      setDevPreview(false);
      router.replace("/(tabs)/today" as never);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save your setup. Try again.");
      setBusy(false);
    }
  };

  return (
    <StepScaffold
      step={1}
      total={1}
      title="Personalize your tracking"
      subtitle="These details help with your targets and insights. You can skip this and add them later in Settings."
      nextLabel="Continue"
      nextDisabled={busy}
      onNext={finish}
      secondary={{ label: "Skip for now", onPress: finish, disabled: busy, loading: busy }}
    >
      {error ? <Banner tone="danger" message={error} /> : null}

      <Text style={[typography.small, styles.optionalLabel]}>Sex (optional)</Text>
      <View style={styles.sexRow}>
        {SEX_OPTIONS.map((option) => {
          const active = sex === option.value;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => setSex(option.value)}
              style={[styles.sexCard, active && styles.sexCardActive]}
            >
              <Ionicons
                name={option.icon}
                size={22}
                color={active ? colors.onPrimary : colors.textDim}
              />
              <Text style={[typography.body, active && styles.sexLabelActive]}>{option.label}</Text>
            </Pressable>
          );
        })}
      </View>

      <TextField
        label="Age"
        value={age}
        onChangeText={setAge}
        keyboardType="numeric"
        placeholder="22"
        unit="years"
        error={fieldErrors.age}
      />

      <View style={styles.row}>
        <TextField
          label="Height"
          value={height}
          onChangeText={setHeight}
          keyboardType="numeric"
          placeholder="175"
          unit="cm"
          error={fieldErrors.height}
          style={styles.flex}
        />
        <TextField
          label="Current weight"
          value={weight}
          onChangeText={setWeight}
          keyboardType="numeric"
          placeholder="65"
          unit="kg"
          error={fieldErrors.weight}
          style={styles.flex}
        />
      </View>
    </StepScaffold>
  );
}

const useStyles = makeUseStyles((t) =>
  StyleSheet.create({
    sexRow: { flexDirection: "row", gap: spacing.sm },
    sexCard: {
      flex: 1,
      alignItems: "center",
      gap: spacing.sm,
      paddingVertical: spacing.lg,
      borderRadius: radii.lg,
      borderWidth: 1,
      borderColor: t.colors.cardBorder,
      backgroundColor: t.colors.surface,
    },
    sexCardActive: { borderColor: t.colors.primary, backgroundColor: t.colors.primary },
    sexLabelActive: { color: t.colors.onPrimary, fontWeight: "700" },
    row: { flexDirection: "row", gap: spacing.sm },
    flex: { flex: 1 },
    optionalLabel: { color: t.colors.textDim, marginBottom: -spacing.sm },
  }),
);
