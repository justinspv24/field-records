import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { App } from "./App.tsx";
import { exposeFarmApp } from "./state/store.ts";
import { initPwa } from "./pwa.ts";

exposeFarmApp();
initPwa();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
