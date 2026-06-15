// Test setup file — runs before every test suite.
// Adds jest-dom matchers to expect() (e.g. toBeInTheDocument, toHaveClass).
import '@testing-library/jest-dom';

// jsdom doesn't implement ResizeObserver; stub it so components that observe
// layout (e.g. HandRow's balanced row-wrap) can mount in tests.
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}
