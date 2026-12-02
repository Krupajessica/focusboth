import { SignUp } from "@clerk/nextjs";
import { accountsEnabled } from "@/lib/accounts";

export default function SignUpPage() {
  return (
    <div className="content authpage">
      <div className="eyebrow">New here</div>
      <h1>Create your FocusBoth account.</h1>
      <p className="lead">Sign up with your email and a password of your own. FocusBoth never sees or stores the password; the sign-in service handles it.</p>
      {accountsEnabled() ? <SignUp signInUrl="/sign-in" fallbackRedirectUrl="/" /> : <p className="notice">Accounts are not switched on for this site yet.</p>}
    </div>
  );
}
