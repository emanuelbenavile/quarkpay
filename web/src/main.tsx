import "./styles.css";
import { lazy, StrictMode, Suspense, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { Console } from "./console.tsx";
import { Docs } from "./docs.tsx";
import { Landing } from "./landing.tsx";
import { navigate, usePath } from "./router.tsx";

// It brings the Stellar SDK, which the other pages do not need.
const Demo = lazy(() => import("./demo.tsx").then(({ Demo }) => ({ default: Demo })));

const MOVED: Record<string, string> = { "/console/channels": "/console/payments" };

function App() {
  const address = usePath();
  const path = MOVED[address] ?? address;
  useEffect(() => { if (path !== address) navigate(path, true); }, [path, address]);
  if (path.startsWith("/console")) return <Console path={path} />;
  if (path === "/demo") return <Suspense><Demo /></Suspense>;
  if (path === "/docs") return <Docs />;
  return <Landing />;
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
