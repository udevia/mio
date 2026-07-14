import React, { useState, useEffect } from 'react';
import { toast } from 'react-toastify';
import './ReceptionTool.css'; // Reutilizamos base de estilos

const SupplierPaymentTool: React.FC = () => {
    const [suppliers, setSuppliers] = useState<any[]>([]);
    const [selectedSupplier, setSelectedSupplier] = useState('');
    const [pendingCxPs, setPendingCxPs] = useState<any[]>([]);
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    
    const [paymentData, setPaymentData] = useState({
        date: new Date().toISOString().split('T')[0],
        totalToPay: 0,
        method: 'cash',
        currency: 'USD',
        exchangeRate: 1, // Se actualizará con la tasa del día
        reference: '',
        notes: ''
    });

    const [allocations, setAllocations] = useState<Record<string, number>>({});

    const fetchSuppliers = async () => {
        try {
            const res = await fetch('/api/proveedores?limit=1000&sort=name');
            const data = await res.json();
            setSuppliers(data.docs || []);
        } catch (err) {
            console.error('Error fetching suppliers:', err);
        }
    };

    const fetchCxP = async (supplierId: string) => {
        setLoading(true);
        try {
            const res = await fetch(`/api/cxp?where[supplier][equals]=${supplierId}&where[status][not_in]=paid,cancelled&limit=100&depth=1`);
            const data = await res.json();
            setPendingCxPs(data.docs || []);
            
            // Inicializar abonos en 0
            const initialAllocations: Record<string, number> = {};
            data.docs?.forEach((doc: any) => {
                initialAllocations[doc.id] = 0;
            });
            setAllocations(initialAllocations);
        } catch (err) {
            toast.error('Error al cargar deudas del proveedor');
        } finally {
            setLoading(false);
        }
    };

    const fetchRateByDate = async (dateStr: string) => {
        try {
            // Buscamos la tasa publicada en esa fecha o la más reciente anterior
            const res = await fetch(`/api/exchange?where[createdAt][less_than_equal]=${dateStr}T23:59:59.999Z&sort=-createdAt&limit=1`);
            const d = await res.json();
            if (d.docs?.[0]) {
                setPaymentData(prev => ({ ...prev, exchangeRate: d.docs[0].rate || 1 }));
            }
        } catch (err) {
            console.error('Error fetching historical rate:', err);
        }
    };

    const handleDateChange = (newDate: string) => {
        setPaymentData(prev => ({ ...prev, date: newDate }));
        fetchRateByDate(newDate); // Actualiza la tasa al cambiar el día
    };

    const handleSupplierChange = (id: string) => {
        setSelectedSupplier(id);
        if (id) fetchCxP(id);
        else {
            setPendingCxPs([]);
            setAllocations({});
        }
    };

    const handleAllocationChange = (id: string, amount: number, max: number) => {
        if (amount > max) amount = max;
        if (amount < 0) amount = 0;
        
        const newAllocations = { ...allocations, [id]: amount };
        setAllocations(newAllocations);
        
        // Calcular nuevo total "Total a Pagar" basado en los abonos
        const total = Object.values(newAllocations).reduce((acc, val) => acc + val, 0);
        setPaymentData(prev => ({ ...prev, totalToPay: Math.round(total * 100) / 100 }));
    };

    const handleQuickPay = (id: string, fullAmount: number) => {
        handleAllocationChange(id, fullAmount, fullAmount);
    };

    const processPayments = async () => {
        const toProcess = Object.entries(allocations).filter(([_, amount]) => amount > 0);
        
        if (toProcess.length === 0) {
            alert("⚠️ No has asignado montos a ninguna factura.");
            return;
        }

        if (!window.confirm(`¿Confirmar el pago de $${paymentData.totalToPay} repartido en ${toProcess.length} facturas?`)) return;

        setSaving(true);
        try {
            // Procesamos cada pago (En el futuro esto podría ser un bulk-endpoint para evitar múltiples peticiones)
            for (const [cxpId, amount] of toProcess) {
                const body = {
                    cxp: cxpId,
                    supplier: selectedSupplier,
                    date: paymentData.date,
                    totalAmountBase: amount,
                    methods: [{
                        method: paymentData.method,
                        currency: paymentData.currency,
                        amount: paymentData.currency === 'VES' ? amount * paymentData.exchangeRate : amount,
                        exchangeRate: paymentData.currency === 'VES' ? paymentData.exchangeRate : undefined
                    }],
                    notes: `Pago procesado vía Herramienta PRO. Ref: ${paymentData.reference}. ${paymentData.notes}`
                };

                await fetch('/api/pagos-compras', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(body)
                });
            }

            alert("✅ Pagos procesados correctamente. Los saldos de las facturas han sido actualizados.");
            location.reload();
        } catch (err) {
            alert("Error al procesar los pagos.");
        } finally {
            setSaving(false);
        }
    };

    useEffect(() => { fetchSuppliers(); }, []);

    // Traer tasa del día (Placeholder o integración real)
    useEffect(() => {
        fetch('/api/exchange-rate?limit=1&sort=-createdAt')
            .then(r => r.json())
            .then(d => {
                if (d.docs?.[0]) setPaymentData(prev => ({ ...prev, exchangeRate: d.docs[0].rate || 1 }));
            });
    }, []);

    const totalDeuda = pendingCxPs.reduce((acc, it) => acc + (it.pendingBalance || 0), 0);

    return (
        <div className="reception-tool-container">
            <header className="reception-header" style={{ background: 'linear-gradient(90deg, #1e293b 0%, #0f172a 100%)' }}>
                <div className="header-left">
                    <h1>💳 Gestión de Pagos a Proveedores</h1>
                    <p className="subtitle">Liquidación de deudas, abonos y control de egresos.</p>
                </div>
            </header>

            <section className="top-dashboard">
                <div className="top-controls-grid" style={{ gridTemplateColumns: 'repeat(4, 1fr) auto' }}>
                    <div className="control-group">
                        <label>Proveedor</label>
                        <select value={selectedSupplier} onChange={(e) => handleSupplierChange(e.target.value)}>
                            <option value="">-- Seleccionar Proveedor --</option>
                            {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                        </select>
                    </div>
                    <div className="control-group">
                        <label>📅 Fecha de Pago</label>
                        <input type="date" value={paymentData.date} onChange={(e) => handleDateChange(e.target.value)} />
                    </div>
                    <div className="control-group">
                        <label>Método de Pago</label>
                        <select value={paymentData.method} onChange={(e) => setPaymentData({...paymentData, method: e.target.value})}>
                            <option value="cash">Efectivo Cash</option>
                            <option value="zelle">Zelle</option>
                            <option value="transfer">Transferencia Bancaria</option>
                            <option value="pagomovil">Pago Móvil / Bs</option>
                        </select>
                    </div>
                    <div className="control-group">
                        <label>Referencia / Comprobante</label>
                        <input type="text" placeholder="Nro de Operación" value={paymentData.reference} onChange={(e) => setPaymentData({...paymentData, reference: e.target.value})} />
                    </div>
                    <div className="btn-area">
                        <button className="btn-process-main" onClick={processPayments} disabled={saving || paymentData.totalToPay <= 0}>
                            {saving ? 'Procesando...' : 'REGISTRAR PAGO'}
                        </button>
                    </div>
                </div>
            </section>

            <div className="stats-summary" style={{ marginBottom: '15px' }}>
                <div className="stat-card" style={{ borderLeftColor: '#ef4444' }}>
                    <span className="stat-label">Deuda Total Pendiente</span>
                    <span className="stat-value">${totalDeuda.toLocaleString()}</span>
                </div>
                <div className="stat-card" style={{ borderLeftColor: '#3b82f6' }}>
                    <span className="stat-label">Monto a Liquidar HOY</span>
                    <span className="stat-value" style={{ color: '#059669' }}>${paymentData.totalToPay.toLocaleString()}</span>
                </div>
                {paymentData.method === 'pagomovil' && (
                    <div className="stat-card info">
                        <span className="stat-label">Tasa Cambio (Bs/$)</span>
                        <span className="stat-value" style={{ fontSize: '18px' }}>{paymentData.exchangeRate} Bs.</span>
                    </div>
                )}
            </div>

            {loading ? (
                <div className="no-data">Cargando cuentas pendientes...</div>
            ) : pendingCxPs.length > 0 ? (
                <div className="table-wrapper">
                    <table className="reception-table">
                        <thead>
                            <tr>
                                <th>Factura / Compra</th>
                                <th style={{ width: '120px' }}>Emisión</th>
                                <th style={{ width: '120px' }}>Vencimiento</th>
                                <th style={{ width: '120px' }}>Monto Original</th>
                                <th style={{ width: '120px' }}>Saldo Pendiente</th>
                                <th style={{ width: '150px' }}>Monto a Abonar ($)</th>
                                <th style={{ width: '80px' }}>Acciones</th>
                            </tr>
                        </thead>
                        <tbody>
                            {pendingCxPs.map((cxp) => (
                                <tr key={cxp.id}>
                                    <td>
                                        <div className="prod-info">
                                            <span className="prod-name">Factura: {cxp.purchase?.invoiceNumber || 'S/N'}</span>
                                            <span className="prod-sku">CxP: {cxp.id.slice(-6).toUpperCase()}</span>
                                        </div>
                                    </td>
                                    <td>{new Date(cxp.issueDate).toLocaleDateString()}</td>
                                    <td>
                                        <span style={{ color: new Date(cxp.dueDate) < new Date() ? '#ef4444' : 'inherit', fontWeight: new Date(cxp.dueDate) < new Date() ? 'bold' : 'normal' }}>
                                            {new Date(cxp.dueDate).toLocaleDateString()}
                                        </span>
                                    </td>
                                    <td>${cxp.totalAmount}</td>
                                    <td style={{ fontWeight: 'bold' }}>${cxp.pendingBalance}</td>
                                    <td>
                                        <input 
                                            type="number" 
                                            className="qty-input-pro" 
                                            style={{ borderColor: allocations[cxp.id] > 0 ? '#10b981' : '#ddd', width: '100%' }}
                                            value={allocations[cxp.id] || 0} 
                                            onChange={(e) => handleAllocationChange(cxp.id, Number(e.target.value), cxp.pendingBalance)}
                                        />
                                    </td>
                                    <td>
                                        <button className="btn-add-lot-mini" onClick={() => handleQuickPay(cxp.id, cxp.pendingBalance)} title="Liquidar factura completa">
                                            ✓
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            ) : selectedSupplier ? (
                <div className="no-data">Este proveedor no tiene deudas pendientes. ¡Está al día! 🟢</div>
            ) : (
                <div className="no-data">Selecciona un proveedor para ver su estado de cuenta.</div>
            )}
        </div>
    );
};

export default SupplierPaymentTool;
