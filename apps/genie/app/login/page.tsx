import { redirect } from "next/navigation";
import { AuthForm } from "@/components/AuthForm";
import { Logo } from "@/components/ui";
import { currentUser } from "@/lib/server";

export const dynamic = "force-dynamic";
export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  // Only same-site paths, so the link cannot be used to send someone elsewhere after signing in.
  const target = next && /^\/approve\/[\w-]+$/.test(next) ? next : "/";
  if (await currentUser()) redirect(target);
  return (
    <main className="mx-auto grid min-h-dvh max-w-5xl items-center gap-10 px-5 py-10 lg:grid-cols-[1fr_26rem]">
      <div>
        <Logo />
        <h1 className="mt-8 max-w-md text-4xl leading-[1.05] font-bold text-balance sm:text-5xl">Say what you feel like eating.</h1>
        <p className="mt-4 max-w-md text-lg text-soft">Genie finds it, checks it against your diet and allergies, and shows you the full order. Nothing is placed until you confirm.</p>
        <p className="panel mt-8 max-w-md rounded-bl-none p-4">“Something spicy under ₹300 that arrives in 30 minutes, no peanuts, I’m vegetarian.”</p>
      </div>
      <AuthForm next={target} />
    </main>
  );
}
