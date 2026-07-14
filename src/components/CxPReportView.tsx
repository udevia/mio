import React, { useState, useEffect } from 'react';
import { useConfig } from 'payload/components/utilities';

const CxPReportView: React.FC = () => {
    const [data, setData] = useState<any>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [viewMode, setViewMode] = useState<'summary' | 'details'>('summary');
    const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

    useEffect(() => {
        fetchData();
    }, []);

    const fetchData = async () => {
        setLoading(true);
        try {
            const res = await fetch('/api/cxp/reports/aging-analysis');
            if (res.ok) {
                const result = await res.json();
                setData(result);
            } else {
                setError('Error al cargar datos de CxP');
            }
        } catch (err) {
            setError('Error de conexión');
        }
        setLoading(false);
    };

    const fmtMoney = (val: number) => {
        return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(val);
    };

    const getAgingBadge = (days: number) => {
        if (days < 0) return { bg: '#fff5f5', color: '#fa5252', label: `Vencida (${Math.abs(days)}d)` };
        if (days === 0) return { bg: '#fff9db', color: '#fab005', label: 'Vence HOY' };
        if (days <= 3) return { bg: '#fff4e6', color: '#fd7e14', label: `En ${days}d` };
        return { bg: '#ebfbee', color: '#2b8a3e', label: `Al día (${days}d)` };
    };

    if (loading) return <div style={{ padding: '40px' }}>Calculando análisis de vencimientos...</div>;
    if (error) return <div style={{ padding: '40px', color: 'red' }}>{error}</div>;

    const sortedDetails = [...(data?.details || [])].sort((a, b) => {
        return sortOrder === 'asc' ? a.daysDiff - b.daysDiff : b.daysDiff - a.daysDiff;
    });

    const grandTotal = data?.details.reduce((acc: number, item: any) => acc + (item.pendingBalance || 0), 0) || 0;

    return (
        <div style={{ padding: '20px', background: '#f8f9fa', minHeight: '100vh', fontFamily: 'sans-serif' }} className="report-container">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '25px', borderBottom: '2px solid #eee', paddingBottom: '15px' }} className="no-print">
                <div>
                    <h1 style={{ margin: 0, color: '#2c3e50' }}>📊 Análisis de Vencimiento (CxP)</h1>
                    <p style={{ color: '#666', margin: '5px 0 0 0' }}>Estado global de cuentas por pagar a proveedores.</p>
                </div>
                <div style={{ display: 'flex', gap: '10px' }}>
                    <button 
                        onClick={() => window.print()}
                        style={{ padding: '10px 20px', borderRadius: '6px', border: 'none', background: '#2b8a3e', color: '#fff', cursor: 'pointer', boxShadow: '0 2px 4px rgba(0,0,0,0.1)' }}
                    >
                        🖨️ Imprimir Reporte
                    </button>
                    <button 
                        onClick={() => setViewMode('summary')}
                        style={{ padding: '10px 20px', borderRadius: '6px', border: 'none', background: viewMode === 'summary' ? '#1c7ed6' : '#fff', color: viewMode === 'summary' ? '#fff' : '#444', cursor: 'pointer', boxShadow: '0 2px 4px rgba(0,0,0,0.1)' }}
                    >
                        Resumen Proveedores
                    </button>
                    <button 
                        onClick={() => setViewMode('details')}
                        style={{ padding: '10px 20px', borderRadius: '6px', border: 'none', background: viewMode === 'details' ? '#1c7ed6' : '#fff', color: viewMode === 'details' ? '#fff' : '#444', cursor: 'pointer', boxShadow: '0 2px 4px rgba(0,0,0,0.1)' }}
                    >
                        Detalle de Facturas
                    </button>
                    <button onClick={fetchData} style={{ padding: '10px', borderRadius: '6px', border: '1px solid #ddd', background: '#fff', cursor: 'pointer' }}>🔄</button>
                </div>
            </div>

            {/* ENCABEZADO DE TOTALES (SOLO PARA IMPRESIÓN Y CABECERA) */}
            <div style={{ background: '#2c3e50', color: '#fff', padding: '20px', borderRadius: '10px', marginBottom: '30px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }} className="print-header">
                <div>
                    <h2 style={{ margin: 0, opacity: 0.8, fontSize: '16px', textTransform: 'uppercase' }}>Deuda Total de Inversiones LOAN</h2>
                    <div style={{ fontSize: '38px', fontWeight: 'bold' }}>{fmtMoney(grandTotal)}</div>
                </div>
                <div style={{ textAlign: 'right' }} className="only-print">
                    <div style={{ fontSize: '14px' }}>Fecha de Reporte: {new Date().toLocaleDateString()}</div>
                    <div style={{ fontSize: '12px', opacity: 0.7 }}>*** Documento de Control Interno ***</div>
                </div>
            </div>

            {viewMode === 'summary' ? (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '20px' }}>
                    {data?.summary.map((sup: any, i: number) => (
                        <div key={i} style={{ background: '#fff', padding: '20px', borderRadius: '10px', boxShadow: '0 2px 10px rgba(0,0,0,0.05)', borderLeft: sup.oldestInvoiceDays < 0 ? '5px solid #fa5252' : '5px solid #2b8a3e' }}>
                            <h3 style={{ margin: '0 0 5px 0' }}>{sup.supplierName}</h3>
                            <p style={{ color: '#888', fontSize: '12px', margin: '0 0 15px 0' }}>RIF: {sup.rif} | {sup.invoiceCount} Facturas</p>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                <div>
                                    <span style={{ fontSize: '12px', color: '#666' }}>Saldo Pendiente</span>
                                    <div style={{ fontSize: '20px', fontWeight: 'bold', color: '#2c3e50' }}>{fmtMoney(sup.totalPending)}</div>
                                </div>
                                <div style={{ textAlign: 'right' }}>
                                    <span style={{ fontSize: '11px', color: '#666' }}>{sup.oldestInvoiceDays < 0 ? 'Mora más antigua' : 'Vencimiento más pronto'}</span>
                                    <div style={{ color: sup.oldestInvoiceDays < 0 ? '#fa5252' : '#666', fontWeight: 'bold' }}>
                                        {Math.abs(sup.oldestInvoiceDays)} días
                                    </div>
                                </div>
                            </div>
                        </div>
                    ))}
                </div>
            ) : (
                <div style={{ background: '#fff', borderRadius: '8px', boxShadow: '0 2px 10px rgba(0,0,0,0.05)', overflow: 'hidden' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                        <thead>
                            <tr style={{ background: '#f1f3f5', textAlign: 'left', borderBottom: '2px solid #dee2e6' }}>
                                <th style={{ padding: '15px' }}>Proveedor</th>
                                <th style={{ padding: '15px' }}>Factura</th>
                                <th style={{ padding: '15px' }}>Fecha Emisión</th>
                                <th style={{ padding: '15px', cursor: 'pointer' }} onClick={() => setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc')}>
                                    Fecha Vencimiento {sortOrder === 'asc' ? '↑' : '↓'}
                                </th>
                                <th style={{ padding: '15px', textAlign: 'right' }}>Monto Pendiente</th>
                                <th style={{ padding: '15px', textAlign: 'center' }}>Estado Vencimiento</th>
                            </tr>
                        </thead>
                        <tbody>
                            {sortedDetails.map((item: any) => {
                                const badge = getAgingBadge(item.daysDiff);
                                return (
                                    <tr key={item.id} style={{ borderBottom: '1px solid #eee' }}>
                                        <td style={{ padding: '15px' }}>
                                            <strong>{item.supplierName}</strong><br/>
                                            <small style={{ color: '#888' }}>{item.rif}</small>
                                        </td>
                                        <td style={{ padding: '15px' }}>{item.invoice}</td>
                                        <td style={{ padding: '15px' }}>{new Date(item.issueDate).toLocaleDateString()}</td>
                                        <td style={{ padding: '15px' }}>{new Date(item.dueDate).toLocaleDateString()}</td>
                                        <td style={{ padding: '15px', textAlign: 'right', fontWeight: 'bold' }}>{fmtMoney(item.pendingBalance)}</td>
                                        <td style={{ padding: '15px', textAlign: 'center' }}>
                                            <span style={{ 
                                                padding: '4px 10px', 
                                                borderRadius: '20px', 
                                                fontSize: '11px', 
                                                fontWeight: 'bold',
                                                background: badge.bg,
                                                color: badge.color
                                            }}>
                                                {badge.label}
                                            </span>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}

            <style dangerouslySetInnerHTML={{ __html: `
                @media print {
                    .no-print, .nav, .nav__group, header, aside { display: none !important; }
                    .only-print { display: block !important; }
                    .report-container { padding: 0 !important; background: #fff !important; }
                    .print-header { background: #eee !important; color: #000 !important; border: 1px solid #ccc !important; border-radius: 0 !important; }
                    table { font-size: 11px !important; }
                    th, td { padding: 8px !important; border-bottom: 1px solid #ddd !important; }
                    tr { page-break-inside: avoid; }
                    body { font-size: 12px; }
                }
                .only-print { display: none; }
            `}} />
        </div>
    );
};

export default CxPReportView;
