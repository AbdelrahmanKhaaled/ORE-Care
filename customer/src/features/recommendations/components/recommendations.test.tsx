import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useAuthStore } from "@/stores/auth.store";
import { page, product, productDetail } from "@/test/catalog-fixtures";
import { section, sections } from "@/test/recommendation-fixtures";
import { questionnaire } from "@/test/skin-profile-fixtures";
import { customerUser, renderWithClient } from "@/test/utils";
import { ApiError } from "@/types/api-error";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }), usePathname: () => "/" }));
const service = { getFeatures: vi.fn(), getHomeSections: vi.fn(), getProductSections: vi.fn(), getSection: vi.fn(), sendEvents: vi.fn(), setNotInterested: vi.fn(), clearHistory: vi.fn() };
vi.mock("@/services/recommendations.service", () => service);
const profile = { getSkinPrivacy: vi.fn(), getQuestionnaire: vi.fn(), setPersonalization: vi.fn() };
vi.mock("@/services/skin-profile.service", () => profile);
const catalog = { listProducts: vi.fn() };
vi.mock("@/services/catalog.service", () => catalog);
vi.mock("@/services/wishlist.service", () => ({ getWishlist: vi.fn(async () => ({ items: [], totalItems: 0 })) }));

const { HomeRecommendations, ProductRecommendations } = await import("@/features/recommendations/components/sections");
const { RecommendationsView } = await import("@/features/recommendations/components/recommendations-view");
const { IfReleased } = await import("@/features/recommendations/components/feature-link");
const { markOpenedFromSearch } = await import("@/features/recommendations/lib/events");

const NOTICE = "notice-2";
const privacy = (status: string, noticeVersion: string | null = NOTICE) => ({ personalization: { status, noticeVersion, decidedAt: null }, activity: "ALLOWED", currentNoticeVersion: NOTICE });
const forYou = section("FOR_YOU", "For you", { personalized: true });
const popular = section("POPULAR", "Popular");
const signIn = () => useAuthStore.setState({ status: "authenticated", user: customerUser, accessToken: "token" });
const button = (name: string | RegExp) => screen.findByRole("button", { name });

/** Everything observed is on the screen as soon as `show` is called. */
let show: () => void;
beforeEach(() => {
  window.localStorage.clear();
  [...Object.values(service), ...Object.values(profile), catalog.listProducts].forEach((fn) => fn.mockReset());
  service.sendEvents.mockResolvedValue(undefined);
  service.getSection.mockResolvedValue(sections([]));
  profile.getSkinPrivacy.mockResolvedValue(privacy("GRANTED"));
  profile.getQuestionnaire.mockResolvedValue(questionnaire);
  catalog.listProducts.mockResolvedValue(page([product({ id: "related", name: "Same category", slug: "same-category" })]));
  const observers: Array<() => void> = [];
  show = () => act(() => observers.forEach((callback) => callback()));
  vi.stubGlobal("IntersectionObserver", class {
    constructor(callback: (entries: Array<{ isIntersecting: boolean }>) => void) { observers.push(() => callback([{ isIntersecting: true }])); }
    observe() {}
    disconnect() {}
  });
  signIn();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("sections on the home page", () => {
  it("show products with the reason, and count what was shown and opened", async () => {
    service.getHomeSections.mockResolvedValue(sections([forYou]));
    renderWithClient(<HomeRecommendations />);
    const region = within(await screen.findByRole("region", { name: "For you" }));
    expect(region.getByText("Because of FOR_YOU")).toBeTruthy();
    show();
    const link = region.getByRole("link", { name: "For you one" });
    link.addEventListener("click", (event) => event.preventDefault());
    fireEvent.click(link);
    fireEvent.click(region.getByRole("button", { name: /wishlist/i }));
    await waitFor(() => expect(service.sendEvents).toHaveBeenCalledTimes(1), { timeout: 2_000 });
    expect(service.sendEvents).toHaveBeenCalledWith([{ type: "IMPRESSION", contextId: "context-FOR_YOU" }, { type: "CLICK", contextId: "context-FOR_YOU", productId: "FOR_YOU-1" }]);
  });

  it("count nothing and offer no feedback while suggestions are not released", async () => {
    service.getHomeSections.mockResolvedValue(sections([popular], "NOT_AVAILABLE"));
    renderWithClient(<HomeRecommendations />);
    expect(await screen.findByRole("region", { name: "Popular" })).toBeTruthy();
    show();
    await new Promise((resolve) => setTimeout(resolve, 900));
    expect(service.sendEvents).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /Not interested/ })).toBeNull();
  });

  it("take no space without anything to show or when they fail, and wait for the session", async () => {
    useAuthStore.setState({ status: "unknown", user: null, accessToken: null });
    service.getHomeSections.mockRejectedValueOnce(new ApiError("down", 500));
    const { container } = renderWithClient(<HomeRecommendations />);
    expect(service.getHomeSections).not.toHaveBeenCalled();
    act(() => useAuthStore.setState({ status: "anonymous" }));
    await waitFor(() => expect(service.getHomeSections).toHaveBeenCalledTimes(1));
    service.getHomeSections.mockResolvedValue(sections([]));
    act(signIn);
    await waitFor(() => expect(service.getHomeSections).toHaveBeenCalledTimes(2));
    expect(container.innerHTML).toBe("");
  });

  it("follow the chosen language", async () => {
    window.localStorage.setItem("ore-skin-language", "ar");
    service.getHomeSections.mockResolvedValue(sections([forYou]));
    renderWithClient(<HomeRecommendations />);
    const region = await screen.findByRole("region", { name: "For you ع" });
    expect(region.getAttribute("dir")).toBe("rtl");
    expect(within(region).getByRole("button", { name: "لا يهمّني For you واحد" })).toBeTruthy();
  });
});

describe("not interested", () => {
  it("hides the product and can be undone", async () => {
    service.getHomeSections.mockResolvedValue(sections([forYou]));
    service.setNotInterested.mockResolvedValue(undefined);
    renderWithClient(<HomeRecommendations />);
    fireEvent.click(await button("Not interested in For you one"));
    fireEvent.click(await button("Undo: suggest For you one again"));
    expect(await button("Not interested in For you one")).toBeTruthy();
    expect(service.setNotInterested.mock.calls).toEqual([["FOR_YOU-1", true], ["FOR_YOU-1", false]]);
  });

  it("says why it was refused and keeps the product", async () => {
    service.getHomeSections.mockResolvedValue(sections([forYou]));
    service.setNotInterested.mockRejectedValue(new ApiError("no", 409, "CONFLICT", [], { reason: "PERSONALIZATION_NOT_ALLOWED" }));
    renderWithClient(<HomeRecommendations />);
    fireEvent.click(await button("Not interested in For you one"));
    expect(await screen.findByText(/agree to our updated notice first/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "For you one" })).toBeTruthy();
  });
});

describe("a product page", () => {
  const viewed = productDetail({ id: "viewed", slug: "viewed-product" });

  it("records the visit only with permission, and that it came from the search", async () => {
    service.getProductSections.mockResolvedValue(sections([section("SIMILAR", "Similar products")]));
    markOpenedFromSearch("viewed-product");
    renderWithClient(<ProductRecommendations product={viewed} />);
    expect(await screen.findByRole("region", { name: "Similar products" })).toBeTruthy();
    expect(service.sendEvents).toHaveBeenCalledWith([{ type: "PRODUCT_VIEW", productId: "viewed", source: "SEARCH" }]);
    expect(screen.queryByText("Same category")).toBeNull();

    cleanup();
    service.sendEvents.mockClear();
    service.getProductSections.mockResolvedValue(sections([section("SIMILAR", "Similar products")], "OFF"));
    renderWithClient(<ProductRecommendations product={viewed} />);
    await screen.findByRole("region", { name: "Similar products" });
    expect(service.sendEvents).not.toHaveBeenCalled();
  });

  it.each([["there are none", () => Promise.resolve(sections([]))], ["they cannot be loaded", () => Promise.reject(new ApiError("down", 500))]])("shows products of the same category when %s", async (_, answer) => {
    service.getProductSections.mockImplementation(answer);
    renderWithClient(<ProductRecommendations product={viewed} />);
    expect(await screen.findByText("Same category")).toBeTruthy();
  });
});

describe("a customer who is under 18 or whose age is not known", () => {
  // What the API answers for them: general lists only.
  const general = section("FOR_YOU", "New in our store");
  const restricted = { ...sections([general]), activity: "AGE_RESTRICTED" as const };

  it("gets no question about products and has no visit recorded", async () => {
    service.getHomeSections.mockResolvedValue(restricted);
    service.getProductSections.mockResolvedValue(restricted);
    renderWithClient(<HomeRecommendations />);
    await screen.findByRole("region", { name: "New in our store" });
    expect(screen.queryByRole("button", { name: /Not interested/ })).toBeNull();
    cleanup();
    renderWithClient(<ProductRecommendations product={productDetail()} />);
    await screen.findByRole("region", { name: "New in our store" });
    await waitFor(() => expect(service.getProductSections).toHaveBeenCalled());
    expect(service.sendEvents.mock.calls.flatMap(([list]) => list).map((event: { type: string }) => event.type)).not.toContain("PRODUCT_VIEW");
  });

  it("is told so in both languages, instead of being promised something else", async () => {
    service.getHomeSections.mockResolvedValue(restricted);
    renderWithClient(<RecommendationsView />);
    expect(await screen.findByText(/only for customers who told us in their skin profile that they are 18 or older/)).toBeTruthy();
    expect(screen.getByText(/still browse everything in the store/)).toBeTruthy();
    expect(screen.queryByText(/Complete your skin profile/)).toBeNull();
    cleanup();
    window.localStorage.setItem("ore-skin-language", "ar");
    renderWithClient(<RecommendationsView />);
    expect(await screen.findByText(/عمرهم 18 عامًا أو أكثر/)).toBeTruthy();
  });
});

describe("the page of the customer's suggestions", () => {
  it("shows their own sections without what is popular with everyone", async () => {
    service.getHomeSections.mockResolvedValue(sections([forYou, popular]));
    service.getSection.mockResolvedValue(sections([section("ROUTINE_PRODUCTS", "Your routine")]));
    renderWithClient(<RecommendationsView />);
    expect(await screen.findByRole("region", { name: "For you" })).toBeTruthy();
    expect(await screen.findByRole("region", { name: "Your routine" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Popular" })).toBeNull();
    // A product of their own routine is not a suggestion to refuse.
    expect(screen.getAllByRole("button", { name: /Not interested/ })).toHaveLength(1);
  });

  it("says when nothing is personal yet, and still shows what is general", async () => {
    service.getHomeSections.mockResolvedValue(sections([section("FOR_YOU", "New in our store"), popular]));
    renderWithClient(<RecommendationsView />);
    expect(await screen.findByText("Nothing personal to suggest yet")).toBeTruthy();
    expect(screen.getByRole("region", { name: "New in our store" })).toBeTruthy();
  });

  it("asks for permission with the notice to read, and agrees to exactly that one", async () => {
    service.getHomeSections.mockResolvedValue(sections([], "OFF"));
    profile.getSkinPrivacy.mockResolvedValue(privacy("DECLINED"));
    profile.setPersonalization.mockResolvedValue(privacy("GRANTED"));
    renderWithClient(<RecommendationsView />);
    expect(await screen.findByText("Suggestions are off")).toBeTruthy();
    expect(await screen.findByText(questionnaire.notice.textEn)).toBeTruthy();
    fireEvent.click(await button("Agree and turn on"));
    await waitFor(() => expect(profile.setPersonalization).toHaveBeenCalledWith(true, NOTICE));
    await waitFor(() => expect(screen.queryByText("Suggestions are off")).toBeNull());
  });

  it("asks again when the permission was given for an earlier notice", async () => {
    service.getHomeSections.mockResolvedValue(sections([forYou]));
    profile.getSkinPrivacy.mockResolvedValue(privacy("GRANTED", "notice-1"));
    renderWithClient(<RecommendationsView />);
    expect(await screen.findByText("Please read our updated notice")).toBeTruthy();
  });

  it("deletes the history only after a confirmation", async () => {
    service.getHomeSections.mockResolvedValue(sections([forYou]));
    service.clearHistory.mockRejectedValueOnce(new ApiError("down", 500)).mockResolvedValue(undefined);
    renderWithClient(<RecommendationsView />);
    fireEvent.click(await button("Delete my viewing history"));
    const dialog = within(screen.getByRole("alertdialog"));
    fireEvent.click(dialog.getByRole("button", { name: "Delete" }));
    expect(await dialog.findByText("That didn't work. Please try again.")).toBeTruthy();
    fireEvent.click(dialog.getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("Your viewing history was deleted.")).toBeTruthy();
    expect(service.getHomeSections).toHaveBeenCalledTimes(2);
  });

  it("says when suggestions are not released, and offers another try when loading fails", async () => {
    service.getHomeSections.mockRejectedValueOnce(new ApiError("down", 500)).mockResolvedValue(sections([popular], "NOT_AVAILABLE"));
    renderWithClient(<RecommendationsView />);
    expect(await screen.findByText("Your suggestions didn't load")).toBeTruthy();
    fireEvent.click(await button(/try again|retry/i));
    expect(await screen.findByText("This isn't available yet")).toBeTruthy();
    expect(screen.queryByText("Your control")).toBeNull();
  });
});

describe("released features", () => {
  it("are linked only when the API says so", async () => {
    service.getFeatures.mockRejectedValueOnce(new ApiError("down", 500));
    renderWithClient(<IfReleased feature="skinRoutine"><p>Routine</p></IfReleased>);
    await waitFor(() => expect(service.getFeatures).toHaveBeenCalled());
    expect(screen.queryByText("Routine")).toBeNull();
    cleanup();
    service.getFeatures.mockResolvedValue({ skinRoutine: true, personalizedRecommendations: false });
    renderWithClient(<><IfReleased feature="skinRoutine"><p>Routine</p></IfReleased><IfReleased feature="personalizedRecommendations"><p>Suggestions</p></IfReleased></>);
    expect(await screen.findByText("Routine")).toBeTruthy();
    expect(screen.queryByText("Suggestions")).toBeNull();
  });
});
