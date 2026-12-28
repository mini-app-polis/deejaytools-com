import { Navigate, useLocation, useParams } from "react-router-dom";
import AuthMeError from "@/components/AuthMeError";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuthMe } from "@/hooks/useAuthMe";
import { holdsEventRole } from "@/lib/eventRoles";
import { signInReturnState } from "@/lib/signInReturn";
import type { EventStaffRole } from "@/schemas";

/**
 * Gate around a per-event staff portal. Renders the route only when the
 * caller holds `role`, or a role that covers it (lib/eventRoles), on the event in the `:eventId`
 * path segment, or is an admin, who may open any event's portals to see
 * them as that role would; anyone else is sent to the landing page, as
 * AdminGuard does.
 *
 * This only decides what the app shows. The API authorizes every call the
 * portal makes on its own, against the same event.
 */
export default function EventRoleGuard({
  role,
  children,
}: {
  role: EventStaffRole;
  children: React.ReactNode;
}) {
  const { eventId } = useParams<{ eventId: string }>();
  const location = useLocation();
  const { me, loading, isAdmin, eventRoles, error, reload } = useAuthMe();

  if (loading) {
    return (
      <div className="p-6 space-y-2">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-32 w-full max-w-lg" />
      </div>
    );
  }

  if (!me && error) {
    return <AuthMeError message={error} onRetry={() => void reload()} />;
  }

  if (!me || !eventId || !(isAdmin || holdsEventRole(eventRoles, eventId, role))) {
    // Signed out: signing in from there opens the page asked for.
    return <Navigate to="/" replace state={me ? undefined : signInReturnState(location)} />;
  }

  return <>{children}</>;
}
