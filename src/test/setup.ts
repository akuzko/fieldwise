import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';
// Extends Vitest's expect with the jest-dom matchers.
import '@testing-library/jest-dom/vitest';

// Cleanup after each test
afterEach(() => {
  cleanup();
});
