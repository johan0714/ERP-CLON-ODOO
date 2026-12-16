import React, { useState, useEffect, useMemo } from 'react';
import api from '../../api/client';
import ControlPanel from '../../components/ControlPanel';
import { formatCOP } from '../../utils/format';
import { getPresentationBadge } from '../inventory/InventoryView';
import DianConfigModal from './DianConfigModal';
import InvoiceCreateModal from './InvoiceCreateModal';
import CreditDebitNoteModal from './CreditDebitNoteModal';
import PurchaseCreateModal from './PurchaseCreateModal';
import ReceivablesPanel from './ReceivablesPanel';
import useAutoSync from '../../hooks/useAutoSync';
import DateFilterBar, {
  DEFAULT_DATE_FILTER,
  matchesDateFilter,
  getDateFilterLabel,
  getDateFilterRange,
} from '../../components/DateFilterBar';
import {
  CreditCard,
  ArrowLeft,
  X,
  ShieldCheck,
  Send,
  ExternalLink,
  Copy,
  Check,
  FileCode,
  FileText,
  FileArchive,
  Mail,
  Plus,
  Trash2,
  RefreshCw,
  FileMinus2,
  FilePlus2,
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Info,
  Printer,
  PackagePlus,
  ChevronDown,
} from 'lucide-react';

const MODE_BADGES = {
  simulation: {
    label: 'Simulación Local DIAN',
    cls: 'bg-amber-50 text-amber-800 border-amber-300',
  },
  habilitacion: {
    label: 'Habilitación DIAN',
    cls: 'bg-blue-50 text-blue-800 border-blue-300',
  },
  produccion: {
    label: 'Producción Oficial DIAN',
    cls: 'bg-emerald-50 text-emerald-800 border-emerald-300',
  },
};

function getDocMeta(moveType) {
  if (moveType === 'out_refund') {
    return {
      short: 'Nota Crédito',
      full: 'Nota Crédito Electrónica (91)',
      badge: 'bg-rose-50 text-rose-700 border-rose-200',
      codeLabel: 'CUDE',
    };
  }
  if (moveType === 'out_debit') {
    return {
      short: 'Nota Débito',
      full: 'Nota Débito Electrónica (92)',
      badge: 'bg-amber-50 text-amber-800 border-amber-200',
      codeLabel: 'CUDE',
    };
  }
  if (moveType === 'in_invoice') {
    return {
      short: 'Compra Prov.',
      full: 'Factura de Compra a Proveedor (CxP)',
      badge: 'bg-emerald-50 text-emerald-800 border-emerald-200',
      codeLabel: 'REF',
    };
  }
  return {
    short: 'Factura',
    full: 'Factura Electrónica de Venta (01)',
    badge: 'bg-blue-50 text-blue-700 border-blue-200',
    codeLabel: 'CUFE',
  };
}

function getDaysOverdue(inv) {
  if (!inv || inv.state !== 'posted' || inv.payment_state === 'paid' || inv.move_type === 'out_refund') return 0;
  const dueStr = inv.invoice_date_due || inv.invoice_date;
  if (!dueStr) return 0;
  const due = new Date(`${dueStr}T00:00:00`);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = Math.floor((today - due) / (1000 * 60 * 60 * 24));
  return diff > 0 ? diff : 0;
}

export default function InvoicingView({ subView = 'invoices', defaultInvoiceId = null, onHome }) {
  const [section, setSection] = useState(subView || 'invoices'); // invoices | receivables | purchases
  const [invoices, setInvoices] = useState([]);
  const [purchases, setPurchases] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState('all'); // all, out_invoice, out_refund, out_debit
  const [dateFilter, setDateFilter] = useState(DEFAULT_DATE_FILTER);
  const [selectedInvoice, setSelectedInvoice] = useState(null);

  // Modales
  const [dianModalOpen, setDianModalOpen] = useState(false);
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [purchaseModalOpen, setPurchaseModalOpen] = useState(false);
  const [noteModalOpen, setNoteModalOpen] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);

  // Reporte Contador (Excel / CSV)
  const todayIso = new Date().toISOString().split('T')[0];
  const firstOfMonthIso = `${todayIso.slice(0, 8)}01`;
  const [exportRange, setExportRange] = useState({
    date_from: firstOfMonthIso,
    date_to: todayIso,
    move_type: 'all',
  });

  // Validador Fiscal Pre-DIAN y menú Imprimir
  const [preflight, setPreflight] = useState(null);
  const [printMenuOpen, setPrintMenuOpen] = useState(false);

  // Payment modal state
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [paymentForm, setPaymentForm] = useState({
    amount: 0,
    payment_method: 'transfer',
    memo: '',
  });

  // Email modal state
  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const [emailForm, setEmailForm] = useState({ recipient_email: '', custom_message: '' });
  const [sendingEmail, setSendingEmail] = useState(false);

  // DIAN Config & Actions
  const [dianConfig, setDianConfig] = useState({
    provider: 'dian_direct',
    operation_mode: 'simulation',
    is_sandbox: true,
    company_nit: '901458921',
    company_dv: '3',
    company_name: 'Pedro Ramón Albarracín - Lubricantes & Filtros',
    resolution_prefix: 'SETP',
    resolution_from: 990000000,
    resolution_to: 995000000,
    resolution_current: 990000001,
    has_certificate: false,
  });
  const [emittingDian, setEmittingDian] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [copiedCufe, setCopiedCufe] = useState(false);

  useEffect(() => {
    setSection(subView || 'invoices');
    setSelectedInvoice(null);
  }, [subView]);

  useEffect(() => {
    fetchInvoices(false);
    fetchPurchases();
    fetchDianConfig();
  }, []);

  useAutoSync(
    async () => {
      await Promise.all([fetchInvoices(true), fetchPurchases()]);
      if (!dianModalOpen) {
        await fetchDianConfig();
      }
      if (selectedInvoice?.id) {
        try {
          const res = await api.get(`/invoicing/${selectedInvoice.id}`);
          setSelectedInvoice(res.data);
        } catch {}
      }
    },
    { intervalMs: 12000 }
  );

  useEffect(() => {
    if (defaultInvoiceId) {
      handleSelectInvoice(defaultInvoiceId);
    }
  }, [defaultInvoiceId]);

  const fetchDianConfig = async () => {
    try {
      const res = await api.get('/invoicing/dian/config');
      if (res.data) setDianConfig(res.data);
    } catch (err) {
      console.error(err);
    }
  };

  const fetchInvoices = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const res = await api.get('/invoicing/', { params: { move_type: 'all' } });
      setInvoices(res.data || []);
    } catch (err) {
      console.error(err);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const fetchPurchases = async () => {
    try {
      const res = await api.get('/invoicing/', { params: { move_type: 'in_invoice' } });
      setPurchases(res.data || []);
    } catch (err) {
      console.error(err);
    }
  };

  const fetchPreflight = async (invId) => {
    try {
      const res = await api.get(`/invoicing/${invId}/preflight`);
      setPreflight(res.data);
    } catch {
      setPreflight(null);
    }
  };

  const handleSelectInvoice = async (invId) => {
    try {
      setPreflight(null);
      const res = await api.get(`/invoicing/${invId}`);
      setSelectedInvoice(res.data);
      if (res.data.move_type !== 'in_invoice' && (!res.data.dian_stamp || res.data.dian_stamp.status !== 'accepted')) {
        fetchPreflight(invId);
      }
    } catch {
      alert('Error al cargar el documento');
    }
  };

  const handleDownloadAccountingReport = (fmt = 'xlsx') => {
    const params = new URLSearchParams();
    params.set('format', fmt);
    if (exportRange.date_from) params.set('date_from', exportRange.date_from);
    if (exportRange.date_to) params.set('date_to', exportRange.date_to);
    if (exportRange.move_type) params.set('move_type', exportRange.move_type);
    window.open(`${api.defaults.baseURL}/invoicing/reports/export?${params.toString()}`, '_blank');
  };

  const applyExportPreset = (preset) => {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    if (preset === 'this_month') {
      setExportRange((prev) => ({ ...prev, date_from: fmt(new Date(now.getFullYear(), now.getMonth(), 1)), date_to: fmt(now) }));
    } else if (preset === 'last_month') {
      const first = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const last = new Date(now.getFullYear(), now.getMonth(), 0);
      setExportRange((prev) => ({ ...prev, date_from: fmt(first), date_to: fmt(last) }));
    } else if (preset === 'this_year') {
      setExportRange((prev) => ({ ...prev, date_from: `${now.getFullYear()}-01-01`, date_to: fmt(now) }));
    } else {
      setExportRange((prev) => ({ ...prev, date_from: '', date_to: '' }));
    }
  };

  const handlePostInvoice = async () => {
    if (!selectedInvoice) return;
    try {
      const res = await api.post(`/invoicing/${selectedInvoice.id}/post`);
      setSelectedInvoice(res.data);
      if (res.data.move_type !== 'in_invoice') fetchPreflight(selectedInvoice.id);
      fetchInvoices();
      fetchPurchases();
    } catch (err) {
      alert('Error al publicar: ' + (err.response?.data?.detail || err.message));
    }
  };

  const handleEmitDian = async (invId) => {
    try {
      setEmittingDian(true);
      const res = await api.post(`/invoicing/${invId}/emit-dian`);
      const updated = await api.get(`/invoicing/${invId}`);
      setSelectedInvoice(updated.data);
      setPreflight(null);
      fetchInvoices();
      fetchDianConfig();
      const stamp = res.data;
      const statusLabel = stamp.status === 'accepted' ? 'aceptado' : stamp.status;
      alert(
        `Documento electrónico ${statusLabel} (${stamp.environment?.toUpperCase() || 'DIAN'})\n` +
          `Consecutivo DIAN: ${stamp.dian_number}\n` +
          `CUFE/CUDE: ${stamp.cufe?.substring(0, 36)}...\n` +
          `${stamp.dian_status_message || ''}`
      );
    } catch (err) {
      alert('Error al emitir a la DIAN: ' + (err.response?.data?.detail || err.message));
    } finally {
      setEmittingDian(false);
    }
  };

  const handleCheckDianStatus = async (invId) => {
    try {
      setCheckingStatus(true);
      const res = await api.post(`/invoicing/${invId}/dian-status`);
      const updated = await api.get(`/invoicing/${invId}`);
      setSelectedInvoice(updated.data);
      fetchInvoices();
      alert(`Estado DIAN (Cód. ${res.data.dian_status_code || '00'}): ${res.data.message}`);
    } catch (err) {
      alert('Error consultando estado DIAN: ' + (err.response?.data?.detail || err.message));
    } finally {
      setCheckingStatus(false);
    }
  };

  const handleCopyCufe = (cufe) => {
    navigator.clipboard.writeText(cufe);
    setCopiedCufe(true);
    setTimeout(() => setCopiedCufe(false), 2000);
  };

  const handleDeleteInvoice = async (invId) => {
    if (
      !window.confirm(
        '¿Estás seguro de eliminar este documento? Si proviene de un pedido de venta, su estado de facturación se restablecerá.'
      )
    ) {
      return;
    }
    try {
      await api.delete(`/invoicing/${invId}`);
      if (selectedInvoice && selectedInvoice.id === invId) {
        setSelectedInvoice(null);
      }
      fetchInvoices();
      fetchPurchases();
    } catch (err) {
      alert('Error eliminando documento: ' + (err.response?.data?.detail || err.message));
    }
  };

  const handleOpenPaymentModal = () => {
    if (!selectedInvoice) return;
    setPaymentForm({
      amount: selectedInvoice.amount_residual,
      payment_method: 'transfer',
      memo: `Cobro de ${selectedInvoice.dian_stamp?.dian_number || selectedInvoice.name}`,
    });
    setPaymentModalOpen(true);
  };

  const handleRegisterPayment = async (e) => {
    e.preventDefault();
    if (!selectedInvoice) return;
    try {
      await api.post(`/invoicing/${selectedInvoice.id}/payments`, paymentForm);
      setPaymentModalOpen(false);
      const updated = await api.get(`/invoicing/${selectedInvoice.id}`);
      setSelectedInvoice(updated.data);
      fetchInvoices();
      fetchPurchases();
    } catch (err) {
      alert('Error al registrar el pago: ' + (err.response?.data?.detail || err.message));
    }
  };

  const handleOpenEmailModal = () => {
    if (!selectedInvoice) return;
    setEmailForm({
      recipient_email: selectedInvoice.partner?.email || '',
      custom_message: '',
    });
    setEmailModalOpen(true);
  };

  const handleSendEmail = async (e) => {
    e.preventDefault();
    if (!selectedInvoice) return;
    try {
      setSendingEmail(true);
      const res = await api.post(`/invoicing/${selectedInvoice.id}/send-email`, emailForm);
      setEmailModalOpen(false);
      const updated = await api.get(`/invoicing/${selectedInvoice.id}`);
      setSelectedInvoice(updated.data);
      alert(res.data?.message || 'Factura enviada por correo exitosamente.');
    } catch (err) {
      alert('Error enviando correo: ' + (err.response?.data?.detail || err.message));
    } finally {
      setSendingEmail(false);
    }
  };

  const invoicesByDate = useMemo(() => {
    return invoices.filter((inv) => matchesDateFilter(inv.invoice_date, dateFilter));
  }, [invoices, dateFilter]);

  const filteredInvoices = useMemo(() => {
    return invoicesByDate.filter((inv) => {
      if (typeFilter !== 'all' && inv.move_type !== typeFilter) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        const match =
          inv.name?.toLowerCase().includes(q) ||
          inv.dian_stamp?.dian_number?.toLowerCase().includes(q) ||
          inv.partner?.name?.toLowerCase().includes(q) ||
          inv.partner?.vat?.toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [invoicesByDate, typeFilter, searchTerm]);

  const kpis = useMemo(() => {
    const onlySales = invoicesByDate.filter((i) => i.move_type === 'out_invoice');
    const totalBilled = onlySales.reduce((acc, i) => acc + (i.amount_total || 0), 0);
    const totalTax = onlySales.reduce((acc, i) => acc + (i.amount_tax || 0), 0);
    const totalPending = onlySales
      .filter((i) => i.state === 'posted' && i.payment_state !== 'paid')
      .reduce((acc, i) => acc + (i.amount_residual || 0), 0);
    const dianAccepted = invoicesByDate.filter((i) => i.dian_stamp?.status === 'accepted').length;
    const notesCount = invoicesByDate.filter(
      (i) => i.move_type === 'out_refund' || i.move_type === 'out_debit'
    ).length;
    return { totalBilled, totalTax, totalPending, dianAccepted, notesCount, salesCount: onlySales.length };
  }, [invoicesByDate]);

  const handleOpenExportForCurrentFilter = () => {
    if (dateFilter.mode !== 'all') {
      const range = getDateFilterRange(dateFilter);
      setExportRange((prev) => ({
        ...prev,
        date_from: range.date_from,
        date_to: range.date_to,
        move_type: typeFilter,
      }));
    }
    setExportModalOpen(true);
  };

  const currentModeBadge = MODE_BADGES[dianConfig.operation_mode || 'simulation'] || MODE_BADGES.simulation;

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      <ControlPanel
        onHome={onHome}
        breadcrumbs={
          selectedInvoice
            ? [
                {
                  label:
                    section === 'purchases'
                      ? 'Compras & Proveedores'
                      : section === 'receivables'
                      ? 'Cartera Clientes (CxC)'
                      : 'Facturación Electrónica DIAN',
                  onClick: () => setSelectedInvoice(null),
                },
                { label: selectedInvoice.dian_stamp?.dian_number || selectedInvoice.name },
              ]
            : [
                { label: 'Finanzas' },
                {
                  label:
                    section === 'purchases'
                      ? 'Compras & Proveedores (CxP)'
                      : section === 'receivables'
                      ? 'Cartera por Cliente (CxC)'
                      : 'Facturación Electrónica DIAN',
                },
              ]
        }
        searchTerm={!selectedInvoice && section !== 'receivables' ? searchTerm : undefined}
        onSearchChange={!selectedInvoice && section !== 'receivables' ? setSearchTerm : undefined}
        showViewSwitcher={false}
        extraButtons={
          <div className="flex flex-wrap items-center gap-2">
            {!selectedInvoice && section === 'purchases' && (
              <button
                onClick={() => setPurchaseModalOpen(true)}
                className="flex items-center space-x-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold transition shadow-xs cursor-pointer"
              >
                <PackagePlus className="w-4 h-4" />
                <span>Nueva Compra</span>
              </button>
            )}

            {!selectedInvoice && section === 'invoices' && (
              <>
                <button
                  onClick={() => setCreateModalOpen(true)}
                  className="flex items-center space-x-1.5 px-3.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-bold transition shadow-xs cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Nueva Factura</span>
                </button>
                <button
                  onClick={handleOpenExportForCurrentFilter}
                  className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 text-xs font-bold transition cursor-pointer"
                  title="Exportar libro de facturación DIAN en Excel (.xlsx) o CSV para tu contador"
                >
                  <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
                  <span>Excel Contador</span>
                </button>
              </>
            )}

            <button
              onClick={() => setDianModalOpen(true)}
              className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold transition shadow-2xs cursor-pointer ${currentModeBadge.cls}`}
              title="Configurar DIAN Software Propio, Resolución, Certificado .p12 y Correo SMTP"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>DIAN: {currentModeBadge.label}</span>
            </button>

            {selectedInvoice && (
              <button
                onClick={() => setSelectedInvoice(null)}
                className="flex items-center space-x-1 text-slate-600 hover:text-slate-900 border border-slate-300 bg-white px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Volver al listado</span>
              </button>
            )}
          </div>
        }
      />

      <div className="flex-1 overflow-auto p-4 sm:p-5">
        {selectedInvoice ? (
          /* ================================================================
             VISTA DETALLE DOCUMENTO ELECTRÓNICO ESTILO SIIGO
             ================================================================ */
          (() => {
            const docMeta = getDocMeta(selectedInvoice.move_type);
            const stamp = selectedInvoice.dian_stamp;
            const isInvoice = selectedInvoice.move_type === 'out_invoice';
            const isPurchase = selectedInvoice.move_type === 'in_invoice';
            const canEmitDian =
              !isPurchase && selectedInvoice.state === 'posted' && (!stamp || stamp.status === 'rejected');

            return (
              <div className="max-w-5xl mx-auto bg-white rounded-2xl border border-slate-200 shadow-md overflow-hidden">
                {/* Barra de Acciones estilo Siigo */}
                <div className="bg-slate-50 border-b border-slate-200 px-5 py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {selectedInvoice.state === 'draft' && (
                      <button
                        onClick={handlePostInvoice}
                        className="bg-blue-700 hover:bg-blue-800 text-white px-4 py-1.5 rounded-lg text-xs font-bold shadow-xs transition cursor-pointer uppercase tracking-wider"
                      >
                        {isPurchase ? 'Publicar y Sumar Stock' : 'Publicar Documento'}
                      </button>
                    )}

                    {canEmitDian && (
                      <button
                        onClick={() => handleEmitDian(selectedInvoice.id)}
                        disabled={emittingDian}
                        className="bg-indigo-700 hover:bg-indigo-800 text-white px-4 py-1.5 rounded-lg text-xs font-bold shadow-xs transition cursor-pointer uppercase tracking-wider flex items-center space-x-1.5 disabled:opacity-50"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>
                          {emittingDian
                            ? 'Firmando y emitiendo...'
                            : stamp?.status === 'rejected'
                            ? 'Reintentar Envío DIAN'
                            : 'Emitir a la DIAN'}
                        </span>
                      </button>
                    )}

                    {(isInvoice || isPurchase) &&
                      selectedInvoice.state === 'posted' &&
                      selectedInvoice.payment_state !== 'paid' && (
                        <button
                          onClick={handleOpenPaymentModal}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-1.5 rounded-lg text-xs font-bold shadow-xs transition cursor-pointer flex items-center space-x-1.5"
                        >
                          <CreditCard className="w-3.5 h-3.5" />
                          <span>{isPurchase ? 'Registrar Pago a Proveedor' : 'Registrar Pago'}</span>
                        </button>
                      )}

                    {isInvoice && selectedInvoice.state === 'posted' && (
                      <button
                        onClick={() => setNoteModalOpen(true)}
                        className="bg-white hover:bg-amber-50 text-amber-800 border border-amber-300 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center space-x-1.5"
                      >
                        <FileMinus2 className="w-3.5 h-3.5" />
                        <span>Nota Crédito / Débito</span>
                      </button>
                    )}

                    {/* Selector de Impresión: 2 opciones claras (Factura PDF con QR vs Solo Tirilla de Pago) */}
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setPrintMenuOpen((v) => !v)}
                        className="bg-slate-800 hover:bg-slate-900 text-white px-3.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center space-x-1.5 cursor-pointer shadow-xs"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>Imprimir</span>
                        <ChevronDown className="w-3.5 h-3.5 opacity-80" />
                      </button>

                      {printMenuOpen && (
                        <>
                          <div
                            className="fixed inset-0 z-30"
                            onClick={() => setPrintMenuOpen(false)}
                          />
                          <div className="absolute left-0 mt-1.5 w-64 bg-white rounded-2xl shadow-xl border border-slate-200 p-1.5 z-40 space-y-1">
                            <a
                              href={`${api.defaults.baseURL}/invoicing/${selectedInvoice.id}/pdf`}
                              target="_blank"
                              rel="noreferrer"
                              onClick={() => setPrintMenuOpen(false)}
                              className="flex items-start space-x-2.5 p-2.5 rounded-xl hover:bg-blue-50 transition"
                            >
                              <FileText className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
                              <div>
                                <div className="text-xs font-black text-slate-900">Factura PDF Normal (con QR)</div>
                                <div className="text-[10px] text-slate-500">Formato carta completo con QR DIAN y CUFE</div>
                              </div>
                            </a>
                            <a
                              href={`${api.defaults.baseURL}/invoicing/${selectedInvoice.id}/payment-ticket`}
                              target="_blank"
                              rel="noreferrer"
                              onClick={() => setPrintMenuOpen(false)}
                              className="flex items-start space-x-2.5 p-2.5 rounded-xl hover:bg-emerald-50 transition"
                            >
                              <Printer className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                              <div>
                                <div className="text-xs font-black text-slate-900">Solo Tirilla de Pago (80mm)</div>
                                <div className="text-[10px] text-slate-500">Tirilla térmica compacta de mostrador (sin QR/CUFE)</div>
                              </div>
                            </a>
                          </div>
                        </>
                      )}
                    </div>

                    <a
                      href={`${api.defaults.baseURL}/invoicing/${selectedInvoice.id}/zip`}
                      target="_blank"
                      rel="noreferrer"
                      className="bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center space-x-1.5"
                      title="Descargar ZIP cliente con PDF + AttachedDocument XML"
                    >
                      <FileArchive className="w-3.5 h-3.5 text-blue-600" />
                      <span>ZIP Cliente</span>
                    </a>

                    <button
                      type="button"
                      onClick={handleOpenEmailModal}
                      className="bg-white hover:bg-blue-50 text-blue-800 border border-blue-200 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer flex items-center space-x-1.5"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      <span>Enviar Correo</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDeleteInvoice(selectedInvoice.id)}
                      className="flex items-center space-x-1 px-2.5 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs font-bold transition cursor-pointer"
                      title="Eliminar documento"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Status Stepper */}
                  <div className="flex items-center text-xs font-bold rounded-lg border border-slate-200 overflow-hidden bg-white">
                    <div
                      className={`px-3 py-1.5 ${
                        selectedInvoice.state === 'draft' ? 'bg-blue-700 text-white' : 'text-slate-400 bg-slate-50'
                      }`}
                    >
                      Borrador
                    </div>
                    <div
                      className={`px-3 py-1.5 border-l border-slate-200 ${
                        selectedInvoice.state === 'posted' && !stamp
                          ? 'bg-blue-700 text-white'
                          : 'text-slate-400 bg-slate-50'
                      }`}
                    >
                      Publicado
                    </div>
                    <div
                      className={`px-3 py-1.5 border-l border-slate-200 ${
                        stamp?.status === 'accepted'
                          ? 'bg-emerald-600 text-white'
                          : stamp?.status === 'rejected'
                          ? 'bg-rose-600 text-white'
                          : 'text-slate-400 bg-slate-50'
                      }`}
                    >
                      DIAN
                    </div>
                  </div>
                </div>

                {/* Hoja del Documento */}
                <div className="p-6 space-y-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <span className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase border mb-1.5 ${docMeta.badge}`}>
                        {docMeta.full}
                      </span>
                      <h1 className="text-3xl font-black text-slate-900 tracking-tight">
                        {stamp?.dian_number || selectedInvoice.name}
                      </h1>
                      {stamp?.dian_number && (
                        <div className="text-xs text-slate-400 font-mono">
                          Ref. interna: {selectedInvoice.name}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col items-end gap-1.5">
                      {isInvoice && selectedInvoice.payment_state === 'paid' && (
                        <div className="border-2 border-emerald-500 bg-emerald-50 text-emerald-700 px-4 py-1 rounded-xl font-black text-xs uppercase tracking-widest">
                          ✓ TOTALMENTE PAGADA
                        </div>
                      )}
                      {stamp?.email_sent && (
                        <span className="inline-flex items-center space-x-1 text-[11px] font-bold text-blue-700 bg-blue-50 px-2.5 py-1 rounded-lg border border-blue-200">
                          <Mail className="w-3.5 h-3.5" />
                          <span>Enviada a {stamp.email_sent_to}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Panel Validador Fiscal Pre-DIAN (antes de emitir) */}
                  {preflight && (!stamp || stamp.status !== 'accepted') && (
                    <div
                      className={`rounded-2xl p-4 border text-xs space-y-2 ${
                        !preflight.ready
                          ? 'bg-rose-50 border-rose-300 text-rose-950'
                          : preflight.warnings?.length > 0
                          ? 'bg-amber-50 border-amber-300 text-amber-950'
                          : 'bg-emerald-50 border-emerald-300 text-emerald-950'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center space-x-2 font-black">
                          {!preflight.ready ? (
                            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                          ) : preflight.warnings?.length > 0 ? (
                            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                          ) : (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                          )}
                          <span>
                            {!preflight.ready
                              ? 'Validación Pre-DIAN: Corrige estos requisitos antes de emitir'
                              : preflight.warnings?.length > 0
                              ? 'Validación Pre-DIAN: Lista para emitir (con observaciones fiscales)'
                              : 'Validación Pre-DIAN: Documento 100% listo para firmar y emitir'}
                          </span>
                        </div>
                        {!preflight.ready && (
                          <button
                            type="button"
                            onClick={() => setDianModalOpen(true)}
                            className="px-2.5 py-1 rounded-lg bg-white border border-rose-300 text-rose-800 font-bold text-[11px] hover:bg-rose-100 cursor-pointer shrink-0"
                          >
                            Abrir Config DIAN
                          </button>
                        )}
                      </div>

                      {preflight.errors?.length > 0 && (
                        <ul className="list-disc pl-5 space-y-0.5 text-rose-800 font-semibold">
                          {preflight.errors.map((e, i) => (
                            <li key={i}>{e}</li>
                          ))}
                        </ul>
                      )}
                      {preflight.warnings?.length > 0 && (
                        <ul className="list-disc pl-5 space-y-0.5 text-amber-800">
                          {preflight.warnings.map((w, i) => (
                            <li key={i}>{w}</li>
                          ))}
                        </ul>
                      )}
                      {preflight.infos?.length > 0 && (
                        <div className="flex flex-wrap gap-2 pt-0.5">
                          {preflight.infos.map((inf, i) => (
                            <span
                              key={i}
                              className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-lg bg-white/80 border border-slate-200 text-[11px] text-slate-700"
                            >
                              <Info className="w-3 h-3 text-blue-600 shrink-0" />
                              <span>{inf}</span>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Tarjeta Visual de Certificación DIAN + Código QR Escaneable */}
                  {stamp && (
                    <div
                      className={`rounded-2xl p-4 border flex flex-col md:flex-row items-start md:items-center justify-between gap-4 ${
                        stamp.status === 'accepted'
                          ? 'bg-emerald-50/70 border-emerald-300'
                          : 'bg-rose-50/70 border-rose-300'
                      }`}
                    >
                      <div className="flex items-start space-x-4 flex-1 min-w-0">
                        {/* Código QR Real generado por backend */}
                        <div className="bg-white p-1.5 rounded-xl border border-slate-200 shadow-2xs shrink-0">
                          <img
                            src={`${api.defaults.baseURL}/invoicing/${selectedInvoice.id}/qr`}
                            alt="Código QR Oficial DIAN"
                            className="w-24 h-24 object-contain"
                          />
                        </div>

                        <div className="space-y-1.5 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            {stamp.status === 'accepted' ? (
                              <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0" />
                            ) : (
                              <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0" />
                            )}
                            <span className="font-black text-slate-900 text-sm">
                              {stamp.status === 'accepted'
                                ? stamp.environment === 'produccion'
                                  ? 'Documento Aceptado Oficialmente por la DIAN'
                                  : stamp.environment === 'habilitacion'
                                  ? 'Validado en Ambiente de Habilitación DIAN'
                                  : 'Validado en Modo Simulación Local (UBL 2.1 + XAdES-EPES)'
                                : 'Documento Rechazado por la DIAN'}
                            </span>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-white border border-slate-300 text-slate-700 font-mono">
                              {stamp.is_signed_real ? 'Firma .p12 Oficial' : 'Firma Prueba Local'}
                            </span>
                          </div>

                          <div className="text-xs text-slate-600 font-mono flex items-center space-x-2">
                            <span className="font-bold text-slate-800 shrink-0">{docMeta.codeLabel}:</span>
                            <span className="truncate bg-white/90 px-2 py-0.5 rounded border border-slate-200 text-[11px]">
                              {stamp.cufe}
                            </span>
                            <button
                              onClick={() => handleCopyCufe(stamp.cufe)}
                              className="text-slate-500 hover:text-blue-700 p-1 cursor-pointer shrink-0"
                              title={`Copiar ${docMeta.codeLabel} completo`}
                            >
                              {copiedCufe ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                            </button>
                          </div>

                          {stamp.dian_status_message && (
                            <p className="text-[11px] text-slate-600">{stamp.dian_status_message}</p>
                          )}

                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <a
                              href={`${api.defaults.baseURL}/invoicing/${selectedInvoice.id}/dian-xml`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center space-x-1 px-2.5 py-1 bg-white border border-slate-300 rounded-lg text-slate-700 text-[11px] font-bold hover:bg-slate-50"
                            >
                              <FileCode className="w-3.5 h-3.5 text-blue-600" />
                              <span>XML UBL 2.1</span>
                            </a>
                            <a
                              href={`${api.defaults.baseURL}/invoicing/${selectedInvoice.id}/attached-document`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center space-x-1 px-2.5 py-1 bg-white border border-slate-300 rounded-lg text-slate-700 text-[11px] font-bold hover:bg-slate-50"
                            >
                              <Download className="w-3.5 h-3.5 text-indigo-600" />
                              <span>AttachedDocument</span>
                            </a>
                            <a
                              href={`https://catalogo-vpfe${stamp.environment === 'produccion' ? '' : '-hab'}.dian.gov.co/document/searchqr?documentkey=${stamp.cufe}`}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center space-x-1 px-2.5 py-1 bg-white border border-emerald-300 rounded-lg text-emerald-800 text-[11px] font-bold hover:bg-emerald-50"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>Verificar en DIAN</span>
                            </a>
                            <button
                              type="button"
                              onClick={() => handleCheckDianStatus(selectedInvoice.id)}
                              disabled={checkingStatus}
                              className="inline-flex items-center space-x-1 px-2.5 py-1 bg-white border border-slate-300 rounded-lg text-slate-700 text-[11px] font-bold hover:bg-slate-50 cursor-pointer"
                            >
                              <RefreshCw className={`w-3.5 h-3.5 ${checkingStatus ? 'animate-spin' : ''}`} />
                              <span>Estado DIAN</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Referencia Nota Crédito/Débito */}
                  {selectedInvoice.origin_invoice_id && (
                    <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                      <b>Documento Referenciado:</b> {selectedInvoice.invoice_origin} ·{' '}
                      <b>Concepto DIAN ({selectedInvoice.discrepancy_code}):</b> {selectedInvoice.discrepancy_reason}
                    </div>
                  )}

                  {/* Cabecera Cliente y Fechas */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 p-4 rounded-xl border border-slate-200/80">
                    <div>
                      <span className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Adquiriente / Cliente</span>
                      <div className="font-bold text-slate-900 text-base">{selectedInvoice.partner?.name}</div>
                      <div className="text-xs text-slate-600 font-mono">NIT / C.C.: {selectedInvoice.partner?.vat || 'Sin registro'}</div>
                      <div className="text-xs text-slate-500">{selectedInvoice.partner?.email || 'Sin correo'}</div>
                      <div className="text-xs text-slate-500">{selectedInvoice.partner?.street} {selectedInvoice.partner?.city}</div>
                    </div>
                    <div className="space-y-1 text-xs text-slate-700">
                      <span className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Condiciones & Fechas</span>
                      <div><span className="font-semibold">Fecha Expedición:</span> {selectedInvoice.invoice_date}</div>
                      <div><span className="font-semibold">Fecha Vencimiento:</span> {selectedInvoice.invoice_date_due || selectedInvoice.invoice_date}</div>
                      <div>
                        <span className="font-semibold">Forma de Pago:</span>{' '}
                        {selectedInvoice.payment_form === '2' ? 'Crédito' : 'Contado'} (Cód. Medio: {selectedInvoice.payment_means_code || '10'})
                      </div>
                      <div>
                        <span className="font-semibold">Documento Origen:</span>{' '}
                        <span className="font-bold text-indigo-700">{selectedInvoice.invoice_origin || 'Factura Directa'}</span>
                      </div>
                    </div>
                  </div>

                  {/* Líneas */}
                  <div>
                    <h4 className="text-xs font-bold uppercase text-slate-500 mb-2">Detalle del Documento</h4>
                    <div className="border border-slate-200 rounded-xl overflow-x-auto">
                      <table className="w-full min-w-[540px] text-left text-xs">
                        <thead className="bg-slate-100 text-slate-600 uppercase font-semibold">
                          <tr>
                            <th className="py-2.5 px-3">Concepto / Producto</th>
                            <th className="py-2.5 px-2 text-center w-32">Presentación</th>
                            <th className="py-2.5 px-3 text-right">Cantidad</th>
                            <th className="py-2.5 px-3 text-right">Vlr. Unitario</th>
                            <th className="py-2.5 px-3 text-right">IVA</th>
                            <th className="py-2.5 px-3 text-right">Total Línea</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {selectedInvoice.invoice_lines?.map((il) => (
                            <tr key={il.id}>
                              <td className="py-2.5 px-3 font-semibold text-slate-800">{il.name}</td>
                              <td className="py-2.5 px-2 text-center">
                                {(() => {
                                  const badge = getPresentationBadge(il.uom_name || il.product?.uom_name);
                                  return (
                                    <span className={`inline-flex items-center space-x-1 px-2 py-0.5 rounded-md text-[10px] font-black border uppercase tracking-wider ${badge.color}`}>
                                      <span>{badge.icon}</span>
                                      <span>{il.uom_name || badge.label}</span>
                                    </span>
                                  );
                                })()}
                              </td>
                              <td className="py-2.5 px-3 text-right font-bold">{il.quantity}</td>
                              <td className="py-2.5 px-3 text-right">{formatCOP(il.price_unit)}</td>
                              <td className="py-2.5 px-3 text-right">
                                {il.tax_percent === 0 ? (
                                  <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                    0% Exento
                                  </span>
                                ) : (
                                  <span className="font-semibold text-slate-600">{il.tax_percent}%</span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-right font-bold text-slate-900">
                                {formatCOP(il.price_total)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Totales */}
                    <div className="flex flex-col sm:flex-row justify-between items-start gap-4 mt-4">
                      <div className="text-xs text-slate-500 max-w-md">
                        {selectedInvoice.narration && (
                          <div className="bg-slate-50 p-3 rounded-xl border border-slate-200">
                            <span className="font-bold text-slate-700 block mb-0.5">Observaciones:</span>
                            {selectedInvoice.narration}
                          </div>
                        )}
                      </div>

                      <div className="w-full sm:w-72 space-y-1.5 text-xs bg-slate-50 p-4 rounded-xl border border-slate-200">
                        <div className="flex justify-between text-slate-600">
                          <span>Subtotal (Base Gravable):</span>
                          <span className="font-semibold">{formatCOP(selectedInvoice.amount_untaxed)}</span>
                        </div>
                        <div className="flex justify-between text-slate-600">
                          <span>Total IVA:</span>
                          <span className="font-semibold">{formatCOP(selectedInvoice.amount_tax)}</span>
                        </div>
                        <div className="flex justify-between text-sm font-black text-slate-900 pt-2 border-t border-slate-200">
                          <span>Total Documento:</span>
                          <span className="text-blue-700">{formatCOP(selectedInvoice.amount_total)}</span>
                        </div>
                        {isInvoice && (
                          <div className="flex justify-between text-sm font-bold text-rose-600 pt-1">
                            <span>Saldo Pendiente:</span>
                            <span>{formatCOP(selectedInvoice.amount_residual)}</span>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Historial de Pagos */}
                  {selectedInvoice.payments?.length > 0 && (
                    <div className="pt-4 border-t border-slate-200">
                      <h4 className="text-xs font-bold uppercase text-slate-500 mb-2">Historial de Pagos y Recibos de Caja</h4>
                      <div className="bg-slate-50 rounded-xl border border-slate-200 overflow-x-auto">
                        <table className="w-full min-w-[480px] text-left text-xs">
                          <thead className="bg-slate-100 text-slate-600 uppercase font-semibold">
                            <tr>
                              <th className="py-2 px-3">Recibo</th>
                              <th className="py-2 px-3">Fecha</th>
                              <th className="py-2 px-3">Método</th>
                              <th className="py-2 px-3">Nota</th>
                              <th className="py-2 px-3 text-right">Importe Pagado</th>
                              <th className="py-2 px-3 text-center">Comprobante</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {selectedInvoice.payments.map((p) => (
                              <tr key={p.id}>
                                <td className="py-2 px-3 font-mono font-bold text-slate-700">{p.name}</td>
                                <td className="py-2 px-3 text-slate-600">{p.payment_date}</td>
                                <td className="py-2 px-3 capitalize text-slate-600">{p.payment_method}</td>
                                <td className="py-2 px-3 text-slate-500">{p.memo || '-'}</td>
                                <td className="py-2 px-3 text-right font-bold text-emerald-700">
                                  {formatCOP(p.amount)}
                                </td>
                                <td className="py-2 px-3 text-center">
                                  <a
                                    href={`${api.defaults.baseURL}/invoicing/${selectedInvoice.id}/payments/${p.id}/pdf`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-white border border-emerald-300 text-emerald-800 hover:bg-emerald-50 text-[11px] font-bold"
                                  >
                                    <FileText className="w-3 h-3" />
                                    <span>Recibo PDF</span>
                                  </a>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })()
        ) : section === 'receivables' ? (
          /* ================================================================
             VISTA CARTERA POR CLIENTE (CUENTAS POR COBRAR + MORA + PDF)
             ================================================================ */
          <ReceivablesPanel onSelectInvoice={(id) => handleSelectInvoice(id)} />
        ) : section === 'purchases' ? (
          /* ================================================================
             VISTA COMPRAS A PROVEEDORES (CXP + ENTRADA AUTOMÁTICA DE STOCK)
             ================================================================ */
          (() => {
            const purchasesByDate = purchases.filter((p) => matchesDateFilter(p.invoice_date, dateFilter));
            const filteredPurchases = purchasesByDate.filter((p) => {
              if (!searchTerm.trim()) return true;
              const q = searchTerm.toLowerCase();
              return (
                p.name?.toLowerCase().includes(q) ||
                p.invoice_origin?.toLowerCase().includes(q) ||
                p.partner?.name?.toLowerCase().includes(q)
              );
            });
            const totalPurchased = purchasesByDate.reduce((acc, p) => acc + (p.amount_total || 0), 0);
            const totalToPay = purchasesByDate
              .filter((p) => p.state === 'posted' && p.payment_state !== 'paid')
              .reduce((acc, p) => acc + (p.amount_residual || 0), 0);
            return (
              <div className="space-y-4">
                <DateFilterBar
                  value={dateFilter}
                  onChange={setDateFilter}
                  totalCount={filteredPurchases.length}
                />

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
                    <span className="text-[11px] font-bold uppercase text-slate-400">
                      Total Compras ({getDateFilterLabel(dateFilter)})
                    </span>
                    <div className="text-xl font-black text-slate-900 mt-1 tabular-nums">{formatCOP(totalPurchased)}</div>
                  </div>
                  <div className="bg-white rounded-2xl border border-amber-200 p-4 shadow-2xs">
                    <span className="text-[11px] font-bold uppercase text-amber-600">Cuentas por Pagar (CxP)</span>
                    <div className="text-xl font-black text-amber-700 mt-1 tabular-nums">{formatCOP(totalToPay)}</div>
                  </div>
                  <div className="bg-white rounded-2xl border border-emerald-200 p-4 shadow-2xs">
                    <span className="text-[11px] font-bold uppercase text-emerald-600">Facturas Proveedor</span>
                    <div className="text-xl font-black text-emerald-700 mt-1 tabular-nums">{purchasesByDate.length}</div>
                  </div>
                </div>

                <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto shadow-2xs">
                  <table className="w-full min-w-[760px] text-left text-sm">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-xs uppercase font-semibold">
                      <tr>
                        <th className="py-3 px-4">N° Compra</th>
                        <th className="py-3 px-4">Fact. Proveedor</th>
                        <th className="py-3 px-4">Proveedor</th>
                        <th className="py-3 px-4">Fecha / Venc.</th>
                        <th className="py-3 px-4 text-right">Total</th>
                        <th className="py-3 px-4 text-right">Por Pagar</th>
                        <th className="py-3 px-4 text-center">Estado Pago</th>
                        <th className="py-3 px-4 text-center">Inventario</th>
                        <th className="py-3 px-4 text-center">Acciones</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredPurchases.length === 0 ? (
                        <tr>
                          <td colSpan="9" className="py-10 text-center text-slate-400">
                            {dateFilter.mode !== 'all' ? (
                              <>No hay compras registradas en <b>{getDateFilterLabel(dateFilter)}</b>.</>
                            ) : (
                              <>Aún no has registrado compras a proveedores. Pulsa <b>"Nueva Compra"</b> para ingresar mercancía al inventario y controlar Cuentas por Pagar.</>
                            )}
                          </td>
                        </tr>
                      ) : (
                        filteredPurchases.map((p) => (
                          <tr
                            key={p.id}
                            onClick={() => handleSelectInvoice(p.id)}
                            className="hover:bg-slate-50 cursor-pointer transition-colors"
                          >
                            <td className="py-3 px-4 font-mono font-bold text-emerald-700">{p.name}</td>
                            <td className="py-3 px-4 font-mono text-xs text-slate-600">{p.invoice_origin || '-'}</td>
                            <td className="py-3 px-4">
                              <div className="font-semibold text-slate-900">{p.partner?.name}</div>
                              <div className="text-[11px] text-slate-400 font-mono">{p.partner?.vat || ''}</div>
                            </td>
                            <td className="py-3 px-4 text-xs text-slate-500">
                              <div>{p.invoice_date}</div>
                              <div className="text-[10px] text-slate-400">Vence: {p.invoice_date_due || p.invoice_date}</div>
                            </td>
                            <td className="py-3 px-4 text-right font-black text-slate-900">{formatCOP(p.amount_total)}</td>
                            <td className="py-3 px-4 text-right font-bold text-amber-700">{formatCOP(p.amount_residual)}</td>
                            <td className="py-3 px-4 text-center">
                              <span
                                className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                                  p.payment_state === 'paid'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : p.payment_state === 'partial'
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-rose-100 text-rose-700'
                                }`}
                              >
                                {p.payment_state === 'paid' ? 'Pagada' : p.payment_state === 'partial' ? 'Abonada' : 'Por Pagar'}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-center">
                              <span
                                className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                                  p.state === 'posted'
                                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                    : 'bg-slate-100 text-slate-500'
                                }`}
                              >
                                {p.state === 'posted' ? 'Stock Sumado' : 'Borrador'}
                              </span>
                            </td>
                            <td className="py-3 px-4 text-center" onClick={(e) => e.stopPropagation()}>
                              <button
                                type="button"
                                onClick={() => handleDeleteInvoice(p.id)}
                                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                                title="Eliminar compra (revierte stock)"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()
        ) : (
          /* ================================================================
             VISTA LISTADO ESTILO SIIGO (KPIS + TABS + TABLA DOCUMENTOS)
             ================================================================ */
          <div className="space-y-4">
            {/* Filtro por Mes / Rango de Fechas */}
            <DateFilterBar
              value={dateFilter}
              onChange={setDateFilter}
              totalCount={filteredInvoices.length}
              extraAction={
                dateFilter.mode !== 'all' ? (
                  <button
                    type="button"
                    onClick={handleOpenExportForCurrentFilter}
                    className="inline-flex items-center space-x-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 font-semibold transition cursor-pointer"
                    title="Exportar a Excel el periodo filtrado"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
                    <span>Exportar periodo</span>
                  </button>
                ) : null
              }
            />

            {/* Tarjetas KPI de Facturación */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
                <span className="text-[11px] font-bold uppercase text-slate-400">
                  Total Facturado {dateFilter.mode !== 'all' ? `· ${getDateFilterLabel(dateFilter)}` : ''}
                </span>
                <div className="text-xl font-black text-slate-900 mt-1 tabular-nums">{formatCOP(kpis.totalBilled)}</div>
                <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                  {kpis.salesCount} {kpis.salesCount === 1 ? 'factura' : 'facturas'} · IVA {formatCOP(kpis.totalTax)}
                </div>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
                <span className="text-[11px] font-bold uppercase text-slate-400">Cartera por Cobrar</span>
                <div className="text-xl font-black text-rose-600 mt-1 tabular-nums">{formatCOP(kpis.totalPending)}</div>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
                <span className="text-[11px] font-bold uppercase text-slate-400">Validados DIAN</span>
                <div className="text-xl font-black text-emerald-700 mt-1 flex items-center space-x-1.5 tabular-nums">
                  <CheckCircle2 className="w-5 h-5" />
                  <span>{kpis.dianAccepted}</span>
                </div>
              </div>
              <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs">
                <span className="text-[11px] font-bold uppercase text-slate-400">Notas Crédito / Débito</span>
                <div className="text-xl font-black text-indigo-700 mt-1 tabular-nums">{kpis.notesCount}</div>
              </div>
            </div>

            {/* Pestañas de Tipo de Documento */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex bg-white border border-slate-200 rounded-xl p-1 gap-1">
                {[
                  { id: 'all', label: 'Todos' },
                  { id: 'out_invoice', label: 'Facturas de Venta' },
                  { id: 'out_refund', label: 'Notas Crédito' },
                  { id: 'out_debit', label: 'Notas Débito' },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setTypeFilter(tab.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                      typeFilter === tab.id
                        ? 'bg-blue-700 text-white shadow-2xs'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="text-xs text-slate-500">
                Prefijo actual: <b className="font-mono text-slate-800">{dianConfig.resolution_prefix || 'SETP'}</b> · Sig. consecutivo:{' '}
                <b className="font-mono text-blue-700">{dianConfig.resolution_current}</b>
              </div>
            </div>

            {/* Tabla de Documentos */}
            <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto shadow-2xs">
              <table className="w-full min-w-[800px] text-left text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 text-xs uppercase font-semibold">
                  <tr>
                    <th className="py-3 px-4">Documento</th>
                    <th className="py-3 px-4">Tipo</th>
                    <th className="py-3 px-4">Cliente</th>
                    <th className="py-3 px-4">Fecha</th>
                    <th className="py-3 px-4 text-center">Estado DIAN</th>
                    <th className="py-3 px-4 text-right">Total</th>
                    <th className="py-3 px-4 text-right">Pendiente</th>
                    <th className="py-3 px-4 text-center">Cobro</th>
                    <th className="py-3 px-4 text-center">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan="9" className="py-10 text-center text-slate-400">
                        Cargando documentos electrónicos...
                      </td>
                    </tr>
                  ) : filteredInvoices.length === 0 ? (
                    <tr>
                      <td colSpan="9" className="py-10 text-center text-slate-400">
                        {dateFilter.mode !== 'all' ? (
                          <>No hay documentos registrados en <b>{getDateFilterLabel(dateFilter)}</b>.</>
                        ) : (
                          <>No hay documentos que coincidan. Pulsa <b>"Nueva Factura"</b> para emitir directamente o factura desde un pedido de venta.</>
                        )}
                      </td>
                    </tr>
                  ) : (
                    filteredInvoices.map((inv) => {
                      const meta = getDocMeta(inv.move_type);
                      return (
                        <tr
                          key={inv.id}
                          onClick={() => handleSelectInvoice(inv.id)}
                          className="hover:bg-slate-50 cursor-pointer transition-colors"
                        >
                          <td className="py-3 px-4">
                            <div className="font-mono font-bold text-blue-700">
                              {inv.dian_stamp?.dian_number || inv.name}
                            </div>
                            {inv.dian_stamp?.dian_number && (
                              <div className="text-[10px] font-mono text-slate-400">{inv.name}</div>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${meta.badge}`}>
                              {meta.short}
                            </span>
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-semibold text-slate-900">{inv.partner?.name}</div>
                            <div className="text-[11px] text-slate-400 font-mono">{inv.partner?.vat || ''}</div>
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-500">
                            <div>{inv.invoice_date}</div>
                            {getDaysOverdue(inv) > 0 && (
                              <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 text-[10px] font-black">
                                Vencida ({getDaysOverdue(inv)}d)
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-center">
                            {inv.dian_stamp?.status === 'accepted' ? (
                              <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                                <span>
                                  {inv.dian_stamp.environment === 'produccion'
                                    ? 'DIAN Oficial'
                                    : inv.dian_stamp.environment === 'habilitacion'
                                    ? 'Habilitación'
                                    : 'Simulada OK'}
                                </span>
                              </span>
                            ) : inv.dian_stamp?.status === 'rejected' ? (
                              <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                                <AlertTriangle className="w-3.5 h-3.5" />
                                <span>Rechazada</span>
                              </span>
                            ) : inv.state === 'posted' ? (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                                Lista p/ DIAN
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-500">
                                Borrador
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-black text-slate-900">
                            {formatCOP(inv.amount_total)}
                          </td>
                          <td className="py-3 px-4 text-right font-bold text-rose-600">
                            {inv.move_type === 'out_refund' ? '-' : formatCOP(inv.amount_residual)}
                          </td>
                          <td className="py-3 px-4 text-center">
                            {inv.move_type === 'out_refund' ? (
                              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                                Aplicada
                              </span>
                            ) : (
                              <span
                                className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                                  inv.payment_state === 'paid'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : inv.payment_state === 'partial'
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-rose-100 text-rose-700'
                                }`}
                              >
                                {inv.payment_state === 'paid'
                                  ? 'Pagada'
                                  : inv.payment_state === 'partial'
                                  ? 'Parcial'
                                  : 'Pendiente'}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-center" onClick={(e) => e.stopPropagation()}>
                            <div className="inline-flex items-center space-x-1">
                              <a
                                href={`${api.defaults.baseURL}/invoicing/${inv.id}/pdf`}
                                target="_blank"
                                rel="noreferrer"
                                className="p-1.5 text-slate-500 hover:text-blue-700 hover:bg-blue-50 rounded-lg transition"
                                title="Imprimir Factura PDF Normal (con QR DIAN)"
                              >
                                <FileText className="w-4 h-4" />
                              </a>
                              <a
                                href={`${api.defaults.baseURL}/invoicing/${inv.id}/payment-ticket`}
                                target="_blank"
                                rel="noreferrer"
                                className="p-1.5 text-slate-500 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg transition"
                                title="Imprimir Solo Tirilla de Pago (80mm)"
                              >
                                <Printer className="w-4 h-4" />
                              </a>
                              <button
                                type="button"
                                onClick={() => handleDeleteInvoice(inv.id)}
                                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                                title="Eliminar documento"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Modal Registrar Pago */}
      {paymentModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-3xl shadow-xl max-w-sm w-full p-5 sm:p-6 border border-slate-100">
            <div className="flex items-center justify-between pb-3 border-b mb-4">
              <h3 className="text-lg font-bold text-slate-800">Registrar Pago</h3>
              <button onClick={() => setPaymentModalOpen(false)} className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleRegisterPayment} className="space-y-4 text-sm">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Importe a Cobrar (COP $) *</label>
                <input
                  type="number"
                  step="1"
                  max={selectedInvoice?.amount_residual}
                  required
                  value={paymentForm.amount}
                  onChange={(e) => setPaymentForm({ ...paymentForm, amount: parseFloat(e.target.value) || 0 })}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-xl font-bold text-lg text-slate-900"
                />
                <span className="text-[11px] text-slate-400 mt-0.5 block">
                  Máximo pendiente: {formatCOP(selectedInvoice?.amount_residual)}
                </span>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Método de Pago</label>
                <select
                  value={paymentForm.payment_method}
                  onChange={(e) => setPaymentForm({ ...paymentForm, payment_method: e.target.value })}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-xl bg-white"
                >
                  <option value="transfer">Transferencia Bancaria</option>
                  <option value="cash">Efectivo / Caja</option>
                  <option value="card">Tarjeta de Crédito / Débito</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Nota / Referencia</label>
                <input
                  type="text"
                  value={paymentForm.memo}
                  onChange={(e) => setPaymentForm({ ...paymentForm, memo: e.target.value })}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-xl"
                />
              </div>
              <div className="flex justify-end space-x-2 pt-3 border-t">
                <button
                  type="button"
                  onClick={() => setPaymentModalOpen(false)}
                  className="px-4 py-1.5 rounded-xl border border-slate-300 text-slate-600 font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
                >
                  Confirmar Pago
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Enviar por Correo SMTP */}
      {emailModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-3xl shadow-xl max-w-md w-full p-6 border border-slate-100">
            <div className="flex items-center justify-between pb-3 border-b mb-4">
              <div className="flex items-center space-x-2">
                <Mail className="w-5 h-5 text-blue-700" />
                <h3 className="text-base font-black text-slate-900">Enviar Documento Electrónico</h3>
              </div>
              <button onClick={() => setEmailModalOpen(false)} className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSendEmail} className="space-y-4 text-xs">
              <p className="text-slate-600">
                Se adjuntará automáticamente el archivo <b>.ZIP</b> con la <b>Representación Gráfica PDF</b> (con QR) y el <b>AttachedDocument XML UBL 2.1</b>.
              </p>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Correo del Destinatario *</label>
                <input
                  type="email"
                  required
                  value={emailForm.recipient_email}
                  onChange={(e) => setEmailForm({ ...emailForm, recipient_email: e.target.value })}
                  placeholder="cliente@empresa.com"
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Mensaje Adicional (Opcional)</label>
                <textarea
                  rows={3}
                  value={emailForm.custom_message}
                  onChange={(e) => setEmailForm({ ...emailForm, custom_message: e.target.value })}
                  placeholder="Gracias por su compra. Quedamos atentos a cualquier inquietud."
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl"
                />
              </div>
              <div className="flex justify-end space-x-2 pt-2 border-t">
                <button
                  type="button"
                  onClick={() => setEmailModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-300 text-slate-600 font-bold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={sendingEmail}
                  className="flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{sendingEmail ? 'Enviando...' : 'Enviar ZIP por Correo'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Exportar Reporte Contable Excel / CSV para el Contador */}
      {exportModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 border border-slate-100">
            <div className="flex items-center justify-between pb-3 border-b mb-4">
              <div className="flex items-center space-x-2">
                <FileSpreadsheet className="w-5 h-5 text-emerald-700" />
                <div>
                  <h3 className="text-base font-black text-slate-900">Reporte Contable DIAN</h3>
                  <p className="text-[11px] text-slate-500">Base 0% (Lubricantes) vs IVA 19%/5% + CUFE</p>
                </div>
              </div>
              <button onClick={() => setExportModalOpen(false)} className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4 text-xs">
              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: 'this_month', label: 'Este mes' },
                  { id: 'last_month', label: 'Mes anterior' },
                  { id: 'this_year', label: 'Año actual' },
                  { id: 'all', label: 'Todo el historial' },
                ].map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => applyExportPreset(p.id)}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-blue-50 hover:text-blue-700 text-slate-700 font-bold cursor-pointer"
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Desde</label>
                  <input
                    type="date"
                    value={exportRange.date_from}
                    onChange={(e) => setExportRange({ ...exportRange, date_from: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Hasta</label>
                  <input
                    type="date"
                    value={exportRange.date_to}
                    onChange={(e) => setExportRange({ ...exportRange, date_to: e.target.value })}
                    className="w-full px-3 py-2 border border-slate-300 rounded-xl font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Documentos a Incluir</label>
                <select
                  value={exportRange.move_type}
                  onChange={(e) => setExportRange({ ...exportRange, move_type: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-xl bg-white font-semibold"
                >
                  <option value="all">Todos (Facturas + Notas Crédito + Notas Débito)</option>
                  <option value="out_invoice">Solo Facturas de Venta</option>
                  <option value="out_refund">Solo Notas Crédito</option>
                  <option value="out_debit">Solo Notas Débito</option>
                </select>
              </div>

              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-900">
                El archivo <b>Excel (.xlsx)</b> incluye 2 hojas: <b>Libro Facturación DIAN</b> (con fórmulas de suma y CUFE/CUDE) y <b>Resumen Contable</b> listo para declaración de IVA.
              </div>

              <div className="flex justify-end space-x-2 pt-2 border-t">
                <button
                  type="button"
                  onClick={() => handleDownloadAccountingReport('csv')}
                  className="px-3.5 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 font-bold cursor-pointer"
                >
                  Descargar CSV
                </button>
                <button
                  type="button"
                  onClick={() => handleDownloadAccountingReport('xlsx')}
                  className="flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-xs cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>Descargar Excel (.xlsx)</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Configuración DIAN Software Propio */}
      <DianConfigModal
        open={dianModalOpen}
        onClose={() => setDianModalOpen(false)}
        dianConfig={dianConfig}
        setDianConfig={setDianConfig}
        onSaved={(cfg) => {
          setDianConfig(cfg);
          if (selectedInvoice && (!selectedInvoice.dian_stamp || selectedInvoice.dian_stamp.status !== 'accepted')) {
            fetchPreflight(selectedInvoice.id);
          }
        }}
      />

      {/* Modal Creación Directa de Factura */}
      <InvoiceCreateModal
        open={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        onCreated={(newId) => {
          fetchInvoices();
          fetchDianConfig();
          handleSelectInvoice(newId);
        }}
      />

      {/* Modal Nota Crédito / Nota Débito */}
      <CreditDebitNoteModal
        open={noteModalOpen}
        onClose={() => setNoteModalOpen(false)}
        originInvoice={selectedInvoice}
        onCreated={(newId) => {
          fetchInvoices();
          fetchDianConfig();
          handleSelectInvoice(newId);
        }}
      />

      {/* Modal Nueva Compra a Proveedor */}
      <PurchaseCreateModal
        open={purchaseModalOpen}
        onClose={() => setPurchaseModalOpen(false)}
        onCreated={(newId) => {
          fetchPurchases();
          handleSelectInvoice(newId);
        }}
      />
    </div>
  );
}
