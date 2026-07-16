import React, { useState, useEffect, useMemo } from "react";
import { formatMoney, buildInvoice80mm, buildComanda } from "./PrintTemplates";

const POS: React.FC = () => {
  const [products, setProducts] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [searchProduct, setSearchProduct] = useState("");
  const [exchangeRate, setExchangeRate] = useState(0);
  const [cart, setCart] = useState<any[]>([]);
  const [customer, setCustomer] = useState<any>(null);
  const [searchCustomer, setSearchCustomer] = useState("");
  const [foundCustomers, setFoundCustomers] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [showNewCustomerForm, setShowNewCustomerForm] = useState(false);
  const [newCustomer, setNewCustomer] = useState({
    name: "",
    email: "",
    dni: "",
    phone: "",
    dniType: "V",
    address: "",
  });
  const [paymentMethod, setPaymentMethod] = useState("Efectivo");

  // Fetch initial data: Categories and initial products
  useEffect(() => {
    // Fetch Categories
    fetch("/api/categorias?limit=50")
      .then((res) => res.json())
      .then((data) => setCategories(data.docs || []))
      .catch((err) => console.error("Error fetching categories:", err));

    // Fetch initial products
    fetch("/api/productos?limit=24")
      .then((res) => res.json())
      .then((data) => setProducts(data.docs || []))
      .catch((err) => console.error("Error fetching initial products:", err));

    // Fetch exchange rate
    fetch("/api/exchange?where[is_active][equals]=true&limit=1")
      .then((res) => res.json())
      .then((data) => {
        if (data.docs && data.docs[0]) {
          setExchangeRate(parseFloat(data.docs[0].price));
        }
      })
      .catch((err) => console.error("Error fetching exchange rate:", err));
  }, []);

  // Server-side search & filter for products
  useEffect(() => {
    const delayDebounceFn = setTimeout(() => {
      setLoading(true);
      let query = "/api/productos?limit=96&sort=title";

      const stockFilter = "[or][0][stockMain][greater_than]=0&where[or][1][isService][equals]=true";

      if (searchProduct) {
        query += `&where[and][0][or][0][stockMain][greater_than]=0&where[and][0][or][1][isService][equals]=true`;
        query += `&where[and][1][or][0][title][contains]=${encodeURIComponent(searchProduct)}&where[and][1][or][1][sku][contains]=${encodeURIComponent(searchProduct)}&where[and][1][or][2][code][contains]=${encodeURIComponent(searchProduct)}`;
      } else if (selectedCategory) {
        query += `&where[and][0][or][0][stockMain][greater_than]=0&where[and][0][or][1][isService][equals]=true`;
        query += `&where[and][1][categories][contains]=${selectedCategory}`;
      } else {
        query += `&where${stockFilter}`;
      }

      fetch(query)
        .then((res) => res.json())
        .then((data) => {
          setProducts(data.docs || []);
        })
        .catch((err) => console.error("Error searching products:", err))
        .finally(() => setLoading(false));
    }, 300);

    return () => clearTimeout(delayDebounceFn);
  }, [searchProduct, selectedCategory]);

  const addToCart = (product: any) => {
    // Check stock if not a service
    if (!product.isService && (product.stockMain || 0) <= 0) {
      alert("Producto sin existencia en Sala de Ventas");
      return;
    }

    const existing = cart.find((item) => item.product.id === product.id);
    if (existing) {
      if (!product.isService && existing.quantity >= product.stockMain) {
        alert("No hay más existencia disponible en tienda");
        return;
      }
      setCart(cart.map((item) => item.product.id === product.id ? { ...item, quantity: item.quantity + 1 } : item));
    } else {
      setCart([...cart, { product, quantity: 1, price: product.price }]);
    }
  };

  const updateQuantity = (productId: string, delta: number) => {
    setCart(cart.map((item) => {
      if (item.product.id === productId) {
        const newQty = Math.max(0, item.quantity + delta);
        if (!item.product.isService && newQty > item.product.stockMain) {
          alert("Excede la existencia disponible en Sala");
          return item;
        }
        return { ...item, quantity: newQty };
      }
      return item;
    }).filter((item) => item.quantity > 0));
  };

  const setManualQuantity = (productId: string, value: string) => {
    const qty = parseFloat(value);
    if (isNaN(qty)) return;

    setCart(cart.map((item) => {
      if (item.product.id === productId) {
        if (!item.product.isService && qty > item.product.stockMain) {
          alert("Excede la existencia disponible en Sala");
          return item;
        }
        return { ...item, quantity: Math.max(0, qty) };
      }
      return item;
    }).filter((item) => item.quantity > 0));
  };

  const subtotal = cart.reduce((acc, item) => acc + item.price * item.quantity, 0);
  const total = subtotal;

  const handleCustomerSearch = async () => {
    if (!searchCustomer) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/users?where[or][0][dni][contains]=${searchCustomer}&where[or][1][name][contains]=${searchCustomer}`);
      const data = await res.json();
      setFoundCustomers(data.docs || []);
    } catch (err) { console.error("Customer search error:", err); }
    finally { setLoading(false); }
  };

  const createCustomer = async () => {
    setLoading(true);
    try {
      const userRes = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newCustomer.name, email: newCustomer.email, dni: newCustomer.dni, phone: newCustomer.phone, password: newCustomer.dni,
        }),
      });
      const userData = await userRes.json();
      if (userData.doc) {
        setCustomer(userData.doc);
        setShowNewCustomerForm(false);
        alert("Cliente registrado correctamente");
      }
    } catch (err) { alert("Error al crear cliente"); }
    finally { setLoading(false); }
  };

  const finalizeOrder = async () => {
    if (!customer) { alert("Selecciona un cliente"); return; }
    if (cart.length === 0) { alert("Carrito vacío"); return; }
    setLoading(true);
    try {
      const orderData = {
        user: customer.id,
        products: cart.map((item) => ({ product: item.product.id, quantity: item.quantity, price: item.price })),
        total: total.toString(),
        paymentMethod,
        status: "paid",
      };
      const res = await fetch("/api/ordenes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(orderData),
      });
      const data = await res.json();
      if (data.doc) {
        alert(`Orden ${data.doc.number} creada`);
        openPrintWindow(buildInvoice80mm(data.doc), `Factura ${data.doc.number}`);
        setCart([]); setCustomer(null);
      }
    } catch (err) { alert("Error al procesar orden"); }
    finally { setLoading(false); }
  };

  const openPrintWindow = (html: string, title: string) => {
    const printWindow = window.open("", "_blank", "width=460,height=740");
    if (printWindow) {
      printWindow.document.write(html);
      printWindow.document.title = title;
      printWindow.document.close();
      setTimeout(() => printWindow.print(), 500);
    }
  };

  const categoryColors = ["#8e44ad", "#e91e63", "#2196f3", "#009688", "#ff9800", "#607d8b"];

  return (
    <div style={{ display: "flex", height: "calc(100vh - 60px)", backgroundColor: "#f4f7f6", fontFamily: "'Inter', sans-serif" }}>
      {/* LEFT SIDEBAR: CART (1/3 width) */}
      <div style={{ width: "380px", borderRight: "1px solid #ddd", display: "flex", flexDirection: "column", backgroundColor: "white" }}>
        {/* Customer Header */}
        <div style={{ padding: "15px", borderBottom: "1px solid #eee", backgroundColor: "#3f51b5", color: "white" }}>
          {customer ? (
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <strong style={{ display: "block" }}>{customer.name}</strong>
                <small>{customer.dni}</small>
              </div>
              <button onClick={() => setCustomer(null)} style={{ background: "rgba(255,255,255,0.2)", border: "none", color: "white", borderRadius: "4px", padding: "4px 8px" }}>Cambiar</button>
            </div>
          ) : (
            <div>
              <input
                type="text" placeholder="Buscar cliente..." value={searchCustomer} onChange={(e) => setSearchCustomer(e.target.value)}
                style={{ width: "100%", padding: "8px", borderRadius: "4px", border: "none", color: "#333" }}
                onKeyPress={(e) => e.key === 'Enter' && handleCustomerSearch()}
              />
              {foundCustomers.length > 0 && (
                <div style={{ position: "absolute", background: "white", color: "#333", width: "350px", boxShadow: "0 4px 6px rgba(0,0,0,0.1)", zIndex: 100, marginTop: "5px" }}>
                  {foundCustomers.map(c => <div key={c.id} onClick={() => { setCustomer(c); setFoundCustomers([]); }} style={{ padding: "10px", cursor: "pointer", borderBottom: "1px solid #eee" }}>{c.name} ({c.dni})</div>)}
                </div>
              )}
              <button onClick={() => setShowNewCustomerForm(!showNewCustomerForm)} style={{ marginTop: "10px", background: "none", border: "1px dashed #fff", color: "#fff", width: "100%", padding: "5px", borderRadius: "4px", cursor: "pointer" }}>+ Nuevo Cliente</button>
            </div>
          )}
        </div>

        {/* New Customer Modal-like form inside sidebar */}
        {showNewCustomerForm && (
          <div style={{ padding: "15px", backgroundColor: "#fff", borderBottom: "1px solid #eee" }}>
            <input type="text" placeholder="Nombre" onChange={e => setNewCustomer({ ...newCustomer, name: e.target.value })} style={{ width: "48%", padding: "5px", marginBottom: "5px" }} />
            <input type="text" placeholder="DNI" onChange={e => setNewCustomer({ ...newCustomer, dni: e.target.value })} style={{ width: "48%", padding: "5px", marginLeft: "4%" }} />
            <input type="text" placeholder="Teléfono" onChange={e => setNewCustomer({ ...newCustomer, phone: e.target.value })} style={{ width: "100%", padding: "5px", marginBottom: "5px" }} />
            <button onClick={createCustomer} style={{ width: "100%", padding: "8px", background: "#4caf50", color: "#white", border: "none", borderRadius: "4px" }}>Guardar</button>
          </div>
        )}

        {/* Cart Items List */}
        <div style={{ flex: 1, overflowY: "auto", padding: "10px" }}>
          {cart.length === 0 ? (
            <div style={{ textAlign: "center", marginTop: "50px", color: "#999" }}>El carrito está vacío</div>
          ) : (
            cart.map((item) => (
              <div key={item.product.id} style={{ display: "flex", marginBottom: "12px", borderBottom: "1px solid #f9f9f9", paddingBottom: "10px" }}>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: "bold", fontSize: "14px", color: "#333" }}>{item.product.title}</div>
                  <div style={{ fontSize: "12px", color: "#777" }}>
                    {formatMoney(item.price)}
                    {item.product.allowDecimals && <span style={{ marginLeft: "5px", fontSize: "10px", color: "#999" }}>({item.product.unitLabel || "kg"})</span>}
                  </div>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: "5px" }}>
                  <button onClick={() => updateQuantity(item.product.id, -1)} style={{ width: "24px", height: "24px", borderRadius: "12px", border: "1px solid #ccc", background: "white" }}>-</button>

                  {item.product.allowDecimals ? (
                    <input
                      type="number"
                      step="0.001"
                      value={item.quantity}
                      onChange={(e) => setManualQuantity(item.product.id, e.target.value)}
                      style={{ width: "60px", textAlign: "center", border: "1px solid #eee", borderRadius: "4px", fontSize: "13px", padding: "2px" }}
                    />
                  ) : (
                    <span style={{ width: "20px", textAlign: "center", fontWeight: "bold", color: "#333" }}>{item.quantity}</span>
                  )}

                  <button onClick={() => updateQuantity(item.product.id, 1)} style={{ width: "24px", height: "24px", borderRadius: "12px", border: "1px solid #ccc", background: "white" }}>+</button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Summary & Payment */}
        <div style={{ padding: "20px", backgroundColor: "#fafafa", borderTop: "1px solid #eee" }}>
          <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "15px", fontSize: "20px", fontWeight: "bold", color: "#333" }}>
            <span>Total:</span>
            <span style={{ color: "#4caf50" }}>{formatMoney(total)}</span>
          </div>

          <select value={paymentMethod} onChange={e => setPaymentMethod(e.target.value)} style={{ width: "100%", padding: "12px", marginBottom: "15px", borderRadius: "8px", border: "1px solid #ccc", fontSize: "16px", color: "#333", backgroundColor: "white" }}>
            <option value="Efectivo">Efectivo 💵</option>
            <option value="Pago Móvil">Pago Móvil 📱</option>
            <option value="Transferencia">Transferencia 🏦</option>
            <option value="Zelle">Zelle ⚡</option>
          </select>

          <button
            disabled={cart.length === 0 || loading}
            onClick={finalizeOrder}
            style={{ width: "100%", padding: "15px", background: "#4caf50", color: "white", border: "none", borderRadius: "8px", fontSize: "18px", fontWeight: "bold", boxShadow: "0 4px 6px rgba(76,175,80,0.3)", cursor: "pointer" }}
          >
            {loading ? "Procesando..." : "Realizar Pago"}
          </button>
        </div>
      </div>

      {/* RIGHT MAIN AREA: PRODUCTS & SEARCH (2/3 width) */}
      <div style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0, overflow: "hidden" }}>
        {/* Search Bar */}
        <div style={{ padding: "15px", backgroundColor: "white", borderBottom: "1px solid #ddd", display: "flex", alignItems: "center", gap: "10px" }}>
          <div style={{ flex: 1, position: "relative" }}>
            <input
              type="text" placeholder="Buscar productos por nombre, SKU o código..."
              value={searchProduct} onChange={e => { setSearchProduct(e.target.value); setSelectedCategory(null); }}
              style={{ width: "100%", padding: "12px 12px 12px 40px", borderRadius: "8px", border: "1px solid #ddd", fontSize: "16px", color: "#333" }}
            />
            <span style={{ position: "absolute", left: "15px", top: "14px", color: "#999" }}>🔍</span>
          </div>
        </div>

        {/* Categories Bar */}
        <div style={{ display: "flex", padding: "10px 15px", gap: "10px", overflowX: "auto", whiteSpace: "nowrap", backgroundColor: "white", borderBottom: "1px solid #eee" }}>
          <button
            onClick={() => { setSelectedCategory(null); setSearchProduct(""); }}
            style={{ padding: "10px 20px", borderRadius: "8px", border: "none", backgroundColor: !selectedCategory ? "#333" : "#eee", color: !selectedCategory ? "#fff" : "#333", cursor: "pointer" }}
          >Todas</button>
          {categories.map((cat, idx) => (
            <button
              key={cat.id}
              onClick={() => { setSelectedCategory(cat.id); setSearchProduct(""); }}
              style={{ padding: "10px 20px", borderRadius: "8px", border: "none", backgroundColor: selectedCategory === cat.id ? categoryColors[idx % 6] : "#eee", color: selectedCategory === cat.id ? "#fff" : "#333", fontWeight: "bold", cursor: "pointer" }}
            >{cat.title}</button>
          ))}
        </div>

        {/* Product Grid */}
        <div style={{ flex: 1, overflowY: "auto", overflowX: "hidden", padding: "15px", display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))", gap: "15px", alignContent: "start" }}>
          {products.length === 0 ? (
            <div style={{ gridColumn: "1 / -1", textAlign: "center", marginTop: "100px", color: "#999" }}>{loading ? "Buscando..." : "No se encontraron productos"}</div>
          ) : (
            products.map((p) => (
              <div
                key={p.id} onClick={() => addToCart(p)}
                style={{
                  backgroundColor: "white",
                  borderRadius: "10px",
                  overflow: "hidden",
                  boxShadow: "0 2px 4px rgba(0,0,0,0.05)",
                  cursor: "pointer",
                  transition: "transform 0.1s",
                  border: "1px solid #eee",
                  height: "240px", // Fixed height for the card
                  display: "flex",
                  flexDirection: "column"
                }}
                onMouseOver={e => e.currentTarget.style.borderColor = "#3f51b5"}
                onMouseOut={e => e.currentTarget.style.borderColor = "#eee"}
              >
                <div style={{ height: "110px", minHeight: "110px", backgroundColor: "#f9f9f9", display: "flex", alignItems: "center", justifyContent: "center", borderBottom: "1px solid #f0f0f0" }}>
                  {p.images?.[0]?.image?.url ? (
                    <img src={p.images[0].image.url} alt={p.title} style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain", padding: "5px" }} />
                  ) : (
                    <span style={{ fontSize: "30px" }}>📦</span>
                  )}
                </div>
                <div style={{ padding: "8px", flex: 1, display: "flex", flexDirection: "column", justifyContent: "space-between" }}>
                  <div>
                    <div style={{ fontSize: "11px", fontWeight: "bold", color: "#333", height: "30px", overflow: "hidden", display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", lineHeight: "15px" }}>{p.title}</div>

                    <div style={{ marginTop: "4px" }}>
                      <div style={{ fontSize: "13px", fontWeight: "bold", color: "#2e7d32" }}>{formatMoney(p.price)}</div>
                      {exchangeRate > 0 && (
                        <div style={{ fontSize: "10px", color: "#666" }}>BS {(p.price * exchangeRate).toLocaleString("es-VE", { minimumFractionDigits: 2 })}</div>
                      )}
                    </div>
                  </div>

                  <div style={{ display: "flex", justifyContent: "space-between", marginTop: "5px", paddingTop: "5px", borderTop: "1px dashed #eee" }}>
                    <div style={{ fontSize: "10px", color: "#dc3545", fontWeight: "bold" }}>Existen: {p.stockMain || 0}</div>
                    <div style={{ fontSize: "9px", color: "#777" }}>#{p.code?.substring(0, 8) || "---"}</div>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

export default POS;
