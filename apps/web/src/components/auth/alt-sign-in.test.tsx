import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AltSignIn } from "./auth-parts";

const signIn = vi.fn();
const providers = vi.fn();
const demo = vi.fn();
vi.mock("@/lib/auth", () => ({
  enabledProviders: () => providers(),
  demoAvailable: () => demo(),
  signInWithProvider: (...a: unknown[]) => signIn(...a),
}));

beforeEach(() => {
  providers.mockResolvedValue(["google", "facebook"]);
  demo.mockResolvedValue(true);
});

describe("AltSignIn", () => {
  it("shows the providers switched on in Supabase and the demo account", async () => {
    render(<AltSignIn onError={() => {}} onDemo={async () => {}} />);
    expect(await screen.findByRole("button", { name: "Google" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Facebook" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try the demo account" })).toBeInTheDocument();
  });

  it("renders nothing when there is no other way in", async () => {
    providers.mockResolvedValue([]);
    demo.mockResolvedValue(false);
    const { container } = render(<AltSignIn onError={() => {}} onDemo={async () => {}} />);
    await vi.waitFor(() => expect(demo).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it("passes a failed provider start back to the form", async () => {
    signIn.mockResolvedValueOnce({ ok: false, field: "form", message: "Couldn't open that sign-in. Try again or use your email." });
    const onError = vi.fn();
    render(<AltSignIn onError={onError} onDemo={async () => {}} />);
    await userEvent.click(await screen.findByRole("button", { name: "Google" }));
    expect(signIn).toHaveBeenCalledWith("google");
    expect(onError).toHaveBeenCalledWith("Couldn't open that sign-in. Try again or use your email.");
  });
});
