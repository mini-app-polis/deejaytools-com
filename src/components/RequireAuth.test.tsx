// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

// Toggle Clerk auth state per test.
let signedIn = false;
vi.mock("@clerk/clerk-react", () => ({
  SignedIn: ({ children }: { children: React.ReactNode }) =>
    signedIn ? <>{children}</> : null,
  SignedOut: ({ children }: { children: React.ReactNode }) =>
    signedIn ? null : <>{children}</>,
}));

import { signInReturnPath } from "@/lib/signInReturn";
import RequireAuth from "./RequireAuth";

function Landing() {
  return (
    <>
      <p>landing page</p>
      <output data-testid="after-sign-in">{signInReturnPath(useLocation())}</output>
    </>
  );
}

function renderRoute(initialPath: string) {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <Routes>
        <Route
          path="/secret"
          element={
            <RequireAuth>
              <p>private content</p>
            </RequireAuth>
          }
        />
        <Route path="/" element={<Landing />} />
      </Routes>
    </MemoryRouter>
  );
}

describe("RequireAuth", () => {
  it("renders the wrapped children when the user is signed in", () => {
    signedIn = true;
    renderRoute("/secret");
    expect(screen.getByText("private content")).toBeInTheDocument();
  });

  it("redirects to '/' when the user is signed out", () => {
    signedIn = false;
    renderRoute("/secret");
    expect(screen.queryByText("private content")).toBeNull();
    expect(screen.getByText("landing page")).toBeInTheDocument();
  });

  it("has a sign-in from there open the page asked for, its selections included", () => {
    signedIn = false;
    renderRoute("/secret?event=the-open-2026&show=missing");
    expect(screen.getByTestId("after-sign-in")).toHaveTextContent("/secret?event=the-open-2026&show=missing");
  });

  it("has a sign-in go to My Content when no page was asked for", () => {
    signedIn = false;
    renderRoute("/");
    expect(screen.getByTestId("after-sign-in")).toHaveTextContent("/my-content");
  });
});
