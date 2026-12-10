/**
 * The AI detection choice an upload carries (api-deejaytools ADR-0019): the
 * file is sent to SH Labs for an informational AI check unless the box is
 * ticked. Chosen per upload, and again when an uploaded song is checked
 * again, which replaces it.
 */
export default function AiDetectionChoice({
  id,
  optOut,
  onChange,
}: {
  id: string;
  optOut: boolean;
  onChange: (optOut: boolean) => void;
}) {
  return (
    <div className="space-y-1 text-sm">
      <p className="text-muted-foreground">
        The file is sent to SH Labs for an AI check. Its result is shown for information only and never affects
        your song.
      </p>
      <label htmlFor={id} className="flex items-center gap-2 cursor-pointer select-none">
        <input
          id={id}
          type="checkbox"
          className="h-4 w-4"
          checked={optOut}
          onChange={(e) => onChange(e.target.checked)}
        />
        Don&apos;t send this file to SH Labs
      </label>
    </div>
  );
}

/** The form field the API reads the choice from. */
export function aiDetectionField(optOut: boolean): { ai_detection_opt_out: "true" | "false" } {
  return { ai_detection_opt_out: optOut ? "true" : "false" };
}
