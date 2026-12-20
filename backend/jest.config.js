/** Tests run against the separate test database (DATABASE_URL_TEST). See test/setup-env.ts. */
module.exports = {
  preset: "ts-jest",
  testEnvironment: "node",
  rootDir: ".",
  testMatch: ["<rootDir>/test/**/*.spec.ts", "<rootDir>/src/**/*.spec.ts"],
  setupFiles: ["<rootDir>/test/setup-env.ts"],
  globalSetup: "<rootDir>/test/global-setup.ts",
  testTimeout: 30000,
  // The e2e suites share one test database and truncate it, so they must not run in parallel.
  maxWorkers: 1,
};
