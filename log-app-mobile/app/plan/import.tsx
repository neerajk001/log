import { useCallback, useEffect, useRef, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { File } from "expo-file-system";
import { makeUseStyles, useTheme } from "../../src/theme/ThemeContext";
import { spacing } from "../../src/theme/spacing";
import { ScreenHeader } from "../../src/components/ScreenHeader";
import { Banner, Button, Card } from "../../src/components/ui/primitives";
import { TextField } from "../../src/components/ui/controls";
import { OptionCard } from "../../src/components/OptionCard";
import { usePlansApi } from "../../src/api/plans";
import { setPendingPlan } from "../../src/state/parsedPlan";
import { ApiError, isUpgradeRequired } from "../../src/api/client";
import { filePart } from "../../src/utils/upload";
import {
  emptyDay,
  plateFieldsFromExercise,
  type EditableDay,
} from "../../src/components/PlanDaysEditor";
import { editorWeightsFromExercise } from "../../src/utils/planTargets";

/** Keep in step with the server's cap (routes/plans.ts) — it sends the file to the model. */
const MAX_PLAN_FILE_MB = 1;
const MAX_PLAN_FILE_BYTES = MAX_PLAN_FILE_MB * 1024 * 1024;

function toEditableDays(
  days: {
    day_name: string;
    rationale?: string | null;
    exercises: {
      name: string;
      sets: number;
      reps: string;
      weight_kg?: number | null;
      set_targets?: { weight_kg?: number | null; reps?: string | null }[] | null;
      load_mode?: "weight" | "plate" | null;
      plate_config?: {
        unit: "kg" | "lb";
        increment: number;
        min_position: number;
        max_position: number;
      } | null;
    }[];
  }[],
): EditableDay[] {
  return days.map((d) => ({
    day_name: d.day_name,
    rationale: d.rationale ?? undefined,
    exercises: d.exercises.map((e) => ({
      name: e.name,
      sets: String(e.sets),
      reps: e.reps,
      setWeights: editorWeightsFromExercise(e),
      ...plateFieldsFromExercise(e),
    })),
  }));
}

/** Add a separate plan by importing, building manually, or using the coach. */
export default function ImportPlanScreen() {
  const params = useLocalSearchParams<{ mode?: string }>();
  const api = usePlansApi();
  const { typography } = useTheme();
  const styles = useStyles();

  const [open, setOpen] = useState<"ai" | null>(params.mode === "manual" ? null : "ai");
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const startedManual = useRef(false);

  const goPreview = useCallback(
    (days: EditableDay[], source: "manual" | "ai_parsed", rationale?: string) => {
      setPendingPlan({ name: "My Workout Plan", source, rationale, days });
      router.navigate("/plan/preview" as never);
    },
    [],
  );

  const startManual = useCallback(() => goPreview([emptyDay()], "manual"), [goPreview]);

  // `?mode=manual` opens the editor for a new separate plan.
  useEffect(() => {
    if (params.mode === "manual" && !startedManual.current) {
      startedManual.current = true;
      startManual();
    }
  }, [params.mode, startManual]);

  const parseText = useCallback(async () => {
    const trimmed = text.trim();
    if (!trimmed) {
      setError("Paste some plan text first.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const result = await api.parsePlanText(trimmed);
      goPreview(toEditableDays(result.days), "ai_parsed", result.rationale ?? undefined);
    } catch (err) {
      if (isUpgradeRequired(err)) {
        router.navigate("/paywall" as never);
        return;
      }
      setError(err instanceof Error ? err.message : "Couldn't parse that — try pasting plain text.");
    } finally {
      setLoading(false);
    }
  }, [text, api, goPreview]);

  const parsePdf = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await File.pickFileAsync({
        mimeTypes: ["application/pdf", "text/plain", "text/markdown"],
      });
      if (result.canceled || !result.result) {
        setLoading(false);
        return;
      }
      const file = result.result;
      if (file.size != null && file.size > MAX_PLAN_FILE_BYTES) {
        setError(`That file is too large. Maximum size is ${MAX_PLAN_FILE_MB} MB.`);
        setLoading(false);
        return;
      }
      const lower = file.name.toLowerCase();
      const mime = file.type ?? "";
      const looksPdf = mime === "application/pdf" || lower.endsWith(".pdf");
      const looksText = mime === "text/plain" || lower.endsWith(".txt") || lower.endsWith(".md");
      if (!looksPdf && !looksText) {
        setError(`Only PDF or text files are accepted (got ${file.name || "unknown file"}).`);
        setLoading(false);
        return;
      }

      // Read through the persisted Storage Access Framework URI while we still
      // have the picker's grant. This also makes local file errors distinct from
      // network failures before FormData serialization starts.
      let bytes: Uint8Array;
      try {
        bytes = await file.bytes();
      } catch {
        setError("Couldn't read that file on this device. Choose it again and retry.");
        return;
      }
      const formData = new FormData();
      formData.append(
        "file",
        filePart(file.uri, file.name || "plan", looksPdf ? "application/pdf" : "text/plain", bytes),
      );
      const parsed = await api.parsePlanPdfForm(formData);
      goPreview(toEditableDays(parsed.days), "ai_parsed", parsed.rationale ?? undefined);
    } catch (err) {
      if (isUpgradeRequired(err)) {
        router.navigate("/paywall" as never);
        return;
      }
      if (err instanceof ApiError) {
        if (err.status === 0) {
          setError(
            err.message.toLowerCase().includes("timed out")
              ? "The plan server took too long to respond. Make sure the backend is running, then try again."
              : "Can't reach the plan server. Start the backend on your computer and make sure your phone is on the same network.",
          );
        } else if (err.status === 422) {
          setError(err.message || "Couldn't parse that PDF — try pasting plain text, or build the plan manually.");
        } else {
          setError(err.message || "Couldn't parse that PDF.");
        }
      } else {
        setError(err instanceof Error ? err.message : "Couldn't parse that PDF.");
      }
    } finally {
      setLoading(false);
    }
  }, [api, goPreview]);

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <ScreenHeader
          variant="detail"
          title="Add a plan"
          subtitle="Bring your own, or let the coach write one"
          onBack={() => router.back()}
        />

        <View style={styles.group}>
          <OptionCard
            icon="cloud-upload-outline"
            title="Paste or upload"
            subtitle="Paste text, or upload a PDF or text file"
            expanded={open === "ai"}
            onPress={() => setOpen((cur) => (cur === "ai" ? null : "ai"))}
          />

          {open === "ai" ? (
            <Card style={styles.panel}>
              {error ? <Banner tone="danger" message={error} /> : null}

              <TextField
                label="Your program"
                value={text}
                onChangeText={setText}
                placeholder="Paste your training program here…"
                multiline
                autoCapitalize="sentences"
              />

              <Button
                label="Parse & preview"
                icon="sparkles-outline"
                onPress={parseText}
                loading={loading}
                disabled={loading}
              />
              <Button
                label="Upload a PDF or text file"
                icon="cloud-upload-outline"
                variant="outline"
                onPress={parsePdf}
                disabled={loading}
              />
              <Text style={[typography.caption, styles.hint]}>
                PDF or text, up to {MAX_PLAN_FILE_MB} MB.
              </Text>
            </Card>
          ) : null}
        </View>

        <OptionCard
          icon="create-outline"
          title="Type it in myself"
          subtitle="Start from a blank day and add exercises"
          onPress={startManual}
        />
        <OptionCard
          icon="sparkles-outline"
          title="Let the coach write one"
          subtitle="Answer a few questions from your goal and schedule"
          onPress={() => router.navigate("/coach/onboarding" as never)}
        />
      </ScrollView>
    </View>
  );
}

const useStyles = makeUseStyles((t) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: t.colors.bg },
    scroll: { padding: spacing.screen, paddingBottom: spacing.xxxl, gap: spacing.md },
    group: { gap: spacing.sm },
    panel: { gap: spacing.sm, backgroundColor: t.colors.surfaceAlt },
    hint: { color: t.colors.textMuted, textAlign: "center" },
  }),
);
