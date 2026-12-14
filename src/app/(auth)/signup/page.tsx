import { signUpAction } from "@/app/actions/auth";
import { AuthForm } from "../AuthForm";

export default function Signup() {
  return <AuthForm mode="signup" action={signUpAction} />;
}
