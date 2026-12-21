/** The free tests. No real model can be reached: Genie gets no key, or a fake one that points at a local stub. */
import { launch } from "./launch";

export * from "./launch";
export function startBrowserStack(schema: string, stubUrl?: string) {
  const local = stubUrl ?? "http://127.0.0.1:1";
  return launch(schema, {
    ANTHROPIC_API_KEY: "", OPENAI_API_KEY: stubUrl ? "stub-not-a-key" : "", LLM_PROVIDER: stubUrl ? "openai" : "", LLM_MODEL: "",
    OPENAI_BASE_URL: local, ANTHROPIC_BASE_URL: local, NODE_OPTIONS: "",
  });
}
