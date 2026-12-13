import { useEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import { Keyboard, View } from "react-native";
import { CoachChat } from "./CoachChat";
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

/** Keep one mounted chat per visited agent for the current local day. */
export function CoachTabChat({ agent, q, fresh, onBack }: Omit<CoachEntryParams, "date">) {
  const initialAgent = getInitialAgent(agent);
  const today = useCurrentDate();
  const [entryDate] = useState(today);
  const { sessions, hasLoaded, loading, error, refetch } = useCoachSessions();
  const [activeAgent, setActiveAgent] = useState(initialAgent);
  const [visitedAgents, setVisitedAgents] = useState<AgentId[]>([initialAgent]);

  const selectAgent = (next: AgentId) => {
    Keyboard.dismiss();
    setVisitedAgents((agents) => agents.includes(next) ? agents : [...agents, next]);
    setActiveAgent(next);
  };

  if (!hasLoaded) {
    return (
      <View style={{ flex: 1 }}>
        <ScreenHeader variant="detail" title="Coach" onBack={onBack} />
        {!loading && error ? (
          <ErrorState message={error} onRetry={refetch} />
        ) : (
          <LoadingState label="Opening your conversations…" />
        )}
      </View>
    );
  }

  return visitedAgents.map((id) => {
    const useEntryParams = today === entryDate && id === initialAgent;
    const savedSession = fresh && useEntryParams
      ? undefined
      : sessions.find((session) =>
          session.agent === id && localDateOf(session.created_at) === today,
        );

    return (
      <CoachTabThread
        key={`${id}-${today}`}
        sessionId={savedSession?.id}
        initialAgent={id}
        initialMessage={useEntryParams ? q : undefined}
        localDate={today}
        richLanding
        visible={id === activeAgent}
        onSelectAgent={selectAgent}
        onBack={onBack}
      />
    );
  });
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

