import React, { useState, useEffect } from 'react';
import { toast } from 'react-toastify';
import './ReceptionTool.css'; // Reutilizamos base de estilos para consistencia
import { apiErrorMessage } from './apiErrorMessage';

const PurchaseTool: React.FC = () => {
    const [receptions, setReceptions] = useState<any[]>([]);
    const [selectedReception, setSelectedReception] = useState('');
    const [suppliers, setSuppliers] = useState<any[]>([]);
    const [selectedSupplier, setSelectedSupplier] = useState('');
    const [items, setItems] = useState<any[]>([]);
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);

    const [headerData, setHeaderData] = useState({
        invoiceNumber: '',
        date: new Date().toISOString().split('T')[0],
        expiryDate: '',
        paymentCondition: 'credito',
        warehouse: 'MAIN'
    });

    const [totals, setTotals] = useState({
        subtotal: 0,
        taxAmount: 0,
        totalAmount: 0
    });

    const fetchInitialData = async () => {
        try {
            const [repRes, supRes] = await Promise.all([
                fetch('/api/receptions?limit=100&sort=-createdAt&where[status][equals]=completed').then(r => r.json()),
                fetch('/api/proveedores?limit=1000').then(r => r.json())
            ]);
            setReceptions(repRes.docs || []);
            setSuppliers(supRes.docs || []);
        } catch (err) {
            console.error('Error fetching data:', err);
        }
    };

    const handleSelectReception = async (id: string) => {
        setSelectedReception(id);
        if (!id) { setItems([]); return; }

        setLoading(true);
        try {
            const res = await fetch(`/api/receptions/${id}?depth=2`); // Subimos depth para traer el proveedor
            const data = await res.json();
            
            // AUTO-POBLADO DE CABECERA
            if (data.purchaseOrder?.supplier) {
                const supId = typeof data.purchaseOrder.supplier === 'object' ? data.purchaseOrder.supplier.id : data.purchaseOrder.supplier;
                setSelectedSupplier(supId);
            }

            setHeaderData(prev => ({
                ...prev,
                invoiceNumber: data.invoiceNumber || '',
                date: data.invoiceDate ? data.invoiceDate.split('T')[0] : prev.date
            }));

            const gridItems = (data.items || []).map((it: any) => {
                const cost = Number(it.price) || 0;
                const prod = it.product;
                const currentPrice = prod?.price || 0;
                const currentProfit = prod?.profitMargin || 0;

                return {
                    id: it.id,
                    product: prod?.id || it.product,
                    productName: prod?.title || it.productName,
                    sku: prod?.sku || 'N/A',
                    quantity: Number(it.quantityReceived) || 0,
                    unitCost: cost,
                    tasaIva: '16',
                    currentPrice: currentPrice,
                    currentProfit: currentProfit,
                    newProfit: currentProfit,
                    newPrice: currentPrice,
                    totalLine: Number(it.quantityReceived) * cost,
                    lotNumber: it.lotNumber || '',
                    expiryDate: it.expiryDate || '',
                };
            });
            setItems(gridItems);
        } catch (err) {
            toast.error('Error cargando ítems de recepción');
        } finally { setLoading(false); }
    };

    const updateItem = (index: number, field: string, value: any) => {
        setItems(prev => {
            const newItems = [...prev];
            const item = { ...newItems[index], [field]: value };

            const cost = Number(item.unitCost) || 0;
            
            // Lógica de Sincronización Costo -> Utilidad -> Precio
            if (field === 'unitCost' || field === 'newProfit') {
                const profit = Number(item.newProfit) || 0;
                item.newPrice = Math.round((cost * (1 + (profit / 100))) * 100) / 100;
            } 
            else if (field === 'newPrice') {
                const price = Number(item.newPrice) || 0;
                item.newProfit = cost > 0 ? Math.round(((price / cost) - 1) * 10000) / 100 : 0;
            }

            item.totalLine = (Number(item.quantity) || 0) * cost;
            newItems[index] = item;
            return newItems;
        });
    };

    useEffect(() => {
        let sub = 0;
        let tax = 0;
        items.forEach(it => {
            const line = Number(it.totalLine) || 0;
            sub += line;
            if (it.tasaIva === '16') tax += line * 0.16;
            else if (it.tasaIva === '8') tax += line * 0.08;
        });
        setTotals({
            subtotal: Math.round(sub * 100) / 100,
            taxAmount: Math.round(tax * 100) / 100,
            totalAmount: Math.round((sub + tax) * 100) / 100
        });
    }, [items]);

    const handleSavePurchase = async () => {
        if (!selectedSupplier || !headerData.invoiceNumber || !headerData.date || !headerData.expiryDate || items.length === 0) {
            alert("⚠️ Datos Faltantes: Debes ingresar el Proveedor, Número de Factura, Fecha de Emisión y Fecha de Vencimiento para procesar esta compra.");
            return;
        }

        if (!window.confirm(`¿Deseas procesar esta compra por un total de $${totals.totalAmount}?`)) return;

        setSaving(true);
        try {
            const purchaseBody = {
                invoiceNumber: headerData.invoiceNumber,
                supplier: selectedSupplier,
                receptionSource: selectedReception,
                date: headerData.date,
                paymentExpiryDate: headerData.expiryDate,
                status: 'completed',
                warehouse: headerData.warehouse,
                paymentCondition: headerData.paymentCondition,
                items: items.map(it => ({
                    product: it.product,
                    quantity: it.quantity,
                    unitCost: it.unitCost,
                    tasaIva: it.tasaIva,
                    newPrice: it.newPrice,
                    newProfitMargin: it.newProfit,
                    lotNumber: it.lotNumber,
                    expiryDate: it.expiryDate
                }))
            };

            const res = await fetch('/api/compras', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(purchaseBody)
            });

            if (res.ok) {
                const data = await res.json();
                alert(`✅ Compra procesada con éxito.\nInventario Cargado y CxP Generada.`);
                window.open(`/api/print/purchase/${data.doc.id}`, '_blank');
                location.reload();
            } else {
                const err = await res.json().catch(() => null);
                alert(`❌ Error: ${apiErrorMessage(err, 'No se pudo guardar la compra')}`);
            }
        } catch (err) {
            alert("Error crítico de conexión.");
        } finally { setSaving(false); }
    };

    useEffect(() => { fetchInitialData(); }, []);

    return (
        <div className="reception-tool-container">
            <header className="reception-header" style={{ background: 'linear-gradient(90deg, #1e293b 0%, #334155 100%)' }}>
                <div className="header-left">
                    <h1>🧾 Carga de Compra Profesional</h1>
                    <p className="subtitle">Gestor avanzado de facturación de proveedores y precios.</p>
                </div>
            </header>

            <section className="top-dashboard">
                <div className="top-controls-grid" style={{ gridTemplateColumns: 'repeat(3, 1fr) 120px 120px 200px auto' }}>
                    <div className="control-group">
                        <label>Proveedor</label>
                        <select value={selectedSupplier} onChange={(e) => setSelectedSupplier(e.target.value)}>
                            <option value="">-- Seleccionar Proveedor --</option>
                            {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                        </select>
                    </div>
                    <div className="control-group">
                        <label>Importar Recepción</label>
                        <select value={selectedReception} onChange={(e) => handleSelectReception(e.target.value)}>
                            <option value="">-- Sin Recepción --</option>
                            {receptions.map(r => <option key={r.id} value={r.id}>{r.receptionNumber} - {r.invoiceNumber || 'S/N'}</option>)}
                        </select>
                    </div>
                    <div className="control-group">
                        <label>N° Factura</label>
                        <input type="text" value={headerData.invoiceNumber} onChange={(e) => setHeaderData({...headerData, invoiceNumber: e.target.value})} />
                    </div>
                    <div className="control-group">
                        <label>📅 Emisión</label>
                        <input type="date" value={headerData.date} onChange={(e) => setHeaderData({...headerData, date: e.target.value})} style={{ borderColor: '#ef4444' }} />
                    </div>
                    <div className="control-group">
                        <label>⌛ Vencimiento</label>
                        <input type="date" value={headerData.expiryDate} onChange={(e) => setHeaderData({...headerData, expiryDate: e.target.value})} style={{ borderColor: '#ef4444' }} />
                    </div>
                    <div className="control-group">
                        <label>Almacén / Destino</label>
                        <select value={headerData.warehouse} onChange={(e) => setHeaderData({...headerData, warehouse: e.target.value})}>
                            <option value="MAIN">Sala de Ventas (Principal)</option>
                            <option value="SHOWROOM">Showroom / Galería</option>
                        </select>
                    </div>
                    <div className="btn-area">
                        <button className="btn-process-main" onClick={handleSavePurchase} disabled={saving || items.length === 0} style={{ background: '#059669' }}>
                            {saving ? 'Procesando...' : 'FINALIZAR COMPRA'}
                        </button>
                    </div>
                </div>
            </section>

            <div className="stats-summary" style={{ marginBottom: '15px' }}>
                <div className="stat-card" style={{ borderLeftColor: '#3b82f6' }}>
                    <span className="stat-label">Subtotal</span>
                    <span className="stat-value">${totals.subtotal.toLocaleString()}</span>
                </div>
                <div className="stat-card" style={{ borderLeftColor: '#f59e0b' }}>
                    <span className="stat-label">IVA Total</span>
                    <span className="stat-value">${totals.taxAmount.toLocaleString()}</span>
                </div>
                <div className="stat-card" style={{ borderLeftColor: '#10b981' }}>
                    <span className="stat-label">TOTAL FACTURA</span>
                    <span className="stat-value">${totals.totalAmount.toLocaleString()}</span>
                </div>
            </div>

            {loading ? (
                <div className="no-data">Cargando ítems...</div>
            ) : items.length > 0 ? (
                <div className="table-wrapper">
                    <table className="reception-table">
                        <thead>
                            <tr>
                                <th>Producto / SKU</th>
                                <th style={{ width: '60px' }}>Cant.</th>
                                <th style={{ width: '90px' }}>Lote / Venc.</th>
                                <th style={{ width: '100px' }}>Costo Unit.</th>
                                <th style={{ width: '80px' }}>IVA</th>
                                <th style={{ width: '90px' }}>PVP Actual</th>
                                <th style={{ width: '80px' }}>Util. %</th>
                                <th style={{ width: '100px' }}>Nuevo PVP</th>
                                <th style={{ width: '100px', textAlign: 'right' }}>Total</th>
                            </tr>
                        </thead>
                        <tbody>
                            {items.map((item, index) => (
                                <tr key={index}>
                                    <td>
                                        <div className="prod-info">
                                            <span className="prod-name">{item.productName}</span>
                                            <span className="prod-sku">{item.sku}</span>
                                        </div>
                                    </td>
                                    <td>{item.quantity}</td>
                                    <td>
                                        <div style={{ fontSize: '0.75rem', lineHeight: '1.2' }}>
                                            {item.lotNumber ? <strong>{item.lotNumber}</strong> : <span style={{color: '#9ca3af'}}>S/Loe</span>}
                                            <br />
                                            {item.expiryDate ? <span style={{color: '#ef4444'}}>{item.expiryDate.split('T')[0]}</span> : ''}
                                        </div>
                                    </td>
                                    <td>
                                        <input type="number" className="qty-input-pro" value={item.unitCost} onChange={(e) => updateItem(index, 'unitCost', e.target.value)} />
                                    </td>
                                    <td>
                                        <select className="lot-input-mini" value={item.tasaIva} onChange={(e) => updateItem(index, 'tasaIva', e.target.value)}>
                                            <option value="16">16%</option>
                                            <option value="8">8%</option>
                                            <option value="0">0%</option>
                                        </select>
                                    </td>
                                    <td style={{ color: '#6b7280' }}>${item.currentPrice}</td>
                                    <td>
                                        <input type="number" className="qty-input-pro" style={{ borderColor: '#f59e0b' }} value={item.newProfit} onChange={(e) => updateItem(index, 'newProfit', e.target.value)} />
                                    </td>
                                    <td>
                                        <input type="number" className="qty-input-pro" style={{ borderColor: '#10b981' }} value={item.newPrice} onChange={(e) => updateItem(index, 'newPrice', e.target.value)} />
                                    </td>
                                    <td style={{ textAlign: 'right', fontWeight: 'bold' }}>${item.totalLine.toFixed(2)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            ) : (
                <div className="no-data">Importa una recepción para comenzar la carga de costos.</div>
            )}
        </div>
    );
};

export default PurchaseTool;
