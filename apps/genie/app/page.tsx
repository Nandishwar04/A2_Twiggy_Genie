import { redirect } from "next/navigation";
import { providerFromEnv, transcriberFromEnv } from "@twiggy/agent";
import { Genie } from "@/components/Genie";
import { currentUser } from "@/lib/server";

export const dynamic = "force-dynamic";
export default async function Page() {
  const user = await currentUser();
  if (!user) redirect("/login");
  return <Genie initialUser={user} model={providerFromEnv()?.model ?? null} voice={transcriberFromEnv() !== null} />;
}
