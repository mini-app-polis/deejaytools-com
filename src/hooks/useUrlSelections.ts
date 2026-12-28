import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";

/**
 * What a page has selected (an event, a filter), kept in its URL's query so
 * the address bar can be shared, bookmarked and reloaded.
 *
 * `keys` are the query parameters, a constant list; "" is nothing selected
 * and leaves the parameter out. A URL naming any of them sets them all: one
 * it leaves out is back to nothing selected. A URL naming none (the page's
 * own nav link) keeps what was selected, and gets it written back in.
 * Changes replace the history entry, so Back leaves the page.
 *
 * Values come from whoever wrote the link: check one against the loaded
 * options before using it.
 *
 * `active: false` is for a section that stays mounted while another one is
 * shown: it keeps its selections, and neither reads nor writes the URL.
 */
export function useUrlSelections<K extends string>(
  keys: readonly K[],
  { active = true }: { active?: boolean } = {}
): [Record<K, string>, (patch: Partial<Record<K, string>>) => void] {
  const [params, setParams] = useSearchParams();
  const inUrl = Object.fromEntries(keys.map((k) => [k, (active && params.get(k)) || ""])) as Record<K, string>;
  const url = JSON.stringify(inUrl);
  const [values, setValues] = useState(inUrl);
  const [seen, setSeen] = useState(url);
  if (seen !== url) {
    setSeen(url);
    if (keys.some((k) => inUrl[k])) setValues(inUrl);
  }

  const wanted = JSON.stringify(values);
  // Runs again whenever the URL changes, so a write another component made at
  // the same moment, from the URL before this one, does not drop these.
  useEffect(() => {
    if (!active || wanted === url) return;
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const [key, value] of Object.entries(JSON.parse(wanted) as Record<string, string>)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }
        return next;
      },
      { replace: true }
    );
  }, [active, wanted, url, setParams]);

  const select = useCallback(
    (patch: Partial<Record<K, string>>) => setValues((current) => ({ ...current, ...patch })),
    []
  );
  return [values, select];
}
