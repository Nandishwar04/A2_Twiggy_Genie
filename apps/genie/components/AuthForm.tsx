"use client";
import { useState } from "react";
import { errorText, http } from "@/lib/client";
import { ProfileFields, emptyProfile } from "./ProfileFields";
import { Notice } from "./ui";

export function AuthForm({ next }: { next: string }) {
  const [signup, setSignup] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [profile, setProfile] = useState(emptyProfile);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form className="panel p-6" onSubmit={async (e) => {
      e.preventDefault(); setBusy(true); setError("");
      try { await http("POST", "/api/session", { signup, email, password, ...(signup ? profile : {}) }); window.location.assign(next); } catch (x) { setError(errorText(x)); setBusy(false); }
    }}>
      <h2 className="mb-4 text-xl font-bold">{signup ? "Create your account" : "Sign in"}</h2>
      <div className="space-y-4">
        <label className="block text-sm font-semibold">Email<input className="field mt-1 font-normal" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label className="block text-sm font-semibold">Password<input className="field mt-1 font-normal" type="password" required minLength={signup ? 8 : 1} autoComplete={signup ? "new-password" : "current-password"} value={password} onChange={(e) => setPassword(e.target.value)} />
          {signup && <span className="mt-1 block text-xs font-normal text-soft">At least 8 characters</span>}</label>
        {signup && <ProfileFields value={profile} onChange={setProfile} />}
        {error && <Notice>{error}</Notice>}
        <button className="btn btn-primary w-full" disabled={busy}>{busy ? "One moment…" : signup ? "Create account" : "Sign in"}</button>
        <button type="button" className="w-full text-sm font-semibold text-leaf underline underline-offset-4" onClick={() => { setSignup(!signup); setError(""); }}>
          {signup ? "I already have an account" : "Create an account"}
        </button>
      </div>
    </form>
  );
}
