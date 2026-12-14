import { signInAction } from "@/app/actions/auth";
import { AuthForm } from "../AuthForm";
import { demoOnly, missingSetup } from "@/lib/setup";

export const dynamic = "force-dynamic";

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  return <AuthForm mode="login" action={signInAction} setupNeeded={missingSetup().length > 0} demoOnly={demoOnly()} next={next} />;
}
