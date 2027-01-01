import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/instrument-serif/400.css";
import "@fontsource/instrument-serif/400-italic.css";
import "@fontsource-variable/instrument-sans/wght.css";
import { App } from "./App.tsx";
import { PageBoundary } from "./Boundary.tsx";
import { watchForFaults } from "./faults.ts";
import { installSprings } from "./springs.ts";
import "./styles.css";
import { MotionConfig } from "motion/react";

watchForFaults();
installSprings();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <PageBoundary>
        <App />
      </PageBoundary>
    </MotionConfig>
  </StrictMode>,
);
