import Link from "next/link";
import { redirect } from "next/navigation";
import { AppError, type PreviewView } from "@twiggy/shared";
import { ApproveOnly } from "@/components/Checkout";
import { Logo } from "@/components/ui";
import { commerce, currentUser, getToken } from "@/lib/server";

/** Where someone using an external MCP client approves an over-budget or above-₹2,000 total. */
export const dynamic = "force-dynamic";
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!(await currentUser())) redirect(`/login?next=${encodeURIComponent(`/approve/${id}`)}`);
  let preview: PreviewView | null = null;
  let problem = "";
  try { preview = await commerce<PreviewView>("GET", `/api/confirmations/${encodeURIComponent(id)}`, await getToken()); } catch (e) {
    problem = e instanceof AppError ? e.message : "This order could not be loaded.";
  }
  return (
    <main className="mx-auto max-w-md px-5 py-10">
      <Logo />
      <h1 className="mt-8 mb-4 text-2xl font-bold">Approve this total</h1>
      {preview ? <ApproveOnly preview={preview} /> : <p className="panel p-4 text-soft">{problem}</p>}
      <Link href="/" className="mt-6 inline-block text-sm font-semibold text-leaf underline underline-offset-4">Back to Genie</Link>
    </main>
  );
}
