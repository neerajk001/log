import { router, useLocalSearchParams } from "expo-router";
import { CoachTabChat } from "../../src/components/coach/CoachChatEntry";

export default function CoachTabScreen() {
  const { agent, q, fresh } = useLocalSearchParams<{
    agent?: string;
    q?: string;
    fresh?: string;
  }>();

  return (
    <CoachTabChat
      key={`${agent ?? "general"}-${q ?? ""}-${fresh ?? ""}`}
      agent={agent}
      q={q}
      fresh={fresh}
      onBack={() => router.navigate("/(tabs)/today" as never)}
    />
  );
}
