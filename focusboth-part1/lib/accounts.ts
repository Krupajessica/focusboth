/** Accounts are on only when both Clerk keys are present; otherwise the app runs without login, as before. */
export const accountsEnabled = () =>
  Boolean(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && process.env.CLERK_SECRET_KEY);
