import { useEffect, useState } from "react";
import { type AiConfig, secretNameFor, secretEndpointFor } from "../lib/aiConfig";
import { keyStatus, removeKey as removeSavedKey, saveKey as saveSavedKey, type SecretStatus } from "../lib/aiKeyActions";

export function AiKeyField({ config }: { config: AiConfig }) {
  const name = secretNameFor(config);
  const endpoint = secretEndpointFor(config);
  const [status, setStatus] = useState<SecretStatus | null>(null);
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    setStatus(null);
    setError("");
    setValue("");
    if (name === null) return () => { active = false; };
    keyStatus(config)
      .then(result => { if (active) setStatus(result); })
      .catch(err => { if (active) setError(String(err)); });
    return () => { active = false; };
  }, [name, endpoint]);

  if (name === null) return <div>No key needed for a local model.</div>;

  async function saveKey() {
    setBusy(true);
    setError("");
    try {
      const result = await saveSavedKey(config, value);
      setStatus(result);
      setValue("");
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  }

  async function removeKey() {
    setBusy(true);
    setError("");
    try {
      const result = await removeSavedKey(config);
      setStatus(result);
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {status?.saved ? (
        <>
          <div>Key saved (…{status.last4 ?? ""})</div>
          <button type="button" onClick={removeKey} disabled={busy}>Remove key</button>
        </>
      ) : (
        <>
          <label htmlFor="ai-api-key">API key</label>
          <input id="ai-api-key" type="password" value={value} onChange={e => setValue(e.target.value)} autoComplete="new-password" />
          <button type="button" onClick={saveKey} disabled={busy || !value}>Save key</button>
        </>
      )}
      {error && <div role="alert">{error}</div>}
    </div>
  );
}
