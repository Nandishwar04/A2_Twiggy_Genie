import { redirect } from "next/navigation";
import { AuthForm } from "@/components/AuthForm";
import { FoodArt } from "@/components/FoodImage";
import { ThemeButton } from "@/components/ThemePicker";
import { Logo } from "@/components/ui";
import { currentUser } from "@/lib/server";

export const dynamic = "force-dynamic";
export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  // Only same-site paths, so the link cannot be used to send someone elsewhere after signing in.
  const target = next && /^\/approve\/[\w-]+$/.test(next) ? next : "/";
  if (await currentUser()) redirect(target);
  return (
    <main className="grid min-h-dvh lg:grid-cols-2">
      <div className="relative flex flex-col overflow-hidden bg-hero px-5 pt-5 pb-8 text-on-hero sm:px-10 lg:py-10">
        <div className="flex items-center justify-between"><Logo onHero /><ThemeButton onHero /></div>
        <div aria-hidden="true" className="absolute -right-24 -bottom-24 hidden size-[26rem] rounded-full bg-papaya lg:block" />
        <div aria-hidden="true" className="absolute right-64 bottom-52 hidden size-24 rounded-[60%_10%_60%_60%] bg-lime lg:block" />
        <div aria-hidden="true" className="absolute right-2 bottom-2 hidden w-72 lg:block"><FoodArt shape="rice" /></div>
        <div className="relative mt-8 max-w-lg lg:mt-20">
          <h1 className="display text-display text-balance sm:text-[3.5rem]">Good food, found your way.</h1>
          <p className="mt-4 max-w-md text-lg">Browse what’s cooking nearby, or tell Genie what you’re craving. Every dish is checked against your diet and the allergens it lists. Nothing is placed until you confirm.</p>
        </div>
      </div>
      <div className="flex items-start justify-center px-4 py-6 sm:px-10 lg:items-center lg:py-10"><div className="w-full max-w-md"><AuthForm next={target} /></div></div>
    </main>
  );
}
