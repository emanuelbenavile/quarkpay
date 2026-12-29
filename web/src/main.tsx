import "@fontsource-variable/red-hat-display";
import "@fontsource-variable/red-hat-text";
import "./styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Console } from "./console.tsx";
import { Landing } from "./landing.tsx";
import { usePath } from "./router.tsx";

function App() {
  const path = usePath();
  return path.startsWith("/console") ? <Console path={path} /> : <Landing />;
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
