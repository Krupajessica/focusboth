import { ClerkProvider } from "@clerk/nextjs";
import type { Metadata } from "next";
import { AppShell } from "@/components/app-shell";
import { CompassStoreProvider } from "@/components/compass-store";
import { accountsEnabled } from "@/lib/accounts";
import "./globals.css";

export const metadata: Metadata = {
  title: "FocusBoth — Work and life on one clock",
  description: "Visa-aware planning that also protects student wellbeing, hobbies, and personal growth.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  const accounts = accountsEnabled();
  const app = (
    <CompassStoreProvider>
      <AppShell accounts={accounts}>{children}</AppShell>
    </CompassStoreProvider>
  );
  return (
    <html lang="en">
      <body>
        {accounts ? (
          <ClerkProvider signInUrl="/sign-in" signUpUrl="/sign-up" afterSignOutUrl="/sign-in">{app}</ClerkProvider>
        ) : app}
      </body>
    </html>
  );
}
