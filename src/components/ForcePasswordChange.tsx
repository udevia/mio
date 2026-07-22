import React, { useEffect, useState } from "react";
import { useHistory, useLocation } from "react-router-dom";

// Provider global del admin: si el usuario tiene mustChangePassword activo, lo
// fuerza a la pantalla de cuenta (cambio de contraseña) y no lo deja ir a otro lado.
// El bloqueo REAL (no puede escribir nada) está en el backend (userCan); esto es la
// capa de UX que lo lleva a resolverlo. Al cambiar su contraseña, un hook limpia el flag.
const ForcePasswordChange: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
  const history = useHistory();
  const location = useLocation();
  const [mustChange, setMustChange] = useState(false);

  // NO usamos useAuth(): en este setup su `user` no es fiable en el provider (por eso
  // CustomNav también consulta /api/admins/me directo). Antes el guard `if (!user)`
  // impedía el fetch cuando useAuth daba null → nunca redirigía. Ahora consultamos el
  // endpoint SIEMPRE, al montar y en cada navegación (así se levanta el bloqueo apenas
  // el usuario cambia su clave; el hook backend pone el flag en false al guardar).
  // ponytail: 1 fetch /me por navegación; barato. Optimizar solo si molesta.
  useEffect(() => {
    let alive = true;
    fetch("/api/admins/me", { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!alive) return;
        // OJO: /api/admins/me devuelve `collection` en la RAÍZ (d.collection), NO en
        // d.user.collection. Chequearlo dentro de user daba undefined → nunca redirigía.
        setMustChange(d?.collection === "admins" && d?.user?.mustChangePassword === true);
      })
      .catch(() => { if (alive) setMustChange(false); });
    return () => { alive = false; };
  }, [location.pathname]);

  const onAllowedPath =
    location.pathname.includes("/account") || location.pathname.includes("/logout");

  useEffect(() => {
    if (mustChange && !onAllowedPath) {
      history.replace("/admin/account");
    }
  }, [mustChange, onAllowedPath, history]);

  return (
    <>
      {mustChange && (
        <div
          style={{
            background: "#e8590c",
            color: "#fff",
            padding: "10px 16px",
            fontSize: 14,
            fontWeight: 600,
            textAlign: "center",
          }}
        >
          🔒 Debes cambiar tu contraseña temporal antes de continuar. Hazlo en esta pantalla (Contraseña → Nueva contraseña → Guardar).
        </div>
      )}
      {children}
    </>
  );
};

export default ForcePasswordChange;
