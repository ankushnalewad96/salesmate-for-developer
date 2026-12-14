import { signUpAction } from "@/app/actions/auth";
import { AuthForm } from "../AuthForm";
import { demoOnly, missingSetup } from "@/lib/setup";

export const dynamic = "force-dynamic";

export default function Signup() {
  return <AuthForm mode="signup" action={signUpAction} setupNeeded={missingSetup().length > 0} demoOnly={demoOnly()} />;
}
