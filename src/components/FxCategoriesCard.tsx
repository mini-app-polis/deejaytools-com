import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { FX_SELECT_CLASS } from "@/components/FxUploadForm";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { categoryTree } from "@/lib/fxMusic";
import { toastFirstError } from "@/lib/formErrors";
import type { ApiFxCategory } from "@/schemas";

type Props = {
  title: string;
  /** A small label beside the title ("Admin"). */
  badge?: string;
  /** What the categories are for, under the title. */
  intro?: string;
  categories: ApiFxCategory[];
  onCreate: (name: string, parentId: string | null) => Promise<unknown>;
  onRename: (id: string, name: string) => Promise<unknown>;
  onDelete: (id: string) => Promise<unknown>;
};

const failed = (err: unknown, fallback: string) => toast.error(err instanceof Error ? err.message : fallback);

const nameSchema = z.object({ name: z.string().trim().min(1, "Give it a name").max(60), parentId: z.string() });
type NameValues = z.input<typeof nameSchema>;

/**
 * Categories and their sub-categories (one level deep), to add, rename and
 * delete: the shared ones (admins) or one event's own (its managers). A
 * category with sub-categories or songs in it is not deleted.
 */
export default function FxCategoriesCard({ title, badge, intro, categories, onCreate, onRename, onDelete }: Props) {
  const tree = categoryTree(categories);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { register, handleSubmit, watch, reset } = useForm<NameValues>({
    resolver: zodResolver(nameSchema),
    defaultValues: { name: "", parentId: "" },
  });
  const name = watch("name");

  const add = async (values: NameValues) => {
    setBusy(true);
    try {
      await onCreate(values.name.trim(), values.parentId || null);
      reset({ name: "", parentId: values.parentId });
    } catch (err) {
      failed(err, "Couldn't add the category");
    } finally {
      setBusy(false);
    }
  };

  const drop = async (c: ApiFxCategory) => {
    setBusy(true);
    try {
      await onDelete(c.id);
    } catch (err) {
      failed(err, "Couldn't delete the category");
    } finally {
      setBusy(false);
    }
  };

  const row = (c: ApiFxCategory, hasSubs: boolean, sub: boolean) => (
    <div
      key={c.id}
      className={`flex flex-wrap items-center justify-between gap-3 rounded-lg bg-white/[0.06] px-4 py-2 text-sm ${sub ? "ml-6" : ""}`}
    >
      {renaming === c.id ? (
        <RenameForm category={c} onRename={onRename} onDone={() => setRenaming(null)} />
      ) : (
        <>
          <span>
            <span className="font-medium">{c.name}</span>{" "}
            <span className="text-muted-foreground">
              {c.song_count} song{c.song_count === 1 ? "" : "s"}
            </span>
          </span>
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={() => setRenaming(c.id)}>
              Rename
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="text-destructive hover:text-destructive"
              disabled={c.song_count > 0 || hasSubs || busy}
              title={
                hasSubs ? "Delete its sub-categories first" : c.song_count > 0 ? "Move or remove its songs first" : undefined
              }
              onClick={() => void drop(c)}
            >
              Delete
            </Button>
          </div>
        </>
      )}
    </div>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {title} {badge && <Badge variant="secondary">{badge}</Badge>}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {intro && <p className="text-sm text-muted-foreground">{intro}</p>}
        {tree.map(({ category, subs }) => (
          <div key={category.id} className="space-y-2">
            {row(category, subs.length > 0, false)}
            {subs.map((s) => row(s, false, true))}
          </div>
        ))}
        <form
          className="flex max-w-xl flex-wrap gap-2"
          onSubmit={(e) => void handleSubmit(add, toastFirstError)(e)}
        >
          <Input
            aria-label="New category"
            placeholder="New category"
            maxLength={60}
            className="min-w-40 flex-1"
            {...register("name")}
          />
          <select aria-label="Under" className={`${FX_SELECT_CLASS} max-w-56`} {...register("parentId")}>
            <option value="">Top level</option>
            {tree.map(({ category }) => (
              <option key={category.id} value={category.id}>
                Under {category.name}
              </option>
            ))}
          </select>
          <Button type="submit" disabled={busy || !name.trim()}>
            Add
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function RenameForm({
  category,
  onRename,
  onDone,
}: {
  category: ApiFxCategory;
  onRename: Props["onRename"];
  onDone: () => void;
}) {
  const { register, handleSubmit, watch, formState } = useForm<NameValues>({
    resolver: zodResolver(nameSchema),
    defaultValues: { name: category.name, parentId: "" },
  });
  const name = watch("name");

  const save = async (values: NameValues) => {
    try {
      await onRename(category.id, values.name.trim());
      onDone();
    } catch (err) {
      failed(err, "Couldn't rename the category");
    }
  };

  return (
    <form className="flex flex-1 gap-2" onSubmit={(e) => void handleSubmit(save, toastFirstError)(e)}>
      <Input aria-label={`New name for ${category.name}`} maxLength={60} {...register("name")} />
      <Button type="submit" size="sm" disabled={formState.isSubmitting || !name.trim()}>
        Save
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={onDone}>
        Cancel
      </Button>
    </form>
  );
}
