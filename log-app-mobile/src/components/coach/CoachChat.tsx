import { useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextStyle,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { makeUseStyles, useTheme } from "../../theme/ThemeContext";
import { radii, spacing } from "../../theme/spacing";
import { ScreenHeader } from "../ScreenHeader";
import { Banner, IconBadge, LoadingState } from "../ui/primitives";
import { Chip, ChipRow, IconButton } from "../ui/controls";
import { ProposalCard } from "./ProposalCard";
import { CoachLanding } from "./CoachLanding";
import { CoachChatLanding } from "./CoachChatLanding";
import { CoachMenuSheet } from "./CoachMenuSheet";
import { useCoachChat, type ChatMessage } from "../../hooks/useCoachChat";
import { useEntitlement } from "../../hooks/useEntitlement";
import { MealPhotoSheet } from "../MealPhotoSheet";
import { todayLocal } from "../../utils/date";
import type { AgentId } from "../../api/types";

const AGENT_LABELS: Record<AgentId, string> = {
  general: "General",
  meal: "Meals",
  training: "Training",
};
export const AGENT_ORDER: AgentId[] = ["general", "meal", "training"];
const PLACEHOLDERS: Record<AgentId, string> = {
  general: "Ask about your progress...",
  meal: "What did you eat?",
  training: "Ask about your workout...",
};

const COMPOSER_CONTROL_SIZE = 44;

const STARTERS = [
  "Give me this week's check-in",
  "Is my training volume enough?",
  "How's my protein intake?",
  "Should I change my calories?",
];

export function CoachHeader({ agent, selectAgent, title, onBack, scrollX, pageWidth = 0 }: {
  agent: AgentId;
  selectAgent: (id: AgentId) => void;
  title?: string;
  onBack?: () => void;
  scrollX?: Animated.Value;
  pageWidth?: number;
}) {
  const styles = useStyles();
  const [menuOpen, setMenuOpen] = useState(false);
  const indicatorX = useMemo(() => {
    if (!scrollX || !pageWidth) return null;
    const tabWidth = (pageWidth - 2 * spacing.screen) / AGENT_ORDER.length;
    return Animated.multiply(scrollX, tabWidth / pageWidth);
  }, [scrollX, pageWidth]);
  return (
    <>
      <ScreenHeader
        variant={scrollX ? "page" : "detail"}
        title={title ?? "Coach"}
        titleStyle={styles.chatTitle}
        style={styles.header}
        onBack={onBack ?? (() => router.back())}
        right={
          <>
            <IconButton
              name="time-outline"
              accessibilityLabel="Chat history"
              onPress={() => router.navigate("/coach/sessions" as never)}
            />
            <IconButton
              name="ellipsis-vertical"
              accessibilityLabel="Coach menu"
              onPress={() => setMenuOpen(true)}
            />
          </>
        }
      />

      <View style={styles.agentTabs} accessibilityRole="tablist">
        {AGENT_ORDER.map((id) => (
          <Pressable key={id} accessibilityRole="tab" accessibilityState={{ selected: agent === id }}
            onPress={() => selectAgent(id)} style={[styles.agentTab, !scrollX && agent === id && styles.agentTabActive]}>
            <Text style={[styles.agentLabel, agent === id && styles.agentLabelActive]}>{AGENT_LABELS[id]}</Text>
          </Pressable>
        ))}
        {indicatorX && (
          <Animated.View pointerEvents="none" style={[styles.indicator, {
            transform: [{ translateX: indicatorX }],
          }]} />
        )}
      </View>

      <CoachMenuSheet
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        agent={agent}
      />
    </>
  );
}

/**
 * Coach chat, used for both a fresh chat (`sessionId` omitted — created on the
 * first message) and an existing one.
 */
export function CoachChat({
  sessionId,
  title,
  initialAgent,
  initialMessage,
  localDate = todayLocal(),
  richLanding = false,
  chatLanding = false,
  onBack,
  visible = true,
}: {
  sessionId?: string;
  title?: string;
  initialAgent?: AgentId;
  initialMessage?: string;
  /** The day this chat is logging for (defaults to today). */
  localDate?: string;
  /** Coach-tab landing content instead of the plain empty state. */
  richLanding?: boolean;
  /** Full-chat welcome: greeting bubble plus prompt list. */
  chatLanding?: boolean;
  onBack?: () => void;
  /** Inactive Coach tab threads stay mounted to preserve their state. */
  visible?: boolean;
}) {
  const { colors, typography } = useTheme();
  const styles = useStyles();
  const {
    messages,
    loading,
    streaming,
    status,
    error,
    send,
    stop,
    reset,
    retry,
    resolveProposal,
    dismissMealProposal,
    injectAssistant,
    agent,
  } = useCoachChat(sessionId, initialAgent, localDate);
  const { isLocked } = useEntitlement();
  // Chat and meal scans have separate allowances: running out of chat must not
  // take away meal logging, which is a different endpoint.
  const chatLocked = isLocked("chat");
  const scanLocked = isLocked("meal_scan");
  const [input, setInput] = useState(initialMessage ?? "");
  const [photoOpen, setPhotoOpen] = useState(false);
  const listRef = useRef<FlatList<ChatMessage>>(null);
  const [dictationHint, setDictationHint] = useState(false);
  const inputRef = useRef<TextInput>(null);
  const canSend = !loading && !!input.trim();

  const selectAgent = (id: AgentId) => {
    if (id === agent) return;
    setInput("");
    reset(id);
  };

  const selectStarter = (prompt: string) => {
    setInput(prompt);
    inputRef.current?.focus();
  };

  const submit = (text: string) => {
    if (loading || streaming || !text.trim()) return;
    if (chatLocked) {
      router.navigate("/paywall" as never);
      return;
    }
    setInput("");
    Keyboard.dismiss();
    listRef.current?.scrollToOffset({ offset: 0, animated: false });
    send(text);
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior="padding"
      enabled={visible}
    >
      {!richLanding && (
        <CoachHeader agent={agent} title={title} onBack={onBack} selectAgent={selectAgent} />
      )}
      {error ? <Banner tone="warning" message={error} /> : null}

      <View style={styles.composer}>
        {chatLocked || scanLocked ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="See what Pro includes"
            onPress={() => router.navigate("/paywall" as never)}
            style={styles.lockedNotice}
          >
            <Ionicons name="lock-closed-outline" size={15} color={colors.primary} />
            <Text style={styles.lockedText} numberOfLines={2}>
              {chatLocked
                ? "You've used this week's free coach messages."
                : "You've used this month's free meal scans."}
            </Text>
            <Text style={styles.lockedAction}>See Pro</Text>
          </Pressable>
        ) : null}

        <View style={styles.inputRow}>
          <TextInput
            ref={inputRef}
            value={input}
            onChangeText={(text) => { setInput(text); setDictationHint(false); }}
            placeholder={PLACEHOLDERS[agent]}
            selectionColor={colors.primary}
            underlineColorAndroid="transparent"
            onBlur={() => setDictationHint(false)}
            placeholderTextColor={colors.textMuted}
            style={styles.input}
            multiline
            accessibilityLabel="Message your coach"
          />
          {streaming ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Stop generating" onPress={stop}
              style={({ pressed }) => [styles.sendButton, styles.stopButton, pressed && styles.pressed]}>
              <Ionicons name="stop" size={17} color={colors.danger} />
            </Pressable>
          ) : (
            <Pressable accessibilityRole="button" accessibilityLabel="Send message" onPress={() => submit(input)}
              disabled={!canSend} style={({ pressed }) => [styles.sendButton, !canSend && styles.sendDisabled, pressed && styles.pressed]}>
              <Ionicons name="arrow-forward" size={23} color={canSend ? colors.onPrimary : colors.textMuted} />
            </Pressable>
          )}
        </View>
        <View style={styles.composerActions}>
          <Pressable accessibilityRole="button" accessibilityLabel="Log a meal from a photo"
            onPress={() => scanLocked ? router.navigate("/paywall" as never) : setPhotoOpen(true)} style={styles.actionButton}>
            <Ionicons name="camera-outline" size={24} color={colors.textDim} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Use keyboard dictation" onPress={() => {
              inputRef.current?.focus();
              setDictationHint(true);
            }} style={styles.actionButton}>
            <Ionicons name="mic-outline" size={24} color={colors.textDim} />
          </Pressable>
          {dictationHint && (
            <Text accessibilityLiveRegion="polite" style={[typography.small, styles.hint]}>
              Tap the microphone on your keyboard to dictate.
            </Text>
          )}
        </View>
      </View>

      {/* The chat transcript is free-text health conversation; keep it out of
          session replays by marking the list itself ph-no-capture (PostHog
          checks the accessibility label on any view). */}
      <View style={styles.chatViewport}>
      {loading ? <LoadingState label="Opening conversation…" /> : messages.length === 0 ? (
        <ScrollView
          style={styles.listView}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {richLanding ? (
            <CoachLanding
              agent={agent}
              onPrompt={selectStarter}
              showStarters={!input.trim()}
            />
          ) : chatLanding ? (
            <CoachChatLanding agent={agent} onPrompt={submit} />
          ) : (
            <View style={styles.empty}>
              <IconBadge name="sparkles" bg={colors.primarySoft} color={colors.primary} size={56} rounded={false} />
              <Text style={[typography.h3, styles.emptyTitle]}>Your AI coach</Text>
              <Text style={[typography.small, styles.emptyText]}>
                It can see your logs, your plan and your weekly verdict. Ask it anything, or start with one of these.
              </Text>
              <ChipRow style={styles.starters}>
                {STARTERS.map((s) => (
                  <Chip key={s} label={s} onPress={() => submit(s)} />
                ))}
              </ChipRow>
            </View>
          )}
        </ScrollView>
      ) : (
      <FlatList
        ref={listRef}
        data={[...messages].reverse()}
        keyExtractor={(m) => m.id}
        accessibilityLabel="ph-no-capture"
        collapsable={false}
        style={styles.listView}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        ListHeaderComponent={richLanding ? <Text style={styles.historyTitle}>Today</Text> : null}
        renderItem={({ item }) => {
          const mine = item.role === "user";
          const thinking = !!item.streaming && item.content.length === 0;
          return (
            <View style={styles.itemWrap}>
              <View style={styles.byline}>
                {!mine && <Ionicons name="sparkles" size={14} color={colors.primary} />}
                <Text style={[styles.messageRole, !mine && styles.coachRole]}>{mine ? "You" : "Coach"}</Text>
              </View>
              {thinking ? (
                <View style={styles.typing}>
                  <ActivityIndicator size="small" color={colors.textDim} />
                  <Text style={typography.small}>{status ?? "Coach is thinking…"}</Text>
                </View>
              ) : (
                <MessageBody
                  content={item.content}
                  streaming={!!item.streaming}
                  textStyle={[mine ? typography.bodyStrong : typography.body, styles.messageText]}
                />
              )}
              {item.failed ? (
                <Pressable onPress={retry} hitSlop={8} style={styles.retryRow}>
                  <Ionicons name="refresh" size={14} color={colors.danger} />
                  <Text style={styles.retryText}>Retry</Text>
                </Pressable>
              ) : null}
              {!mine && item.proposals?.length ? (
                <View style={styles.proposals}>
                  {item.proposals.map((p) => (
                    <ProposalCard
                      key={p.id}
                      messageId={item.id}
                      item={p}
                      onResolved={resolveProposal}
                      onDismissed={dismissMealProposal}
                    />
                  ))}
                </View>
              ) : null}
            </View>
          );
        }}
      />
      )}
      </View>



      {photoOpen ? (
        <MealPhotoSheet
          date={localDate}
          onClose={() => setPhotoOpen(false)}
          onSaved={(meal) => injectAssistant(`Logged “${meal.title}” · ${meal.calories} kcal · ${meal.protein_g} g protein.`)}
          onUpgrade={() => {
            setPhotoOpen(false);
            router.navigate("/paywall" as never);
          }}
        />
      ) : null}

    </KeyboardAvoidingView>
  );
}

/**
 * Renders the coach's prose: blank-line-separated paragraphs get breathing room,
 * and `**bold**` becomes a bold span. No other markdown, so replies stay prose.
 */
function MessageBody({
  content,
  streaming,
  textStyle,
}: {
  content: string;
  streaming: boolean;
  textStyle: StyleProp<TextStyle>;
}) {
  const styles = useStyles();
  const paragraphs = content.split(/\n{2,}/).filter((p) => p.trim().length > 0);

  if (paragraphs.length === 0) {
    return <Text style={textStyle}>{streaming ? "▍" : ""}</Text>;
  }

  return (
    <>
      {paragraphs.map((para, i) => (
        <Text key={i} style={[textStyle, i > 0 ? styles.paragraphGap : null]}>
          {para.split(/(\*\*[^*]+\*\*)/g).map((part, j) =>
            part.length > 4 && part.startsWith("**") && part.endsWith("**") ? (
              <Text key={j} style={styles.bold}>
                {part.slice(2, -2)}
              </Text>
            ) : (
              <Text key={j}>{part}</Text>
            ),
          )}
          {streaming && i === paragraphs.length - 1 ? "▍" : ""}
        </Text>
      ))}
    </>
  );
}

const useStyles = makeUseStyles((t) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: t.colors.bg, gap: spacing.sm },
    header: { flexShrink: 0 },
    chatTitle: { fontSize: 22, fontWeight: "800", letterSpacing: -0.3 },
    indicator: { position: "absolute", bottom: 0, left: 0, width: "33.3333%", height: 2, backgroundColor: t.colors.primary },
    agentTabs: { flexDirection: "row", marginHorizontal: spacing.screen, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.colors.border },
    agentTab: { flex: 1, alignItems: "center", paddingVertical: spacing.md, borderBottomWidth: 2, borderBottomColor: "transparent" },
    agentTabActive: { borderBottomColor: t.colors.primary },
    agentLabel: { fontSize: 15, fontWeight: "500", color: t.colors.textDim },
    agentLabelActive: { color: t.colors.primary, fontWeight: "700" },
    pressed: { opacity: 0.7 },
    chatViewport: { flex: 1, minHeight: 0 },
    listView: { flex: 1 },
    list: { paddingTop: spacing.sm, paddingHorizontal: spacing.screen, paddingBottom: spacing.xl, gap: spacing.lg },

    empty: { alignItems: "center", gap: spacing.sm, paddingVertical: spacing.xxl, paddingHorizontal: spacing.md },
    emptyTitle: { marginTop: spacing.sm },
    emptyText: { textAlign: "center", color: t.colors.textDim },
    starters: { alignSelf: "stretch", marginTop: spacing.sm },

    historyTitle: { ...t.typography.small, color: t.colors.textDim, fontWeight: "600" },
    byline: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
    messageRole: { fontSize: 13, fontWeight: "600", color: t.colors.textDim },
    coachRole: { color: t.colors.primary },
    messageText: { lineHeight: 23 },
    itemWrap: { gap: spacing.xs, paddingBottom: spacing.sm },
    proposals: { gap: spacing.sm, marginTop: spacing.sm },
    paragraphGap: { marginTop: spacing.md },
    bold: { fontWeight: "700" },
    typing: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
    retryRow: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start" },
    retryText: { fontSize: 12, fontWeight: "700", color: t.colors.danger },

    composer: {
      backgroundColor: t.colors.bg,
      flexShrink: 0,
    },
    lockedNotice: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.sm,
      marginHorizontal: spacing.screen,
      marginTop: spacing.sm,
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.md,
      borderRadius: radii.md,
      backgroundColor: t.colors.primarySoft,
    },
    lockedText: { flex: 1, fontSize: 12, color: t.colors.text },
    lockedAction: { fontSize: 12, fontWeight: "700", color: t.colors.primary },
    inputRow: { flexDirection: "row", alignItems: "flex-start", gap: spacing.sm, paddingHorizontal: spacing.screen, paddingTop: spacing.md },
    composerActions: {
      flexDirection: "row", alignItems: "center", marginHorizontal: spacing.screen,
      paddingBottom: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.colors.border,
    },
    hint: { flex: 1, color: t.colors.textDim },
    actionButton: { width: 44, height: 44, alignItems: "flex-start", justifyContent: "center" },
    input: {
      flex: 1, minWidth: 0, minHeight: COMPOSER_CONTROL_SIZE, maxHeight: 140,
      paddingHorizontal: 0, paddingVertical: 8, fontSize: 18, lineHeight: 26,
      includeFontPadding: false, textAlignVertical: "top", color: t.colors.text,
    },
    sendButton: {
      width: COMPOSER_CONTROL_SIZE,
      height: COMPOSER_CONTROL_SIZE,
      borderRadius: COMPOSER_CONTROL_SIZE / 2,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: t.colors.primary,
    },
    sendDisabled: { backgroundColor: t.colors.surfaceAlt },
    stopButton: { backgroundColor: t.colors.dangerSoft },
  }),
);


