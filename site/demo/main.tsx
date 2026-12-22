import "./time.ts";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/instrument-serif/400.css";
import "@fontsource/instrument-serif/400-italic.css";
import "@fontsource-variable/instrument-sans/wght.css";
import { MotionConfig } from "motion/react";
import { App } from "../../src/client/App.tsx";
import { installSprings } from "../../src/client/springs.ts";
import "../../src/client/styles.css";
import "./demo.css";
import { startBridge } from "./bridge.ts";

// The real client, as src/client/main.tsx mounts it. The site's Vite config
// swaps its event stream and edit calls for the in-browser server.
installSprings();
startBridge();

const root = document.documentElement;
root.classList.add("arriving");
setTimeout(() => root.classList.remove("arriving"), 1_600);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <App />
    </MotionConfig>
  </StrictMode>,
);
