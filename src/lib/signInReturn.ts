import type { Location } from "react-router-dom";

/**
 * The page a signed-out visitor asked for, carried in the history state of
 * the redirect to `/`, so signing in there opens it: a shared link works for
 * someone who is not signed in yet. History state, not a query parameter:
 * only this app can set it, so a link cannot choose where a sign-in leads.
 */
export type SignInReturnState = { signInReturn: string };

/** The history state for a redirect to `/` from `location`, the page asked for. */
export function signInReturnState({ pathname, search, hash }: Location): SignInReturnState {
  return { signInReturn: `${pathname}${search}${hash}` };
}

/** Where to go after signing in from `location`: the page asked for, else My Content. */
export function signInReturnPath({ state }: Location): string {
  const path = (state as Partial<SignInReturnState> | null)?.signInReturn;
  return typeof path === "string" ? path : "/my-content";
}
