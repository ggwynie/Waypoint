import { authMessage } from "./auth";

/* Supabase Auth errors → the messages the sign-up and log-in flows require. */
describe("authMessage", () => {
  it("taken email", () => {
    expect(authMessage({ code: "user_already_exists", status: 422 }, "signup")).toMatchObject({ field: "email", message: "An account with this email exists. Log in instead." });
    expect(authMessage({ message: "User already registered", status: 400 }, "signup").field).toBe("email");
  });
  it("weak password", () => {
    expect(authMessage({ code: "weak_password", status: 422 }, "signup").field).toBe("password");
  });
  it("wrong login and unconfirmed email", () => {
    expect(authMessage({ code: "invalid_credentials", status: 400 }, "login")).toMatchObject({ field: "password", message: "Email or password is wrong." });
    expect(authMessage({ code: "email_not_confirmed", status: 400 }, "login")).toMatchObject({ field: "form", canResend: true });
  });
  it("rate limits", () => {
    expect(authMessage({ code: "over_email_send_rate_limit", status: 429, message: "email rate limit exceeded" }, "signup").message).toBe("We can't send another email right now. Try again later.");
    expect(authMessage({ code: "over_email_send_rate_limit", status: 429, message: "For security purposes, you can only request this after 42 seconds." }, "signup").message).toBe("Wait 42 seconds, then try again.");
    expect(authMessage({ code: "over_request_rate_limit", status: 429 }, "login").message).toMatch(/Too many tries/);
  });
  it("network and server errors", () => {
    expect(authMessage({ message: "Failed to fetch" }, "login").message).toBe("Couldn't reach the server. Try again.");
    expect(authMessage({ status: 503 }, "login").message).toBe("Couldn't reach the server. Try again.");
  });
});
