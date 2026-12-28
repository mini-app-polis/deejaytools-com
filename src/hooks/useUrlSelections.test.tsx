// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { BrowserRouter, Link, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it } from "vitest";
import { useUrlSelections } from "./useUrlSelections";

const FIRST = ["event", "show"] as const;
const SECOND = ["pair"] as const;

function Section({ active = true }: { active?: boolean }) {
  const [values, select] = useUrlSelections(FIRST, { active });
  const [{ pair }, pick] = useUrlSelections(SECOND, { active });
  return (
    <div>
      <output data-testid="values">{`${values.event}|${values.show}|${pair}`}</output>
      <button onClick={() => select({ event: "a", show: "x" })}>set</button>
      <button onClick={() => select({ show: "" })}>clear show</button>
      <button
        onClick={() => {
          select({ event: "b" });
          pick({ pair: "p" });
        }}
      >
        both
      </button>
    </div>
  );
}

function Page() {
  const { pathname, search } = useLocation();
  return (
    <>
      <Section active={pathname === "/one"} />
      <Link to="/one">one</Link>
      <Link to="/one?event=z">one z</Link>
      <Link to="/two?event=other">two</Link>
      <output data-testid="search">{search}</output>
    </>
  );
}

/** In a BrowserRouter, as the app is: its URL updates land a render after the state's. */
function open(path: string) {
  window.history.replaceState(null, "", path);
  render(
    <BrowserRouter>
      <Routes>
        <Route path="*" element={<Page />} />
      </Routes>
    </BrowserRouter>
  );
}

const values = () => screen.getByTestId("values").textContent;
const search = () => screen.getByTestId("search").textContent;
const click = (name: string) => fireEvent.click(screen.getByText(name));

beforeEach(() => window.history.replaceState(null, "", "/"));

describe("useUrlSelections", () => {
  it("starts from the URL", () => {
    open("/one?event=a&pair=p");
    expect(values()).toBe("a||p");
  });

  it("writes selections to the URL, leaving out what is not selected and keeping other parameters", () => {
    open("/one?keep=1");
    click("set");
    expect(search()).toBe("?keep=1&event=a&show=x");
    click("clear show");
    expect(values()).toBe("a||");
    expect(search()).toBe("?keep=1&event=a");
  });

  it("replaces the history entry", () => {
    open("/one");
    const before = window.history.length;
    click("set");
    expect(window.history.length).toBe(before);
  });

  it("keeps the selections of two users of the URL changed at once", () => {
    open("/one");
    click("both");
    expect(values()).toBe("b||p");
    // Whichever was written last comes last.
    expect((search() ?? "").slice(1).split("&").sort()).toEqual(["event=b", "pair=p"]);
  });

  it("follows a link that names a selection, dropping the ones it leaves out", () => {
    open("/one?event=a&show=x");
    click("one z");
    expect(values()).toBe("z||");
    expect(search()).toBe("?event=z");
  });

  it("keeps its selections while hidden, away from the other section's URL, and writes them back", () => {
    open("/one");
    click("set");
    click("two");
    expect(values()).toBe("a|x|");
    expect(search()).toBe("?event=other");
    click("one");
    expect(values()).toBe("a|x|");
    expect(search()).toBe("?event=a&show=x");
  });
});
