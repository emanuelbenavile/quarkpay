import "./styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Console } from "./console.tsx";
import { Demo } from "./demo.tsx";
import { Landing } from "./landing.tsx";
import { usePath } from "./router.tsx";

function App() {
  const path = usePath();
  if (path.startsWith("/console")) return <Console path={path} />;
  if (path === "/demo") return <Demo />;
  // Two ways to explain the network on the landing page, side by side until one is picked.
  return <Landing key={path} stellar={path === "/b" ? "steps" : "section"} />;
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
