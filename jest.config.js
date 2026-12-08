/** @type {import('jest').Config} */
module.exports = {
  preset: "ts-jest",
  testEnvironment: "node",
  // dist/ also holds compiled copies of the tests, so only run the TypeScript sources.
  roots: ["<rootDir>/src"],
  transform: {
    // Load .nproj (XML) files as raw strings, the same way webpack's asset/source rule does.
    "\\.nproj$": "<rootDir>/src/Test/nproj-transform.js",
  },
};
