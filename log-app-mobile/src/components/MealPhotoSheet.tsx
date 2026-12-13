import { useRef, useState } from "react";
import { Alert, Image, Keyboard, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Crypto from "expo-crypto";
import { PostHogMaskView, usePostHog } from "posthog-react-native";
import { isUpgradeRequired } from "../api/client";
import { invalidateResources } from "../api/cache";
import { useMealsApi } from "../api/meals";
import type { MealAnalysis, MealItem, MealLog } from "../api/types";
import { makeUseStyles, useTheme } from "../theme/ThemeContext";
import { radii, spacing } from "../theme/spacing";
import { formatMediumDate } from "../utils/date";
import { pickPhoto, preparePhoto, type PhotoSource, type UploadPhoto } from "../utils/image";
import { captureTiming } from "../utils/perf";
import { filePart } from "../utils/upload";
import { IconButton, Sheet, TextField } from "./ui/controls";
import { Banner, Button, IconBadge } from "./ui/primitives";

type DraftItem = { id: string; name: string; quantity: string; calories: string; protein: string };
type Operation = "prepare" | "analyze" | "save";

function parseItem(item: DraftItem): MealItem | null {
  const name = item.name.trim();
  const quantity = item.quantity.trim();
  const calories = Number(item.calories);
  if (!name || name.length > 120 || quantity.length > 60 ||
      !/^\d+$/.test(item.calories.trim()) || calories > 5000 ||
      !/^\d+([.,]\d+)?$/.test(item.protein.trim())) return null;
  const proteinGrams = Number(item.protein.replace(",", "."));
  if (proteinGrams > 500) return null;
  return { name, ...(quantity ? { quantity } : {}), calories, protein_g: proteinGrams };
}

/** Mount per draft so the photo and its save ID have the same lifetime. */
export function MealPhotoSheet({ date, onClose, onSaved, onTypeMeal, onUpgrade }: {
  date: string;
  onClose: () => void;
  onSaved?: (meal: MealLog) => void;
  onTypeMeal?: () => void;
  onUpgrade: () => void;
}) {
  const api = useMealsApi();
  const posthog = usePostHog();
  const { height } = useWindowDimensions();
  const { colors, typography } = useTheme();
  const styles = useStyles();
  const [photo, setPhoto] = useState<UploadPhoto | null>(null);
  const [note, setNote] = useState("");
  const [analysis, setAnalysis] = useState<MealAnalysis | null>(null);
  const [title, setTitle] = useState("");
  const [items, setItems] = useState<DraftItem[]>([]);
  const [editingItem, setEditingItem] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Operation | null>(null);
  const [upgradeRequired, setUpgradeRequired] = useState(false);
  const operation = useRef<Operation | null>(null);
  const saveId = useRef<string | null>(null);
  const reviewScroll = useRef<ScrollView>(null);

  const parsed = items.map(parseItem);
  const calories = parsed.reduce((total, item) => total + (item?.calories ?? 0), 0);
  const protein = Math.round(parsed.reduce((total, item) => total + (item?.protein_g ?? 0), 0));
  const valid = !!title.trim() && parsed.length > 0 && parsed.every(Boolean) &&
    calories >= 1 && calories <= 10000 && protein <= 1000;

  const run = async (next: Operation, work: () => Promise<void>) => {
    if (operation.current) return;
    operation.current = next;
    Keyboard.dismiss();
    setBusy(next);
    setError(null);
    try {
      await work();
    } catch (err) {
      if (isUpgradeRequired(err)) setUpgradeRequired(true);
      setError(err instanceof Error ? err.message : "Something went wrong. Try again.");
    } finally {
      operation.current = null;
      setBusy(null);
    }
  };

  const choose = (source: PhotoSource) => void run("prepare", async () => {
    const picked = await pickPhoto(source);
    if (!picked) return;
    if ("error" in picked) throw new Error(picked.error);
    const { uri, width, height, fileName, mimeType } = picked.asset;
    setPhoto(await preparePhoto({ uri, width, height, name: fileName, mimeType }));
    setAnalysis(null);
  });

  const analyze = () => {
    if (!photo) return;
    void run("analyze", async () => {
      const started = Date.now();
      let confidence: MealAnalysis["confidence"] | undefined;
      try {
        const form = new FormData();
        form.append("file", filePart(photo.uri, photo.name, photo.type));
        form.append("date", date);
        if (note.trim()) form.append("description", note.trim());
        const result = await api.analyzeMeal(form);
        confidence = result.confidence;
        setTitle(result.title);
        setItems(result.items.map((item) => ({
          id: Crypto.randomUUID(), name: item.name, quantity: item.quantity ?? "",
          calories: String(item.calories), protein: String(item.protein_g),
        })));
        setAnalysis(result);
      } finally {
        invalidateResources(["billing"]);
        captureTiming(posthog, "meal_analyze", {
          total_ms: Date.now() - started, confidence: confidence ?? "none", failed: confidence ? 0 : 1,
        });
      }
    });
  };

  const save = () => {
    if (!valid) {
      setError("Check the meal name, item names, calories, and protein before saving.");
      return;
    }
    void run("save", async () => {
      const saved = await api.createMeal({
        id: saveId.current ??= Crypto.randomUUID(),
        date, title: title.trim(), items: parsed.filter((item): item is MealItem => item !== null),
        calories, protein_g: protein, source: "photo",
      });
      onSaved?.(saved);
      onClose();
    });
  };

  const discardAnd = (action: () => void) => {
    if (operation.current) return;
    if (!photo) return action();
    Alert.alert("Discard meal photo?", "Your photo and any edits will be cleared.", [
      { text: "Keep editing", style: "cancel" },
      { text: "Discard", style: "destructive", onPress: action },
    ]);
  };

  const updateItem = (id: string, field: Exclude<keyof DraftItem, "id">, value: string) => {
    if (operation.current) return;
    setItems((current) => current.map((item) => item.id === id ? { ...item, [field]: value } : item));
  };

  return (
    <Sheet visible onClose={() => discardAnd(onClose)}>
      <PostHogMaskView style={[styles.content, { maxHeight: height * 0.82 }]}>
        <View style={styles.header}>
          <View style={styles.column}>
            <Text style={typography.h2}>{analysis ? "Review estimate" : "Log a meal"}</Text>
            <Text style={typography.small}>{formatMediumDate(date)}</Text>
          </View>
          <IconButton name="close" accessibilityLabel="Close meal logging" onPress={() => discardAnd(onClose)} />
        </View>

        <ScrollView ref={reviewScroll} style={styles.scroll} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          {analysis ? (
            <>
              <View style={styles.summary}>
                {photo ? (
                  <Image accessibilityLabel="Meal photo" source={{ uri: photo.uri }} style={styles.thumbnail} />
                ) : null}
                <View style={styles.column}>
                  <Text style={typography.bodyStrong}>{calories} kcal · {protein} g protein</Text>
                  <Text style={typography.small}>Photo estimate · {analysis.confidence} confidence</Text>
                </View>
              </View>
              {analysis.question ? <Banner tone="warning" message={analysis.question} /> : null}
              <TextField label="Meal name" value={title} onChangeText={(value) => {
                if (!operation.current) setTitle(value.slice(0, 120));
              }} />
              {items.map((item, index) => {
                const expanded = editingItem === item.id;
                const needsDetails = !parsed[index];
                return (
                  <View key={item.id} style={styles.item}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ expanded, disabled: !!busy }}
                      accessibilityLabel={`Edit ${item.name || "new food"}`}
                      disabled={!!busy}
                      onPress={() => setEditingItem(expanded ? null : item.id)}
                      style={({ pressed }) => [styles.itemHeader, pressed && styles.pressed]}
                    >
                      <View style={styles.column}>
                        <Text style={typography.bodyStrong}>{item.name.trim() || "New food"}</Text>
                        <Text style={typography.small}>
                          {needsDetails ? "Needs details" : [item.quantity.trim(), `${item.calories} kcal`, `${item.protein} g protein`].filter(Boolean).join(" · ")}
                        </Text>
                      </View>
                      <Ionicons name={expanded ? "chevron-up" : "pencil-outline"} size={17} color={colors.textDim} />
                    </Pressable>

                    {expanded ? (
                      <View style={styles.itemFields}>
                        <TextField label="Food" value={item.name} onChangeText={(value) => updateItem(item.id, "name", value.slice(0, 120))} />
                        <TextField label="Portion" value={item.quantity} onChangeText={(value) => updateItem(item.id, "quantity", value.slice(0, 60))} />
                        <View style={styles.row}>
                          <TextField style={styles.column} label="Calories" unit="kcal" value={item.calories}
                            keyboardType="number-pad" onChangeText={(value) => updateItem(item.id, "calories", value)} />
                          <TextField style={styles.column} label="Protein" unit="g" value={item.protein}
                            keyboardType="decimal-pad" onChangeText={(value) => updateItem(item.id, "protein", value)} />
                        </View>
                        <Text style={typography.small}>Check calories and protein when you change a portion.</Text>
                        <Button label="Remove food" icon="trash-outline" variant="ghost" size="sm"
                          disabled={!!busy} onPress={() => {
                            setItems((list) => list.filter((entry) => entry.id !== item.id));
                            setEditingItem(null);
                          }} />
                      </View>
                    ) : null}
                  </View>
                );
              })}
              <Button label="Add food" icon="add" variant="outline" size="sm" disabled={!!busy || items.length >= 30}
                onPress={() => {
                  const id = Crypto.randomUUID();
                  setItems((list) => [{ id, name: "", quantity: "", calories: "", protein: "" }, ...list]);
                  setEditingItem(id);
                  reviewScroll.current?.scrollTo({ y: 0, animated: true });
                }} />
            </>
          ) : photo ? (
            <>
              <Image accessibilityLabel="Meal photo preview" source={{ uri: photo.uri }} style={styles.preview} resizeMode="contain" />
              <View style={styles.row}>
                <Button style={styles.column} label="Retake" icon="camera-outline" variant="ghost" size="sm"
                  disabled={!!busy} onPress={() => choose("camera")} />
                <Button style={styles.column} label="Choose another" icon="images-outline" variant="ghost" size="sm"
                  disabled={!!busy} onPress={() => choose("library")} />
              </View>
              <TextField label="Portion note (optional)" value={note}
                onChangeText={(value) => {
                  if (!operation.current) setNote(value.slice(0, 500));
                }} placeholder="e.g. 1 katori dal, 2 rotis" />
            </>
          ) : (
            <View style={styles.capturePanel}>
              <IconBadge name="camera-outline" size={48} bg={colors.primarySoft} color={colors.primary} />
              <Text style={typography.h3}>Add a meal photo</Text>
              <Text style={[typography.small, styles.centered]}>Fit the whole plate in the photo, including sides.</Text>
            </View>
          )}
        </ScrollView>

        <View style={styles.footer}>
          {error ? <Banner tone="warning" message={error} /> : null}
          {analysis ? (
            <Button label="Log meal" icon="checkmark" onPress={save} loading={busy === "save"} />
          ) : upgradeRequired ? (
            <Button label="See Pro" onPress={() => discardAnd(onUpgrade)} />
          ) : photo ? (
            <Button label={error ? "Retry analysis" : "Analyze meal"} onPress={analyze}
              loading={busy === "analyze"} disabled={!!busy && busy !== "analyze"} />
          ) : (
            <>
              <Button label="Take photo" icon="camera-outline" onPress={() => choose("camera")}
                loading={busy === "prepare"} />
              <View style={styles.row}>
                <Button style={styles.column} label="Choose photo" icon="images-outline" variant="outline" size="sm"
                  disabled={!!busy} onPress={() => choose("library")} />
                {onTypeMeal ? (
                  <Button style={styles.column} label="Type meal" variant="ghost" size="sm"
                    disabled={!!busy} onPress={onTypeMeal} />
                ) : null}
              </View>
            </>
          )}
          {busy === "analyze" ? (
            <Text accessibilityLiveRegion="polite" style={[typography.small, styles.centered]}>Analyzing your meal…</Text>
          ) : null}
          {photo && !analysis && onTypeMeal && !busy ? (
            <Button label="Type meal instead" variant="ghost" size="sm" onPress={() => discardAnd(onTypeMeal)} />
          ) : null}
        </View>
      </PostHogMaskView>
    </Sheet>
  );
}

const useStyles = makeUseStyles((t) => StyleSheet.create({
  content: { flexShrink: 1 },
  header: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingBottom: spacing.md },
  scroll: { flexGrow: 0, flexShrink: 1 },
  body: { gap: spacing.md, paddingBottom: spacing.sm },
  capturePanel: {
    minHeight: 150,
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    padding: spacing.lg,
    borderRadius: radii.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: t.colors.cardBorder,
    backgroundColor: t.colors.surfaceAlt,
  },
  centered: { textAlign: "center" },
  preview: { width: "100%", height: 216, borderRadius: radii.lg, backgroundColor: t.colors.surfaceAlt },
  summary: { flexDirection: "row", alignItems: "center", gap: spacing.md },
  thumbnail: { width: 60, height: 60, borderRadius: radii.md, backgroundColor: t.colors.surfaceAlt },
  row: { flexDirection: "row", gap: spacing.sm },
  column: { flex: 1, minWidth: 0 },
  item: { borderRadius: radii.md, backgroundColor: t.colors.surfaceAlt },
  itemHeader: { flexDirection: "row", alignItems: "center", gap: spacing.sm, minHeight: 56, padding: spacing.md },
  itemFields: { gap: spacing.sm, paddingHorizontal: spacing.md, paddingBottom: spacing.md },
  pressed: { opacity: 0.7 },
  footer: { gap: spacing.sm, paddingTop: spacing.sm },
}));
