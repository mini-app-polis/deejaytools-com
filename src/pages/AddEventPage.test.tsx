// @vitest-environment jsdom
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiEventPurchase } from "@/schemas";
import { fx } from "@/test/fixtures";
import { renderWithQueryClient } from "@/test/render";

const { apiGet, apiPost, apiClient, leaveFor } = vi.hoisted(() => {
  const get = vi.fn();
  const post = vi.fn();
  return {
    apiGet: get,
    apiPost: post,
    apiClient: { get, post, patch: vi.fn(), put: vi.fn(), del: vi.fn(), postForm: vi.fn() },
    leaveFor: vi.fn(),
  };
});
vi.mock("@/api/client", () => ({ useApiClient: () => apiClient }));
vi.mock("@/lib/pageNavigation", () => ({ leaveFor, reloadPage: vi.fn(), goHome: vi.fn() }));

let signedIn = true;
vi.mock("@clerk/clerk-react", () => ({
  useAuth: () => ({ isLoaded: true, isSignedIn: signedIn, userId: signedIn ? "u1" : null }),
  SignInButton: ({ children, forceRedirectUrl, signUpForceRedirectUrl }: {
    children: React.ReactNode;
    forceRedirectUrl: string;
    signUpForceRedirectUrl: string;
  }) => (
    <div data-testid="sign-in" data-after={forceRedirectUrl} data-after-sign-up={signUpForceRedirectUrl}>
      {children}
    </div>
  ),
}));
vi.mock("@/hooks/useAuthMe", () => ({
  useAuthMe: () => ({ me: signedIn ? { id: "u1", role: "user" } : null, error: null, reload: vi.fn() }),
}));

import AddEventPage from "./AddEventPage";
import { CONFIRM_POLL_MS } from "@/components/addEvent/PurchaseStatus";

const CHECKOUT = "https://checkout.stripe.com/c/pay/cs_1";
let offer: unknown;
let purchases: ApiEventPurchase[];

function renderAt(path = "/add-event") {
  return renderWithQueryClient(
    <MemoryRouter initialEntries={[path]}>
      <AddEventPage />
    </MemoryRouter>
  );
}

const field = (name: string) => screen.getByLabelText(name);
const fill = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const payButton = () => screen.findByRole("button", { name: /Continue to pay/ });

beforeEach(() => {
  vi.clearAllMocks();
  signedIn = true;
  offer = { available: true, amount: 9900, currency: "usd" };
  purchases = [];
  apiGet.mockImplementation((path: string) => {
    if (path === "/v1/event-purchases/offer") {
      return offer instanceof Error ? Promise.reject(offer) : Promise.resolve(offer);
    }
    if (path === "/v1/event-purchases") return Promise.resolve(purchases);
    const found = purchases.find((p) => path === `/v1/event-purchases/${p.id}`);
    return found ? Promise.resolve(found) : Promise.reject(new Error("Purchase not found"));
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("AddEventPage — before buying", () => {
  it("says what an event gets and costs to anyone, and signs them in back to here", async () => {
    signedIn = false;
    renderAt();
    expect(screen.getByRole("heading", { name: "What your event gets" })).toBeInTheDocument();
    expect(await screen.findByText("$99")).toBeInTheDocument();
    expect(screen.getByTestId("sign-in")).toHaveAttribute("data-after", "/add-event");
    expect(screen.getByTestId("sign-in")).toHaveAttribute("data-after-sign-up", "/add-event");
    expect(screen.queryByLabelText("Event name")).toBeNull();
    expect(apiGet).not.toHaveBeenCalledWith("/v1/event-purchases", expect.anything());
  });

  it("keeps the purchase in the address through a sign-in", async () => {
    signedIn = false;
    renderAt("/add-event?purchase=pur-1");
    expect(await screen.findByTestId("sign-in")).toHaveAttribute("data-after", "/add-event?purchase=pur-1");
  });

  it.each([
    ["is unavailable", { available: false, amount: null, currency: null }],
    ["cannot be read", new Error("down")],
  ])("offers no form when the offer %s", async (_, answer) => {
    offer = answer;
    renderAt();
    expect(await screen.findByText(/can.t be added here right now/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Event name")).toBeNull();
    expect(screen.queryByTestId("sign-in")).toBeNull();
  });

  it("sends the details and goes to the payment page", async () => {
    apiPost.mockResolvedValue(fx.eventPurchase());
    renderAt();
    await payButton();
    fill("Event name", "  Summer Fling ");
    fill("First day", "2027-06-04");
    fill("Last day", "2027-06-06");
    fill("Timezone", "America/New_York");
    fireEvent.click(await payButton());
    await waitFor(() => expect(leaveFor).toHaveBeenCalledWith(CHECKOUT));
    expect(apiPost).toHaveBeenCalledWith("/v1/event-purchases", {
      name: "Summer Fling",
      start_date: "2027-06-04",
      end_date: "2027-06-06",
      timezone: "America/New_York",
    });
    expect(screen.getByRole("button", { name: /Opening the payment page/ })).toBeDisabled();

    // The browser's back button brings the page back as it was left.
    act(() => {
      window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
    });
    expect(await payButton()).toBeEnabled();
  });

  it("links the terms and the refund policy before paying, beside the form", async () => {
    renderAt();
    await payButton();
    for (const [name, to] of [["terms of sale", "/terms"], ["refund policy", "/refunds"]] as const) {
      const link = screen.getByRole("link", { name });
      expect(link).toHaveAttribute("href", to);
      expect(link).toHaveAttribute("target", "_blank");
    }
  });

  it("starts from the visitor's own timezone", async () => {
    renderAt();
    await payButton();
    expect(field("Timezone")).toHaveValue(Intl.DateTimeFormat().resolvedOptions().timeZone);
  });

  it("shows what is missing at its field and sends nothing", async () => {
    renderAt();
    fireEvent.click(await payButton());
    expect(await screen.findByText("Enter your event's name")).toBeInTheDocument();
    expect(screen.getByText("Choose the first day")).toBeInTheDocument();
    expect(screen.getByText("Choose the last day")).toBeInTheDocument();
    fill("Event name", "Fling");
    fill("First day", "2027-06-04");
    fill("Last day", "2027-06-01");
    fireEvent.click(await payButton());
    expect(await screen.findByText("The last day can't be before the first")).toBeInTheDocument();
    expect(field("Last day")).toHaveAttribute("aria-invalid", "true");
    expect(apiPost).not.toHaveBeenCalled();
  });

  it("says why a purchase was refused, and stays", async () => {
    purchases = [fx.eventPurchase()];
    apiPost.mockRejectedValue(new Error("Your last payment is still being confirmed."));
    renderAt();
    fireEvent.click(await payButton());
    expect(await screen.findByRole("alert")).toHaveTextContent("still being confirmed");
    expect(leaveFor).not.toHaveBeenCalled();
    expect(await payButton()).toBeEnabled();
  });
});

describe("AddEventPage — picking up an unpaid purchase", () => {
  it.each(["/add-event", "/add-event?purchase=pur-1&cancelled=1"])("keeps what was entered at %s", async (path) => {
    purchases = [fx.eventPurchase(), fx.eventPurchase({ id: "old", status: "expired", name: "Old" })];
    renderAt(path);
    expect(await screen.findByText(/haven.t finished paying/)).toBeInTheDocument();
    expect(field("Event name")).toHaveValue("Summer Fling");
    expect(field("First day")).toHaveValue("2027-06-04");
    expect(field("Last day")).toHaveValue("2027-06-06");
    expect(field("Timezone")).toHaveValue("America/New_York");
    expect(screen.getByRole("link", { name: "See how it stands" })).toHaveAttribute(
      "href",
      "/add-event?purchase=pur-1"
    );
  });
});

describe("AddEventPage — back from paying", () => {
  it("waits for the API to confirm, then links to managing the event", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    purchases = [fx.eventPurchase()];
    const { queryClient } = renderAt("/add-event?purchase=pur-1");
    const invalidate = vi.spyOn(queryClient, "invalidateQueries");
    expect(await screen.findByText("Confirming your payment…")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Set up your event" })).toBeNull();

    purchases = [fx.eventPurchase({ status: "paid", amount_paid: 9900, checkout_url: null, event_id: "ev-9" })];
    await act(() => vi.advanceTimersByTimeAsync(CONFIRM_POLL_MS));
    expect(await screen.findByRole("heading", { name: "Summer Fling is ready" })).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Set up your event" })).toHaveAttribute(
      "href",
      "/events/ev-9/manage"
    );
    // My events and the manage page know the new role without signing in again.
    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey?.[0])).toEqual(
      expect.arrayContaining(["auth.me", "events.list"])
    );

    // Settled: it stops asking.
    const asked = apiGet.mock.calls.length;
    await act(() => vi.advanceTimersByTimeAsync(CONFIRM_POLL_MS * 3));
    expect(apiGet.mock.calls.length).toBe(asked);
  });

  it("says so when confirming takes long", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    purchases = [fx.eventPurchase()];
    renderAt("/add-event?purchase=pur-1");
    await screen.findByText("Confirming your payment…");
    await act(() => vi.advanceTimersByTimeAsync(CONFIRM_POLL_MS * 21));
    expect(screen.getByText(/taking longer than usual/)).toBeInTheDocument();
  });

  it("still confirms a payment once nothing more is sold", async () => {
    offer = { available: false, amount: null, currency: null };
    purchases = [fx.eventPurchase({ status: "paid", event_id: "ev-9", checkout_url: null })];
    renderAt("/add-event?purchase=pur-1");
    expect(await screen.findByRole("link", { name: "Set up your event" })).toBeInTheDocument();
  });

  it.each([
    ["failed", /didn.t go through/],
    ["expired", /wasn.t paid in time/],
  ] as const)("offers another try with the same details after %s", async (status, text) => {
    purchases = [fx.eventPurchase({ status, checkout_url: null })];
    renderAt("/add-event?purchase=pur-1");
    expect(await screen.findByText(text)).toBeInTheDocument();
    await payButton();
    expect(field("Event name")).toHaveValue("Summer Fling");
  });

  it.each([
    [{ status: "refunded" as const }, /was refunded/],
    [{ status: "disputed" as const }, /is being disputed/],
    [{ status: "paid" as const, event_id: null }, /has been deleted since/],
  ])("says how it stands: %o", async (changes, text) => {
    purchases = [fx.eventPurchase({ checkout_url: null, ...changes })];
    renderAt("/add-event?purchase=pur-1");
    expect(await screen.findByRole("status")).toHaveTextContent(text);
    expect(screen.queryByRole("link", { name: "Set up your event" })).toBeNull();
  });

  it("says so when there is no such purchase", async () => {
    renderAt("/add-event?purchase=someone-elses");
    expect(await screen.findByRole("alert")).toHaveTextContent("Purchase not found");
  });
});
