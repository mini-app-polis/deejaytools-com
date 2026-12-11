import { useEffect, useState } from "react";
import { endpoints } from "@/api/endpoints";
import { useEndpointQuery } from "@/api/queries";
import type { ApiSong } from "@/schemas";

/** How often the just-uploaded song is read again while its check runs. */
export const AUDIO_CHECK_POLL_MS = 3_000;
/** How long the form waits for the check before showing the dialog without it. */
export const AUDIO_CHECK_WAIT_MS = 120_000;

/** A song whose audio check has finished, either way. */
function checkSettled(song: ApiSong | undefined): boolean {
  const status = song?.audio_check?.status;
  return status === "checked" || status === "error";
}

/**
 * After a dancer's own upload: the song read again every few seconds until
 * the API has run its audio check (checked or error), or until the wait runs
 * out. The API checks the song whether or not anyone is waiting, so leaving
 * the page only stops the reads. `songId` null asks for nothing.
 */
export function useUploadAudioCheck(songId: string | null) {
  // The song whose wait ran out, so a new upload starts its own wait.
  const [timedOutFor, setTimedOutFor] = useState<string | null>(null);
  const timedOut = songId !== null && timedOutFor === songId;

  useEffect(() => {
    if (songId === null) return;
    const timer = setTimeout(() => setTimedOutFor(songId), AUDIO_CHECK_WAIT_MS);
    return () => clearTimeout(timer);
  }, [songId]);

  const query = useEndpointQuery(endpoints.songs.get, {
    params: { id: songId ?? "" },
    enabled: songId !== null && !timedOut,
    staleTime: 0,
    refetchInterval: (q) => (checkSettled(q.state.data) ? false : AUDIO_CHECK_POLL_MS),
  });
  const song = songId !== null ? (query.data ?? null) : null;
  const settled = checkSettled(song ?? undefined);
  return { song: settled ? song : null, settled, timedOut };
}
