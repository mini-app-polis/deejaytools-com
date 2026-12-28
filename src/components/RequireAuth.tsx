import { SignedIn, SignedOut } from "@clerk/clerk-react";
import { Navigate, useLocation } from "react-router-dom";
import { signInReturnState } from "@/lib/signInReturn";

/**
 * Gate around routes that require a signed-in Clerk user. Signed-out
 * visitors get redirected to the public landing page; signed-in users
 * see the wrapped content. Signing in from there opens the page they
 * asked for (lib/signInReturn).
 *
 * Pairs with AdminGuard, which is stricter (admin role required) and
 * which can be applied INSIDE this guard if a route needs both.
 */
export default function RequireAuth({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  return (
    <>
      <SignedOut>
        <Navigate to="/" replace state={signInReturnState(location)} />
      </SignedOut>
      <SignedIn>{children}</SignedIn>
    </>
  );
}
