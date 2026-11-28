import "@testing-library/jest-dom/vitest";

// jsdom has no layout, so it leaves scrollIntoView out; the feed page calls it on a timer.
if (typeof Element !== "undefined" && !Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
