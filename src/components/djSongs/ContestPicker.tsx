import { useId } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  CONTEST_TYPES,
  DIVISIONS,
  OTHER,
  contestList,
  divisionOptional,
  heatDigits,
  type ContestChoice,
} from "@/lib/djSongs";
import { FIELD_INPUT_CLASS } from "@/lib/formFields";
import { cn } from "@/lib/utils";

/**
 * What a song is for: the contest type and the division, each from the usual
 * ones or Other with a box to name it, and the heat's number. A contest named
 * under Other (a showcase, say) may have no division; a heat is always
 * optional.
 */
export function ContestPicker({
  value,
  onChange,
  heat,
  onHeat,
}: {
  value: ContestChoice;
  onChange: (v: ContestChoice) => void;
  heat: string;
  onHeat: (v: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      <div className="w-full sm:w-48">
        <ContestTypeChoice value={value} onChange={onChange} />
      </div>
      <div className="w-full sm:w-48">
        <DivisionChoice value={value} onChange={onChange} />
      </div>
      <div className="w-20">
        <HeatInput value={heat} onChange={onHeat} />
      </div>
    </div>
  );
}

interface PartProps {
  value: ContestChoice;
  onChange: (v: ContestChoice) => void;
  /** In a table, whose headings label the column: no label of its own, and marked while it is missing. */
  inTable?: boolean;
}

export function ContestTypeChoice({ value, onChange, inTable = false }: PartProps) {
  return (
    <Choice
      label="Contest type"
      options={CONTEST_TYPES}
      empty="Choose"
      otherLabel="Contest type name"
      value={value.contestType}
      other={value.otherContestType}
      onChange={(contestType) => onChange({ ...value, contestType })}
      onOther={(otherContestType) => onChange({ ...value, otherContestType })}
      inTable={inTable}
      missing={!contestList({ ...value, division: DIVISIONS[0] })}
    />
  );
}

export function DivisionChoice({ value, onChange, inTable = false }: PartProps) {
  return (
    <Choice
      label="Division"
      options={DIVISIONS}
      empty={divisionOptional(value) ? "None" : "Choose"}
      otherLabel="Division name"
      value={value.division}
      other={value.otherDivision}
      onChange={(division) => onChange({ ...value, division })}
      onOther={(otherDivision) => onChange({ ...value, otherDivision })}
      inTable={inTable}
      missing={value.division === OTHER ? !value.otherDivision.trim() : !value.division && !divisionOptional(value)}
    />
  );
}

export function HeatInput({
  value,
  onChange,
  inTable = false,
}: {
  value: string;
  onChange: (v: string) => void;
  inTable?: boolean;
}) {
  const id = useId();
  return (
    <div className="space-y-1">
      {!inTable && <Label htmlFor={id}>Heat</Label>}
      <Input
        id={id}
        aria-label={inTable ? "Heat" : undefined}
        inputMode="numeric"
        value={value}
        onChange={(e) => onChange(heatDigits(e.target.value))}
      />
    </div>
  );
}

function Choice({
  label,
  options,
  empty,
  otherLabel,
  value,
  other,
  onChange,
  onOther,
  inTable,
  missing,
}: {
  label: string;
  options: readonly string[];
  empty: string;
  otherLabel: string;
  value: string;
  other: string;
  onChange: (v: string) => void;
  onOther: (v: string) => void;
  inTable: boolean;
  missing: boolean;
}) {
  const id = useId();
  const marked = inTable && missing;
  return (
    <div className="space-y-1">
      {!inTable && <Label htmlFor={id}>{label}</Label>}
      <select
        id={id}
        aria-label={inTable ? label : undefined}
        aria-invalid={marked || undefined}
        className={cn(FIELD_INPUT_CLASS, "h-10", inTable && "px-2", marked && "border-destructive")}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{empty}</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
        <option value={OTHER}>Other</option>
      </select>
      {value === OTHER && (
        <Input
          aria-label={otherLabel}
          placeholder="Name"
          maxLength={90}
          value={other}
          onChange={(e) => onOther(e.target.value)}
        />
      )}
    </div>
  );
}
