"use client";

import Link from "next/link";
import { useActionState } from "react";
import { demoAction, type FormState } from "@/app/actions/auth";

export function AuthForm({ mode, action, next, setupNeeded, demoOnly }: { mode: "login" | "signup"; action: (s: FormState, f: FormData) => Promise<FormState>; next?: string; setupNeeded?: boolean; demoOnly?: boolean }) {
  const [state, formAction, pending] = useActionState(action, undefined);
  return (
    <div className="auth-wrap">
    <form action={formAction} className="auth-card">
      <h1>{mode === "login" ? "Sign in" : "Create your account"}</h1>
      <p className="sub">Seller analytics for Amazon, Flipkart and Meesho</p>
      {setupNeeded && (
        <div className="banner" role="status">
          {demoOnly ? "Sign-up is off until a database is connected. You can try the demo below. " : "Some site settings are missing. "}
          <Link href="/setup">Site setup</Link>
        </div>
      )}
      {state?.error && (
        <div className="banner error" role="alert">
          {state.error}
        </div>
      )}
      {mode === "signup" && (
        <>
          <label>
            Your name
            <input name="name" autoComplete="name" />
          </label>
          <label>
            Business or brand name
            <input name="workspace" placeholder="My store" />
          </label>
        </>
      )}
      <label>
        Email
        <input name="email" type="email" required autoComplete="email" />
      </label>
      <label>
        Password
        <input name="password" type="password" required minLength={8} autoComplete={mode === "login" ? "current-password" : "new-password"} />
      </label>
      {next && <input type="hidden" name="next" value={next} />}
      <button className="btn" disabled={pending}>
        {pending ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}
      </button>
      <p className="muted">
        {mode === "login" ? (
          <>New here? <Link href="/signup">Create an account</Link></>
        ) : (
          <>Already have an account? <Link href="/login">Sign in</Link></>
        )}
      </p>
    </form>
    <form action={demoAction} className="demo-card">
      <button className="btn secondary">Try the demo without signing up</button>
      <span className="muted">Explore with sample Amazon, Flipkart and Meesho data. Demo accounts are deleted after a day.</span>
    </form>
    </div>
  );
}
