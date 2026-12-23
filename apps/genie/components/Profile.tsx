"use client";
import { useState } from "react";
import type { UserView } from "@twiggy/shared";
import { errorText, http } from "@/lib/client";
import { ProfileFields } from "./ProfileFields";
import { ThemePicker } from "./ThemePicker";
import { Dialog, Notice } from "./ui";

export function ProfileDialog({ user, onClose, onSaved, onConnect }: { user: UserView; onClose: () => void; onSaved: (u: UserView) => void; onConnect: () => void }) {
  const [value, setValue] = useState({ name: user.name, city: user.city, address: user.address, diet: user.diet as string, allergens: user.allergens, budget: user.budget });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Dialog title="Your profile" onClose={onClose}>
      <form className="space-y-5" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setError(""); try { onSaved((await http<{ user: UserView }>("PATCH", "/api/profile", value)).user); } catch (x) { setError(errorText(x)); setBusy(false); } }}>
        <ProfileFields value={value} onChange={setValue} />
        <p className="text-sm text-muted">Genie can’t change any of this.</p>
        {error && <Notice>{error}</Notice>}
        <button className="btn btn-primary btn-lg w-full" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
      </form>
      <div className="mt-6 space-y-4 border-t border-line pt-5">
        <ThemePicker />
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-quiet flex-1" onClick={onConnect}>Connect apps</button>
          <button type="button" className="btn btn-quiet flex-1" onClick={() => void http("DELETE", "/api/session").then(() => window.location.assign("/login")).catch((x) => setError(errorText(x)))}>Sign out</button>
        </div>
      </div>
    </Dialog>
  );
}

export function ConnectDialog({ onClose }: { onClose: () => void }) {
  const [token, setToken] = useState("");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const config = JSON.stringify({ mcpServers: { twiggy: { url: `${typeof window === "undefined" ? "" : window.location.origin}/mcp`, headers: { Authorization: `Bearer ${token || "<token>"}` } } } }, null, 2);
  return (
    <Dialog title="Connect other apps" onClose={onClose}>
      <p className="text-[0.9375rem] text-muted">Cursor and other MCP clients can order for you with the same rules. This configuration contains your personal token, which works for seven days. Keep it private.</p>
      {error && <div className="mt-3"><Notice>{error}</Notice></div>}
      {!token ? <button type="button" className="btn btn-primary mt-4 w-full" onClick={() => void http<{ token: string }>("POST", "/api/profile").then((r) => setToken(r.token)).catch((x) => setError(errorText(x)))}>Show my configuration</button> : (
        <><pre className="mt-4 max-h-52 overflow-auto rounded-control bg-sunken p-3 text-xs break-all whitespace-pre-wrap">{config}</pre>
          <button type="button" className="btn btn-quiet mt-3 w-full" onClick={() => void navigator.clipboard.writeText(config).then(() => setCopied(true)).catch(() => setError("Your browser did not allow copying. Select the text instead."))}>{copied ? "Copied" : "Copy"}</button></>
      )}
    </Dialog>
  );
}
