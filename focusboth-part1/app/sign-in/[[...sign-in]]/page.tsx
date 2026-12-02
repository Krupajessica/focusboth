import { SignIn } from "@clerk/nextjs";
import { accountsEnabled } from "@/lib/accounts";

export default function SignInPage() {
  return (
    <div className="content authpage">
      <div className="eyebrow">Welcome back</div>
      <h1>Log in to FocusBoth.</h1>
      <p className="lead">Your visa dates and tracked applications are saved to your account, so they follow you to any device.</p>
      {accountsEnabled() ? <SignIn signUpUrl="/sign-up" fallbackRedirectUrl="/" /> : <p className="notice">Accounts are not switched on for this site yet.</p>}
    </div>
  );
}
