import { useCallback, useState } from "react";
import { useDailyLogsApi } from "../api/dailyLogs";
import type { BodyAnalysisWeightPoint } from "../api/types";
import { addDays } from "../utils/date";
import { useDataSyncOnFocus } from "./useDataSync";
import { useLatest } from "./useLatest";

export function useWeightHistory(today: string, rangeDays: number, enabled: boolean) {
  const api = useDailyLogsApi();
  const from = addDays(today, -(Math.max(rangeDays + 27, 56) - 1));
  const key = from + "/" + today;
  const [result, setResult] = useState<{
    key: string;
    points?: BodyAnalysisWeightPoint[];
    error?: boolean;
  }>();
  const { begin, isCurrent } = useLatest();
  const refetch = useCallback(async (force = false) => {
    const token = begin();
    if (!enabled) return;
    try {
      const rows = await api.getDailyLogsRange(from, today, force);
      if (!isCurrent(token)) return;
      const points = rows.flatMap(row => row.weight_kg == null ? [] : [{
        date: row.date,
        kg: Number(row.weight_kg),
        calories: null,
        protein_g: null,
      }]).sort((a, b) => a.date.localeCompare(b.date));
      setResult({ key, points });
    } catch {
      if (isCurrent(token)) setResult({ key, error: true });
    }
  }, [api, begin, enabled, from, isCurrent, key, today]);
  useDataSyncOnFocus(["daily"], refetch);
  const current = result?.key === key ? result : undefined;
  return { points: current?.points, error: current?.error, refetch };
}
