import React, { useEffect } from "react";
import { useAuth } from "payload/components/utilities";
import { useHistory, useLocation } from "react-router-dom";

// Provider global del admin: si el usuario tiene mustChangePassword activo, lo
// fuerza a la pantalla de cuenta (cambio de contraseña) y no lo deja ir a otro lado.
// El bloqueo REAL (no puede escribir nada) está en el backend (userCan); esto es la
// capa de UX que lo lleva a resolverlo. Al cambiar su contraseña, un hook limpia el flag.
const ForcePasswordChange: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
  const { user }: any = useAuth();
  const history = useHistory();
  const location = useLocation();

  const mustChange = user?.collection === "admins" && user?.mustChangePassword === true;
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
