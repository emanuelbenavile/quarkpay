import "./styles.css";
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { Console } from "./console.tsx";
import { Landing } from "./landing.tsx";
import { usePath } from "./router.tsx";

// It brings the Stellar SDK, which the other pages do not need.
const Demo = lazy(() => import("./demo.tsx").then(({ Demo }) => ({ default: Demo })));

function App() {
  const path = usePath();
  if (path.startsWith("/console")) return <Console path={path} />;
  if (path === "/demo") return <Suspense><Demo /></Suspense>;
  // Two ways to explain the network on the landing page, side by side until one is picked.
  return <Landing key={path} stellar={path === "/b" ? "steps" : "section"} />;
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
