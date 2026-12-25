import * as formulaExplainerModule from "./lib/formulaExplainer";
(window as any).__fx_formula_explainer__ = formulaExplainerModule;
import { StrictMode } from "react";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles/globals.css";
import { loadAiConfig, refreshAiKeyStatus } from "./lib/aiConfig";
import { migrateAiSecrets } from "./lib/secretsMigration";

const migrationPromise = migrateAiSecrets();

function StartupMigrationNotice() {
  const [message, setMessage] = useState("");

  useEffect(() => {
    void migrationPromise.then((result) => {
      if (result.message) setMessage(result.message);
    }).catch(() => {
      setMessage("Your AI key migration could not be completed. Try again from Settings.");
    }).finally(() => {
      void refreshAiKeyStatus(loadAiConfig());
    });
  }, []);

  if (!message) return null;
  return (
    <div role="alert" style={{ position: "fixed", bottom: 16, left: 16, right: 16, zIndex: 1000, padding: 12, background: "#fff", color: "#222", border: "1px solid #888" }}>
      {message} <button type="button" onClick={() => setMessage("")}>Dismiss</button>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
    <StartupMigrationNotice />
  </StrictMode>
);
