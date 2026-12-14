import { useEffect, type CSSProperties } from "react";
import { AnimatePresence, motion } from "motion/react";
import { CircleAlert, WifiOff } from "lucide-react";
import type { DashboardConfig, Widget } from "../shared/schema.ts";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useConfigState } from "./useConfigState.ts";
import { Bookmarks } from "./widgets/Bookmarks.tsx";
import { Clock } from "./widgets/Clock.tsx";

export function App() {
  const { state, connected } = useConfigState();
  const config = state?.config ?? null;

  useEffect(() => {
    if (!config) return;
    document.title = config.title;
    document.documentElement.classList.toggle("dark", config.theme === "dark");
  }, [config]);

  return (
    <>
      <Backdrop config={config} />
      <main className="mx-auto flex min-h-screen max-w-[1800px] flex-col gap-6 p-6 md:p-10 lg:p-14">
        <AnimatePresence>
          {state && state.errors.length > 0 && <ConfigErrors key="errors" errors={state.errors} />}
        </AnimatePresence>
        {!connected && state && (
          <Badge variant="outline" className="fixed right-6 top-6 gap-1.5 bg-background/80 backdrop-blur">
            <WifiOff className="size-3.5" /> Reconnecting
          </Badge>
        )}
        {config?.pages[0] && (
          <motion.div
            className="grid grid-cols-12 items-start gap-4 md:gap-6"
            initial="hidden"
            animate="shown"
            variants={{ shown: { transition: { staggerChildren: 0.06 } } }}
          >
            {config.pages[0].widgets.map((widget, index) => (
              <WidgetFrame key={`${widget.type}-${index}`} widget={widget} />
            ))}
          </motion.div>
        )}
      </main>
    </>
  );
}

const enter = {
  hidden: { opacity: 0, y: 12, filter: "blur(6px)" },
  shown: { opacity: 1, y: 0, filter: "blur(0px)", transition: { duration: 0.5, ease: [0.22, 1, 0.36, 1] as const } },
};

function WidgetFrame({ widget }: { widget: Widget }) {
  const style = { gridColumn: `span ${widget.span} / span ${widget.span}`, gridRow: `span ${widget.rows}` } as CSSProperties;
  // Bare widgets sit on the page with no card around them.
  const bare = widget.type === "clock";
  return (
    <motion.section layout variants={enter} style={style} className="col-span-12 min-w-0 max-md:!col-span-12">
      {bare ? (
        <WidgetBody widget={widget} />
      ) : (
        <Card className="gap-4 bg-card/70 backdrop-blur-xl">
          {widget.title && (
            <CardHeader>
              <CardTitle className="text-sm font-medium text-muted-foreground">{widget.title}</CardTitle>
            </CardHeader>
          )}
          <CardContent>
            <WidgetBody widget={widget} />
          </CardContent>
        </Card>
      )}
    </motion.section>
  );
}

function WidgetBody({ widget }: { widget: Widget }) {
  switch (widget.type) {
    case "clock":
      return <Clock widget={widget} />;
    case "bookmarks":
      return <Bookmarks widget={widget} />;
  }
}

// A photo when the config names one, otherwise the plain theme background with
// one soft light from the top.
function Backdrop({ config }: { config: DashboardConfig | null }) {
  const background = config?.background;
  if (background?.image) {
    const style = {
      backgroundImage: `url("${background.image}")`,
      filter: `blur(${background.blur}px)`,
    } as CSSProperties;
    return (
      <div aria-hidden="true" className="fixed inset-0 -z-10">
        <div className="absolute inset-0 scale-105 bg-cover bg-center" style={style} />
        <div className="absolute inset-0 bg-background" style={{ opacity: background.dim }} />
      </div>
    );
  }
  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 -z-10 bg-[radial-gradient(ellipse_80%_50%_at_50%_-10%,color-mix(in_oklch,var(--foreground)_7%,transparent),transparent)]"
    />
  );
}

function ConfigErrors({ errors }: { errors: string[] }) {
  return (
    <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}>
      <Alert variant="destructive" className="bg-card/80 backdrop-blur">
        <CircleAlert />
        <AlertTitle>dashboard.yaml has {errors.length === 1 ? "an error" : `${errors.length} errors`}</AlertTitle>
        <AlertDescription>
          <ul className="list-disc pl-4 font-mono text-xs">
            {errors.map((error) => (
              <li key={error}>{error}</li>
            ))}
          </ul>
          <p>The screen keeps the last good layout until you fix the file.</p>
        </AlertDescription>
      </Alert>
    </motion.div>
  );
}
