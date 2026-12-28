import { useMemo } from "react";
import { endpoints } from "@/api/endpoints";
import { useEndpointQuery } from "@/api/queries";
import QueryError from "@/components/QueryError";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useUrlSelections } from "@/hooks/useUrlSelections";
import { MATCH_LEVEL_LABELS, MATCH_STYLES, ROUND_LABELS, contestText, divisionsOf, djsOf, listText, matchRows, sharedRounds, songText, type MatchRow } from "@/lib/djSongs";
import { cn } from "@/lib/utils";
import type { ApiEvent, ApiEventDjSongs } from "@/schemas";

const ALL = "__all__";
const FILTERS = ["dj", "contest"] as const;

type Entry = ApiEventDjSongs["entries"][number];

/**
 * All DJ songs (Music Reporting, event managers and admins): every DJ's
 * planned songs at the event, filterable by DJ and contest, and the songs
 * more than one DJ has, and those one DJ has planned twice, with who has each
 * and for which contest: certain, likely and possible matches; and the rounds
 * more than one DJ has songs for. Read only:
 * each person changes only their own list (My DJ songs).
 */
export default function AllDjSongsSection({ event }: { event: ApiEvent }) {
  const query = useEndpointQuery(endpoints.events.allDjSongs, { params: { id: event.id } });
  const [filters, setFilters] = useUrlSelections(FILTERS);
  const data = query.data;
  const djs = useMemo(() => (data ? djsOf(data) : []), [data]);
  const divisions = useMemo(() => (data ? divisionsOf(data.entries) : []), [data]);
  const dj = djs.some((d) => d.id === filters.dj) ? filters.dj : ALL;
  const division = divisions.includes(filters.contest) ? filters.contest : ALL;

  if (query.error && !data) {
    return <QueryError what="the DJ songs" error={query.error} onRetry={() => void query.refetch()} />;
  }
  if (!data) return <Skeleton className="h-40 w-full" />;

  const keep = (e: Entry) =>
    (dj === ALL || e.dj.id === dj) && (division === ALL || e.division.toLocaleLowerCase() === division.toLocaleLowerCase());
  const entries = data.entries.filter(keep);
  const matches = matchRows(data, "matches", keep);
  const repeats = matchRows(data, "own_matches", keep);
  const shared = sharedRounds(data, keep);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-4">
        <div className="w-60 space-y-1">
          <Label htmlFor="all-dj-songs-dj">DJ</Label>
          <Select value={dj} onValueChange={(v) => setFilters({ dj: v === ALL ? "" : v })}>
            <SelectTrigger id="all-dj-songs-dj">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Every DJ</SelectItem>
              {djs.map((d) => (
                <SelectItem key={d.id} value={d.id}>
                  {d.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="w-60 space-y-1">
          <Label htmlFor="all-dj-songs-division">Contest</Label>
          <Select value={division} onValueChange={(v) => setFilters({ contest: v === ALL ? "" : v })}>
            <SelectTrigger id="all-dj-songs-division">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Every contest</SelectItem>
              {divisions.map((d) => (
                <SelectItem key={d} value={d}>
                  {d}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <MatchesCard title="Songs more than one DJ has" none="No songs in common." label="Matches across DJs" matches={matches} />
      <MatchesCard
        title="Songs one DJ has planned twice"
        none="No DJ has the same song twice."
        label="Repeats on one DJ's lists"
        matches={repeats}
      />
      <Card>
        <CardHeader>
          <CardTitle>{`Rounds more than one DJ has songs for (${shared.length})`}</CardTitle>
        </CardHeader>
        <CardContent>
          {shared.length === 0 ? (
            <p className="text-sm text-muted-foreground">No round has songs from more than one DJ.</p>
          ) : (
            <ul className="divide-y rounded-md border text-sm" aria-label="Shared rounds">
              {shared.map((r) => (
                <li key={r.name} className="p-2">
                  {r.name} <span className="text-muted-foreground">— {r.djs.join(", ")}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Every song ({entries.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {entries.length === 0 ? (
            <p className="text-sm text-muted-foreground">No DJ has added songs for this event yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b">
                    <th className="p-1">DJ</th>
                    <th className="p-1">Contest</th>
                    <th className="p-1">Round</th>
                    <th className="p-1">Heat</th>
                    <th className="p-1">Song</th>
                  </tr>
                </thead>
                <tbody>
                  {entries.map((e) => (
                    <tr key={e.id} className="border-b">
                      <td className="p-1">{e.dj.name}</td>
                      <td className="p-1">
                        {listText({ division: e.division, level: e.level, contestType: e.contest_type })}
                      </td>
                      <td className="p-1">{e.round ? ROUND_LABELS[e.round] : ""}</td>
                      <td className="p-1">{e.heat ?? ""}</td>
                      <td className="p-1">{songText(e)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/** Pairs of songs that may be the same, each with whose it is and what it is for. */
function MatchesCard({ title, none, label, matches }: { title: string; none: string; label: string; matches: MatchRow[] }) {
  const where = (e: Entry) => `${e.dj.name} · ${contestText(e)}`;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{`${title} (${matches.length})`}</CardTitle>
      </CardHeader>
      <CardContent>
        {matches.length === 0 ? (
          <p className="text-sm text-muted-foreground">{none}</p>
        ) : (
          <ul className="divide-y rounded-md border text-sm" aria-label={label}>
            {matches.map((m) => (
              <li key={`${m.a.id}-${m.b.id}`} className={cn("space-y-1 p-2", MATCH_STYLES[m.level].row)}>
                <Badge {...MATCH_STYLES[m.level].badge}>{MATCH_LEVEL_LABELS[m.level]}</Badge>
                {[m.a, m.b].map((e) => (
                  <div key={e.id}>
                    {songText(e)} <span className="text-muted-foreground">— {where(e)}</span>
                  </div>
                ))}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
