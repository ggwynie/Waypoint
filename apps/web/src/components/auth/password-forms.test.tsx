import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ForgotPasswordForm, ResetPasswordForm } from "./password-forms";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }) }));

const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);

describe("Forgot password", () => {
  it("checks the email, then says the same thing whether or not the account exists", async () => {
    wrap(<ForgotPasswordForm />);
    await userEvent.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(screen.getByText("Enter your email.")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Email"), "someone@example.com");
    await userEvent.click(screen.getByRole("button", { name: "Send reset link" }));
    expect(await screen.findByRole("status")).toHaveTextContent("If an account uses someone@example.com");
  });
});

describe("Reset password", () => {
  it("needs 8+ characters and a matching repeat before it saves", async () => {
    wrap(<ResetPasswordForm />);
    await userEvent.type(screen.getByLabelText("New password"), "short");
    await userEvent.click(screen.getByRole("button", { name: "Save new password" }));
    expect(screen.getByText("Use at least 8 characters.", { selector: "[role=alert]" })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("New password"), "enough123");
    await userEvent.type(screen.getByLabelText("Type it again"), "different1");
    await userEvent.click(screen.getByRole("button", { name: "Save new password" }));
    expect(screen.getByText("The two passwords don't match.")).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
  });
});
