export function assertLiveProviderAllowed() {
  if (process.env.OUTREACH_TEST_MODE === '1' || process.env.NODE_TEST_CONTEXT) {
    throw new Error('Live provider access is disabled in automated tests; inject a mocked provider.');
  }
}
