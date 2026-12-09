/** The timezones an event can be given, grouped as they are listed. */
const GROUPS: readonly { label: string; zones: readonly (readonly [zone: string, name: string])[] }[] = [
  {
    label: "United States",
    zones: [
      ["America/New_York", "Eastern — New York / Miami"],
      ["America/Chicago", "Central — Chicago / Dallas"],
      ["America/Denver", "Mountain — Denver / Salt Lake City"],
      ["America/Phoenix", "Mountain (no DST) — Phoenix"],
      ["America/Los_Angeles", "Pacific — Los Angeles / Seattle"],
      ["America/Anchorage", "Alaska — Anchorage"],
      ["Pacific/Honolulu", "Hawaii — Honolulu"],
    ],
  },
  {
    label: "Canada",
    zones: [
      ["America/Toronto", "Eastern — Toronto"],
      ["America/Winnipeg", "Central — Winnipeg"],
      ["America/Edmonton", "Mountain — Edmonton"],
      ["America/Vancouver", "Pacific — Vancouver"],
    ],
  },
  {
    label: "Europe",
    zones: [
      ["Europe/London", "London / Dublin"],
      ["Europe/Paris", "Central European — Paris / Berlin"],
      ["Europe/Helsinki", "Eastern European — Helsinki / Kyiv"],
    ],
  },
  {
    label: "Asia / Pacific",
    zones: [
      ["Asia/Tokyo", "Tokyo / Osaka"],
      ["Asia/Seoul", "Seoul"],
      ["Asia/Shanghai", "Shanghai / Beijing"],
      ["Asia/Singapore", "Singapore / Kuala Lumpur"],
      ["Australia/Sydney", "Sydney / Melbourne"],
      ["Pacific/Auckland", "Auckland"],
    ],
  },
];

/**
 * An event's timezones as a <select>'s options. `value` is the select's own: a
 * zone that is not listed is added, so it is shown and kept rather than
 * replaced by the first one.
 */
export default function TimezoneOptions({ value }: { value: string }) {
  const listed = GROUPS.some((g) => g.zones.some(([zone]) => zone === value));
  return (
    <>
      {!listed && <option value={value}>{value}</option>}
      {GROUPS.map((g) => (
        <optgroup key={g.label} label={g.label}>
          {g.zones.map(([zone, name]) => (
            <option key={zone} value={zone}>
              {name}
            </option>
          ))}
        </optgroup>
      ))}
    </>
  );
}
