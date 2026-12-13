import { useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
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
import { useSafeAreaInsets } from "react-native-safe-area-context";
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
const AGENT_ORDER: AgentId[] = ["general", "meal", "training"];
const COMPOSER_CONTROL_SIZE = 44;

const STARTERS = [
  "Give me this week's check-in",
  "Is my training volume enough?",
  "How's my protein intake?",
  "Should I change my calories?",
];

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
  onSelectAgent,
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
  onSelectAgent?: (agent: AgentId) => void;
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
  const insets = useSafeAreaInsets();
  const { isLocked } = useEntitlement();
  // Chat and meal scans have separate allowances: running out of chat must not
  // take away meal logging, which is a different endpoint.
  const chatLocked = isLocked("chat");
  const scanLocked = isLocked("meal_scan");
  const [input, setInput] = useState(initialMessage ?? "");
  const [menuOpen, setMenuOpen] = useState(false);
  const [photoOpen, setPhotoOpen] = useState(false);
  const listRef = useRef<FlatList<ChatMessage>>(null);
  const inputRef = useRef<TextInput>(null);
  const canSend = !loading && !!input.trim();

  const selectAgent = (id: AgentId) => {
    if (id === agent) return;
    if (onSelectAgent) {
      onSelectAgent(id);
      return;
    }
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
    send(text);
  };

  return (
    <KeyboardAvoidingView
      style={[styles.container, !visible && styles.hidden]}
      behavior="padding"
      enabled={visible}
    >
      <ScreenHeader
        variant="detail"
        title={title ?? "Coach"}
        subtitle={AGENT_LABELS[agent]}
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
              name="menu"
              accessibilityLabel="Coach menu"
              onPress={() => setMenuOpen(true)}
            />
          </>
        }
      />

      <ChipRow style={styles.agentChips} containerStyle={styles.agentChipsContainer}>
        {AGENT_ORDER.map((id) => (
          <Chip
            key={id}
            label={AGENT_LABELS[id]}
            active={agent === id}
            onPress={() => selectAgent(id)}
            style={styles.agentPill}
          />
        ))}
      </ChipRow>

      {error ? <Banner tone="warning" message={error} /> : null}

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
        data={messages}
        keyExtractor={(m) => m.id}
        accessibilityLabel="ph-no-capture"
        collapsable={false}
        style={styles.listView}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => {
          if (messages.length > 0) listRef.current?.scrollToEnd({ animated: true });
        }}
        ListEmptyComponent={
          loading ? null : richLanding ? (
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
          )
        }
        renderItem={({ item }) => {
          const mine = item.role === "user";
          const thinking = !!item.streaming && item.content.length === 0;
          return (
            <View style={styles.itemWrap}>
              <View style={[styles.bubbleRow, mine ? styles.rowMine : styles.rowTheirs]}>
                <View style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleTheirs]}>
                  {thinking ? (
                    <View style={styles.typing}>
                      <ActivityIndicator size="small" color={colors.textDim} />
                      <Text style={typography.small}>{status ?? "Coach is thinking…"}</Text>
                    </View>
                  ) : (
                    <MessageBody
                      content={item.content}
                      streaming={!!item.streaming}
                      textStyle={[typography.body, mine ? styles.bubbleTextMine : styles.bubbleTextTheirs]}
                    />
                  )}
                  {item.failed ? (
                    <Pressable onPress={retry} hitSlop={8} style={styles.retryRow}>
                      <Ionicons name="refresh" size={14} color={colors.danger} />
                      <Text style={styles.retryText}>Retry</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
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

        <View style={[styles.inputRow, { paddingBottom: spacing.md + insets.bottom }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Log a meal from a photo"
            onPress={() => scanLocked ? router.navigate("/paywall" as never) : setPhotoOpen(true)}
            style={({ pressed }) => [styles.cameraButton, pressed && styles.pressed]}
          >
            <Ionicons
              name="camera-outline"
              size={20}
              color={colors.text}
            />
          </Pressable>

          <TextInput
            ref={inputRef}
            value={input}
            onChangeText={setInput}
            placeholder="Ask your coach…"
            placeholderTextColor={colors.textMuted}
            style={styles.input}
            multiline
          />

          {streaming ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Stop generating"
              onPress={stop}
              style={({ pressed }) => [styles.sendButton, styles.stopButton, pressed && styles.pressed]}
            >
              <Ionicons name="stop" size={15} color={colors.danger} />
            </Pressable>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Send message"
              onPress={() => submit(input)}
              disabled={!canSend}
              style={({ pressed }) => [
                styles.sendButton,
                !canSend && styles.sendDisabled,
                pressed && styles.pressed,
              ]}
            >
              <Ionicons
                name="arrow-up"
                size={18}
                color={canSend ? colors.onPrimary : colors.textMuted}
              />
            </Pressable>
          )}
        </View>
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

      <CoachMenuSheet
        visible={menuOpen}
        onClose={() => setMenuOpen(false)}
        agent={agent}
      />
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
    hidden: { display: "none" },
    header: { flexShrink: 0 },
    chatTitle: { fontSize: 22, fontWeight: "800", letterSpacing: -0.3 },
    agentChips: { paddingHorizontal: spacing.screen, flexShrink: 0 },
    agentChipsContainer: { flexGrow: 0, flexShrink: 0 },
    agentPill: { height: 46, paddingHorizontal: spacing.xl },
    pressed: { opacity: 0.7 },
    chatViewport: { flex: 1, minHeight: 0 },
    listView: { flex: 1 },
    list: { padding: spacing.screen, gap: spacing.sm },

    empty: { alignItems: "center", gap: spacing.sm, paddingVertical: spacing.xxl, paddingHorizontal: spacing.md },
    emptyTitle: { marginTop: spacing.sm },
    emptyText: { textAlign: "center", color: t.colors.textDim },
    starters: { alignSelf: "stretch", marginTop: spacing.sm },

    bubbleRow: { flexDirection: "row" },
    rowMine: { justifyContent: "flex-end" },
    rowTheirs: { justifyContent: "flex-start" },
    itemWrap: { gap: spacing.sm },
    proposals: { gap: spacing.sm, alignSelf: "stretch" },
    bubble: { maxWidth: "84%", borderRadius: radii.lg, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, gap: 4 },
    bubbleMine: { backgroundColor: t.colors.primary },
    bubbleTheirs: { backgroundColor: t.colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: t.colors.cardBorder },
    bubbleTextMine: { color: t.colors.onPrimary, lineHeight: 21 },
    bubbleTextTheirs: { color: t.colors.text, lineHeight: 21 },
    paragraphGap: { marginTop: spacing.md },
    bold: { fontWeight: "700" },
    typing: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
    retryRow: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start" },
    retryText: { fontSize: 12, fontWeight: "700", color: t.colors.danger },

    composer: {
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: t.colors.border,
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
    inputRow: {
      flexDirection: "row",
      alignItems: "flex-end",
      gap: spacing.sm,
      paddingHorizontal: spacing.screen,
      paddingTop: spacing.sm,
    },
    cameraButton: {
      width: COMPOSER_CONTROL_SIZE,
      height: COMPOSER_CONTROL_SIZE,
      borderRadius: radii.md,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: t.colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: t.colors.border,
    },
    input: {
      flex: 1,
      minWidth: 0,
      minHeight: COMPOSER_CONTROL_SIZE,
      maxHeight: 120,
      backgroundColor: t.colors.surface,
      borderRadius: radii.pill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: t.colors.border,
      paddingHorizontal: spacing.md,
      paddingVertical: 10,
      fontSize: 15,
      lineHeight: 21,
      includeFontPadding: false,
      textAlignVertical: "center",
      color: t.colors.text,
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


