import { useId } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CONTEST_TYPES, DIVISIONS, OTHER, divisionOptional, type ContestChoice } from "@/lib/djSongs";
import { FIELD_INPUT_CLASS } from "@/lib/formFields";

/**
 * What a list of songs is for: the contest type and the division, each from
 * the usual ones or Other with a box to name it. A contest named under Other
 * (a showcase, say) may have no division.
 */
export function ContestPicker({ value, onChange }: { value: ContestChoice; onChange: (v: ContestChoice) => void }) {
  return (
    <div className="flex flex-wrap gap-4">
      <Choice
        label="Contest type"
        options={CONTEST_TYPES}
        empty="Choose a contest type"
        otherLabel="Contest type name"
        value={value.contestType}
        other={value.otherContestType}
        onChange={(contestType) => onChange({ ...value, contestType })}
        onOther={(otherContestType) => onChange({ ...value, otherContestType })}
      />
      <Choice
        label="Division"
        options={DIVISIONS}
        empty={divisionOptional(value) ? "No division" : "Choose a division"}
        otherLabel="Division name"
        value={value.division}
        other={value.otherDivision}
        onChange={(division) => onChange({ ...value, division })}
        onOther={(otherDivision) => onChange({ ...value, otherDivision })}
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
}: {
  label: string;
  options: readonly string[];
  empty: string;
  otherLabel: string;
  value: string;
  other: string;
  onChange: (v: string) => void;
  onOther: (v: string) => void;
}) {
  const id = useId();
  return (
    <div className="w-full space-y-1 sm:w-60">
      <Label htmlFor={id}>{label}</Label>
      <select id={id} className={FIELD_INPUT_CLASS} value={value} onChange={(e) => onChange(e.target.value)}>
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
          placeholder={otherLabel}
          maxLength={90}
          value={other}
          onChange={(e) => onOther(e.target.value)}
        />
      )}
    </div>
  );
}
