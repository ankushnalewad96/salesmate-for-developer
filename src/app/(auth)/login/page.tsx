import { signInAction } from "@/app/actions/auth";
import { AuthForm } from "../AuthForm";

export default async function Login({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  return <AuthForm mode="login" action={signInAction} next={next} />;
}
