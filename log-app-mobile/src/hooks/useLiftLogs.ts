import { useCallback, useEffect, useRef, useState } from "react";
import { useFocusEffect } from "expo-router";
import * as Crypto from "expo-crypto";
import { useLiftLogsApi } from "../api/liftLogs";
import { useDataSync } from "./useDataSync";
import type { LiftLog, LiftLogCreate } from "../api/types";

export function useLiftLogs(date: string) {
  const api = useLiftLogsApi();
  const [entries, setEntries] = useState<LiftLog[]>([]);
  const entriesRef = useRef<LiftLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [pendingIds, setPendingIds] = useState<Set<string>>(new Set());
  const pendingIdsRef = useRef<Set<string>>(new Set());
  const inFlightRef = useRef<Map<string, Promise<LiftLog>>>(new Map());
  // Protect local changes made during the latest GET, including completed writes.
  const protectedIds = useRef(new Set<string>());
  const deleting = useRef(new Set<string>());
  const loadSequenceRef = useRef(0);
  const dateRef = useRef(date);

  useEffect(() => {
    // Date switch: don't show or merge another day's sets.
    ++loadSequenceRef.current;
    dateRef.current = date;
    entriesRef.current = [];
    pendingIdsRef.current = new Set();
    setEntries([]);
    setPendingIds(new Set());
    setLoading(true);
    setLoadError(null);
    setMutationError(null);
  }, [date]);

  const applyEntries = useCallback((next: LiftLog[] | ((current: LiftLog[]) => LiftLog[])) => {
    const value = typeof next === "function" ? next(entriesRef.current) : next;
    entriesRef.current = value;
    setEntries(value);
  }, []);

  const setPending = useCallback((id: string, pending: boolean) => {
    const next = new Set(pendingIdsRef.current);
    if (pending) next.add(id);
    else next.delete(id);
    pendingIdsRef.current = next;
    setPendingIds(next);
  }, []);

  const load = useCallback(async () => {
    const sequence = ++loadSequenceRef.current;
    const protectedAtLoad = new Set([...pendingIdsRef.current, ...deleting.current]);
    protectedIds.current = protectedAtLoad;
    setLoading(true);
    setLoadError(null);
    try {
      const fetched = await api.getLiftLogsRange(date, date);
      if (sequence !== loadSequenceRef.current) return;
      const local = entriesRef.current.filter(entry => protectedAtLoad.has(entry.id));
      applyEntries([...local, ...fetched.filter(entry => !protectedAtLoad.has(entry.id))]);
    } catch (err) {
      if (sequence !== loadSequenceRef.current) return;
      setLoadError(err instanceof Error ? err.message : "Failed to load lifts");
    } finally {
      if (sequence === loadSequenceRef.current) setLoading(false);
    }
  }, [api, applyEntries, date]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // A set logged elsewhere (history delete, coach proposal) re-reads this range.
  useDataSync(["lift"], load);

  const addEntry = useCallback(
    async (data: LiftLogCreate): Promise<LiftLog> => {
      const id = data.id ?? Crypto.randomUUID();
      const existingRequest = inFlightRef.current.get(id);
      if (existingRequest) return existingRequest;

      const requestData: LiftLogCreate = { ...data, id };
      const requestDate = requestData.date;
      const alreadyPresent = entriesRef.current.some((entry) => entry.id === id);
      setMutationError(null);
      if (dateRef.current === requestDate) {
        protectedIds.current.add(id);
        setPending(id, true);
      }
      if (dateRef.current === requestDate && !alreadyPresent) {
        applyEntries((current) => [
          {
            id,
            date: requestData.date,
            exercise_name: requestData.exercise_name,
            weight_kg: requestData.weight_kg ?? null,
            reps: requestData.reps,
            plate_position: requestData.plate_position ?? null,
            plate_increment: requestData.plate_increment ?? null,
            plate_unit: requestData.plate_unit ?? null,
            plan_day_id: requestData.plan_day_id ?? null,
          },
          ...current,
        ]);
      }

      if (__DEV__) {
        console.log("[lift] -> POST /api/logs/lift", requestData);
      }

      const request = api
        .createLiftLog(requestData)
        .then((saved) => {
          if (__DEV__) console.log("[lift] <- saved", saved);
          if (dateRef.current === requestDate) {
            applyEntries((current) => {
              const exists = current.some((entry) => entry.id === id);
              return exists
                ? current.map((entry) => (entry.id === id ? saved : entry))
                : [saved, ...current];
            });
          }
          return saved;
        })
        .catch((err) => {
          if (__DEV__) {
            console.warn("[lift] x save failed", id, err instanceof Error ? err.message : err);
          }
          if (dateRef.current === requestDate) {
            if (!alreadyPresent) {
              applyEntries((current) => current.filter((entry) => entry.id !== id));
            }
            setMutationError(err instanceof Error ? err.message : "Failed to save lift");
          }
          throw err;
        })
        .finally(() => {
          inFlightRef.current.delete(id);
          if (dateRef.current === requestDate) setPending(id, false);
        });

      inFlightRef.current.set(id, request);
      return request;
    },
    [api, applyEntries, setPending],
  );

  const deleteEntry = useCallback(
    async (id: string) => {
      const before = entriesRef.current;
      const index = before.findIndex(entry => entry.id === id);
      if (index < 0 || pendingIdsRef.current.has(id) || deleting.current.has(id)) return false;
      const removed = before[index];
      deleting.current.add(id);
      protectedIds.current.add(id);
      applyEntries(before.filter(entry => entry.id !== id));
      setMutationError(null);
      try {
        await api.deleteLiftLog(id);
        return true;
      } catch (err) {
        if (removed.date === dateRef.current) {
          applyEntries(current => current.some(entry => entry.id === id) ? current :
            [...current.slice(0, index), removed, ...current.slice(index)]);
          setMutationError(err instanceof Error ? err.message : "Failed to delete set");
        }
        throw err;
      } finally {
        deleting.current.delete(id);
      }
    },
    [api, applyEntries],
  );

  const clearMutationError = useCallback(() => setMutationError(null), []);

  return {
    entries,
    loading,
    error: loadError ?? mutationError,
    loadError,
    mutationError,
    pendingIds,
    addEntry,
    deleteEntry,
    clearMutationError,
    refetch: load,
  };
}
