import type { Providers } from "./provider.ts";
import { homelabProvider } from "./homelab/provider.ts";

// Server side: the providers for widget types that fetch data. Kept apart
// from views.ts so the browser bundle never pulls in server code.
export const providers: Providers = {
  homelab: homelabProvider,
};
