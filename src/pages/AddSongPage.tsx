import { Link } from "react-router-dom";
import SongUploadForm from "@/components/SongUploadForm";
import SpecialUploadForm from "@/components/SpecialUploadForm";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useUrlSelections } from "@/hooks/useUrlSelections";

type PageMode = "upload_self" | "upload_managed" | "upload_special";

type ModeCardProps = {
  active: boolean;
  title: string;
  description: string;
  onClick: () => void;
};

function ModeCard({ active, title, description, onClick }: ModeCardProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        "rounded-lg border p-4 text-left transition-colors",
        active
          ? "border-primary bg-primary/5 ring-1 ring-primary"
          : "border-border bg-card hover:bg-muted/50",
      ].join(" ")}
    >
      <p className={`font-semibold text-sm ${active ? "text-primary" : ""}`}>{title}</p>
      <p className="text-xs text-muted-foreground mt-0.5">{description}</p>
    </button>
  );
}

const CHOICES = ["for"] as const;

export default function AddSongPage() {
  // In the URL, so instructions can link the right form: ?for=managed, ?for=special.
  const [{ for: asked }, choose] = useUrlSelections(CHOICES);
  const mode: PageMode = asked === "managed" ? "upload_managed" : asked === "special" ? "upload_special" : "upload_self";

  return (
    <div className="space-y-6">
      <div>
        <Button variant="ghost" size="sm" className="px-0 mb-2" asChild>
          <Link to="/my-content#songs">← Back to My Content</Link>
        </Button>
        <h1 className="page-title text-2xl">Add Song</h1>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <ModeCard
          active={mode === "upload_self"}
          title="Upload for myself"
          description="You're one of the dancers."
          onClick={() => choose({ for: "" })}
        />
        <ModeCard
          active={mode === "upload_managed"}
          title="Upload for a managed partnership"
          description="Upload on behalf of a partnership you manage."
          onClick={() => choose({ for: "managed" })}
        />
        <ModeCard
          active={mode === "upload_special"}
          title="Teams, Cabaret, Other"
          description="Teams, Cabaret, Exhibition & other special divisions."
          onClick={() => choose({ for: "special" })}
        />
      </div>

      {mode === "upload_self" && (
        <Card>
          <CardHeader>
            <CardTitle>Upload a song</CardTitle>
            <CardDescription>
              Select your audio file, fill in the details below, and hit Upload.
              The file should contain only your routine — no bow music or intro
              buffer; the DJ starts playback at 0:00.
            </CardDescription>
            <div className="pt-2">
              <Button asChild variant="outline" size="sm">
                <Link to="/how-it-works/submitting-music">File requirements</Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <SongUploadForm variant="self" />
          </CardContent>
        </Card>
      )}

      {mode === "upload_managed" && (
        <Card>
          <CardHeader>
            <CardTitle>Upload for a managed partnership</CardTitle>
            <CardDescription>
              Upload a song on behalf of a partnership you manage. The file should
              contain only the routine — no bow music or intro buffer; the DJ starts
              playback at 0:00.
            </CardDescription>
            <div className="pt-2">
              <Button asChild variant="outline" size="sm">
                <Link to="/how-it-works/submitting-music">File requirements</Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <SongUploadForm variant="managed" />
          </CardContent>
        </Card>
      )}

      {mode === "upload_special" && (
        <Card>
          <CardHeader>
            <CardTitle>Teams, Cabaret, Other</CardTitle>
            <CardDescription>
              For Teams, Cabaret, Exhibition, and other special divisions. The file
              should contain only your routine — no bow music or intro buffer.
            </CardDescription>
            <div className="pt-2">
              <Button asChild variant="outline" size="sm">
                <Link to="/how-it-works/submitting-music">File requirements</Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <SpecialUploadForm />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
