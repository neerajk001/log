import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import { Animated, Keyboard, ScrollView, View, useWindowDimensions } from "react-native";
import { useTheme } from "../../theme/ThemeContext";
import { spacing } from "../../theme/spacing";
import { AGENT_ORDER, CoachChat, CoachHeader } from "./CoachChat";
import { ScreenHeader } from "../ScreenHeader";
import { ErrorState, LoadingState } from "../ui/primitives";
import { useCoachSessions } from "../../hooks/useCoachSessions";
import { useCurrentDate } from "../../hooks/useCurrentDate";
import { localDateOf } from "../../utils/date";
import type { AgentId } from "../../api/types";

type CoachEntryParams = {
  agent?: string;
  q?: string;
  date?: string;
  fresh?: string;
  onBack?: () => void;
};

function getInitialAgent(agent?: string): AgentId {
  return agent === "meal" || agent === "training" ? agent : "general";
}

/** Keep one mounted chat per agent for the current local day. */
export function CoachTabChat({ agent, q, fresh, onBack }: Omit<CoachEntryParams, "date">) {
  const initialAgent = getInitialAgent(agent);
  const today = useCurrentDate();
  const [entryDate] = useState(today);
  const { sessions, hasLoaded, loading, error, refetch } = useCoachSessions();
  const [activeAgent, setActiveAgent] = useState(initialAgent);
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const pager = useRef<ScrollView>(null);
  const [initialOffset] = useState(() => ({ x: AGENT_ORDER.indexOf(initialAgent) * width, y: 0 }));
  const [scrollX] = useState(() => new Animated.Value(initialOffset.x));
  const currentIndex = useRef(AGENT_ORDER.indexOf(initialAgent));

  useLayoutEffect(() => {
    if (!hasLoaded) return;
    const x = currentIndex.current * width;
    pager.current?.scrollTo({ x, animated: false });
    scrollX.setValue(x);
  }, [hasLoaded, width, scrollX]);

  const onScroll = useMemo(() => Animated.event(
    [{ nativeEvent: { contentOffset: { x: scrollX } } }],
    { useNativeDriver: true },
  ), [scrollX]);

  useEffect(() => {
    const subscription = scrollX.addListener(({ value }) => {
      const index = Math.round(value / width);
      if (AGENT_ORDER[index] && index !== currentIndex.current) {
        currentIndex.current = index;
        setActiveAgent(AGENT_ORDER[index]);
      }
    });
    return () => scrollX.removeListener(subscription);
  }, [scrollX, width]);

  const selectAgent = (next: AgentId) => {
    Keyboard.dismiss();
    pager.current?.scrollTo({ x: AGENT_ORDER.indexOf(next) * width, animated: true });
  };

  if (!hasLoaded) {
    return (
      <View style={{ flex: 1 }}>
        <ScreenHeader variant="page" title="Coach" />
        {!loading && error ? (
          <ErrorState message={error} onRetry={refetch} />
        ) : (
          <LoadingState label="Opening your conversations…" />
        )}
      </View>
    );
  }

  const threads = AGENT_ORDER.map((id) => {
    const useEntryParams = today === entryDate && id === initialAgent;
    const savedSession = fresh && useEntryParams
      ? undefined
      : sessions.find((session) =>
          session.agent === id && localDateOf(session.created_at) === today,
        );

    return (
      <View
        key={id}
        style={{ width }}
        accessibilityElementsHidden={id !== activeAgent}
        importantForAccessibility={id === activeAgent ? "auto" : "no-hide-descendants"}
      >
        <CoachTabThread
          key={today}
          sessionId={savedSession?.id}
          initialAgent={id}
          initialMessage={useEntryParams ? q : undefined}
          localDate={today}
          richLanding
          visible={id === activeAgent}
        />
      </View>
    );
  });

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, gap: spacing.sm }}>
      <CoachHeader agent={activeAgent} selectAgent={selectAgent} onBack={onBack} scrollX={scrollX} pageWidth={width} />
      <Animated.ScrollView
        ref={pager}
        horizontal
        pagingEnabled
        directionalLockEnabled
        bounces={false}
        overScrollMode="never"
        removeClippedSubviews={false}
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentOffset={initialOffset}
        onScroll={onScroll}
        scrollEventThrottle={16}
      >
        {threads}
      </Animated.ScrollView>
    </View>
  );
}

/** A history refresh can suggest a session for a new pane, but cannot change an open one. */
function CoachTabThread({ sessionId, ...props }: ComponentProps<typeof CoachChat>) {
  const [initialSessionId] = useState(sessionId);
  return <CoachChat {...props} sessionId={initialSessionId} />;
}

/**
 * Resolves which chat the standalone Coach screen should show. Meals reuse one conversation
 * per day; General and Training start a new one on each entry.
 */
export function CoachChatEntry({
  agent,
  q,
  date,
  fresh,
  chatLanding,
  onBack,
}: CoachEntryParams & { chatLanding?: boolean }) {
  const initialAgent = getInitialAgent(agent);
  const today = useCurrentDate();
  const chatDate = date && date <= today ? date : today;
  const { sessions, loading } = useCoachSessions();

  const isDaily = initialAgent === "meal" && !fresh;
  const dailySession = useMemo(
    () =>
      isDaily
        ? sessions.find((s) => s.agent === "meal" && localDateOf(s.updated_at) === chatDate)
        : undefined,
    [isDaily, sessions, chatDate],
  );

  const [resolvedSessionId, setResolvedSessionId] = useState<string | undefined>(undefined);
  const [lookupSettled, setLookupSettled] = useState(false);
  const resolvedDateRef = useRef<string | null>(null);

  useEffect(() => {
    if (resolvedDateRef.current === chatDate || (isDaily && loading)) return;
    resolvedDateRef.current = chatDate;
    setResolvedSessionId(dailySession?.id);
    setLookupSettled(true);
  }, [chatDate, isDaily, loading, dailySession?.id]);

  if (isDaily && !lookupSettled) return <LoadingState label="Opening today's food log…" />;

  return (
    <CoachChat
      sessionId={resolvedSessionId}
      initialAgent={initialAgent}
      initialMessage={q}
      localDate={chatDate}
      chatLanding={chatLanding}
      onBack={onBack}
    />
  );
}

