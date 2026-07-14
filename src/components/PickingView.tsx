import React, { useState, useEffect, useRef } from 'react';
import { Html5QrcodeScanner } from 'html5-qrcode';

const PickingView: React.FC = () => {
    const [orders, setOrders] = useState<any[]>([]);
    const [selectedOrder, setSelectedOrder] = useState<any | null>(null);
    const [pickedItems, setPickedItems] = useState<any[]>([]);
    const [scannerValue, setScannerValue] = useState('');
    const [flash, setFlash] = useState<'success' | 'error' | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [processing, setProcessing] = useState(false);
    
    const [isCameraOpen, setIsCameraOpen] = useState(false);
    const lastCameraScanRef = useRef<{ [code: string]: number }>({});
    
    const scannerRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        fetchPickingData();
    }, []);

    // Mantener el foco en el escáner siempre
    useEffect(() => {
        if (selectedOrder && scannerRef.current) {
            scannerRef.current.focus();
        }
    }, [selectedOrder, flash]);

    const fetchPickingData = async () => {
        setLoading(true);
        setError('');
        try {
            const res = await fetch('/api/sistema-picking/lista');
            if (res.ok) {
                const data = await res.json();
                if (data.orders && data.orders.length > 0) {
                    setOrders(data.orders);
                } else if (data.message) {
                    setError(`INFO: ${data.message}`);
                } else {
                    setOrders([]);
                }
            } else {
                setError(`Error de servidor (${res.status})`);
            }
        } catch (err) {
            setError('No se pudo conectar con el servidor.');
        }
        setLoading(false);
    };

    const selectOrder = (ord: any) => {
        setSelectedOrder(ord);
        // Inicializar el picking localmente
        const initial = ord.products.map((p: any) => ({
            ...p,
            picked: 0,
            pending: p.quantity
        }));
        setPickedItems(initial);
        setScannerValue('');
        setIsCameraOpen(false);
    };

    // GENERADOR DE SONIDOS (Sin archivos externos)
    const playSound = (type: 'success' | 'error') => {
        try {
            const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
            const oscillator = audioCtx.createOscillator();
            const gainNode = audioCtx.createGain();

            oscillator.connect(gainNode);
            gainNode.connect(audioCtx.destination);

            if (type === 'success') {
                oscillator.type = 'sine';
                oscillator.frequency.setValueAtTime(880, audioCtx.currentTime); // La
                gainNode.gain.setValueAtTime(0.1, audioCtx.currentTime);
                oscillator.start();
                oscillator.stop(audioCtx.currentTime + 0.1);
            } else {
                oscillator.type = 'sawtooth';
                oscillator.frequency.setValueAtTime(110, audioCtx.currentTime); // Bajo
                gainNode.gain.setValueAtTime(0.1, audioCtx.currentTime);
                oscillator.start();
                oscillator.stop(audioCtx.currentTime + 0.5);
            }
        } catch (e) {
            console.warn('Audio no disponible');
        }
    };

    const processScanLogic = (codeValue: string) => {
        const code = codeValue.trim().toUpperCase();
        if (!code) return;

        setPickedItems(prevList => {
            const itemIdx = prevList.findIndex(it => 
                it.sku.toUpperCase() === code || 
                (it.code && it.code.toUpperCase() === code)
            );

            if (itemIdx === -1) {
                setTimeout(() => triggerAlert('error'), 0);
                return prevList;
            } else {
                const item = prevList[itemIdx];
                if (item.pending > 0) {
                    const newList = [...prevList];
                    newList[itemIdx] = {
                        ...newList[itemIdx],
                        picked: newList[itemIdx].picked + 1,
                        pending: newList[itemIdx].pending - 1
                    };
                    setTimeout(() => triggerAlert('success'), 0);
                    return newList;
                } else {
                    setTimeout(() => triggerAlert('error'), 0);
                    return prevList;
                }
            }
        });
    };

    const handleCameraScanSuccess = (decodedText: string) => {
        const now = Date.now();
        const lastScanned = lastCameraScanRef.current[decodedText];
        if (lastScanned && now - lastScanned < 1500) {
            return;
        }
        lastCameraScanRef.current[decodedText] = now;
        processScanLogic(decodedText);
    };

    useEffect(() => {
        if (isCameraOpen) {
            const scanner = new Html5QrcodeScanner("reader", {
                qrbox: { width: 250, height: 250 },
                fps: 10,
            }, false);

            scanner.render(handleCameraScanSuccess, undefined);

            return () => {
                scanner.clear().catch(console.error);
            };
        }
    }, [isCameraOpen]);

    const handleScan = (e: React.FormEvent) => {
        e.preventDefault();
        processScanLogic(scannerValue);
        setScannerValue('');
    };

    const triggerAlert = (type: 'success' | 'error') => {
        playSound(type);
        setFlash(type);
        setTimeout(() => setFlash(null), 500);
    };

    const finishPicking = async () => {
        if (!selectedOrder) return;
        const allDone = pickedItems.every(it => it.pending === 0);
        if (!allDone) {
            if (!window.confirm("Aún faltan productos por despachar. ¿Desea cerrar la factura incompleta?")) return;
        }

        setProcessing(true);
        try {
            const res = await fetch('/api/sistema-picking/mark-packed', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ orderId: selectedOrder.id })
            });

            if (res.ok) {
                alert('¡Orden embalada y lista para despacho!');
                setSelectedOrder(null);
                fetchPickingData();
            } else {
                const data = await res.json().catch(() => ({}));
                alert('Error del servidor: ' + (data.error || res.statusText || 'Error desconocido'));
            }
        } catch (err: any) {
            alert('Fallo de red al intentar comunicarse con el servidor: ' + err.message);
        }
        setProcessing(false);
    };

    const allPicked = pickedItems.length > 0 && pickedItems.every(it => it.pending === 0);

    if (loading) return <div style={{ padding: '40px' }}>📦 Abriendo almacén...</div>;

    return (
        <div className="picking-container" style={{ 
            background: flash === 'error' ? '#ff8787' : flash === 'success' ? '#63e6be' : '#f8f9fa',
            transition: 'background 0.2s ease',
            minHeight: '100vh',
            fontFamily: 'sans-serif'
        }}>
            <style>{`
                .picking-container {
                    padding: 30px;
                }
                .order-grid {
                    display: grid;
                    grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
                    gap: 20px;
                }
                .sticky-header {
                    position: -webkit-sticky;
                    position: sticky;
                    top: 0;
                    z-index: 1000;
                    background: #fff;
                    padding: 20px 30px;
                    border-radius: 0 0 20px 20px;
                    box-shadow: 0 10px 30px rgba(0,0,0,0.1);
                    margin-bottom: 20px;
                    align-self: flex-start;
                    width: 100%;
                    box-sizing: border-box;
                    max-height: 95vh;
                    overflow-y: auto;
                }
                .picking-table th, .picking-table td {
                    padding: 15px;
                }
                .product-image-container {
                    width: 100px;
                    height: 100px;
                    flex-shrink: 0;
                }
                .product-info {
                    flex: 1;
                }
                .scan-input {
                    font-size: 22px;
                    padding: 15px;
                }
                .finish-btn {
                    font-size: 20px;
                    padding: 20px;
                    margin-top: 30px;
                }

                /* RESPONSIVE MOBILE */
                @media (max-width: 600px) {
                    .picking-container {
                        padding: 10px;
                    }
                    .order-grid {
                        grid-template-columns: 1fr;
                        gap: 15px;
                    }
                    .sticky-header {
                        padding: 15px;
                        margin-bottom: 15px;
                    }
                    .header-top {
                        flex-direction: column;
                        align-items: flex-start !important;
                        gap: 10px;
                    }
                    .scan-input {
                        font-size: 18px;
                        padding: 12px;
                    }
                    .picking-table thead {
                        display: none;
                    }
                    .picking-table tr {
                        display: flex;
                        flex-direction: column;
                        padding: 15px 0;
                        border-bottom: 2px solid #eee !important;
                    }
                    .picking-table td {
                        padding: 5px 0 !important;
                        text-align: left !important;
                        display: flex;
                        justify-content: space-between;
                        align-items: center;
                        width: 100%;
                    }
                    .picking-table td:first-child {
                        flex-direction: row;
                        align-items: flex-start;
                        gap: 10px;
                        margin-bottom: 10px;
                    }
                    .picking-table td:not(:first-child)::before {
                        content: attr(data-label);
                        font-weight: bold;
                        color: #666;
                        font-size: 13px;
                    }
                    .product-image-container {
                        width: 60px;
                        height: 60px;
                    }
                    .product-title {
                        font-size: 15px !important;
                    }
                    .finish-btn {
                        font-size: 16px;
                        padding: 15px;
                        margin-top: 15px;
                    }
                }
            `}</style>
            
            {!selectedOrder ? (
                // MODO LISTA DE SELECCION
                <div>
                    <h1 style={{ marginBottom: '20px', fontSize: '24px' }}>🚛 Facturas por Despachar (Picking)</h1>
                    <div className="order-grid">
                        {orders.map(o => (
                            <div key={o.id} onClick={() => selectOrder(o)} style={{ background: '#fff', padding: '20px', borderRadius: '12px', cursor: 'pointer', border: '1px solid #ddd', boxShadow: '0 4px 6px rgba(0,0,0,0.05)' }}>
                                <div style={{ fontSize: '18px', fontWeight: 'bold' }}>{o.number}</div>
                                <div style={{ fontSize: '14px', color: '#1c7ed6', fontWeight: 'bold' }}>{o.clientName}</div>
                                <div style={{ marginTop: '10px', fontSize: '12px', color: '#888' }}>{o.products.length} Items en el pedido</div>
                            </div>
                        ))}
                        {orders.length === 0 && !error && <div style={{ padding: '20px', color: '#666' }}>No hay pedidos facturados pendientes.</div>}
                        {error && <div style={{ padding: '20px', color: '#fa5252' }}>{error}</div>}
                    </div>
                </div>
            ) : (
                // MODO ESCANEO INTERACTIVO
                <div style={{ maxWidth: '1000px', margin: '0 auto', display: 'flex', flexDirection: 'column' }}>
                    
                    {/* CABECERA FIJA (Sticky) */}
                    <div className="sticky-header">
                        <div className="header-top" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '15px' }}>
                            <button onClick={() => setSelectedOrder(null)} style={{ background: '#eee', border: 'none', padding: '8px 15px', borderRadius: '8px', cursor: 'pointer' }}>⬅ Regresar</button>
                            <h2 style={{ margin: 0, fontSize: '18px' }}>Picking: {selectedOrder.number}</h2>
                            <div style={{ padding: '5px 15px', background: '#40c057', color: '#fff', borderRadius: '20px', fontSize: '12px', fontWeight: 'bold' }}>FACTURADO</div>
                        </div>

                        <div style={{ marginBottom: '15px', padding: '10px 15px', background: '#e7f5ff', borderRadius: '8px', fontSize: '14px' }}>
                            <strong>Cliente:</strong> {selectedOrder.clientName}
                        </div>

                        {/* ZONA DE ESCANEO */}
                        <form onSubmit={handleScan} style={{ textAlign: 'center' }}>
                            <label style={{ display: 'block', marginBottom: '8px', fontWeight: 'bold', fontSize: '15px' }}>
                                {flash === 'error' ? '❌ CÓDIGO INVÁLIDO' : flash === 'success' ? '✅ PRODUCTO OK' : '🔍 ESCANEE PRODUCTO'}
                            </label>
                            <div style={{ position: 'relative', width: '100%' }}>
                                <input 
                                    ref={scannerRef}
                                    type="text" 
                                    autoFocus
                                    value={scannerValue}
                                    onChange={(e) => setScannerValue(e.target.value)}
                                    placeholder="Escanee SKU o Código..."
                                    className="scan-input"
                                    style={{ 
                                        width: '100%', 
                                        borderRadius: '12px', 
                                        border: flash === 'error' ? '3px solid #fa5252' : '2px solid #228be6', 
                                        textAlign: 'center',
                                        outline: 'none',
                                        background: flash === 'error' ? '#fff5f5' : '#fff',
                                        boxShadow: '0 4px 10px rgba(0,0,0,0.05)',
                                        paddingRight: '60px',
                                        boxSizing: 'border-box'
                                    }}
                                />
                                <button 
                                    type="button" 
                                    onClick={() => setIsCameraOpen(!isCameraOpen)}
                                    title="Escanear con Cámara"
                                    style={{
                                        position: 'absolute',
                                        right: '10px',
                                        top: '50%',
                                        transform: 'translateY(-50%)',
                                        background: isCameraOpen ? '#fa5252' : '#e7f5ff',
                                        color: isCameraOpen ? '#fff' : '#1c7ed6',
                                        border: 'none',
                                        borderRadius: '8px',
                                        width: '40px',
                                        height: '40px',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        cursor: 'pointer',
                                        fontSize: '20px',
                                        transition: 'background 0.3s'
                                    }}
                                >
                                    📷
                                </button>
                            </div>
                        </form>

                        {isCameraOpen && (
                            <div style={{ marginTop: '15px', background: '#f8f9fa', padding: '10px', borderRadius: '12px', border: '1px solid #ddd' }}>
                                <div id="reader" style={{ width: '100%', maxWidth: '500px', margin: '0 auto', borderRadius: '12px', overflow: 'hidden', background: '#000' }}></div>
                                <button onClick={() => setIsCameraOpen(false)} style={{ display: 'block', margin: '15px auto 5px', padding: '10px 25px', borderRadius: '20px', background: '#333', color: '#fff', border: 'none', cursor: 'pointer', fontWeight: 'bold' }}>
                                    ✖ Cerrar Cámara
                                </button>
                            </div>
                        )}
                    </div>

                    {/* CUERPO DE LA TABLA (Scrollable) */}
                    <div style={{ background: '#fff', padding: '10px 20px', borderRadius: '20px', boxShadow: '0 5px 15px rgba(0,0,0,0.05)' }}>
                        <table className="picking-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
                            <thead>
                                <tr style={{ textAlign: 'left', borderBottom: '2px solid #ddd' }}>
                                    <th style={{ flex: 1 }}>Producto</th>
                                    <th style={{ textAlign: 'center' }}>Facturado</th>
                                    <th style={{ textAlign: 'center' }}>Pendiente</th>
                                    <th style={{ textAlign: 'center' }}>Despachado</th>
                                </tr>
                            </thead>
                            <tbody>
                                {pickedItems.map((item, i) => (
                                    <tr key={i} style={{ 
                                        borderBottom: '1px solid #eee', 
                                        background: item.pending === 0 ? '#ebfbee' : 'transparent',
                                        transition: 'background 0.3s'
                                    }}>
                                        <td>
                                            <div className="product-image-container" style={{ overflow: 'hidden', borderRadius: '10px', border: '1px solid #ddd', boxShadow: '0 2px 5px rgba(0,0,0,0.1)' }}>
                                                <img src={item.image} alt={item.title} style={{ width: '100%', height: '100%', objectFit: 'contain', background: '#fff' }} />
                                            </div>
                                            <div className="product-info">
                                                <div className="product-title" style={{ fontWeight: 'bold', fontSize: '17px', color: '#1a1a1a', marginBottom: '3px' }}>{item.title}</div>
                                                <div style={{ color: '#666', fontSize: '13px' }}>SKU: {item.sku}</div>
                                                {item.code && <div style={{ color: '#007bff', fontSize: '11px', fontWeight: 'bold' }}>COD: {item.code}</div>}
                                            </div>
                                        </td>
                                        <td data-label="Facturado" style={{ textAlign: 'center', fontSize: '18px' }}>{item.quantity}</td>
                                        <td data-label="Pendiente" style={{ textAlign: 'center', fontSize: '20px', fontWeight: 'bold', color: item.pending > 0 ? '#fa5252' : '#888' }}>{item.pending}</td>
                                        <td data-label="Despachado" style={{ textAlign: 'center', fontSize: '20px', fontWeight: 'bold', color: '#2b8a3e' }}>{item.picked}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    <button 
                        className="finish-btn"
                        onClick={finishPicking}
                        disabled={processing || !allPicked}
                        style={{ 
                            width: '100%', 
                            borderRadius: '12px', 
                            background: allPicked ? '#40c057' : '#ced4da', 
                            color: '#fff', 
                            border: 'none', 
                            cursor: allPicked ? 'pointer' : 'not-allowed',
                            fontWeight: 'bold',
                            boxShadow: allPicked ? '0 4px 15px rgba(64,192,87,0.3)' : 'none'
                        }}
                    >
                        {allPicked ? '✅ FINALIZAR Y EMBALAR' : `Faltan items por escanear`}
                    </button>
                    
                    {/* Espaciado inferior para mobile */}
                    <div style={{ height: '40px' }}></div>
                </div>
            )}
        </div>
    );
};

export default PickingView;
