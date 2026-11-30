import { themeBootScript } from "./theme";

/* Runs the real <head> script. */
function boot(stored: string | null) {
  localStorage.clear();
  if (stored !== null) localStorage.setItem("wp-theme", stored);
  delete document.documentElement.dataset.theme;
  new Function(themeBootScript)();
  return document.documentElement.dataset.theme;
}

describe("theme boot script", () => {
  it("starts in light on the first visit", () => {
    expect(boot(null)).toBe("light");
  });
  it("a stored choice wins", () => {
    expect(boot("dark")).toBe("dark");
    expect(boot("light")).toBe("light");
  });
  it("ignores a junk stored value", () => {
    expect(boot("blue")).toBe("light");
  });
});
