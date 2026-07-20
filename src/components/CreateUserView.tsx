import React, { useEffect, useState } from "react";
import { DefaultTemplate } from "payload/components/templates";

const box: React.CSSProperties = { background: "#fff", color: "#1f2937", border: "1px solid #e5e5e5", borderRadius: 8, padding: 20, maxWidth: 560, marginBottom: 20 };
const input: React.CSSProperties = { width: "100%", padding: 10, border: "1px solid #ccc", borderRadius: 6, marginTop: 4, boxSizing: "border-box" };
const label: React.CSSProperties = { display: "block", fontWeight: 600, marginTop: 12, fontSize: 13 };
const btn: React.CSSProperties = { marginTop: 16, padding: "10px 20px", background: "#000", color: "#fff", border: "none", borderRadius: 6, cursor: "pointer", fontWeight: 600 };

const TempPasswordBox: React.FC<{ email: string; pw: string }> = ({ email, pw }) => (
  <div style={{ background: "#ebfbee", border: "1px solid #2f9e44", borderRadius: 8, padding: 16, marginTop: 16 }}>
    <div style={{ fontWeight: 700, color: "#2b8a3e", marginBottom: 6 }}>✅ Contraseña temporal generada</div>
    <div style={{ fontSize: 13, color: "#333" }}>Para <b>{email}</b>. Cópiala y compártela por un canal seguro — <b>no se vuelve a mostrar</b>. El usuario deberá cambiarla al iniciar sesión.</div>
    <code style={{ display: "block", marginTop: 10, padding: 10, background: "#fff", border: "1px dashed #2f9e44", borderRadius: 6, fontSize: 16, userSelect: "all" }}>{pw}</code>
  </div>
);

const CreateUserView: React.FC = () => {
  const [roles, setRoles] = useState<any[]>([]);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ email: string; pw: string } | null>(null);
  const [resetEmail, setResetEmail] = useState("");
  const [resetResult, setResetResult] = useState<{ email: string; pw: string } | null>(null);

  useEffect(() => {
    fetch("/api/roles?limit=100&sort=name", { credentials: "include" })
      .then((r) => (r.ok ? r.json() : { docs: [] }))
      .then((d) => setRoles(d.docs || []))
      .catch(() => {});
  }, []);

  const create = async () => {
    setBusy(true); setError(null); setResult(null);
    try {
      const res = await fetch("/api/admin-users/create", {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, name, role }),
      });
      const d = await res.json();
      if (!res.ok) { setError(d.error || "Error al crear usuario"); return; }
      setResult({ email: d.email, pw: d.tempPassword });
      setEmail(""); setName(""); setRole("");
    } catch (e: any) { setError(e?.message || "Error"); }
    setBusy(false);
  };

  const reset = async () => {
    setResetResult(null); setError(null);
    try {
      const list = await fetch(`/api/admins?where[email][equals]=${encodeURIComponent(resetEmail)}&limit=1`, { credentials: "include" }).then((r) => r.json());
      const id = list?.docs?.[0]?.id;
      if (!id) { setError("No se encontró un admin con ese email"); return; }
      const res = await fetch("/api/admin-users/reset-password", {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      const d = await res.json();
      if (!res.ok) { setError(d.error || "Error al resetear"); return; }
      setResetResult({ email: d.email, pw: d.tempPassword });
    } catch (e: any) { setError(e?.message || "Error"); }
  };

  return (
    <DefaultTemplate>
    <div style={{ padding: 32, fontFamily: "sans-serif", color: "#1f2937", background: "#f7f7f8" }}>
      <h1 style={{ marginTop: 0 }}>👤 Gestión de usuarios (backoffice)</h1>
      {error && <div style={{ ...box, borderColor: "#e03131", color: "#e03131", maxWidth: 560 }}>{error}</div>}

      <div style={box}>
        <h3 style={{ marginTop: 0 }}>Crear usuario</h3>
        <label style={label}>Email
          <input style={input} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="usuario@empresa.com" />
        </label>
        <label style={label}>Nombre
          <input style={input} type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nombre y apellido" />
        </label>
        <label style={label}>Rol
          <select style={input} value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="">— Selecciona un rol —</option>
            {roles.map((r) => (<option key={r.id} value={r.id}>{r.name}{r.isSuperAdmin ? " (super)" : ""}</option>))}
          </select>
        </label>
        <button style={{ ...btn, opacity: busy || !email || !role ? 0.5 : 1 }} disabled={busy || !email || !role} onClick={create}>
          {busy ? "Creando…" : "Crear usuario"}
        </button>
        {result && <TempPasswordBox email={result.email} pw={result.pw} />}
      </div>

      <div style={box}>
        <h3 style={{ marginTop: 0 }}>Resetear contraseña</h3>
        <label style={label}>Email del usuario
          <input style={input} type="email" value={resetEmail} onChange={(e) => setResetEmail(e.target.value)} placeholder="usuario@empresa.com" />
        </label>
        <button style={{ ...btn, opacity: !resetEmail ? 0.5 : 1 }} disabled={!resetEmail} onClick={reset}>Resetear a contraseña temporal</button>
        {resetResult && <TempPasswordBox email={resetResult.email} pw={resetResult.pw} />}
      </div>
    </div>
    </DefaultTemplate>
  );
};

export default CreateUserView;
