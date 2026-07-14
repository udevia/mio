import React from "react";
import { NavLink } from "react-router-dom";

const CustomNav: React.FC = (props) => {
  // @ts-ignore
  const Nav = require("payload/dist/admin/components/elements/Nav").default;
  return (
    <div className="nav-wrapper">
      <Nav {...props} />
      <div className="nav__group">
        <h3 className="nav__label">Herramientas</h3>
        <nav className="nav__wrap">
          <NavLink
            to="/admin/globals/pos"
            activeClassName="active"
            className="nav__link"
          >
            <span className="nav__link-indicator" />
            <span className="nav__link-label">Punto de Venta (POS)</span>
          </NavLink>
        </nav>
      </div>
    </div>
  );
};

export default CustomNav;
