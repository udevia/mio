import React, { useEffect, useState } from "react";
import { useHistory } from "react-router-dom";

// Ventana AISLADA (sin menú/chrome del admin) para el cambio de contraseña temporal.
// Reglas: si el usuario NO tiene mustChangePassword -> lo mandamos al dashboard; si lo
// tiene, se queda aquí (ForcePasswordChange lo retiene) hasta poner su propia clave.
// El cambio va por /api/admin-users/change-my-password, que usa el usuario de la sesión
// (nunca un id del cliente) — nadie puede cambiar la clave de otro.
const wrap: React.CSSProperties = { minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#0f172a", fontFamily: "ui-sans-serif, system-ui, sans-serif", padding: 20 };
const card: React.CSSProperties = { width: "100%", maxWidth: 420, background: "#fff", borderRadius: 14, padding: 28, boxShadow: "0 10px 40px rgba(0,0,0,.35)", color: "#1f2937" };
const label: React.CSSProperties = { display: "block", fontWeight: 600, marginTop: 14, fontSize: 13 };
const input: React.CSSProperties = { width: "100%", padding: 10, border: "1px solid #cbd5e1", borderRadius: 8, marginTop: 4, boxSizing: "border-box", fontSize: 14 };
const btn: React.CSSProperties = { marginTop: 20, width: "100%", padding: "11px 20px", background: "#0f766e", color: "#fff", border: "none", borderRadius: 8, cursor: "pointer", fontWeight: 700, fontSize: 14 };

const ChangeMyPasswordView: React.FC = () => {
  const history = useHistory();
  const [email, setEmail] = useState("");
  const [ready, setReady] = useState(false);
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/admins/me", { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.collection !== "admins" || !d?.user) { window.location.href = "/admin/login"; return; }
        setEmail(d.user.email || "");
        // Si ya no debe cambiar la contraseña, no tiene nada que hacer aquí.
        if (d.user.mustChangePassword !== true) { history.replace("/admin"); return; }
        setReady(true);
      })
      .catch(() => { window.location.href = "/admin/login"; });
  }, [history]);

  const submit = async () => {
    setError(null);
    if (pw.length < 8) { setError("La contraseña debe tener al menos 8 caracteres."); return; }
    if (pw !== pw2) { setError("Las contraseñas no coinciden."); return; }
    setBusy(true);
    try {
      const res = await fetch("/api/admin-users/change-my-password", {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newPassword: pw }),
      });
      const d = await res.json();
      if (!res.ok) { setError(d.error || "No se pudo cambiar la contraseña."); setBusy(false); return; }
      // Recarga limpia al dashboard: el flag ya quedó en false.
      window.location.href = "/admin";
    } catch (e: any) { setError(e?.message || "Error de conexión."); setBusy(false); }
  };

  if (!ready) return <div style={wrap}><div style={{ color: "#e2e8f0" }}>Cargando…</div></div>;

  return (
    <div style={wrap}>
      <div style={card}>
        <div style={{ fontSize: 22, fontWeight: 800, marginBottom: 4 }}>🔒 Cambia tu contraseña</div>
        <p style={{ fontSize: 13, color: "#475569", marginTop: 0 }}>
          Tu cuenta usa una contraseña temporal. Define una nueva para continuar.
        </p>
        {error && <div style={{ background: "#fef2f2", border: "1px solid #dc2626", color: "#dc2626", borderRadius: 8, padding: 10, fontSize: 13, marginTop: 8 }}>{error}</div>}

        <label style={label}>Usuario
          <input style={{ ...input, background: "#f1f5f9", color: "#64748b" }} value={email} readOnly />
        </label>
        <label style={label}>Nueva contraseña
          <input style={input} type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="Mínimo 8 caracteres" autoComplete="new-password" />
        </label>
        <label style={label}>Confirmar contraseña
          <input style={input} type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" />
        </label>
        <button style={{ ...btn, opacity: busy ? 0.6 : 1 }} disabled={busy} onClick={submit}>
          {busy ? "Guardando…" : "Guardar y continuar"}
        </button>
      </div>
    </div>
  );
};

export default ChangeMyPasswordView;
