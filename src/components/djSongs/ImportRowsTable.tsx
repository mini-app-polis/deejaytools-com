import { useState } from "react";
import { ContestTypeChoice, DivisionChoice, HeatInput, RoundChoice } from "@/components/djSongs/ContestPicker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NO_CONTEST, OTHER, fillDown, setKept, type ContestChoice, type ImportRow } from "@/lib/djSongs";
import { cn } from "@/lib/utils";

/**
 * The songs read from a list, to check and fix before importing: each row
 * has the song and what it is for. The heading sets a contest type, division,
 * round or heat for every ticked row, and Fill down gives every row below what that
 * one is for, so a run of songs for one heat is set once.
 */
export function ImportRowsTable({
  rows,
  onChange,
}: {
  rows: readonly ImportRow[];
  onChange: (update: (rows: ImportRow[]) => ImportRow[]) => void;
}) {
  const setRow = (key: string, change: Partial<ImportRow>) =>
    onChange((current) => current.map((r) => (r.key === key ? { ...r, ...change } : r)));

  // What the heading holds is only what is being typed: a pick is applied and
  // the control is ready for the next, a name under Other stays as it is typed.
  const [all, setAll] = useState(NO_CONTEST);
  const [allHeat, setAllHeat] = useState("");
  const setContestType = ({ contestType, otherContestType }: ContestChoice) => {
    const other = contestType === OTHER;
    setAll((a) => ({ ...a, contestType: other ? OTHER : "", otherContestType: other ? otherContestType : "" }));
    if (contestType) onChange((rows) => setKept(rows, (r) => ({ contest: { ...r.contest, contestType, otherContestType } })));
  };
  const setDivision = ({ division, otherDivision }: ContestChoice) => {
    const other = division === OTHER;
    setAll((a) => ({ ...a, division: other ? OTHER : "", otherDivision: other ? otherDivision : "" }));
    if (division) onChange((rows) => setKept(rows, (r) => ({ contest: { ...r.contest, division, otherDivision } })));
  };
  const setRound = (round: ImportRow["round"]) => {
    if (round) onChange((rows) => setKept(rows, () => ({ round, roundFromHeading: false })));
  };
  const setHeat = (heat: string) => {
    setAllHeat(heat);
    onChange((rows) => setKept(rows, () => ({ heat, heatFromHeading: false })));
  };
  const ticked = rows.filter((r) => !r.dropped).length;

  return (
    <div className="max-h-[32rem] overflow-auto rounded-md border">
      <table className="w-full min-w-[68rem] text-left text-xs">
        {/* Stays in view as the songs scroll: which column is which is what Swap is judged by. */}
        <thead className="sticky top-0 z-10 bg-card">
          <tr className="border-b">
            <th className="p-1">Keep</th>
            <th className="p-1">Title</th>
            <th className="p-1">Artist</th>
            <th className="w-32 p-1">Remix</th>
            <th className="w-32 p-1">Contest type</th>
            <th className="w-36 p-1">Division</th>
            <th className="w-32 p-1">Round</th>
            <th className="w-16 p-1">Heat</th>
            <th className="p-1">
              <span className="sr-only">Fill down</span>
            </th>
          </tr>
          <tr className="border-b align-top">
            <td className="p-1 pt-4 text-center">
              <input
                type="checkbox"
                aria-label="Keep every song"
                checked={ticked === rows.length}
                ref={(box) => {
                  if (box) box.indeterminate = ticked > 0 && ticked < rows.length;
                }}
                onChange={(e) => {
                  const dropped = !e.target.checked;
                  onChange((rows) => rows.map((r) => ({ ...r, dropped })));
                }}
              />
            </td>
            <td colSpan={3} className="p-1 pt-4 text-right text-muted-foreground">
              Set for every ticked song ({ticked}):
            </td>
            <td className="p-1">
              <ContestTypeChoice inTable forAll value={all} onChange={setContestType} />
            </td>
            <td className="p-1">
              <DivisionChoice inTable forAll value={all} onChange={setDivision} />
            </td>
            <td className="p-1">
              <RoundChoice inTable forAll value="" onChange={setRound} />
            </td>
            <td className="p-1">
              <HeatInput inTable forAll value={allHeat} onChange={setHeat} />
            </td>
            <td />
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.key} className={cn("border-b align-top", r.dropped && "opacity-50")}>
              <td className="p-1 pt-4 text-center">
                <input
                  type="checkbox"
                  aria-label={`Keep ${r.title}`}
                  checked={!r.dropped}
                  onChange={(e) => setRow(r.key, { dropped: !e.target.checked })}
                />
              </td>
              <td className="p-1">
                <Input aria-label="Title" value={r.title} onChange={(e) => setRow(r.key, { title: e.target.value })} />
              </td>
              <td className="p-1">
                <Input aria-label="Artist" value={r.artist} onChange={(e) => setRow(r.key, { artist: e.target.value })} />
              </td>
              <td className="p-1">
                <Input aria-label="Remix" value={r.remix} onChange={(e) => setRow(r.key, { remix: e.target.value })} />
              </td>
              <td className="p-1">
                <ContestTypeChoice inTable value={r.contest} onChange={(contest) => setRow(r.key, { contest })} />
              </td>
              <td className="p-1">
                <DivisionChoice inTable value={r.contest} onChange={(contest) => setRow(r.key, { contest })} />
              </td>
              <td className="p-1">
                <RoundChoice inTable value={r.round} onChange={(round) => setRow(r.key, { round })} />
              </td>
              <td className="p-1">
                <HeatInput inTable value={r.heat} onChange={(heat) => setRow(r.key, { heat })} />
              </td>
              <td className="p-1 pt-2">
                {i < rows.length - 1 && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="whitespace-nowrap"
                    aria-label={`Fill down from ${r.title}`}
                    onClick={() => onChange((current) => fillDown(current, r.key))}
                  >
                    Fill down
                  </Button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
