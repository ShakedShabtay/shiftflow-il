"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchBundle } from "./db";
import { humanError } from "./format";
import type { Bundle } from "./types";

export function useWorkspace() {
  const [bundle, setBundle] = useState<Bundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setError(null);
      setBundle(await fetchBundle());
    } catch (caught) {
      setError(humanError(caught instanceof Error ? caught.message : "טעינת הנתונים נכשלה"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { bundle, loading, error, reload, setError };
}
